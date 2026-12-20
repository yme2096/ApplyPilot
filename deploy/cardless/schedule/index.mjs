import { createHash } from 'node:crypto'
import { attachDatabasePool } from '@neon/functions'
import { parseTriggerDelivery } from '@neon/functions/triggers'
import pg from 'pg'

const SOURCE = 'https://www.arbeitnow.com/api/job-board-api'
const MAX_BYTES = 12_000_000 // PublicJobDiscoveryService
let pool

function database() {
  if (!pool) {
    const url = new URL(process.env.CARDLESS_FEED_URL)
    const databaseName = process.env.CARDLESS_DATABASE_NAME || 'applypilot_synthetic'
    if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
        !['applypilot_synthetic', 'applypilot_real'].includes(databaseName) ||
        !url.hostname.endsWith('.neon.tech') || url.pathname !== '/' + databaseName ||
        !url.username || !url.password || (url.port && url.port !== '5432')) throw new Error('Invalid database')
    pool = new pg.Pool({
      host: url.hostname, database: databaseName, port: 5432,
      user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
      ssl: { rejectUnauthorized: true }, enableChannelBinding: true,
      max: 1, connectionTimeoutMillis: 15000, idleTimeoutMillis: 5000, query_timeout: 20000
    })
    attachDatabasePool(pool, { onUnexpectedError: () => console.error('Feed pool disconnected') })
  }
  return pool
}

async function readFeed(send) {
  const response = await send(SOURCE, {
    headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(20000)
  })
  if (response.status !== 200 || !/^application\/json\b/i.test(response.headers.get('content-type')) ||
      Number(response.headers.get('content-length')) > MAX_BYTES) {
    await response.body?.cancel()
    throw new Error('Invalid feed')
  }
  const chunks = []
  let length = 0
  for await (const part of response.body) {
    length += part.length
    if (length > MAX_BYTES) throw new Error('Feed too large')
    chunks.push(part)
  }
  const payload = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))
  const { data } = JSON.parse(payload)
  if (!Array.isArray(data) || !data.some(job =>
    typeof job?.title === 'string' && job.title.trim() &&
    typeof job.url === 'string' && /^https:\/\/(?:www\.)?arbeitnow\.com\/jobs\//i.test(job.url)
  )) throw new Error('No usable listings')
  return { payload, count: data.length }
}

async function tick(env, send, invocationId, pause) {
  const { RENDER_ORIGIN: origin, CARDLESS_TICK_SECRET: secret } = env
  if (!origin && !secret) return 'disabled'
  if (!/^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.onrender\.com$/.test(origin) || !secret || secret.length < 32)
    throw new Error('Invalid target')
  const headers = {
    'X-ApplyPilot-Tick': secret,
    'X-ApplyPilot-Invocation': createHash('sha256').update(invocationId).digest('hex')
  }
  // Preserve the same lease across cold-start retries. Never retry authorization errors.
  const deadline = Date.now() + 180000
  for (const delay of [0, 12000, 30000, 45000]) {
    if (Date.now() + delay >= deadline) break
    if (delay) await pause(delay)
    const result = await send(origin + '/api/agent/internal/cardless/tick', {
      method: 'POST', redirect: 'error', headers, signal: AbortSignal.timeout(Math.max(1,deadline-Date.now()))
    })
    if (result.ok && /^application\/json\b/i.test(result.headers.get('content-type'))) {
      const body=await result.json()
      if (['TICK_COMPLETED','ALREADY_PROCESSED'].includes(body.status)) return 'accepted'
      throw new Error('Unrecognized acknowledgement')
    }
    await result.body?.cancel()
    if (![200,202,502,503,504].includes(result.status)) break
  }
  throw new Error('Tick unavailable')
}

export async function handle(request, db = database, send = fetch, env = process.env, pause = ms => new Promise(resolve => setTimeout(resolve,ms))) {
  const path = new URL(request.url).pathname
  if (path === '/health' && request.method === 'GET') return Response.json({ service: 'nightly', status: 'up' })
  if (path !== '/cron' || request.method !== 'POST') return new Response(null, { status: 404 })
  // Only Neon's proxy authenticates this header. Never expose the handler directly.
  const parsed = await parseTriggerDelivery(request)
  if (!parsed.ok) return new Response(null, { status: 401 })
  const run = parsed.invocation
  if (run.type !== 'schedule' || run.trigger.name !== 'nightly' || !Number.isFinite(Date.parse(run.data.scheduledAt)))
    return new Response(null, { status: 400 })

  const scheduled = run.data.scheduledAt
  let stage = 'check'
  try {
    const sql = db()
    const previous = await sql.query(
      "SELECT entry_count FROM cardless_public_feed WHERE source='arbeitnow' AND fetched_at >= $1", [scheduled])
    let count = previous.rows[0]?.entry_count
    if (!count) {
      stage = 'fetch'
      const feed = await readFeed(send)
      stage = 'store'
      // Replayed or out-of-order deliveries cannot replace newer data.
      await sql.query(`
        INSERT INTO cardless_public_feed(source,payload,fetched_at,entry_count)
        VALUES ('arbeitnow',$1,now(),$2)
        ON CONFLICT (source) DO UPDATE SET payload=excluded.payload,
          fetched_at=excluded.fetched_at, entry_count=excluded.entry_count
        WHERE cardless_public_feed.fetched_at < $3`, [feed.payload, feed.count, scheduled])
      count = feed.count
    }
    stage = 'tick'
    const backend = await tick(env, send, run.invocationId, pause)
    console.info('Nightly discovery', { scheduled, count, backend })
    return Response.json({ count, backend })
  } catch (error) {
    // Let Neon retry, including if Render is asleep. Never log payloads, URLs or credentials.
    console.error('Nightly discovery unavailable', { stage, code: /^[A-Z0-9_]{1,40}$/.test(error?.code ?? '') ? error.code : 'UNCLASSIFIED', kind: error?.name === 'TypeError' ? 'TypeError' : 'Error' })
    return Response.json({ stage }, { status: 503 })
  }
}

export default { fetch: request => handle(request) }

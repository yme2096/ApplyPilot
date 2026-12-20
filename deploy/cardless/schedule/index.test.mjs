import assert from 'node:assert/strict'
import test from 'node:test'
import { handle } from './index.mjs'

const scheduled = '2026-12-16T17:30:00Z'
const source = 'https://www.arbeitnow.com/api/job-board-api'
const payload = { data: [{ title: 'Example JVM Developer', url: 'https://www.arbeitnow.com/jobs/example' }] }
const render = { RENDER_ORIGIN: 'https://example-test.onrender.com', CARDLESS_TICK_SECRET: 'a'.repeat(44) }

function delivery(changes = {}) {
  return new Request('https://localhost/cron', {
    method: 'POST', headers: { 'x-neon-trigger-invocation-id': 'event-id' },
    body: JSON.stringify({
      version: 1, invocation_id: 'event-id',
      trigger: { type: 'schedule', name: 'nightly', id: 'trigger-example' },
      data: { scheduled_at: scheduled }, ...changes
    })
  })
}

function store(count = null) {
  const writes = []
  const db = () => ({
    async query(text, params) {
      if (text.includes('SELECT')) return { rows: count ? [{ entry_count: count }] : [] }
      writes.push(params)
      count = params[1]
      return { rows: [] }
    }
  })
  return { db, writes }
}

test('public health, unsigned calls, wrong trigger and header mismatch never reach Postgres or HTTP', async () => {
  let calls = 0
  const attempt = async request => (await handle(request, () => calls++, () => calls++, {})).status
  assert.equal(await attempt(new Request('https://localhost/health')), 200)
  assert.equal(await attempt(new Request('https://localhost/cron', { method: 'POST' })), 401)
  assert.equal(await attempt(delivery({ invocation_id: 'different' })), 401)
  assert.equal(await attempt(delivery({ trigger: { name: 'other', type: 'schedule', id: 'other' } })), 400)
  assert.equal(await attempt(delivery({ data: { scheduled_at: 'malformed' } })), 400)
  assert.equal(calls, 0)
})

test('scheduled discovery stores full payload once and sends only the public feed GET', async () => {
  const { db, writes } = store()
  const requests = []
  const send = async (url, options) => {
    requests.push([url, options.redirect, options.headers, options.body])
    return Response.json(payload)
  }
  for (let i = 0; i < 2; i++) {
    const result = await handle(delivery(), db, send, {})
    assert.equal(result.status, 200)
    assert.deepEqual(await result.json(), { count: 1, backend: 'disabled' })
  }
  assert.deepEqual(requests, [[source, 'error', { Accept: 'application/json' }, undefined]])
  assert.deepEqual(writes, [[JSON.stringify(payload), 1, scheduled]])
})

test('invalid and oversized responses leave the last cache and Java untouched', async () => {
  for (const response of [
    Response.json({ data: [] }),
    Response.json({ data: [{ title: 'Unsafe', url: 'javascript:alert(1)' }] }),
    Response.json(payload, { status: 403 }),
    new Response('not json', { headers: { 'Content-Type': 'application/json' } }),
    new Response(new Uint8Array(12_000_001), { headers: { 'Content-Type': 'application/json' } })
  ]) {
    const { db, writes } = store()
    const calls = []
    const result = await handle(delivery(), db, url => { calls.push(url); return response }, render)
    assert.equal(result.status, 503)
    assert.deepEqual(calls, [source])
    assert.deepEqual(writes, [])
  }
})

test('cold-start retry skips discovery and uses the same idempotency key on Java tick', async () => {
  const { db, writes } = store()
  const ticks = []
  const send = async (url, options) => {
    if (url === source) return Response.json(payload)
    ticks.push({ url, ...options })
    return ticks.length === 1 ? new Response('Loading',{status:502}) : Response.json({status:'TICK_COMPLETED'})
  }
  const delays=[]
  assert.equal((await handle(delivery(), db, send, render, ms=>delays.push(ms))).status, 200)
  assert.deepEqual(delays,[12000])
  assert.equal(writes.length, 1)
  assert.equal(ticks.length, 2)
  assert.deepEqual(ticks[0].headers, ticks[1].headers)
  assert.match(ticks[0].headers['X-ApplyPilot-Invocation'], /^[a-f0-9]{64}$/)
  assert.equal(ticks[0].headers['X-ApplyPilot-Tick'], render.CARDLESS_TICK_SECRET)
  assert.equal(ticks[0].url, render.RENDER_ORIGIN + '/api/agent/internal/cardless/tick')
  assert.equal(ticks[0].redirect, 'error')
  assert.equal(ticks[0].method, 'POST')
  assert.equal(ticks[0].body, undefined)
})

test('malformed Render origins cannot receive the private tick header', async () => {
  const { db } = store(1)
  const requests = []
  for (const url of ['http://example.onrender.com', 'https://example.onrender.com.x', 'https://a@b.onrender.com', 'https://example.onrender.com/test']) {
    const result = await handle(delivery(), db, target => requests.push(target), { ...render, RENDER_ORIGIN: url })
    assert.equal(result.status, 503)
  }
  assert.deepEqual(requests, [])
})

test('retries are bounded and invalid acknowledgements never count as success', async()=>{
  for (const [code,expected] of [[503,4],[403,1],[200,1]]) {
    let calls=0
    const {db}=store(2)
    const result=await handle(delivery(),db,()=>{calls++;return Response.json({}, {status:code})},render,async()=>{})
    assert.equal(calls,expected)
    assert.equal(result.status,503)
  }
})

test('database errors and credentials never appear in failure responses', async () => {
  const result = await handle(delivery(), () => { throw new Error('private connection details') })
  assert.equal(result.status, 503)
  assert.deepEqual(await result.json(), { stage: 'check' })
})

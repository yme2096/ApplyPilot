// Run once after the cardless Flyway migration. No role reset, no secret on stdout.
import pg from 'pg'
import { open } from 'node:fs/promises'
import { isAbsolute } from 'node:path'

const host = process.env.CARDLESS_DB_HOST
const out = process.argv[2]
if (!out || !isAbsolute(out) || !/^ep-[a-z0-9-]+\.(?:c-\d+\.)?[a-z0-9-]+\.aws\.neon\.tech$/.test(host) ||
    !process.env.CARDLESS_DB_PASSWORD) throw new Error('Use the project endpoint and an absolute, private output file')
const db = new pg.Client({
  host, port: 5432, database: 'applypilot_synthetic', user: 'pilot_synthetic',
  password: process.env.CARDLESS_DB_PASSWORD, ssl: { rejectUnauthorized: true },
  connectionTimeoutMillis: 15000, enableChannelBinding: true
})
try {
  await db.connect()
  await db.query('BEGIN')
  const guard = await db.query(`SELECT current_database()='applypilot_synthetic' AND current_user='pilot_synthetic'
    AND EXISTS(SELECT 1 FROM flyway_schema_history WHERE version='18' AND success)
    AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='pilot_feed') AS ready`)
  if (!guard.rows[0].ready) throw new Error()
  // Generate the password on the server. No role membership or access to candidate tables.
  await db.query(`DO $$
    DECLARE secret text := encode(gen_random_bytes(32),'hex');
    BEGIN
      EXECUTE format('CREATE ROLE pilot_feed LOGIN PASSWORD %L', secret);
      PERFORM set_config('pilot.feed_secret',secret,true);
    END $$`)
  await db.query('GRANT USAGE ON SCHEMA public TO pilot_feed')
  await db.query('GRANT SELECT,INSERT,UPDATE ON cardless_public_feed TO pilot_feed')
  const check = await db.query(`SELECT current_setting('pilot.feed_secret') AS secret,
    EXISTS(SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','v','m','p')
      AND relname <> 'cardless_public_feed'
      AND has_table_privilege('pilot_feed',oid,'SELECT,INSERT,UPDATE,DELETE')) AS exposed`)
  if (check.rows[0].exposed) throw new Error()
  const endpoint = host.includes('-pooler.') ? host : host.replace('.', '-pooler.')
  const file = await open(out,'wx',0o600)
  try {
    await file.writeFile(JSON.stringify({CARDLESS_FEED_URL:
      'postgresql://pilot_feed:' + check.rows[0].secret + '@' + endpoint + '/applypilot_synthetic'}))
  } finally { await file.close() }
  await db.query('COMMIT')
  console.log('PASS restricted feed writer created and credentials saved privately')
} catch (err) {
  await db.query('ROLLBACK').catch(()=>{})
  console.error('Feed provisioning failed. Check project, role, migration and new output path.', err.code ?? 'guard')
  process.exitCode=1
} finally { await db.end() }

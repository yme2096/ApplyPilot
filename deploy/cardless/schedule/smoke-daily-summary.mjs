// All writes use session-local temporary tables. No account data is read or changed.
import { readFile } from 'node:fs/promises'
import pg from 'pg'
const url=new URL((await readFile(process.argv[2],'utf8')).trim())
if (!url.hostname.endsWith('.neon.tech') || url.pathname!=='/applypilot_real' ||
    decodeURIComponent(url.username)!=='pilot_real') throw new Error('Database guard failed')
const db=new pg.Client({host:url.hostname,database:'applypilot_real',user:'pilot_real',
  password:decodeURIComponent(url.password),ssl:{rejectUnauthorized:true}})
await db.connect()
try {
  await db.query('BEGIN')
  await db.query(`CREATE TEMP TABLE users(id uuid,email text);
    CREATE TEMP TABLE application_agent_settings(user_id uuid,enabled boolean,paused boolean,mode text);
    CREATE TEMP TABLE user_notification_preferences(user_id uuid,status_changes boolean);
    CREATE TEMP TABLE application_agent_tasks(user_id uuid,task_type text,status text,updated_at timestamptz);
    CREATE TEMP TABLE in_app_notifications(user_id uuid,kind text,title text,body text,created_at timestamptz DEFAULT now());`)
  await db.query(await readFile('backend/src/main/resources/db/migration/V23__daily_activity_summary_dedup.sql','utf8'))
  await db.query(`INSERT INTO users VALUES ('00000000-0000-0000-0000-000000000001','fixture@example.test');
    INSERT INTO application_agent_settings VALUES ('00000000-0000-0000-0000-000000000001',true,false,'AUTOPILOT');
    INSERT INTO application_agent_tasks VALUES ('00000000-0000-0000-0000-000000000001','PREPARE','SUCCEEDED',now());`)
  const source=await readFile('backend/src/main/java/ai/applypilot/agent/DailyActivitySummary.java','utf8')
  const sql=source.split('jdbc.update("""')[1]?.split('"""')[0]?.replace('(?=FALSE','(TRUE=FALSE')
  if (!sql || sql.includes('?')) throw new Error('SQL extraction failed')
  await db.query(sql); await db.query(sql)
  const result=await db.query('SELECT count(*)::int n,min(body) body FROM pg_temp.in_app_notifications')
  if (result.rows[0].n!==1 || !result.rows[0].body.includes('1 prepared drafts')) throw new Error('Summary mismatch')
  await db.query(`DELETE FROM pg_temp.in_app_notifications;
    INSERT INTO pg_temp.user_notification_preferences VALUES ('00000000-0000-0000-0000-000000000001',false)`)
  await db.query(sql)
  if ((await db.query('SELECT count(*)::int n FROM pg_temp.in_app_notifications')).rows[0].n!==0)
    throw new Error('Preference mismatch')
  console.log('Daily summary counts, deduplication and preferences PASS on temporary PostgreSQL tables')
} finally { await db.query('ROLLBACK').catch(()=>{}); await db.end() }

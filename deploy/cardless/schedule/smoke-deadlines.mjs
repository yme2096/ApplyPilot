// Validate the deployed migration and exercise reminder SQL against session-local tables only.
import { readFile } from 'node:fs/promises'
import pg from 'pg'

const url = new URL((await readFile(process.argv[2], 'utf8')).trim())
if (!url.hostname.endsWith('.neon.tech') || url.pathname !== '/applypilot_real' ||
    decodeURIComponent(url.username) !== 'pilot_real') throw new Error('Database guard failed')
const db = new pg.Client({host:url.hostname,database:'applypilot_real',user:'pilot_real',
  password:decodeURIComponent(url.password),ssl:{rejectUnauthorized:true},connectionTimeoutMillis:15000})
await db.connect()
try {
  const version = await db.query("SELECT version FROM flyway_schema_history WHERE success=true ORDER BY installed_rank DESC LIMIT 1")
  if (version.rows[0]?.version !== '22') throw new Error('Expected Flyway V22')
  console.log('Flyway V22 PASS')
  await db.query('BEGIN')
  await db.query(`CREATE TEMP TABLE users(id uuid,email text);
    CREATE TEMP TABLE saved_jobs(id uuid,user_id uuid,title text,status text,deadline_at timestamp);
    CREATE TEMP TABLE user_notification_preferences(user_id uuid,preparation_reminders boolean);
    CREATE TEMP TABLE application_tracking(job_id uuid,user_id uuid,status text);
    CREATE TEMP TABLE in_app_notifications(user_id uuid,kind text,title text,body text);
    CREATE UNIQUE INDEX uq_job_deadline_notification ON in_app_notifications(user_id,body) WHERE kind='JOB_DEADLINE';
    INSERT INTO users VALUES ('00000000-0000-0000-0000-000000000001','fixture@example.test');
    INSERT INTO saved_jobs VALUES ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','Fixture','saved',now()+interval '2 days');`)
  const source = await readFile('backend/src/main/java/ai/applypilot/agent/JobDeadlineReminders.java','utf8')
  const sql = source.split('jdbc.update("""')[1]?.split('"""')[0]?.replace('(?=FALSE','(TRUE=FALSE')
  if (!sql || sql.includes('?')) throw new Error('Reminder SQL extraction failed')
  await db.query(sql)
  await db.query(sql)
  const count = await db.query('SELECT count(*)::int n FROM pg_temp.in_app_notifications')
  if (count.rows[0].n !== 1) throw new Error('Reminder deduplication failed')
  await db.query(`DELETE FROM pg_temp.in_app_notifications;
    INSERT INTO pg_temp.user_notification_preferences VALUES ('00000000-0000-0000-0000-000000000001',false)`)
  await db.query(sql)
  const disabled = await db.query('SELECT count(*)::int n FROM pg_temp.in_app_notifications')
  if (disabled.rows[0].n !== 0) throw new Error('Reminder preference failed')
  console.log('Temporary-table reminder insertion and deduplication PASS')
} finally {
  await db.query('ROLLBACK').catch(()=>{})
  await db.end()
}

// Run locally with a private database URL file and a new private output path.
// Deliver the resulting token only to the owner of the specified email address.
import pg from 'pg'
import { readFile, open } from 'node:fs/promises'
import { createHash, randomBytes } from 'node:crypto'
import { isAbsolute } from 'node:path'

const [databaseFile, output] = process.argv.slice(2)
const reset=process.argv.includes('--reset')
const email = process.env.APPLYPILOT_INVITE_EMAIL?.trim().toLowerCase()
if (!databaseFile || !output || !isAbsolute(databaseFile) || !isAbsolute(output) ||
    !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320)
  throw new Error('Provide private absolute file paths and APPLYPILOT_INVITE_EMAIL.')
const url = new URL((await readFile(databaseFile,'utf8')).trim())
if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname.endsWith('.neon.tech') ||
    url.pathname !== '/applypilot_real' || decodeURIComponent(url.username) !== 'pilot_real')
  throw new Error('Not the isolated real-user database.')
const client = new pg.Client({host:url.hostname, port:5432, database:'applypilot_real',
  user:'pilot_real',password:decodeURIComponent(url.password),ssl:{rejectUnauthorized:true},
  enableChannelBinding:true,connectionTimeoutMillis:15000})
const token = randomBytes(32).toString('base64url')
const hash = createHash('sha256').update(token).digest('hex')
await client.connect()
try {
  await client.query('BEGIN')
  const guard=await client.query("SELECT current_database()='applypilot_real' AND current_user='pilot_real' AS ok")
  if (!guard.rows[0].ok) throw new Error('Database guard failed')
  if (reset) {
    const result=await client.query("INSERT INTO password_reset_tokens(user_id,token_hash,expires_at) SELECT id,$1,now()+interval '30 minutes' FROM users WHERE lower(email)=$2 RETURNING id",[hash,email])
    if (result.rowCount!==1) throw new Error('No matching account')
  } else {
    await client.query("INSERT INTO registration_invites(token_hash,email,expires_at) VALUES($1,$2,now()+interval '24 hours')",[hash,email])
  }
  const file=await open(output,'wx',0o600)
  try { await file.writeFile((reset?'https://applypilot-real-free.onrender.com/#resetToken='+token:token)+'\n') } finally { await file.close() }
  await client.query('COMMIT')
  console.log(reset?'Recovery link saved privately. It expires in 30 minutes.':'Invitation saved to the private output file. It expires in 24 hours.')
} catch (error) {
  await client.query('ROLLBACK').catch(()=>{})
  console.error('Invitation was not issued. Check the private output path and database connection.')
  process.exitCode=1
} finally { await client.end() }

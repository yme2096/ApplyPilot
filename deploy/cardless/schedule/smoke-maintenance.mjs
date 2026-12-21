import pg from 'pg'
import {readFile,writeFile} from 'node:fs/promises'
import {randomBytes,createHash} from 'node:crypto'
import {dirname,join} from 'node:path'

const file=process.argv[2]
if(!file) throw new Error('Private database configuration path required.')
const url=new URL((await readFile(file,'utf8')).trim())
if(!['postgres:','postgresql:'].includes(url.protocol)||!url.hostname.endsWith('.neon.tech')||
  url.pathname!=='/applypilot_real'||decodeURIComponent(url.username)!=='pilot_real')
  throw new Error('Database guard failed.')
const db=new pg.Client({host:url.hostname,database:'applypilot_real',user:'pilot_real',
  password:decodeURIComponent(url.password),ssl:{rejectUnauthorized:true},enableChannelBinding:true,connectionTimeoutMillis:15000})
const base='https://applypilot-real-free.onrender.com/api'
const email='maintenance_'+randomBytes(8).toString('hex')+'@example.test'
const password=randomBytes(30).toString('base64url'), invite=randomBytes(32).toString('base64url')
const hash=createHash('sha256').update(invite).digest('hex')
let token,created=false,invited=false
async function call(path,method='GET',body,auth=token,extra={}) {
  return fetch(base+path,{method,headers:{...(auth?{Authorization:'Bearer '+auth}:{}),
    ...(body?{'Content-Type':'application/json'}:{}),...extra},...(body?{body:JSON.stringify(body)}:{}),
    signal:AbortSignal.timeout(170000)})
}
function expect(r,status,label){if(r.status!==status)throw new Error(label+' HTTP '+r.status);console.log(label+' HTTP '+r.status)}
await db.connect()
try {
  const guard=await db.query("SELECT current_database()='applypilot_real' AND current_user='pilot_real' AS ok")
  if(!guard.rows[0].ok) throw new Error('Database guard failed.')
  await db.query("INSERT INTO registration_invites(token_hash,email,expires_at) VALUES($1,$2,now()+interval '1 hour')",[hash,email]);invited=true
  let r=await call('/auth/register','POST',{email,password},null,{'X-ApplyPilot-Invite':invite})
  expect(r,201,'Synthetic registration');created=true;token=(await r.json()).accessToken
  if(!token)throw new Error('Missing session.')
  r=await call('/system','GET',undefined,null);expect(r,401,'Unauthenticated status')
  r=await call('/system');expect(r,200,'Authenticated status')
  const status=await r.json()
  if(status.backend!=='UP'||status.database!=='UP'||!Array.isArray(status.tasks)||status.ai!=='DISABLED')throw new Error('Unexpected status.')
  r=await call('/system/contacts/WINDOWS_BRIDGE','POST');expect(r,200,'Synthetic device contact')
  r=await call('/system');expect(r,200,'Contact status')
  if(!(await r.json()).contacts.some(x=>x.component==='WINDOWS_BRIDGE'))throw new Error('Contact missing.')
  r=await call('/system/contacts/UNKNOWN','POST');expect(r,400,'Unknown device denied')
  r=await call('/system/diagnostics');expect(r,200,'Sanitized diagnostics')
  const report=JSON.stringify(await r.json())
  if(report.includes(email)||report.includes(token)||report.includes(password)||report.includes(invite))throw new Error('Sensitive diagnostic data.')
  r=await call('/system/retry/'+ '00000000-0000-0000-0000-000000000000','POST');expect(r,409,'Unknown task retry denied')
  console.log('Maintenance smoke PASS')
} catch(error){console.error('Maintenance smoke FAIL: '+error.message);process.exitCode=1}
finally {
  try {
    if(created&&token){const r=await call('/account','DELETE',{password,confirmation:'DELETE MY ACCOUNT'});if(r.status!==204)throw new Error('Synthetic cleanup failed');console.log('Synthetic account cleanup HTTP 204')}
    else if(created)throw new Error('Synthetic session unavailable for cleanup')
    if(invited)await db.query('DELETE FROM registration_invites WHERE token_hash=$1 AND email=$2',[hash,email])
  } catch {
    const recovery=join(dirname(file),'maintenance-recovery-'+randomBytes(8).toString('hex')+'.json')
    await writeFile(recovery,JSON.stringify({email,password,inviteHash:hash}),{flag:'wx',mode:0o600})
    console.error('Synthetic cleanup requires private recovery file: '+recovery);process.exitCode=1
  }
  await db.end()
}

// Windows-only live smoke. Creates and removes only a uniquely named synthetic account.
import { readFile, mkdtemp, mkdir, writeFile, unlink, rmdir } from 'node:fs/promises'
import { randomBytes, createHash, randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import pg from 'pg'

if (process.platform !== 'win32') throw new Error('Windows DPAPI is required.')
const url = new URL((await readFile(process.argv[2], 'utf8')).trim())
if (!url.hostname.endsWith('.neon.tech') || url.pathname !== '/applypilot_real' ||
    decodeURIComponent(url.username) !== 'pilot_real') throw new Error('Database guard failed.')
const db = new pg.Client({host:url.hostname,database:'applypilot_real',user:'pilot_real',
  password:decodeURIComponent(url.password),ssl:{rejectUnauthorized:true},connectionTimeoutMillis:15000})
const email = 'bridge_' + randomBytes(10).toString('hex') + '@example.test'
const password = randomBytes(32).toString('base64url')
const invite = randomBytes(32).toString('base64url')
const hash = createHash('sha256').update(invite).digest('hex')
let token, guarded = false, temp
async function request(path, method='GET', body, expected=200, extra={}) {
  const headers = {...extra,...(token ? {Authorization:'Bearer ' + token} : {})}
  if (body !== undefined && !(body instanceof FormData)) {
    headers['Content-Type']='application/json'; body=JSON.stringify(body)
  }
  const res=await fetch('https://applypilot-real-free.onrender.com/api' + path,
    {method,body,headers,signal:AbortSignal.timeout(180000)})
  console.log(method, path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, '<id>'), 'HTTP', res.status)
  if (res.status !== expected) throw new Error('Unexpected HTTP ' + res.status)
  const text=await res.text()
  return text ? JSON.parse(text) : null
}
function pdf() {
  const stream='BT /F1 12 Tf 50 740 Td (Fictional Test Candidate) Tj 0 -20 Td (Java, SQL) Tj ET'
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length ' + Buffer.byteLength(stream) + ' >>\nstream\n' + stream + '\nendstream']
  let out='%PDF-1.4\n'; const offsets=[]
  for (let i=0;i<objects.length;i++) { offsets.push(Buffer.byteLength(out)); out+=(i+1)+' 0 obj\n'+objects[i]+'\nendobj\n' }
  const xref=Buffer.byteLength(out)
  out+='xref\n0 6\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')
  return Buffer.from(out+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n')
}
await db.connect()
try {
  if (!(await db.query("SELECT current_database()='applypilot_real' AND current_user='pilot_real' ok")).rows[0].ok)
    throw new Error('Database guard failed.')
  guarded=true
  await db.query("INSERT INTO registration_invites(token_hash,email,expires_at) VALUES($1,$2,now()+interval '1 hour')",[hash,email])
  const session=await request('/auth/register','POST',{email,password},201,{'X-ApplyPilot-Invite':invite})
  token=session.accessToken
  if (!token || !session.refreshToken) throw new Error('Missing session.')
  const form=new FormData()
  form.append('file',new Blob([pdf()],{type:'application/pdf'}),'fictional.pdf')
  const resume=await request('/resumes','POST',form,201)
  const job=await request('/jobs','POST',{title:'Fictional Backend Internship',company:'Synthetic Fixture',
    location:'Remote',jobUrl:'https://jobs.lever.co/fixture/00000000-0000-0000-0000-000000000001',
    description:'Fictional Java internship',source:'Controlled QA fixture'},201)
  const bundle=await request('/bundles','POST',{jobId:job.id,resumeId:resume.id,resumeVersionNumber:1,
    jobUrl:job.jobUrl,applicationAnswers:[{question:'Why are you interested in this role?',answer:'Synthetic answer.'}]},201)
  const ready=await request('/bundles/'+bundle.id,'PATCH',{status:'READY',resumeVersionApproved:true})
  if (ready.status!=='READY') throw new Error('Bundle not ready.')
  if (!(await request('/agent/bridge-state')).reviewAllowed) throw new Error('Bridge unexpectedly paused.')
  await request('/agent/pause','POST',{})
  if ((await request('/agent/bridge-state')).reviewAllowed) throw new Error('Pause gate failed.')
  await request('/agent/resume','POST',{})
  if (!(await request('/agent/bridge-state')).reviewAllowed) throw new Error('Resume gate failed.')
  temp=await mkdtemp(join(tmpdir(),'applypilot-bridge-smoke-'))
  const home=join(temp,'ApplyPilot','browser-bridge')
  await mkdir(home,{recursive:true})
  const protect='$s=[Console]::In.ReadToEnd()|ConvertTo-SecureString -AsPlainText -Force; [Console]::Write(($s|ConvertFrom-SecureString))'
  const encrypted=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',protect],
    {input:JSON.stringify({refreshToken:session.refreshToken,email}),encoding:'utf8',windowsHide:true})
  if (encrypted.status!==0 || !encrypted.stdout.trim()) throw new Error('DPAPI protection failed.')
  await writeFile(join(home,'session.dpapi'),encrypted.stdout.trim())
  const bridge=spawnSync(process.execPath,[resolve('local-bridge/bridge.mjs'),'verify',bundle.id],
    {env:{...process.env,LOCALAPPDATA:temp},encoding:'utf8',windowsHide:true,timeout:180000})
  if (bridge.status!==0 || !bridge.stdout.includes('PASS')) throw new Error('Authenticated bridge verification failed.')
  console.log('Windows DPAPI, authenticated bridge, profile and exact PDF PASS')
  const confirmation={bundleId:bundle.id,resumeId:resume.id,resumeVersionNumber:1,
    answerSnapshot:ready.applicationAnswers,certificationsSnapshot:ready.certificationsSnapshot,candidateConfirmed:true}
  await request('/applications/confirm-bundle','POST',{...confirmation,candidateConfirmed:false},400)
  await request('/applications/confirm-bundle','POST',{...confirmation,resumeVersionNumber:999},409)
  const app=await request('/applications/confirm-bundle','POST',confirmation)
  if (app.resume_id!==resume.id || app.resume_version_number!==1 || app.status!=='APPLIED')
    throw new Error('Confirmed snapshot mismatch.')
  const saved=await db.query(`SELECT answer_snapshot=$2::jsonb AS answers,
    certifications_snapshot=$3::jsonb AS certifications FROM application_tracking WHERE id=$1`,
    [app.id,JSON.stringify(ready.applicationAnswers),JSON.stringify(ready.certificationsSnapshot)])
  if (!saved.rows[0]?.answers || !saved.rows[0]?.certifications) throw new Error('Snapshot persistence mismatch.')
  console.log('Synthetic confirmed snapshot and invalid confirmation rejection PASS; no employer contacted')
} catch (e) {
  console.error('FAIL:',e.message); process.exitCode=1
} finally {
  if (guarded) {
    try {
      if (token) await request('/account','DELETE',{password,confirmation:'DELETE MY ACCOUNT'},204)
      await db.query('DELETE FROM registration_invites WHERE token_hash=$1 AND email=$2',[hash,email])
      console.log('Synthetic cleanup PASS')
    } catch { console.error('Synthetic cleanup requires attention:',email); process.exitCode=1 }
  }
  await db.end()
  if (temp) {
    const home=join(temp,'ApplyPilot','browser-bridge')
    await unlink(join(home,'session.dpapi')).catch(()=>{})
    await unlink(join(home,'session.dpapi.tmp')).catch(()=>{})
    await unlink(join(home,'bridge.lock')).catch(()=>{})
    await rmdir(home).catch(()=>{}); await rmdir(join(temp,'ApplyPilot')).catch(()=>{}); await rmdir(temp).catch(()=>{})
  }
}

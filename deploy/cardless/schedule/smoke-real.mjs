// Destructive only to accounts created by this run, through the authenticated deletion endpoint.
// Requires the private real database URL file and runtime secret file.
import pg from 'pg'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
const [dbFile, runtimeFile] = process.argv.slice(2)
const boardOnly=process.argv.includes('--board-only')
const authOnly=process.argv.includes('--auth-only')
const evidenceOnly=process.argv.includes('--evidence-only')
if (!dbFile || !runtimeFile) throw new Error('Private configuration paths required.')
const url=new URL((await readFile(dbFile,'utf8')).trim())
const runtime=JSON.parse((await readFile(runtimeFile,'utf8')).replace(/^\uFEFF/,''))
if (!['postgres:','postgresql:'].includes(url.protocol) || !url.hostname.endsWith('.neon.tech') ||
    url.pathname!=='/applypilot_real' || decodeURIComponent(url.username)!=='pilot_real')
  throw new Error('Real workspace database guard failed.')
const db=new pg.Client({host:url.hostname,database:'applypilot_real',user:'pilot_real',
  password:decodeURIComponent(url.password),ssl:{rejectUnauthorized:true},enableChannelBinding:true,
  connectionTimeoutMillis:15000})
const base='https://applypilot-real-free.onrender.com/api'
const hash=x=>createHash('sha256').update(x).digest('hex')
const accounts=[]
const log=(name,status)=>console.log(name+': '+status)
async function request(path,method='GET',body,token,headers={}) {
  const h={...headers,...(token?{Authorization:'Bearer '+token}:{})}
  if (body!==undefined && !(body instanceof FormData)) { h['Content-Type']='application/json';body=JSON.stringify(body) }
  return fetch(base+path,{method,body,headers:h,signal:AbortSignal.timeout(170000)})
}
async function json(path,method,body,token,expected,headers) {
  const r=await request(path,method,body,token,headers)
  if (r.status!==expected) throw new Error(path+' HTTP '+r.status+' expected '+expected)
  const text=await r.text()
  return text ? JSON.parse(text) : null
}
function pdf() {
  const stream='BT /F1 12 Tf 50 740 Td (Fictional Test Candidate - Java Backend Internship) Tj 0 -20 Td (Java Spring Boot SQL. Graduation 2028.) Tj ET'
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream']
  let out='%PDF-1.4\n', offsets=[0]
  for (let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(out));out+=(i+1)+' 0 obj\n'+objects[i]+'\nendobj\n'}
  const xref=Buffer.byteLength(out)
  out+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')
  return Buffer.from(out+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n')
}
await db.connect()
try {
  const guard=await db.query("SELECT current_database()='applypilot_real' AND current_user='pilot_real' AS ok")
  if (!guard.rows[0].ok) throw new Error('Database guard failed')
  for(let i=0;i<(boardOnly||authOnly||evidenceOnly?1:2);i++){
    const email='cloudcheck_'+randomBytes(8).toString('hex')+'@example.test'
    const password=randomBytes(30).toString('base64url'), invite=randomBytes(32).toString('base64url')
    await db.query("INSERT INTO registration_invites(token_hash,email,expires_at) VALUES($1,$2,now()+interval '1 hour')",[hash(invite),email])
    const a={email,password,inviteHash:hash(invite)};accounts.push(a)
    const session=await json('/auth/register','POST',{email,password},null,201,{'X-ApplyPilot-Invite':invite})
    a.token=session.accessToken
    log('Synthetic registration '+(i+1),201)
  }
  const [a,b]=accounts
  if(authOnly) {
    const session=await json('/auth/login','POST',{email:a.email,password:a.password},null,200)
    await json('/profile','GET',undefined,session.accessToken,200)
    const denied=await request('/auth/register','POST',{email:'uninvited_'+randomBytes(8).toString('hex')+'@example.test',
      password:randomBytes(24).toString('base64url')},null,{'X-ApplyPilot-Invite':'invalid'})
    if(denied.status!==403) throw new Error('Uninvited registration HTTP '+denied.status)
    log('Login, authenticated profile and uninvited registration denial','PASS')
    const original=pdf(), form=new FormData()
    form.append('file',new Blob([original],{type:'application/pdf'}),'fictional-test.pdf')
    const resume=await json('/resumes','POST',form,session.accessToken,201)
    const stored=await db.query("SELECT nonce,ciphertext FROM private_documents d JOIN users u ON u.id=d.user_id WHERE u.email=$1",[a.email])
    if(stored.rowCount!==1 || stored.rows[0].nonce.length!==12 ||
       stored.rows[0].ciphertext.includes(original) || stored.rows[0].ciphertext.includes(Buffer.from('%PDF-')))
      throw new Error('Encrypted document storage check failed')
    const dl=await request('/resumes/'+resume.id+'/download','GET',undefined,session.accessToken)
    if(dl.status!==200 || hash(Buffer.from(await dl.arrayBuffer()))!==hash(original))
      throw new Error('Encrypted document round trip failed')
    log('Encrypted database document and exact download','PASS')
  } else if(boardOnly) {
    const response=await fetch('https://boards-api.greenhouse.io/v1/boards/figma/jobs',{signal:AbortSignal.timeout(25000)})
    if(response.status!==200) throw new Error('Public board HTTP '+response.status)
    const board=await response.json()
    const job=board.jobs.find(j=>/^https:\/\/(boards|job-boards)\.greenhouse\.io\/figma\/jobs\/\d+/.test(j.absolute_url))
    if(!job) throw new Error('Public board has no supported posting')
    const first=await json('/jobs/import/url','POST',{urlOrToken:job.absolute_url},a.token,200)
    const second=await json('/jobs/import/url','POST',{urlOrToken:job.absolute_url},a.token,200)
    if(first.importedCount!==1 || second.skippedCount!==1) throw new Error('Import or duplicate guard failed')
    await json('/jobs/'+first.importedJobs[0].id+'/match','GET',undefined,a.token,200)
    log('Live Greenhouse URL import, matching and duplicate prevention','PASS')
  } else {
  await json('/profile','PUT',{fullName:'Fictional Test Candidate',graduationYear:2028,
    preferredRoles:['backend engineer'],preferredLocations:[],jobType:'internship'},a.token,200)
  await json('/profile/records/skills','POST',{name:'Java',verified:true,evidence:'Synthetic test fixture'},a.token,201)
  const original=pdf(), form=new FormData()
  form.append('file',new Blob([original],{type:'application/pdf'}),'fictional-test.pdf')
  const resume=await json('/resumes','POST',form,a.token,201)
  const versions=await json('/resumes/'+resume.id+'/versions','GET',undefined,a.token,200)
  if (!versions[0]?.extractedText?.includes('Java')) throw new Error('Resume extraction missing')
  const dl=await request('/resumes/'+resume.id+'/download','GET',undefined,a.token)
  if(dl.status!==200 || hash(Buffer.from(await dl.arrayBuffer()))!==hash(original)) throw new Error('Original PDF integrity failed')
  log('PDF upload, parse and original hash','PASS')
  if(!evidenceOnly) {
    const denied=await request('/resumes/'+resume.id+'/download','GET',undefined,b.token)
    if(denied.status!==404) throw new Error('Cross-user resume access HTTP '+denied.status)
    log('Cross-user document access',denied.status)
  }
  const evidence=[{sourceType:'resume',sourceId:resume.id,version:1,excerpt:'Java'}]
  await json('/answer-library','POST',{question:'Which language?',answer:'Java',category:'General',evidence},a.token,201)
  await json('/answer-library','POST',{question:'Which unsupported tools?',answer:'Java and Kubernetes',category:'General',evidence},a.token,201)
  const job=await json('/jobs','POST',{title:'Synthetic Java Backend Internship',company:'Synthetic Fixture',
    location:'Remote',jobUrl:'https://boards.greenhouse.io/controlled-fixture/jobs/1',description:'Graduation year 2027 to 2028. Java backend internship. Build REST APIs.',
    source:'Controlled QA fixture'},a.token,201)
  const match=await json('/jobs/'+job.id+'/match','GET',undefined,a.token,200)
  if(match.eligibilityStatus!=='ELIGIBLE') throw new Error('Fixture eligibility not confirmed')
  await json('/agent/master-resume','PUT',{resumeId:resume.id,version:1},a.token,200)
  await json('/agent/settings','PUT',{mode:'AUTOPILOT',enabled:true,discoveryEnabled:true,
    autoSubmissionEnabled:false,dailyApplicationLimit:1,searchQuery:'java internship',
    targetRoles:['Synthetic Java Backend Internship'],targetLocations:[],graduationYear:2028,internshipsOnly:true,discoveryIntervalMinutes:720},a.token,200)
  const tick=await request('/agent/internal/cardless/tick','POST',{},null,{
    'X-ApplyPilot-Tick':runtime.CARDLESS_TICK_SECRET,'X-ApplyPilot-Invocation':randomBytes(32).toString('hex')})
  if(tick.status!==200) throw new Error('Scheduled tick HTTP '+tick.status)
  const bundles=await json('/bundles?jobId='+job.id,'GET',undefined,a.token,200)
  const bundle=bundles[0]
  if(!bundle || bundle.resumeId!==resume.id || bundle.resumeVersionNumber<=1) throw new Error('Tailored bundle missing')
  if(!bundle.applicationAnswers?.some(x=>x.answer==='Java') ||
     bundle.applicationAnswers.some(x=>x.answer==='Java and Kubernetes'))
    throw new Error('Automatic answer evidence guard failed')
  const tailored=await request('/resumes/'+resume.id+'/versions/'+bundle.resumeVersionNumber+'/download','GET',undefined,a.token)
  const bytes=Buffer.from(await tailored.arrayBuffer())
  if(tailored.status!==200 || bytes.subarray(0,5).toString()!=='%PDF-') throw new Error('Tailored PDF invalid')
  log('Scheduled preparation and exact PDF version','PASS')
  log('Supported answer retained and unsupported claim excluded','PASS')
  if(!evidenceOnly) {
  const answer={question:'Which language did you use?',answer:'Java',category:'General',
    evidence:[{resumeId:resume.id,version:1,sha256:hash(original)}]}
  const ready=await json('/bundles/'+bundle.id,'PATCH',{status:'READY',resumeVersionApproved:true,
    applicationAnswers:[answer]},a.token,200)
  const application=await json('/applications','POST',{jobId:job.id,bundleId:bundle.id,status:'SAVED'},a.token,201)
  if(application.resume_id!==resume.id || application.resume_version_number!==bundle.resumeVersionNumber)
    throw new Error('Application did not preserve exact resume')
  const snapshot=typeof application.answer_snapshot==='string' ? JSON.parse(application.answer_snapshot) :
    typeof application.answer_snapshot?.value==='string' ? JSON.parse(application.answer_snapshot.value) : application.answer_snapshot
  if(!Array.isArray(snapshot)||snapshot[0]?.answer!=='Java') throw new Error('Application answer snapshot missing')
  const dashboard=await json('/applications/dashboard','GET',undefined,a.token,200)
  if(dashboard.total!==1 || dashboard.byStatus.SAVED!==1) throw new Error('Dashboard counts incorrect')
  await json('/applications/'+application.id+'/followups','POST',{dueAt:'2030-01-01T10:00:00Z',note:'Synthetic follow-up'},a.token,201)
  await json('/notifications','GET',undefined,a.token,200)
  log('Application snapshot, dashboard and follow-up','PASS')
  const {checkCloudExtension}=await import('../../../frontend/e2e/cloud-extension-check.mjs')
  await checkCloudExtension({email:a.email,password:a.password,bundle:ready, resumeHash:hash(bytes)})
  log('Isolated Chromium cloud extension, fixture fill and attachment','PASS')
  const discovered=await json('/jobs/discover','POST',{query:'java'},a.token,200)
  if(!Array.isArray(discovered.jobs)||!discovered.jobs.length) throw new Error('Public discovery returned no matches')
  log('Public job discovery','PASS')
  const other=await request('/bundles/'+bundle.id,'GET',undefined,b.token)
  if(other.status!==404) throw new Error('Cross-user bundle access HTTP '+other.status)
  log('Cross-user bundle access',other.status)
  }
  }
} catch(error) {
  console.error('FAIL: '+error.message);process.exitCode=1
} finally {
  const recovery=[]
  for(const a of accounts) {
    try {
      if(a.token) {
        const r=await request('/account','DELETE',{password:a.password,confirmation:'DELETE MY ACCOUNT'},a.token)
        if(r.status!==204) throw new Error('Deletion HTTP '+r.status)
      }
      await db.query('DELETE FROM registration_invites WHERE token_hash=$1 AND email=$2',[a.inviteHash,a.email])
    } catch { recovery.push(a) }
  }
  if(recovery.length){
    const file=join(dirname(runtimeFile),'smoke-recovery-'+randomBytes(8).toString('hex')+'.json')
    await writeFile(file,JSON.stringify(recovery),{flag:'wx',mode:0o600})
    console.error('Cleanup requires private recovery file: '+file);process.exitCode=1
  } else log('Test-account cleanup','PASS')
  await db.end()
}

// Targeted live verification. Creates and deletes only its own synthetic account.
import { readFile } from 'node:fs/promises'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import pg from 'pg'

const databaseFile = process.argv[2]
if (!databaseFile) throw new Error('Provide the private real database URL file.')
const url = new URL((await readFile(databaseFile, 'utf8')).trim())
if (!url.hostname.endsWith('.neon.tech') || url.pathname !== '/applypilot_real' ||
    decodeURIComponent(url.username) !== 'pilot_real') throw new Error('Database guard failed.')
const db = new pg.Client({ host: url.hostname, database: 'applypilot_real', user: 'pilot_real',
  password: decodeURIComponent(url.password), ssl: { rejectUnauthorized: true }, connectionTimeoutMillis: 15000 })
const email = 'continuation_' + randomBytes(10).toString('hex') + '@example.test'
const password = randomBytes(32).toString('base64url')
const invite = randomBytes(32).toString('base64url')
const inviteHash = createHash('sha256').update(invite).digest('hex')
let token
async function request(path, method = 'GET', body, expected = 200, headers = {}) {
  const h = { ...headers, ...(token ? { Authorization: 'Bearer ' + token } : {}) }
  if (body !== undefined && !(body instanceof FormData)) {
    h['Content-Type'] = 'application/json'
    body = JSON.stringify(body)
  }
  const response = await fetch('https://applypilot-real-free.onrender.com/api' + path, {
    method, body, headers: h, signal: AbortSignal.timeout(170000)
  })
  if (response.status !== expected) throw new Error(path.split('/').at(-1) + ' HTTP ' + response.status)
  const text = await response.text()
  return text ? JSON.parse(text) : null
}
function pdf() {
  const stream = 'BT /F1 12 Tf 50 740 Td (Fictional Test Candidate) Tj 0 -20 Td (Skills) Tj 0 -20 Td (Java, SQL) Tj 0 -20 Td (Education: Graduation 2028) Tj ET'
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', '<< /Length ' + Buffer.byteLength(stream) + ' >>\nstream\n' + stream + '\nendstream']
  let out = '%PDF-1.4\n'
  const offsets = [0]
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(out))
    out += (i + 1) + ' 0 obj\n' + objects[i] + '\nendobj\n'
  }
  const xref = Buffer.byteLength(out)
  out += 'xref\n0 6\n0000000000 65535 f \n' + offsets.slice(1).map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')
  return Buffer.from(out + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n')
}
await db.connect()
let guarded = false
try {
  const guard = await db.query("SELECT current_database()='applypilot_real' AND current_user='pilot_real' ok")
  if (!guard.rows[0].ok) throw new Error('Database guard failed')
  guarded = true
  await db.query("INSERT INTO registration_invites(token_hash,email,expires_at) VALUES($1,$2,now()+interval '1 hour')", [inviteHash,email])
  token = (await request('/auth/register','POST',{email,password},201,{'X-ApplyPilot-Invite':invite})).accessToken
  if (!token) throw new Error('No session')
  console.log('Synthetic registration PASS')
  for (const [boardUrl,query] of [['https://boards.greenhouse.io/figma','intern'],
      ['https://careers.smartrecruiters.com/SmartRecruiters','engineering']]) {
    const result = await request('/jobs/discover','POST',{boardUrl,query})
    if (!Array.isArray(result.jobs)) throw new Error('Invalid discovery response')
    console.log('Public discovery PASS; results:',result.jobs.length)
  }
  const curated = await request('/jobs/discover/curated','POST',{role:'software',location:''})
  if (!Array.isArray(curated.search?.jobs) || !curated.matches ||
      curated.search.jobs.some(job => !curated.matches[job.applicationUrl]?.eligibilityStatus))
    throw new Error('Curated eligibility response incomplete')
  console.log('Curated search and eligibility PASS; results:',curated.search.jobs.length)
  const conversation = await request('/conversations','POST',{},201)
  const action = (type) => request('/conversations/' + conversation.id + '/actions','POST',{type,actionKey:randomUUID()})
  if ((await action('AGENT_STOP')).result.state !== 'STOPPED') throw new Error('Stop state')
  console.log('Chat stop PASS')
  const form = new FormData()
  form.append('file',new Blob([pdf()],{type:'application/pdf'}),'fictional.pdf')
  const resume = await request('/resumes','POST',form,201)
  await request('/profile','PUT',{fullName:'Fictional Test Candidate',graduationYear:2028,preferredRoles:['backend engineer'],preferredLocations:[],jobType:'internship'})
  await request('/profile/records/skills','POST',{name:'Java',verified:true,evidence:'Synthetic test fixture'},201)
  await request('/profile/records/skills','POST',{name:'Kubernetes',verified:false,evidence:'Unconfirmed synthetic fixture'},201)
  const job = await request('/jobs','POST',{title:'Synthetic Java Backend Internship',company:'Synthetic Fixture',
    location:'Remote',jobUrl:'https://example.test/jobs/continuation',description:'Graduation year 2027 to 2028. Java backend internship. Kubernetes and SQL.',source:'Controlled QA fixture',deadlineAt:'2028-06-30T23:59:59Z'},201)
  if (new Date(job.deadlineAt).toISOString() !== '2028-06-30T23:59:59.000Z') throw new Error('Deadline not retained')
  console.log('Explicit job deadline persistence PASS')
  const match = await request('/jobs/' + job.id + '/match')
  if (!match.matchingRequirements.includes('Java') || !match.missingRequirements.includes('Kubernetes'))
    throw new Error('Unverified skill was treated as a match')
  console.log('Verified skill matching PASS')
  await request('/agent/master-resume','PUT',{resumeId:resume.id,version:1})
  await request('/agent/settings','PUT',{mode:'AUTOPILOT',enabled:true,discoveryEnabled:false,autoSubmissionEnabled:false,
    dailyApplicationLimit:1,searchQuery:'java internship',targetRoles:['Java backend'],targetLocations:[],graduationYear:2028,internshipsOnly:true,discoveryIntervalMinutes:720})
  await request('/agent/resume','POST',{})
  const prepared = await action('AGENT_PREPARE_ELIGIBLE')
  if (prepared.result.queued !== 1) throw new Error('Expected one queued draft')
  console.log('Chat confirmed bulk preparation PASS')
  const processed = await request('/agent/tasks/process-own-preparation','POST',{})
  console.log('Owner-scoped preparation processed:',processed.processed)
  let bundle
  for (let i=0;i<18;i++) {
    const rows = await request('/bundles?jobId=' + job.id)
    if (rows.length) { bundle = rows[0]; break }
    await new Promise(resolve => setTimeout(resolve,5000))
  }
  if (!bundle) throw new Error('Background draft did not complete within 90 seconds')
  const download = await fetch('https://applypilot-real-free.onrender.com' + bundle.resumeDownloadUrl,
    {headers:{Authorization:'Bearer ' + token},signal:AbortSignal.timeout(30000)})
  const bytes = Buffer.from(await download.arrayBuffer())
  if (download.status !== 200 || bytes.subarray(0,5).toString() !== '%PDF-') throw new Error('PDF validation failed')
  console.log('Background exact-version PDF PASS')
} catch (error) {
  console.error('FAIL:', error.message)
  process.exitCode = 1
} finally {
  if (guarded) {
    try {
      if (token) { await request('/account','DELETE',{password,confirmation:'DELETE MY ACCOUNT'},204); console.log('Synthetic account cleanup PASS') }
      await db.query('DELETE FROM registration_invites WHERE token_hash=$1 AND email=$2',[inviteHash,email])
    } catch {
      console.error('Synthetic cleanup requires operator attention for', email)
      process.exitCode = 1
    }
  }
  await db.end()
}

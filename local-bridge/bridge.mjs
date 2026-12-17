import { chromium } from 'playwright'
import { mkdir, readFile, writeFile, rename, open, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { supportedUrl, exactResumePath, pdfHash, reviewable, samePostingScope, reviewFingerprint } from './safety.mjs'
import { fillAndAttach, hasConfirmation } from './fill.mjs'
import { createPortalPolicy, needsIntervention } from './policy.mjs'

const origin = 'https://applypilot-real-free.onrender.com'
const home = join(process.env.LOCALAPPDATA || homedir(), 'ApplyPilot', 'browser-bridge')
await mkdir(home, { recursive:true })
const sessionFile = join(home, 'session.dpapi')
const queueFile = join(home, 'queue.json')
const mapper = await readFile(new URL('./form-mapper.js', import.meta.url), 'utf8')
let access
let accountEmail
let activeContext
const permitted = createPortalPolicy()

function dpapi(value, decrypt = false) {
  if (process.platform !== 'win32') throw new Error('Secure session storage requires Windows.')
  const command = decrypt
    ? '$s=[Console]::In.ReadToEnd()|ConvertTo-SecureString; $p=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); try {[Console]::Write([Runtime.InteropServices.Marshal]::PtrToStringBSTR($p))} finally {[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p)}'
    : '$s=[Console]::In.ReadToEnd()|ConvertTo-SecureString -AsPlainText -Force; [Console]::Write(($s|ConvertFrom-SecureString))'
  const result = spawnSync('powershell.exe', ['-NoProfile','-NonInteractive','-Command',command],
    { input:value, encoding:'utf8', windowsHide:true, timeout:15000 })
  if (result.status !== 0 || !result.stdout) throw new Error('Windows secure storage failed.')
  return result.stdout.trim()
}
async function saveSession(token, email) {
  await writeFile(sessionFile + '.tmp', dpapi(JSON.stringify({refreshToken:token,email})), { mode:0o600 })
  await rename(sessionFile + '.tmp', sessionFile)
}
async function api(path, method = 'GET', data, authenticated = true) {
  const send = () => fetch(origin + '/api' + path, { method, redirect:'error',
      headers:{ ...(data ? {'Content-Type':'application/json'} : {}), ...(authenticated && access ? {Authorization:'Bearer ' + access} : {}) },
      ...(data ? {body:JSON.stringify(data)} : {}), signal:AbortSignal.timeout(180000) })
  let response = await send()
  if (response.status === 401 && authenticated && access) { await restore(); response = await send() }
  if (!response.ok) throw new Error('ApplyPilot request failed (HTTP ' + response.status + ').')
  return response
}
let refreshing
async function restore() {
  if (!refreshing) refreshing = restoreSession().finally(()=>{ refreshing = undefined })
  return refreshing
}
async function restoreSession() {
  let encrypted
  try { encrypted = await readFile(sessionFile,'utf8') } catch { throw new Error('Run login first.') }
  const stored = JSON.parse(dpapi(encrypted,true))
  const refreshToken = stored.refreshToken
  const session = await (await api('/auth/refresh','POST',{refreshToken},false)).json()
  if (!session.accessToken || !session.refreshToken) throw new Error('Invalid session response. Run login again.')
  access = session.accessToken
  accountEmail = session.email || stored.email
  await saveSession(session.refreshToken, accountEmail)
}
async function queue() {
  try { return JSON.parse(await readFile(queueFile,'utf8')) } catch (e) {
    if (e.code === 'ENOENT') return []
    throw new Error('Queue could not be read. Preserve it for inspection.')
  }
}
async function saveQueue(items) {
  await writeFile(queueFile + '.tmp', JSON.stringify(items,null,2), {mode:0o600})
  await rename(queueFile + '.tmp', queueFile)
}
async function acquireLock() {
  const path = join(home,'bridge.lock')
  try {
    const lock = await open(path,'wx',0o600)
    await lock.writeFile(String(process.pid)); await lock.close()
    return async () => { await unlink(path).catch(()=>{}) }
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('Bridge already running or interrupted. Close it first; see the recovery instructions.')
    throw error
  }
}
async function ask(question, secret = false) {
  if (!process.stdin.isTTY) throw new Error('An interactive terminal is required.')
  const sink = new Writable({ write(_chunk, _encoding, done) { done() } })
  const rl = createInterface({ input:process.stdin, output:secret ? sink : process.stdout, terminal:true })
  if (secret) process.stdout.write(question)
  try { return await rl.question(secret ? '' : question) }
  finally { rl.close(); if (secret) process.stdout.write('\n') }
}
async function bundleById(id) {
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id ?? '')) throw new Error('Provide a bundle UUID.')
  const bundle = await (await api('/bundles/' + id)).json()
  if (!reviewable(bundle)) throw new Error('Bundle must be READY with a supported URL and exact PDF version.')
  return bundle
}
async function profile() {
  const [base,skills,education,experience] = await Promise.all(
    ['/profile','/profile/records/skills','/profile/records/education','/profile/records/experience']
      .map(async p => (await api(p)).json()))
  return { fullName:base.fullName, email:accountEmail, phone:base.phone, location:base.location,
    linkedinUrl:base.linkedinUrl, githubUrl:base.githubUrl, portfolioUrl:base.portfolioUrl,
    graduationYear:base.graduationYear, salaryPreference:base.salaryPreference,
    skills:skills.filter(s=>s.verified === true).map(s=>s.name),
    education:education.slice(0,1).map(e=>({institution:e.institution,degree:e.degree,fieldOfStudy:e.field_of_study,graduationYear:e.graduation_year})),
    experience:experience.slice(0,1).map(e=>({company:e.company,title:e.title})) }
}
async function review(id, authorization) {
  if (!(await (await api('/agent/bridge-state')).json()).reviewAllowed)
    throw new Error('ApplyPilot is paused or stopped. Resume it before reviewing.')
  const bundle = await bundleById(id)
  if (supportedUrl(bundle.jobUrl) !== authorization?.url || bundle.resumeId !== authorization.resumeId ||
      bundle.resumeVersionNumber !== authorization.version || reviewFingerprint(bundle) !== authorization.fingerprint)
    throw new Error('The authorized posting or resume changed. Reauthorize this bundle.')
  const response = await api(exactResumePath(bundle).slice(4))
  if (!response.headers.get('content-type')?.toLowerCase().startsWith('application/pdf'))
    throw new Error('The selected version is not a PDF.')
  const bytes = Buffer.from(await response.arrayBuffer())
  pdfHash(bytes)
  const candidate = await profile()
  const target = new URL(supportedUrl(bundle.jobUrl))
  await permitted(target.href)
  // Use the posting's own page. The candidate can navigate to the application form.
  const context = await chromium.launchPersistentContext(join(home,'chrome-profile'),
    { channel:'chrome', headless:false, acceptDownloads:false })
  activeContext = context
  try {
    const page = context.pages()[0] ?? await context.newPage()
    await page.goto(target.href,{waitUntil:'domcontentloaded',timeout:60000})
    console.log('Review window opened. Navigate to the application form yourself.')
    console.log('Commands: fill, inspect, confirm, close. No submission is performed by this bridge.')
    let lastFilled
    const fillCurrentPage = async () => {
      if (!samePostingScope(target.href,page.url())) {
        console.log('Different or unsupported posting. Nothing was filled.'); return
      }
      await permitted(page.url())
      if (await needsIntervention(page)) {
        console.log('Portal requires candidate intervention. Nothing was filled.'); return
      }
      // Recheck authorization and exact version immediately before disclosing data.
      if (!(await (await api('/agent/bridge-state')).json()).reviewAllowed) {
        console.log('ApplyPilot is paused or stopped. Nothing was filled.'); return
      }
      const fresh = await bundleById(id)
      if (exactResumePath(fresh) !== exactResumePath(bundle) || supportedUrl(fresh.jobUrl) !== target.href ||
          reviewFingerprint(fresh) !== authorization.fingerprint)
        throw new Error('The approved bundle changed. Close and queue it again.')
      const result = await fillAndAttach(page,mapper,candidate,fresh,bytes,bundle.resumeVersionNumber)
      if (!result.detected) { console.log('Application form not detected. Navigate manually and retry.'); return }
      console.log('Fields filled:',result.filled,'; uncertain:',result.uncertain,'; unsupported:',result.unsupported)
      console.log(result.attached ? 'Exact approved PDF attached; SHA-256 verified.' :
        'No unique empty resume upload. Attach manually if needed.')
      if (result.attached) lastFilled = fresh
      console.log('Invalid required controls:',result.missing,'; review all answers before continuing.')
    }
    await fillCurrentPage()
    for (;;) {
      const command = (await ask('review> ')).trim().toLowerCase()
      if (command === 'close') break
      if (!['fill','inspect','confirm'].includes(command)) continue
      const current = new URL(page.url())
      if (!samePostingScope(target.href,current.href)) {
        console.log('Different or unsupported origin. Nothing was filled.'); continue
      }
      if (command === 'inspect') {
        console.log('Visible form controls:', await page.locator('input:visible,select:visible,textarea:visible').count(),
          '; confirmation detected:', await hasConfirmation(page))
        continue
      }
      if (command === 'confirm') {
        if (!lastFilled || !await hasConfirmation(page)) {
          console.log('No reliable confirmation and exact attached version. Nothing recorded.'); continue
        }
        if (await ask('Type I SUBMITTED to confirm the saved answers and attached PDF match your submission: ') !== 'I SUBMITTED') continue
        const fresh = await bundleById(id)
        if (reviewFingerprint(fresh) !== authorization.fingerprint || exactResumePath(fresh) !== exactResumePath(lastFilled))
          throw new Error('The bundle changed. Verify the submitted record manually in ApplyPilot.')
        await api('/applications/confirm-bundle','POST',{bundleId:id,resumeId:lastFilled.resumeId,
          resumeVersionNumber:lastFilled.resumeVersionNumber,answerSnapshot:lastFilled.applicationAnswers,
          certificationsSnapshot:lastFilled.certificationsSnapshot,candidateConfirmed:true})
        console.log('Candidate-confirmed application and exact snapshot recorded.'); return true
      }
      await fillCurrentPage()
    }
    return false
  } finally { await context.close(); activeContext = undefined }
}

async function runQueue() {
  const items = await queue()
  // An interrupted window may already have been used. Never reopen it automatically.
  for (const item of items) if (item.state === 'OPEN') item.state = 'ATTENTION'
  await saveQueue(items)
  for (const item of items.filter(x=>x.state === 'QUEUED')) {
    if (!(await (await api('/agent/bridge-state')).json()).reviewAllowed) {
      console.log('ApplyPilot is paused or stopped. Queue remains pending.'); return
    }
    if (item.authorized !== true) { item.state = 'ATTENTION'; await saveQueue(items); continue }
    item.state = 'OPEN'; await saveQueue(items)
    try { item.state = await review(item.id,item.scope) ? 'CONFIRMED' : 'ATTENTION' }
    catch (error) { item.state = 'ATTENTION'; console.log(error.message) }
    await saveQueue(items)
  }
}
async function watchQueue() {
  for (;;) {
    try {
      const allowed = (await (await api('/agent/bridge-state')).json()).reviewAllowed
      if (allowed) {
        const ready = await (await api('/bundles?status=READY')).json()
        const items = await queue()
        const unreviewed = ready.filter(reviewable).filter(b=>!items.some(x=>x.id === b.id))
        if (unreviewed.length) console.log(unreviewed.length,'new READY bundles await per-posting authorization; use enqueue.')
        await runQueue()
      } else console.log('ApplyPilot is paused or stopped.')
    } catch (error) { console.log('Bridge check deferred:',error.message) }
    console.log('Waiting 30 minutes before checking for approved bundles.')
    await new Promise(resolve=>setTimeout(resolve,30*60*1000))
  }
}

async function main() {
  const [command,id] = process.argv.slice(2)
  if (command === 'login') {
    const email = await ask('Email: ')
    const password = await ask('Password: ',true)
    const session = await (await api('/auth/login','POST',{email,password},false)).json()
    if (!session.accessToken || !session.refreshToken) throw new Error('Invalid login response.')
    await saveSession(session.refreshToken, session.email)
    console.log('Session saved with Windows user protection.'); return
  }
  if (command === 'forget') {
    const stored = JSON.parse(dpapi(await readFile(sessionFile,'utf8'),true))
    await api('/auth/logout','POST',{refreshToken:stored.refreshToken},false)
    await unlink(sessionFile)
    await writeFile(join(home,'review-enabled'),'false',{mode:0o600})
    console.log('Bridge session revoked and removed.'); return
  }
  if (command === 'disable') {
    await writeFile(join(home,'review-enabled'),'false',{mode:0o600})
    console.log('Automatic review checks disabled.'); return
  }
  await restore()
  if (command === 'list') {
    const bundles = await (await api('/bundles?status=READY')).json()
    for (const b of bundles.filter(reviewable)) console.log(b.id, b.company, b.jobTitle)
    return
  }
  if (command === 'verify') {
    const bundle = await bundleById(id)
    const response = await api(exactResumePath(bundle).slice(4))
    if (!response.headers.get('content-type')?.toLowerCase().startsWith('application/pdf'))
      throw new Error('Selected version is not a PDF.')
    pdfHash(Buffer.from(await response.arrayBuffer()))
    await profile()
    const state = await (await api('/agent/bridge-state')).json()
    if (typeof state.reviewAllowed !== 'boolean') throw new Error('Invalid bridge state.')
    console.log('Authenticated profile, bundle, exact PDF and bridge state PASS. No portal opened.'); return
  }
  if (command === 'enqueue') {
    const bundle = await bundleById(id)
    await permitted(bundle.jobUrl)
    const host = new URL(supportedUrl(bundle.jobUrl)).hostname
    if (await ask('Confirm this employer permits review-only automation. Type ALLOW ' + id + ' for ' + host + ': ') !== 'ALLOW ' + id) return
    const items = await queue()
    if (items.some(x=>x.id === id && x.state !== 'ATTENTION')) throw new Error('Bundle already queued or reviewed.')
    const previous = items.find(x=>x.id === id)
    const scope = {url:supportedUrl(bundle.jobUrl),resumeId:bundle.resumeId,version:bundle.resumeVersionNumber,
      fingerprint:reviewFingerprint(bundle)}
    if (previous) { previous.state = 'QUEUED'; previous.authorized = true; previous.scope = scope }
    else items.push({id,state:'QUEUED',authorized:true,scope})
    await saveQueue(items); console.log('Queued for candidate review.'); return
  }
  if (command === 'run') {
    await runQueue()
    console.log('Review queue finished. Unconfirmed entries require explicit re-enqueue.'); return
  }
  if (command === 'watch') {
    if (await ask('Type ENABLE REVIEW ONLY to open approved bundles for manual submission: ') !== 'ENABLE REVIEW ONLY') return
    await writeFile(join(home,'review-enabled'),'true',{mode:0o600})
    await watchQueue()
  }
  if (command === 'resume') {
    const enabled = await readFile(join(home,'review-enabled'),'utf8').catch(()=> 'false')
    if (enabled.trim() === 'true') await watchQueue()
    else await runQueue()
    return
  }
  throw new Error('Commands: login, list, verify <bundle-id>, enqueue <bundle-id>, run, watch, resume, disable, forget.')
}
let release
try {
  release = await acquireLock()
  const stop = async () => {
    if (activeContext) await activeContext.close().catch(()=>{})
    if (release) await release()
    process.exit(130)
  }
  process.once('SIGINT',stop); process.once('SIGTERM',stop)
  await main()
}
catch (error) { console.error(error.message); process.exitCode=1 }
finally { if (release) await release() }

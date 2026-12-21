import { chromium } from 'playwright'
import { mkdir, readFile, writeFile, rename, unlink } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { acquireLock, lockState, recoverQueue, pendingBundles } from './control.mjs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { dpapi } from './dpapi.mjs'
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
let owner
let activeContext
const permitted = createPortalPolicy()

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
  if (!response.ok) {
    if (response.status===401 || response.status===403) throw new Error('Sign in again using the login command (HTTP '+response.status+').')
    if (response.status===429) throw new Error('Rate limit reached. Wait before retrying.')
    throw new Error('ApplyPilot request failed (HTTP ' + response.status + '). Check your connection and the status command.')
  }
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
  if (!accountEmail) throw new Error('This session has no account identity. Sign in again.')
  owner = createHash('sha256').update(accountEmail.trim().toLowerCase()).digest('hex')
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
async function pending() {
  const [bundles,history]=await Promise.all(['/bundles','/applications'].map(async path=>(await api(path)).json()))
  return pendingBundles(bundles,history).filter(reviewable)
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
  if (!reviewable(bundle)) throw new Error('Bundle must be READY or IN_REVIEW with a supported URL and exact PDF version.')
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
  if (authorization?.id !== id || authorization.owner !== owner || !(await pending()).some(b=>b.id===id))
    throw new Error('This review is no longer authorized. Check the pending bundle and history.')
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
  const context = await chromium.launchPersistentContext(join(home,'chrome-profile-'+owner),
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
      if (!(await pending()).some(b=>b.id===id) || exactResumePath(fresh) !== exactResumePath(bundle) || supportedUrl(fresh.jobUrl) !== target.href ||
          reviewFingerprint(fresh) !== authorization.fingerprint)
        throw new Error('The approved bundle changed. Close and queue it again.')
      if (!samePostingScope(target.href,page.url()) || await needsIntervention(page))
        throw new Error('The portal changed during review. Recheck the posting and any verification prompts.')
      const result = await fillAndAttach(page,mapper,candidate,fresh,bytes,bundle.resumeVersionNumber,target.href)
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
        if (!samePostingScope(target.href,page.url()) || !await hasConfirmation(page) || await needsIntervention(page) ||
            supportedUrl(fresh.jobUrl)!==target.href || reviewFingerprint(fresh) !== authorization.fingerprint || exactResumePath(fresh) !== exactResumePath(lastFilled))
          throw new Error('The bundle changed. Verify the submitted record manually in ApplyPilot.')
        const saved = await (await api('/applications/confirm-bundle','POST',{bundleId:id,resumeId:lastFilled.resumeId,
          resumeVersionNumber:lastFilled.resumeVersionNumber,answerSnapshot:lastFilled.applicationAnswers,
          certificationsSnapshot:lastFilled.certificationsSnapshot,candidateConfirmed:true})).json()
        if (saved.status!=='APPLIED' || saved.resume_id!==lastFilled.resumeId || saved.resume_version_number!==lastFilled.resumeVersionNumber)
          throw new Error('Check application history manually. Do not resubmit.')
        console.log('Candidate-confirmed application and exact snapshot recorded.'); return true
      }
      await fillCurrentPage()
    }
    return false
  } finally { await context.close(); activeContext = undefined }
}

async function runQueue() {
  const items = recoverQueue(await queue())
  await saveQueue(items)
  for (const item of items.filter(x=>x.state === 'QUEUED' && (!x.owner || x.owner===owner))) {
    if (!(await (await api('/agent/bridge-state')).json()).reviewAllowed) {
      console.log('ApplyPilot is paused or stopped. Queue remains pending.'); return
    }
    if (item.authorized !== true || !item.approval) { item.state = 'ATTENTION'; await saveQueue(items); continue }
    item.state = 'OPEN'; await saveQueue(items)
    try { item.state = await review(item.id,JSON.parse(dpapi(item.approval,true))) ? 'CONFIRMED' : 'ATTENTION' }
    catch (error) { item.state = 'ATTENTION'; console.log(error.message.split('\n')[0]) }
    item.authorized=false
    delete item.approval
    await saveQueue(items)
  }
}
async function watchQueue() {
  for (;;) {
    try {
      const allowed = (await (await api('/agent/bridge-state')).json()).reviewAllowed
      if (allowed) {
        const ready = await pending()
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
  if (command==='status') {
    console.log('Bridge:',await lockState(home))
    const items=recoverQueue(await queue())
    console.log('Local queue:',items.filter(i=>i.state==='QUEUED').length,'pending,',items.filter(i=>i.state==='ATTENTION').length,'need review.')
    const session = await readFile(sessionFile,'utf8').catch(()=>null)
    if (session) {
      const data=JSON.parse(dpapi(session,true))
      if (!data.refreshToken) throw new Error('Session unreadable. Sign in again.')
      console.log('Windows session readable. Use list to verify cloud sign-in and pending jobs.')
    } else console.log('No saved session. Use login to connect.')
    const response=await api('/health','GET',undefined,false)
    if ((await response.json()).status!=='UP') throw new Error('Cloud is not ready. Retry in a minute.')
    console.log('Cloud health UP (HTTP '+response.status+').')
    return
  }
  if (command === 'login') {
    const email = await ask('Email: ')
    const password = await ask('Password: ',true)
    const session = await (await api('/auth/login','POST',{email,password},false)).json()
    if (!session.accessToken || !session.refreshToken) throw new Error('Invalid login response.')
    await saveSession(session.refreshToken, session.email || email)
    await writeFile(join(home,'review-enabled'),'false',{mode:0o600})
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
  // Best effort contact recording must never prevent review or recovery.
  try { await api('/system/contacts/WINDOWS_BRIDGE','POST') } catch {}
  if (command === 'list') {
    const bundles = await pending()
    const items = recoverQueue(await queue())
    console.log(bundles.length,'supported pending bundles. Review each exact posting before using enqueue.')
    for (const b of bundles) {
      const state=items.find(item=>item.id===b.id)?.state || 'AVAILABLE'
      console.log(b.id,state,String(b.company+' '+b.jobTitle).replace(/[\x00-\x1f\x7f-\x9f]/g,' '),supportedUrl(b.jobUrl))
    }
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
    if (!(await pending()).some(b=>b.id===id)) throw new Error('Check the submitted history. This bundle is unavailable.')
    const items = recoverQueue(await queue())
    if (items.some(x=>x.id === id && x.state !== 'ATTENTION')) throw new Error('Bundle already queued or reviewed.')
    const previous = items.find(x=>x.id === id)
    const scope = {id,owner,url:supportedUrl(bundle.jobUrl),resumeId:bundle.resumeId,version:bundle.resumeVersionNumber,
      fingerprint:reviewFingerprint(bundle)}
    if (previous) console.log('Check the employer portal and history first. A prior review may already have been submitted.')
    console.log('Review-only assistance for',scope.url,'with resume v'+scope.version)
    if (await ask('Confirm permission and no previous submission. Type ALLOW ' + id + ': ') !== 'ALLOW ' + id) return
    const item={id,owner,state:'QUEUED',authorized:true,approval:dpapi(JSON.stringify(scope))}
    if (previous) items[items.indexOf(previous)]=item
    else items.push(item)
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
  if (command === 'resume' || command === 'restart') {
    const enabled = await readFile(join(home,'review-enabled'),'utf8').catch(()=> 'false')
    if (enabled.trim() === 'true') await watchQueue()
    else await runQueue()
    return
  }
  throw new Error('Commands: login, list, verify <bundle-id>, enqueue <bundle-id>, run, watch, resume, disable, forget.')
}
let release
try {
  if (process.argv[2]!=='status') release = await acquireLock(home)
  const stop = async () => {
    if (activeContext) await activeContext.close().catch(()=>{})
    if (release) await release()
    process.exit(130)
  }
  process.once('SIGINT',stop); process.once('SIGTERM',stop)
  await main()
}
catch (error) {
  console.error(error.name==='TimeoutError' || error.message==='fetch failed'
    ? 'ApplyPilot could not connect. Check your internet connection, run status, then retry.'
    : error.message.split('\n')[0])
  process.exitCode=1
}
finally { if (release) await release() }

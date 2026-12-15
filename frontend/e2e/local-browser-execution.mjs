// Fixture-only Playwright execution harness. It binds only to loopback and uses a
// temporary JSON queue; it cannot navigate to or submit to real employer sites.
import { createServer } from 'node:http';
import { mkdtemp, readFile, writeFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';

const root = await mkdtemp(join(tmpdir(), 'applypilot-fixture-agent-'));
const stateFile = join(root, 'execution-queue.json');
const expectedPdf = Buffer.from('%PDF-1.4\n% synthetic local fixture resume\n%%EOF\n');
const resumeSha256 = createHash('sha256').update(expectedPdf).digest('hex');
const fixtureRecords = new Map();
let submitRequests = 0;
let peakRssBytes = process.memoryUsage().rss;
let server;

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}
function html(kind) {
  const inputs = kind === 'greenhouse'
    ? '<label>First name <input id="first_name"></label><label>Email <input id="email"></label><label>Phone <input id="phone"></label>'
    : '<label>Name <input name="name"></label><label>Email <input name="email"></label><label>Phone <input name="phone"></label>';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${kind} controlled fixture</title></head><body>
    <h1>${kind} local application fixture</h1><form id="application">${inputs}<label>Resume <input id="resume" type="file" accept="application/pdf"></label><button>Submit to local test fixture</button></form>
    <output id="result"></output><script>
      document.querySelector('#application').addEventListener('submit', async e => {
        e.preventDefault(); const file=document.querySelector('#resume').files[0];
        const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
        const resumeSha256=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
        const key=new URLSearchParams(location.search).get('key');
        const data={key,resumeSha256,resumeName:file.name,name:${kind === 'greenhouse' ? 'document.querySelector("#first_name").value' : 'document.querySelector("[name=name]").value'},email:${kind === 'greenhouse' ? 'document.querySelector("#email").value' : 'document.querySelector("[name=email]").value'},phone:${kind === 'greenhouse' ? 'document.querySelector("#phone").value' : 'document.querySelector("[name=phone]").value'}};
        const r=await fetch('/fixture-submit',{method:'POST',headers:{'content-type':'application/json','idempotency-key':key},body:JSON.stringify(data)}); const j=await r.json();
        document.querySelector('#result').textContent=j.confirmationId ? 'Application received: '+j.confirmationId : 'Application not confirmed';
      });
    </script></body></html>`;
}

server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (req.method === 'GET' && ['/greenhouse', '/lever'].includes(url.pathname)) {
    send(res, 200, html(url.pathname.slice(1)), 'text/html'); return;
  }
  if (req.method === 'GET' && url.pathname === '/lookup') {
    send(res, 200, fixtureRecords.get(url.searchParams.get('key')) ?? null); return;
  }
  if (req.method === 'POST' && url.pathname === '/fixture-submit') {
    let body = ''; for await (const chunk of req) body += chunk;
    if (body.length > 32_000) { send(res, 413, { error: 'fixture payload too large' }); return; }
    const value = JSON.parse(body); const key = req.headers['idempotency-key'];
    if (typeof key !== 'string' || value.key !== key || value.resumeSha256 !== resumeSha256 || !value.name || !value.email) {
      send(res, 422, { error: 'fixture validation failed' }); return;
    }
    if (!fixtureRecords.has(key)) {
      submitRequests += 1;
      fixtureRecords.set(key, { confirmationId: `fixture-${randomUUID()}`, submittedAt: new Date().toISOString(), ...value });
    }
    send(res, 201, fixtureRecords.get(key)); return;
  }
  send(res, 404, { error: 'not found' });
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

async function loadState() {
  try { return JSON.parse(await readFile(stateFile, 'utf8')); }
  catch { return { paused: false, stopped: false, tasks: [] }; }
}
async function saveState(state) {
  const temp = `${stateFile}.${randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(state));
  await rm(stateFile, { force: true });
  const { rename } = await import('node:fs/promises'); await rename(temp, stateFile);
}

class FixtureExecutionWorker {
  constructor() { this.inferenceLatencyMs = null; }
  async enqueue(idempotencyKey, kind, candidate) {
    const state = await loadState();
    let task = state.tasks.find(t => t.idempotencyKey === idempotencyKey);
    if (!task) {
      task = { id: randomUUID(), idempotencyKey, kind, candidate, status: 'QUEUED', attempts: 0, createdAt: new Date().toISOString() };
      state.tasks.push(task); await saveState(state);
    }
    return task;
  }
  async pause() { const s = await loadState(); s.paused = true; await saveState(s); }
  async resume() { const s = await loadState(); s.paused = false; s.stopped = false; await saveState(s); }
  async emergencyStop() {
    const s = await loadState(); s.stopped = true;
    for (const t of s.tasks) if (t.status === 'QUEUED') t.status = 'CANCELLED';
    await saveState(s);
  }
  async expireRunningLeases() {
    const s = await loadState(); for (const t of s.tasks) if (t.status === 'RUNNING') t.leaseUntil = 0;
    await saveState(s);
  }
  async processOne({ crashAfterFixtureSubmit = false, crashBeforeFixtureSubmit = false } = {}) {
    let state = await loadState(); if (state.paused || state.stopped) return null;
    const task = state.tasks.find(t => t.status === 'QUEUED' || (t.status === 'RUNNING' && t.leaseUntil < Date.now()));
    if (!task) return null;
    task.status = 'RUNNING'; task.attempts += 1; task.leaseUntil = Date.now() + 1500; await saveState(state);
    // Idempotency recovery checks the fixture's durable receipt before opening a
    // browser or issuing another submission request.
    const existing = await (await fetch(`${base}/lookup?key=${encodeURIComponent(task.idempotencyKey)}`)).json();
    if (existing?.confirmationId) {
      task.status = 'CONFIRMED'; task.evidence = existing; task.recoveredExistingReceipt = true;
      task.resumeSha256 = existing.resumeSha256;
      task.answers = { name: existing.name, email: existing.email, phone: existing.phone };
      task.completedAt = new Date().toISOString(); await saveState(state); return task;
    }
    if (task.kind === 'legal-review') {
      task.status = 'NEEDS_ATTENTION'; task.reason = 'LEGAL_DECLARATION_REQUIRES_CANDIDATE'; await saveState(state); return task;
    }
    const adapter = task.kind === 'greenhouse' ? {
      url: '/greenhouse', name: '#first_name', email: '#email', phone: '#phone'
    } : { url: '/lever', name: '[name=name]', email: '[name=email]', phone: '[name=phone]' };
    const profileDir = join(root, 'profiles', task.id); await mkdir(profileDir, { recursive: true });
    const context = await chromium.launchPersistentContext(profileDir, { headless: true });
    try {
      const page = await context.newPage();
      await page.goto(`${base}${adapter.url}?key=${encodeURIComponent(task.idempotencyKey)}`);
      // Only explicit evidence in the approved bundle is mapped. No legal or
      // unknown question receives a value.
      await page.locator(adapter.name).fill(task.candidate.name);
      await page.locator(adapter.email).fill(task.candidate.email);
      await page.locator(adapter.phone).fill(task.candidate.phone);
      await page.locator('#resume').setInputFiles({ name: 'approved-resume.pdf', mimeType: 'application/pdf', buffer: expectedPdf });
      const attachedHash = await page.locator('#resume').evaluate(async el => {
        const bytes = await el.files[0].arrayBuffer();
        return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
      });
      if (attachedHash !== resumeSha256) throw new Error('Resume attachment checksum mismatch');
      peakRssBytes = Math.max(peakRssBytes, process.memoryUsage().rss);
      if (crashBeforeFixtureSubmit) throw new Error('SIMULATED_WORKER_CRASH_BEFORE_SUBMIT');
      await page.getByRole('button', { name: 'Submit to local test fixture' }).click();
      await page.getByText(/Application received:/).waitFor();
      const receipt = await (await fetch(`${base}/lookup?key=${encodeURIComponent(task.idempotencyKey)}`)).json();
      if (!receipt?.confirmationId || receipt.resumeSha256 !== resumeSha256 || receipt.resumeSha256 !== attachedHash) throw new Error('Fixture confirmation did not prove the exact resume attachment');
      if (crashAfterFixtureSubmit) throw new Error('SIMULATED_WORKER_CRASH_AFTER_REMOTE_COMMIT');
      state = await loadState();
      const current = state.tasks.find(t => t.id === task.id);
      current.status = 'CONFIRMED'; current.resumeSha256 = attachedHash;
      current.answers = { name: task.candidate.name, email: task.candidate.email, phone: task.candidate.phone };
      current.evidence = receipt; current.completedAt = new Date().toISOString(); await saveState(state);
      return current;
    } catch (error) {
      state = await loadState(); const current = state.tasks.find(t => t.id === task.id);
      if (String(error).includes('SIMULATED_WORKER_CRASH')) {
        // Leave RUNNING with its lease intact: recovery must wait for expiry.
      } else { current.status = 'NEEDS_ATTENTION'; current.reason = 'BROWSER_OR_CONFIRMATION_ERROR'; await saveState(state); }
      if (String(error).includes('SIMULATED_WORKER_CRASH')) throw error;
      throw error;
    } finally { await context.close(); }
  }
  async ollamaProbe() {
    const start = performance.now();
    try {
      const response = await fetch('http://localhost:11434/api/version', { signal: AbortSignal.timeout(1500) });
      return { checked: true, httpStatus: response.status, latencyMs: +(performance.now() - start).toFixed(2), inferenceRun: false };
    } catch { return { checked: true, available: false, latencyMs: +(performance.now() - start).toFixed(2), inferenceRun: false }; }
  }
  async runBackgroundUntil(taskIds, timeoutMs = 90000) {
    let busy = false; let workerError = null; let lastStatuses = [];
    const timer = setInterval(() => {
      if (busy) return;
      busy = true;
      this.processOne().catch(error => { workerError = error; }).finally(() => { busy = false; });
    }, 50);
    const deadline = Date.now() + timeoutMs;
    try {
      while (Date.now() < deadline) {
        if (workerError) throw workerError;
        const state = await loadState();
        const tasks = taskIds.map(id => state.tasks.find(task => task.id === id));
        lastStatuses = tasks.map(task => task?.status ?? 'MISSING');
        if (tasks.every(task => task && ['CONFIRMED','NEEDS_ATTENTION','FAILED','CANCELLED'].includes(task.status))) return tasks;
        await new Promise(resolve => setTimeout(resolve, 75));
      }
      throw new Error(`Background fixture scheduler timed out: ${lastStatuses.join(',')}`);
    } finally { clearInterval(timer); }
  }
}

function recoverCommittedTaskInNewProcess(taskId) {
  const source = `
    import {readFile,writeFile,rename,rm} from 'node:fs/promises';
    const path=process.env.AP_FIXTURE_QUEUE; const state=JSON.parse(await readFile(path,'utf8'));
    const task=state.tasks.find(t=>t.id===process.env.AP_FIXTURE_TASK);
    if(!task) throw new Error('Persisted task missing after worker restart');
    const r=await fetch(process.env.AP_FIXTURE_BASE+'/lookup?key='+encodeURIComponent(task.idempotencyKey));
    const receipt=await r.json();
    if(!receipt?.confirmationId) throw new Error('No durable fixture receipt found');
    task.status='CONFIRMED'; task.evidence=receipt; task.resumeSha256=receipt.resumeSha256;
    task.answers={name:receipt.name,email:receipt.email,phone:receipt.phone};
    task.recoveredExistingReceipt=true; task.completedAt=new Date().toISOString();
    const temp=path+'.recovery.tmp'; await writeFile(temp,JSON.stringify(state));
    await rm(path,{force:true}); await rename(temp,path);
    console.log(JSON.stringify({status:task.status,confirmationId:receipt.confirmationId,resumeSha256:task.resumeSha256,recoveredExistingReceipt:true}));
  `;
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,['--input-type=module','-e',source],{env:{...process.env,AP_FIXTURE_QUEUE:stateFile,AP_FIXTURE_TASK:taskId,AP_FIXTURE_BASE:base},stdio:['ignore','pipe','pipe']});
    let stdout=''; let stderr=''; child.stdout.on('data',chunk=>stdout+=chunk); child.stderr.on('data',chunk=>stderr+=chunk);
    child.on('error',reject); child.on('close',code=>{
      if(code!==0)return reject(new Error(`Restart recovery process exited ${code}: ${stderr.slice(0,300)}`));
      try{resolve(JSON.parse(stdout.trim()));}catch{reject(new Error('Restart recovery process returned malformed output.'));}
    });
  });
}

const worker = new FixtureExecutionWorker();
const cpuStart = process.cpuUsage(); const wallStart = performance.now();
const candidate = { name: 'Synthetic Candidate', email: 'fixture-candidate@example.test', phone: '000-000-0000' };
const ids = [];
try {
  // Idempotency: retries of the enqueue request return the same durable task.
  const task1 = await worker.enqueue('greenhouse-retry-safe-1', 'greenhouse', candidate);
  const task1Retry = await worker.enqueue('greenhouse-retry-safe-1', 'greenhouse', candidate);
  if (task1.id !== task1Retry.id) throw new Error('Duplicate enqueue created a second task');
  ids.push(task1.id);

  // Crash after fixture-side commit, before worker-side persistence; recovery
  // after lease expiry must fetch the existing receipt and never resubmit.
  try { await worker.processOne({ crashAfterFixtureSubmit: true }); } catch (e) {
    if (!String(e).includes('SIMULATED_WORKER_CRASH')) throw e;
  }
  await worker.expireRunningLeases();
  const recovered = await recoverCommittedTaskInNewProcess(task1.id);
  if (recovered?.status !== 'CONFIRMED' || !recovered.recoveredExistingReceipt) throw new Error('Restart recovery failed to reconcile existing fixture receipt');

  // A browser crash before submit is retried after lease expiry; exactly one local
  // submission is then made and its exact file hash is persisted.
  const preSubmitCrash = await worker.enqueue('greenhouse-before-submit-crash-1', 'greenhouse', candidate);
  ids.push(preSubmitCrash.id);
  const beforePreSubmitCount = submitRequests;
  try { await worker.processOne({ crashBeforeFixtureSubmit: true }); } catch (e) {
    if (!String(e).includes('SIMULATED_WORKER_CRASH_BEFORE_SUBMIT')) throw e;
  }
  await worker.expireRunningLeases();
  const preSubmitRecovered = await new FixtureExecutionWorker().processOne();
  if (preSubmitRecovered?.status !== 'CONFIRMED' || submitRequests !== beforePreSubmitCount + 1) throw new Error('Pre-submit browser crash did not recover with one submission');

  // Second supported fixture adapter executes normally in its own persistent profile.
  const lever = await worker.enqueue('lever-controlled-2', 'lever', candidate); ids.push(lever.id);
  const leverResult = await worker.processOne();
  if (leverResult?.status !== 'CONFIRMED' || leverResult.resumeSha256 !== resumeSha256) throw new Error('Lever-style fixture execution failed');

  // Legal declarations are stopped before any submit request.
  const beforeLegal = submitRequests;
  const legal = await worker.enqueue('legal-needs-attention-3', 'legal-review', candidate); ids.push(legal.id);
  const legalResult = await worker.processOne();
  if (legalResult?.status !== 'NEEDS_ATTENTION' || submitRequests !== beforeLegal) throw new Error('Legal declaration was not held for candidate review');

  // Persistent pause/resume and emergency stop gate work before browser launch.
  await worker.pause(); const pausedTask = await worker.enqueue('pause-check-4', 'greenhouse', candidate); ids.push(pausedTask.id);
  if (await worker.processOne() !== null) throw new Error('Paused worker processed a task');
  await worker.resume(); const resumed = await worker.processOne();
  if (resumed?.status !== 'CONFIRMED') throw new Error('Resumed worker did not process queued fixture task');
  // The fixture's JSON file is deliberately single-writer; enqueue sequentially
  // so test setup itself cannot race two read/replace operations.
  const backgroundTasks = [
    await worker.enqueue('background-greenhouse-6', 'greenhouse', candidate),
    await worker.enqueue('background-lever-7', 'lever', candidate)
  ];
  ids.push(...backgroundTasks.map(task => task.id));
  const backgroundResults = await worker.runBackgroundUntil(backgroundTasks.map(task => task.id));
  if (backgroundResults.some(task => task.status !== 'CONFIRMED')) throw new Error('Background fixture scheduler did not complete the bounded work queue');
  await worker.enqueue('emergency-stop-check-5', 'greenhouse', candidate);
  await worker.emergencyStop();
  if (await worker.processOne() !== null) throw new Error('Emergency stop allowed work to continue');

  const finalState = await loadState();
  const confirmed = finalState.tasks.filter(t => t.status === 'CONFIRMED');
  const queueBytes = Buffer.byteLength(await readFile(stateFile));
  const cpuUsed = process.cpuUsage(cpuStart);
  const result = {
    runAt: new Date().toISOString(), scope: 'LOCAL_FIXTURES_ONLY', externalNetworkUsed: false, externalSubmissions: 0,
    adapters: ['GREENHOUSE_STYLE_FIXTURE', 'LEVER_STYLE_FIXTURE'],
    tasks: finalState.tasks.map(t => ({ id: t.id, kind: t.kind, status: t.status, attempts: t.attempts, answers: t.answers ?? (t.evidence ? {name:t.evidence.name,email:t.evidence.email,phone:t.evidence.phone} : null), resumeSha256: t.resumeSha256 ?? t.evidence?.resumeSha256 ?? null, recoveredExistingReceipt: !!t.recoveredExistingReceipt, evidenceConfirmationId: t.evidence?.confirmationId ?? null, evidenceAt: t.evidence?.submittedAt ?? null })),
    exactResumeSha256: resumeSha256, fixtureSubmissionRequests: submitRequests,
    duplicateEnqueueSameTaskId: task1.id === task1Retry.id, processRestartRecovery: recovered.recoveredExistingReceipt,
    backgroundSchedulerPassed: backgroundResults.every(task => task.status === 'CONFIRMED'),
    crashRecoveryNoResubmit: fixtureRecords.size === submitRequests && submitRequests === confirmed.length,
    confirmationEvidenceDurable: confirmed.every(t => !!t.evidence?.confirmationId),
    queueStateBytes: queueBytes, cpuUserMs: Math.round(cpuUsed.user / 1000),
    cpuSystemMs: Math.round(cpuUsed.system / 1000), rssPeakBytes: peakRssBytes,
    wallMs: +(performance.now() - wallStart).toFixed(1), ollamaProbe: await worker.ollamaProbe(),
    notes: ['Synthetic candidate data only.', 'Fixture receipt is not evidence of a real employer application.', 'Ollama latency is a local version-endpoint probe only; no inference was run.']
  };
  await mkdir(join(process.cwd(), 'QA_ARTIFACTS'), { recursive: true });
  const artifactPath = join(process.cwd(), 'QA_ARTIFACTS', 'local-browser-execution.json');
  await writeFile(artifactPath, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ artifact: artifactPath, fixtureSubmissionRequests: submitRequests, confirmed: confirmed.length, statuses: finalState.tasks.map(t => t.status), exactResumeSha256: resumeSha256, wallMs: result.wallMs, rssPeakBytes: result.rssPeakBytes, ollamaProbe: result.ollamaProbe }));
} finally {
  server.closeAllConnections();
  await new Promise(resolve => {
    server.close(resolve);
    setTimeout(resolve, 1000);
  });
  await new Promise(resolve => setTimeout(resolve, 750));
  try { await rm(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 500 }); }
  catch { console.error('Fixture temporary browser profile cleanup is pending Windows file-handle release:', root); }
}

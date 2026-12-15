import { createServer } from 'node:http';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createDurableJsonStore } from './durable-json-store.mjs';

const token = process.env.AP_BROWSER_EXECUTOR_TOKEN ?? '';
const dataDir = process.env.AP_BROWSER_EXECUTOR_DATA ?? '/data';
const port = Number(process.env.AP_BROWSER_EXECUTOR_PORT ?? 8090);
if (token.length < 32) throw new Error('Fixture executor token must contain at least 32 characters.');
await mkdir(dataDir, { recursive: true });
const receiptsFile = join(dataDir, 'receipts.json');
const faultsFile = join(dataDir, 'faults.json');
const locks = new Map();
const receiptStore = createDurableJsonStore(receiptsFile);
const faultStore = createDurableJsonStore(faultsFile);
function json(res, status, value) {
  const bytes = Buffer.from(JSON.stringify(value));
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': bytes.length, 'cache-control': 'no-store' });
  res.end(bytes);
}
function authorized(req) {
  const supplied = req.headers.authorization ?? '';
  const expected = `Bearer ${token}`;
  const a = Buffer.from(supplied); const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
async function body(req, limit = 12 * 1024 * 1024) {
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > limit) throw Object.assign(new Error('Request is too large.'), { status: 413 }); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('Malformed JSON request.'), { status: 400 }); }
}
function sha256(bytes) { return createHash('sha256').update(bytes).digest('hex'); }

async function fixtureServer() {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { status: 'UP' });
    if (req.method === 'GET' && url.pathname === '/receipt') {
      const receipts = await receiptStore.read(); const receipt = receipts[url.searchParams.get('key')];
      return receipt ? json(res, 200, receipt) : json(res, 404, { status: 'NOT_FOUND' });
    }
    const kind = url.pathname === '/fixtures/greenhouse' ? 'greenhouse' : url.pathname === '/fixtures/lever' ? 'lever' : null;
    if (req.method === 'GET' && kind) {
      const legal = url.searchParams.get('scenario') === 'LEGAL_REVIEW';
      const name = kind === 'greenhouse' ? 'first_name' : 'name';
      const email = kind === 'greenhouse' ? 'email' : 'email';
      const phone = kind === 'greenhouse' ? 'phone' : 'phone';
      const why = kind === 'greenhouse' ? 'why_this_role' : 'additional_information';
      const legalMarkup = legal ? '<fieldset><legend>Legal declaration</legend><label><input id="work_authorized" type="checkbox" required> I am legally authorized to work</label></fieldset>' : '';
      const html = `<!doctype html><html><head><title>Local ${kind} application fixture</title></head><body>
        <h1>Local ${kind} application fixture</h1><form id="application">
        <label for="${name}">Full name</label><input id="${name}" name="${name}" autocomplete="name" required>
        <label for="${email}">Email</label><input id="${email}" name="${email}" type="email" required>
        <label for="${phone}">Phone</label><input id="${phone}" name="${phone}" type="tel">
        <label for="${why}">Why are you interested in this role?</label><textarea id="${why}" name="why"></textarea>
        <label for="resume">Resume PDF</label><input id="resume" name="resume" type="file" accept="application/pdf" required>
        ${legalMarkup}<button type="submit">Submit to local test fixture</button><output id="result"></output></form>
        <script>
          document.querySelector('#application').addEventListener('submit', async event => {
            event.preventDefault(); const f=event.currentTarget; const key=new URL(location.href).searchParams.get('key');
            const answerSnapshot=JSON.parse(f.dataset.answerSnapshot||'[]');
            const response=await fetch('/submit',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({key,fixtureKind:'${kind}',name:f.elements['${name}'].value,email:f.elements['${email}'].value,phone:f.elements['${phone}'].value,why:f.elements['${why}'].value,resumeSha256:f.dataset.resumeSha256,resumeId:f.dataset.resumeId,resumeVersion:Number(f.dataset.resumeVersion),answerSnapshot})});
            const receipt=await response.json(); document.querySelector('#result').textContent='Application received: '+receipt.confirmationId;
          });
        </script></body></html>`;
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); return res.end(html);
    }
    if (req.method === 'POST' && url.pathname === '/submit') {
      const input = await body(req, 128 * 1024);
      if (!input.key || typeof input.key !== 'string' || !['greenhouse','lever'].includes(input.fixtureKind)) return json(res, 400, { error: 'invalid fixture request' });
      if (!String(input.email).toLowerCase().endsWith('@example.test')) return json(res, 422, { error: 'fixture accepts synthetic accounts only' });
      const receipt = await receiptStore.update(receipts => {
        if (!receipts[input.key]) {
          receipts[input.key] = { idempotencyKey: input.key, confirmationId: `fixture-${randomUUID()}`, confirmedAt: new Date().toISOString(), fixtureKind: input.fixtureKind,
            name: input.name, email: input.email, phone: input.phone, why: input.why, resumeSha256: input.resumeSha256,
            resumeId: input.resumeId, resumeVersion: input.resumeVersion, answerSnapshot: input.answerSnapshot };
        }
        return receipts[input.key];
      });
      return json(res, 201, receipt);
    }
    json(res, 404, { error: 'not found' });
  });
  await new Promise(resolve => server.listen(8091, '127.0.0.1', resolve));
  return server;
}
const portal = await fixtureServer();

async function execute(input) {
  if (!input || !/^[0-9a-f-]{36}$/i.test(String(input.taskId)) || !/^[a-zA-Z0-9:_.-]{3,180}$/.test(String(input.idempotencyKey)))
    throw Object.assign(new Error('Invalid fixture task identity.'), { status: 400 });
  if (!['greenhouse','lever'].includes(input.fixtureKind)) throw Object.assign(new Error('Unsupported local fixture.'), { status: 400 });
  if (!['STANDARD','LEGAL_REVIEW','AMBIGUOUS_COMMIT','CRASH_BEFORE_SUBMIT'].includes(input.scenario)) throw Object.assign(new Error('Unsupported fixture scenario.'), { status: 400 });
  const candidate = input.candidate ?? {};
  if (!String(candidate.email ?? '').toLowerCase().endsWith('@example.test') || !candidate.name || !candidate.phone)
    throw Object.assign(new Error('Synthetic candidate profile is incomplete.'), { status: 422 });
  const answers = Array.isArray(input.answerSnapshot) ? input.answerSnapshot : [];
  if (answers.length > 100 || answers.some(a => !a || typeof a.question !== 'string' || typeof a.answer !== 'string'))
    throw Object.assign(new Error('Answer snapshot is invalid.'), { status: 422 });
  const resume = input.resume ?? {};
  if (!/^[A-Za-z0-9_.-]{1,180}\.pdf$/i.test(String(resume.filename ?? ''))) throw Object.assign(new Error('Resume filename is invalid.'), { status: 422 });
  if (!/^[0-9a-f-]{36}$/i.test(String(resume.id ?? '')) || !Number.isInteger(resume.version) || resume.version < 1)
    throw Object.assign(new Error('Exact resume version metadata is invalid.'), { status: 422 });
  const bytes = Buffer.from(String(resume.base64 ?? ''), 'base64');
  if (bytes.length < 10 || bytes.length > 8 * 1024 * 1024 || bytes.subarray(0, 5).toString('ascii') !== '%PDF-')
    throw Object.assign(new Error('Approved resume must be a non-empty PDF under 8 MiB.'), { status: 422 });
  const actualHash = sha256(bytes);
  if (actualHash !== resume.sha256) throw Object.assign(new Error('Resume checksum mismatch.'), { status: 422 });
  const receipts = await receiptStore.read();
  const prior = receipts[input.idempotencyKey];
  if (prior) {
    if (prior.idempotencyKey !== input.idempotencyKey) throw Object.assign(new Error('Stored fixture receipt key does not match.'), { status: 409 });
    return { status: 'CONFIRMED', ...prior, recoveredExistingReceipt: true };
  }
  if (input.scenario === 'LEGAL_REVIEW') return { status: 'NEEDS_ATTENTION', reason: 'LEGAL_DECLARATION_REQUIRES_CANDIDATE', resumeSha256: actualHash, answerSnapshot: answers };
  const faults = await faultStore.read();
  if (input.scenario === 'CRASH_BEFORE_SUBMIT' && !faults[input.idempotencyKey]) {
    await faultStore.update(latest => { latest[input.idempotencyKey] = 'crash-before-submit-injected'; });
    throw Object.assign(new Error('Synthetic worker interruption before fixture submit.'), { status: 503, retryable: true });
  }
  const profileDir = join(tmpdir(), `applypilot-fixture-${input.taskId}-${randomUUID()}`);
  const context = await chromium.launchPersistentContext(profileDir, { headless: true });
  try {
    const page = await context.newPage();
    const scenario = input.scenario === 'LEGAL_REVIEW' ? 'LEGAL_REVIEW' : 'STANDARD';
    await page.goto(`http://127.0.0.1:8091/fixtures/${input.fixtureKind}?scenario=${scenario}`, { waitUntil: 'domcontentloaded', timeout: 10000 });
    const selectors = input.fixtureKind === 'greenhouse'
      ? { name:'#first_name', email:'#email', phone:'#phone', why:'#why_this_role' }
      : { name:'[name="name"]', email:'[name="email"]', phone:'[name="phone"]', why:'[name="additional_information"]' };
    if (await page.locator('#work_authorized').count()) return { status:'NEEDS_ATTENTION', reason:'LEGAL_DECLARATION_REQUIRES_CANDIDATE', resumeSha256:actualHash, answerSnapshot:answers };
    await page.locator(selectors.name).fill(candidate.name);
    await page.locator(selectors.email).fill(candidate.email);
    await page.locator(selectors.phone).fill(candidate.phone);
    const approvedWhy = answers.find(a => /why.*(role|interested)|interest.*role/i.test(a.question) && a.answer.trim());
    if (approvedWhy) await page.locator(selectors.why).fill(approvedWhy.answer);
    await page.locator('#resume').setInputFiles({ name:resume.filename, mimeType:'application/pdf', buffer:bytes });
    const attachedHash = await page.locator('#resume').evaluate(async el => {
      const b=await el.files[0].arrayBuffer(); return [...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('');
    });
    if (attachedHash !== actualHash) throw Object.assign(new Error('Browser attachment does not match selected resume.'), { status:422 });
    await page.locator('#application').evaluate((form, snapshot) => { form.dataset.answerSnapshot=JSON.stringify(snapshot); }, answers);
    await page.locator('#application').evaluate((form, data) => {
      form.dataset.resumeSha256=data.sha256; form.dataset.resumeId=data.id; form.dataset.resumeVersion=String(data.version);
    }, { sha256:attachedHash, id:resume.id, version:resume.version });
    if (input.scenario === 'CRASH_BEFORE_SUBMIT' && faults[input.idempotencyKey]) {
      // The first attempt injects before submit; after its one-shot marker is set, retry proceeds.
    }
    const activeResponse = await fetch(`http://api:8080/api/agent/internal/fixture-tasks/${input.taskId}/active`, {
      headers: { 'X-Agent-Worker-Token': token }, signal: AbortSignal.timeout(3000)
    });
    if (!activeResponse.ok) throw Object.assign(new Error('Could not confirm fixture task is still active.'), { status:503, retryable:true });
    const active = await activeResponse.json();
    if (active.active !== true) {
      if (active.state === 'PAUSED') return { status:'PAUSED', reason:'CANDIDATE_PAUSED_BEFORE_SIMULATED_SUBMIT' };
      if (active.state === 'RESOURCE_PAUSED') return { status:'RESOURCE_PAUSED', reason:'HOST_MEMORY_GATE_CLOSED' };
      return { status:'CANCELLED', reason:'EMERGENCY_STOP_BEFORE_SIMULATED_SUBMIT' };
    }
    await page.getByRole('button', { name:'Submit to local test fixture' }).click();
    await page.getByText(/Application received: fixture-/).waitFor({ timeout:10000 });
    const confirmed = await (await fetch(`http://127.0.0.1:8091/receipt?key=${encodeURIComponent(input.idempotencyKey)}`)).json();
    if (!confirmed.confirmationId || confirmed.resumeSha256 !== actualHash) throw Object.assign(new Error('Fixture receipt did not confirm the selected resume.'), { status:502, retryable:true });
    if (input.scenario === 'AMBIGUOUS_COMMIT' && !confirmed.ambiguousResponseInjected) {
      await receiptStore.update(latest => { if (latest[input.idempotencyKey]) latest[input.idempotencyKey].ambiguousResponseInjected = true; });
      throw Object.assign(new Error('Synthetic response was lost after fixture commit.'), { status:504, retryable:true });
    }
    const latest = await receiptStore.read();
    return { status:'CONFIRMED', ...latest[input.idempotencyKey], recoveredExistingReceipt:false };
  } finally {
    await context.close(); await rm(profileDir, { recursive:true, force:true }).catch(()=>{});
  }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://browser-executor');
    if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { status:'UP', fixtureOnly:true });
    if (req.method !== 'POST' || url.pathname !== '/execute') return json(res, 404, { error:'not found' });
    if (!authorized(req)) return json(res, 401, { error:'unauthorized' });
    const input = await body(req);
    const key = input?.idempotencyKey;
    if (locks.has(key)) return json(res, 200, await locks.get(key));
    const job = execute(input).finally(()=>locks.delete(key)); locks.set(key, job);
    const result = await job;
    json(res, 200, result);
  } catch (e) { json(res, e.status ?? 500, { error:e.message ?? 'fixture execution failed', retryable:Boolean(e.retryable) }); }
});
server.listen(port, '0.0.0.0', () => process.stdout.write(`ApplyPilot fixture executor listening on internal port ${port}\n`));
process.on('SIGTERM', () => { server.close(); portal.close(); });

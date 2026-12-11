import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { chromium } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const api = process.env.APPLYPILOT_API ?? 'http://localhost:8081/api';
const repo = resolve(process.cwd(), '..', '..');
const extensionPath = join(repo, 'extension');
const profileDir = await mkdtemp(join(tmpdir(), 'applypilot-isolated-chromium-'));
const syntheticEmail = `qa-extension-${randomUUID()}@example.test`;
const syntheticPassword = randomBytes(32).toString('base64url');
const results = [];

function makePdf() {
  const content = 'BT /F1 12 Tf 50 750 Td (Synthetic Extension Candidate) Tj 0 -20 Td (Java Spring Boot SQL) Tj ET';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`];
  let value = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((obj, i) => { offsets.push(Buffer.byteLength(value)); value += `${i + 1} 0 obj\n${obj}\nendobj\n`; });
  const xref = Buffer.byteLength(value); value += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach(n => { value += `${String(n).padStart(10, '0')} 00000 n \n`; });
  value += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(value, 'ascii');
}

async function request(path, { method = 'GET', token, body, file } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let payload = body === undefined ? undefined : JSON.stringify(body);
  if (file) { const form = new FormData(); form.append('file', new File([file.bytes], file.name, { type: 'application/pdf' })); payload = form; }
  const response = await fetch(`${api}${path}`, { method, headers, body: payload, signal: AbortSignal.timeout(60_000) });
  const text = await response.text(); let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data };
}

function assert(condition, message) { if (!condition) throw new Error(message); }
function sha(bytes) { return createHash('sha256').update(bytes).digest('hex'); }

let context;
let nativePopupError = null;
try {
  const registration = await request('/auth/register', { method: 'POST', body: { email: syntheticEmail, password: syntheticPassword } });
  assert(registration.status === 201, `Synthetic registration HTTP ${registration.status}`);
  let token = registration.data.accessToken;
  await request('/profile', { method: 'PUT', token, body: { fullName: 'Synthetic Extension Candidate', phone: '+1 555 0100', location: 'Synthetic City', graduationYear: 2028, linkedinUrl: null, githubUrl: null, portfolioUrl: null, preferredRoles: ['Java Intern'], preferredLocations: ['Remote'], jobType: 'Internship', salaryPreference: null } });
  const bytes = makePdf(); const sourceHash = sha(bytes);
  const upload = await request('/resumes', { method: 'POST', token, file: { name: 'synthetic-extension.pdf', bytes } });
  assert(upload.status === 201, `Resume upload HTTP ${upload.status}`);
  const resume = upload.data;
  assert(resume.sha256 === sourceHash, 'Synthetic PDF upload hash mismatch');
  const jobResponse = await request('/jobs', { method: 'POST', token, body: { title: 'Synthetic Java Backend Intern', company: 'Synthetic Extension Lab', location: 'Remote', jobUrl: `https://example.test/extension/${randomUUID()}`, description: 'Synthetic role fixture. Required skills: Java, Spring Boot, SQL.', source: 'Synthetic extension fixture', jobType: 'Internship', requiredSkills: ['Java'], preferredSkills: ['Spring Boot', 'SQL'] } });
  assert(jobResponse.status === 201, `Synthetic job save HTTP ${jobResponse.status}`);
  const job = jobResponse.data;
  const answers = [{ question: 'Why this position?', answer: 'Synthetic answer based on the fictional Java project.', evidence: [{ resumeId: resume.id, version: 1, sha256: sourceHash }] }];
  const bundleResponse = await request('/bundles', { method: 'POST', token, body: { jobId: job.id, resumeId: resume.id, resumeVersionNumber: 1, applicationAnswers: answers, notes: 'Synthetic extension test only.' } });
  assert(bundleResponse.status === 201, `Synthetic bundle save HTTP ${bundleResponse.status}`);
  const readyResponse = await request(`/bundles/${bundleResponse.data.id}`, { method: 'PATCH', token, body: { status: 'READY', resumeId: resume.id, resumeVersionNumber: 1, applicationAnswers: answers, resumeVersionApproved: true } });
  assert(readyResponse.status === 200 && readyResponse.data.status === 'READY', 'Bundle did not reach approved READY state');
  const bundle = readyResponse.data;
  results.push({ step: 'synthetic_user_resume_ready_bundle', status: 'PASS', http: [201, 201, 201, 200], resumeId: resume.id, resumeVersion: 1, sourceSha256: sourceHash, bundleId: bundle.id });

  context = await chromium.launchPersistentContext(profileDir, {
    headless: false,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`, '--disable-features=DisableLoadExtensionCommandLineSwitch']
  });
  const serviceWorker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 30_000 });
  const extensionId = new URL(serviceWorker.url()).host;
  assert(extensionId.length === 32, 'Unpacked extension service worker did not start');

  const fixtureHtml = `<!doctype html><html><body><h1>Synthetic Java Intern</h1><form id="application_form"><label>First Name <input id="first_name" name="first_name"></label><label>Email <input id="email" type="email" name="email" value="prefilled@example.test"></label><label>Authorized to work? <select id="authorized" name="authorized"><option value="">Choose</option><option value="yes">Yes</option><option value="no">No</option></select></label><label>Resume <input id="resume_file" name="resume" type="file" accept=".pdf,application/pdf"></label><button type="submit">Submit application</button></form><output id="submit-count">0</output><script>document.querySelector('form').addEventListener('submit',e=>{e.preventDefault();document.querySelector('#submit-count').textContent='1'})</script></body></html>`;
  const ats = await context.newPage();
  await ats.route('https://boards.greenhouse.io/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: fixtureHtml }));
  await ats.goto('https://boards.greenhouse.io/syntheticfixture/jobs/1?email=private%40example.test');
  await ats.waitForTimeout(500);
  let extensionPage;
  let nativePopupOpened = false;
  await ats.bringToFront();
  try {
    await serviceWorker.evaluate(async () => { await chrome.action.openPopup(); });
    await new Promise(resolve => setTimeout(resolve, 750));
    extensionPage = context.pages().find(item => item.url() === `chrome-extension://${extensionId}/popup.html`);
    nativePopupOpened = Boolean(extensionPage);
    if (!nativePopupOpened) throw new Error('chrome.action.openPopup returned but no native popup page was exposed to Playwright.');
  } catch (error) {
    nativePopupError = error instanceof Error ? error.message : String(error);
    extensionPage = await context.newPage();
    await extensionPage.goto(`chrome-extension://${extensionId}/popup.html`);
  }
  await extensionPage.locator('#login-email').fill(syntheticEmail);
  await extensionPage.locator('#login-pass').fill(syntheticPassword);
  await extensionPage.locator('#login-form button[type="submit"]').click();
  await extensionPage.waitForLoadState('domcontentloaded').catch(() => {});
  await extensionPage.locator('#user-email').waitFor({ state: 'visible', timeout: 10_000 });
  assert(await extensionPage.locator('#user-email').textContent() === syntheticEmail, 'Popup did not authenticate as the synthetic account');
  assert(await extensionPage.locator('#login-pass').inputValue().catch(() => '') === '', 'Popup did not clear the password field');
  await extensionPage.locator('#bundle-select').selectOption(bundle.id);
  await extensionPage.locator('#resume-approved').check();
  let jobLinkStatus = 'BLOCKED';
  if (nativePopupOpened && !(await extensionPage.locator('#send-job-to-chat-btn').isDisabled())) {
    const chatTabPromise = context.waitForEvent('page', { timeout: 10_000 });
    await extensionPage.locator('#send-job-to-chat-btn').click();
    const chatTab = await chatTabPromise;
    await chatTab.waitForURL(/localhost:5174/);
    await chatTab.locator('input[name="email"]').fill(syntheticEmail);
    await chatTab.locator('input[name="password"]').fill(syntheticPassword);
    await chatTab.getByRole('button', { name: 'Sign in', exact: true }).click();
    await chatTab.getByRole('heading', { name: 'Chat', level: 1 }).waitFor({ state: 'visible', timeout: 15_000 });
    const chatDraft = await chatTab.locator('#chat-message').inputValue();
    assert(chatDraft === 'Import and analyze this public job posting: https://boards.greenhouse.io/syntheticfixture/jobs/1', 'Public posting bridge did not strip the query and prefill the candidate-reviewed chat draft');
    jobLinkStatus = 'PASS';
    results.push({ step: 'supported_job_link_bridge', status: 'PASS', queryRemoved: true, draftRequiresCandidateSendAndImportConfirmation: true });
  }
  const loadedBundles = await extensionPage.evaluate(async () => chrome.runtime.sendMessage({ type: 'FETCH_BUNDLES' }));
  assert(loadedBundles.success && loadedBundles.bundles.some(item => item.id === bundle.id && item.status === 'READY'), 'Extension did not load the READY bundle from the local API');
  results.push({ step: 'isolated_mv3_install_popup_auth_api_bundle', status: 'PASS', extensionId, authenticated: true, profileAndBundleFetch: true, passwordCleared: true });

  const tab = await extensionPage.evaluate(async () => (await chrome.tabs.query({ url: 'https://boards.greenhouse.io/*' }))[0]?.id);
  assert(Number.isInteger(tab), 'Controlled Greenhouse tab is not visible to the extension');
  const detected = await extensionPage.evaluate(async tabId => chrome.tabs.sendMessage(tabId, { type: 'DETECT_PAGE' }), tab);
  assert(detected.detected && detected.ats === 'greenhouse' && detected.hasResumeUpload, 'Greenhouse form detection failed');
  const fetchedFile = await extensionPage.evaluate(async id => chrome.runtime.sendMessage({ type: 'GET_APPROVED_RESUME', bundleId: id }), bundle.id);
  assert(fetchedFile.success && fetchedFile.resumeId === resume.id && fetchedFile.version === 1 && fetchedFile.filename === 'resume-v1.pdf', 'Extension did not retrieve the exact approved resume version');
  assert((await extensionPage.evaluate(async ({ tabId, file }) => chrome.tabs.sendMessage(tabId, { type: 'ATTACH_APPROVED_RESUME', ...file }), { tabId: tab, file: fetchedFile })).success, 'Exact resume attachment did not report success');
  const attached = await ats.locator('#resume_file').evaluate(async input => {
    const file = input.files?.[0]; if (!file) return null;
    const bytes = new Uint8Array(await file.arrayBuffer());
    return { name: file.name, size: file.size, hash: [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('') };
  });
  assert(attached?.hash === sourceHash && attached.name === fetchedFile.filename, 'Attached bytes do not match the source PDF hash');
  assert(await ats.locator('#email').inputValue() === 'prefilled@example.test', 'Existing employer-entered value was overwritten');
  const profile = (await extensionPage.evaluate(async () => chrome.runtime.sendMessage({ type: 'FETCH_PROFILE' }))).profile;
  const fill = await extensionPage.evaluate(async ({ tabId, candidateProfile, selectedBundle }) => chrome.tabs.sendMessage(tabId, { type: 'TRIGGER_AUTOFILL', profile: candidateProfile, bundle: selectedBundle, confirmLegalAnswers: false }), { tabId: tab, candidateProfile: profile, selectedBundle: bundle });
  assert(fill.success && fill.filledCount >= 1 && (fill.fields ?? []).some(value => /first name/i.test(value)), 'Verified profile autofill did not fill the synthetic known field');
  assert(await ats.locator('#first_name').inputValue() === 'Synthetic', 'Synthetic first name was not mapped');
  assert(await ats.locator('#authorized').inputValue() === '', 'Legal question was filled without separate candidate confirmation');
  assert(await ats.locator('#submit-count').textContent() === '0', 'The extension submitted the controlled form');
  const reviewDeadline = Date.now() + 15_000;
  let inReview = false;
  while (Date.now() < reviewDeadline) { const current = await request(`/bundles/${bundle.id}`, { token }); if (current.status === 200 && current.data.status === 'IN_REVIEW') { inReview = true; break; } await new Promise(resolve => setTimeout(resolve, 300)); }
  assert(inReview, 'Autofill did not move the bundle to IN_REVIEW');
  results.push({ step: 'ats_detection_preservation_autofill_exact_attachment', status: 'PASS', ats: detected.ats, fieldsDetected: detected.fieldsCount, fieldsFilled: fill.filledCount, legalQuestionUnchanged: true, prefilledEmailPreserved: true, exactVersion: fetchedFile.version, attachmentSha256: attached.hash, bundleAfterAutofill: 'IN_REVIEW', employerSubmitClicked: false });

  const expired = await extensionPage.evaluate(async () => {
    await chrome.storage.session.set({ accessToken: 'invalid-expired-synthetic-token' });
    return chrome.runtime.sendMessage({ type: 'FETCH_PROFILE' });
  });
  assert(!expired.success && /session expired/i.test(expired.error), 'Extension did not handle expired authentication safely');
  const authStatus = await extensionPage.evaluate(async () => chrome.runtime.sendMessage({ type: 'GET_AUTH_STATUS' }));
  assert(!authStatus.authenticated, 'Expired extension session tokens were not cleared');
  await extensionPage.reload();
  await extensionPage.locator('#login-email').fill(syntheticEmail);
  await extensionPage.locator('#login-pass').fill(syntheticPassword);
  await extensionPage.locator('#login-form button[type="submit"]').click();
  await extensionPage.locator('#user-email').waitFor({ state: 'visible', timeout: 10_000 });
  results.push({ step: 'extension_session_expiry_and_recovery', status: 'PASS', expiredSessionCleared: true, syntheticLoginRecovered: true });

  const invalidBundle = await extensionPage.evaluate(async () => chrome.runtime.sendMessage({ type: 'GET_APPROVED_RESUME', bundleId: '00000000-0000-0000-0000-000000000000' }));
  assert(!invalidBundle.success, 'Invalid bundle ID unexpectedly retrieved a resume');
  const prefilledPage = await context.newPage();
  await prefilledPage.route('https://boards.greenhouse.io/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: fixtureHtml }));
  await prefilledPage.goto('https://boards.greenhouse.io/syntheticfixture/jobs/2');
  await prefilledPage.locator('#resume_file').setInputFiles({ name: 'candidate-existing.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-existing-fixture') });
  const prefilledTab = await extensionPage.evaluate(async () => (await chrome.tabs.query({ url: 'https://boards.greenhouse.io/syntheticfixture/jobs/2' }))[0]?.id);
  const latestBundle = (await request('/bundles', { token })).data.find(item => item.id === bundle.id);
  const renewedFile = await extensionPage.evaluate(async id => chrome.runtime.sendMessage({ type: 'GET_APPROVED_RESUME', bundleId: id }), bundle.id);
  assert(renewedFile.success && latestBundle.status === 'IN_REVIEW', 'Approved exact version was not retrievable during candidate review');
  const refused = await extensionPage.evaluate(async ({ tabId, file }) => chrome.tabs.sendMessage(tabId, { type: 'ATTACH_APPROVED_RESUME', ...file }), { tabId: prefilledTab, file: renewedFile });
  assert(!refused.success && /already selected/i.test(refused.error), 'Existing file was not protected from replacement');
  assert(await prefilledPage.locator('#resume_file').evaluate(input => input.files?.[0]?.name) === 'candidate-existing.pdf', 'Existing selected employer file was changed');
  const ambiguousPage = await context.newPage();
  await ambiguousPage.route('https://boards.greenhouse.io/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><form id="application_form"><h1>Synthetic ambiguous upload fixture</h1><input type="file" name="resume_primary"><input type="file" name="resume_secondary"></form>' }));
  await ambiguousPage.goto('https://boards.greenhouse.io/syntheticfixture/jobs/3');
  const ambiguousTab = await extensionPage.evaluate(async () => (await chrome.tabs.query({ url: 'https://boards.greenhouse.io/syntheticfixture/jobs/3' }))[0]?.id);
  const ambiguousResult = await extensionPage.evaluate(async ({ tabId, file }) => chrome.tabs.sendMessage(tabId, { type: 'ATTACH_APPROVED_RESUME', ...file }), { tabId: ambiguousTab, file: renewedFile });
  assert(!ambiguousResult.success && /ambiguous|manually/i.test(ambiguousResult.error), 'Ambiguous upload controls did not return the manual fallback');
  results.push({ step: 'invalid_bundle_and_attachment_error_recovery', status: 'PASS', invalidBundleRejected: true, inReviewVersionStillAccessible: true, existingFilePreserved: true, ambiguousControlManualFallback: true });

  if (jobLinkStatus !== 'PASS') results.push({ step: 'supported_job_link_bridge', status: 'BLOCKED', reason: 'Playwright could not open the true Chrome action popup with the controlled Greenhouse tab active; popup direct page is not representative of the toolbar action.' });

  const logout = await extensionPage.evaluate(async () => chrome.runtime.sendMessage({ type: 'LOGOUT' }));
  assert(logout.success, 'Extension synthetic session logout failed');
  const result = { status: results.every(item => item.status === 'PASS') ? 'PASS' : 'BLOCKED', browser: 'isolated Playwright Chromium temporary profile', nativeActionPopupOpened: nativePopupOpened, nativePopupError, existingChromeProfileModified: false, employerSubmission: false, results };
  console.log(JSON.stringify(result));
  if (result.status !== 'PASS') process.exitCode = 1;
} catch (error) {
  console.log(JSON.stringify({ status: 'FAIL', browser: 'isolated Playwright Chromium temporary profile', existingChromeProfileModified: false, employerSubmission: false, error: error instanceof Error ? error.message : String(error), results }));
  process.exitCode = 1;
} finally {
  await context?.close().catch(() => {});
  await rm(profileDir, { recursive: true, force: true }).catch(() => {});
}

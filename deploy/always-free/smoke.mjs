// Node 22+. Each run retains one fictional account and one PDF in the synthetic VM.
import { pathToFileURL } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { makePdf } from '../../frontend/e2e/synthetic-resume-pdf.mjs';

const origin = 'http://127.0.0.1:15174';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

export async function runSmoke(send = fetch, report = console.log) {
  let token;
  let step = 'synthetic target preflight';

  function check(condition, description) {
    step = description;
    if (!condition) throw new Error(description);
    report('PASS', description);
  }

  async function request(path, expected = 200, method = 'GET', body) {
    step = `${method} ${path}`;
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    if (body && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    const response = await send(origin + path, {
      method, headers, body, redirect: 'error', signal: AbortSignal.timeout(65_000)
    });
    check(response.status === expected, `${step} HTTP ${response.status} (expected ${expected})`);
    return response;
  }

  try {
    const health = await request('/api/health');
    check(health.headers.get('X-ApplyPilot-Environment') === 'cloud-synthetic',
      'cloud-synthetic environment marker');
    check((await health.json()).status === 'UP', 'API dependencies ready');
    check((await (await request('/')).text()).includes('id="root"'), 'React HTML shell');
    await request('/api/resumes', 401);

    const email = `cloud-smoke-${randomUUID()}@example.test`;
    const registration = await request('/api/auth/register', 201, 'POST', {
      email, password: `SyntheticOnly!${randomUUID()}`
    });
    const session = await registration.json();
    check(session.email === email && !!session.accessToken && !!session.refreshToken, 'synthetic session issued');
    token = session.accessToken;

    const settings = async () => {
      const state = await (await request('/api/agent/settings')).json();
      check(state.globalAutopilotEnabled === true && state.mode === 'MANUAL' &&
        state.enabled === false && state.discoveryEnabled === false &&
        state.autoSubmissionEnabled === false && state.realSubmissionEnabled === false,
        'global Autopilot gate available, candidate automation and submissions off');
    };
    await settings();
    await request('/api/agent/settings', 409, 'PUT', {
      mode: 'AUTOPILOT', enabled: false, discoveryEnabled: false, autoSubmissionEnabled: true
    });
    await settings();

    const pdf = makePdf();
    const hash = sha256(pdf);
    const form = new FormData();
    form.append('file', new Blob([pdf], { type: 'application/pdf' }), 'synthetic.pdf');
    const upload = await (await request('/api/resumes', 201, 'POST', form)).json();
    check(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(upload.id) &&
      upload.sha256 === hash && upload.size === pdf.length, 'uploaded PDF metadata');
    const list = await (await request('/api/resumes')).json();
    check(list.length === 1 && list[0].id === upload.id && list[0].sha256 === hash, 'owned PDF listing');
    const path = `/api/resumes/${upload.id}`;
    const versions = await (await request(path + '/versions')).json();
    check(versions.some(v => v.version === 1 && v.sha256 === hash &&
      v.extractedText?.includes('Synthetic Test Candidate')), 'document worker extracted the synthetic name');
    const download = await request(path + '/download');
    check(sha256(Buffer.from(await download.arrayBuffer())) === hash, 'download matches original PDF SHA-256');
    await request('/api/auth/logout', 204, 'POST', { refreshToken: session.refreshToken });
  } catch {
    // Never propagate raw HTTP bodies, session secrets, or network errors.
    throw new Error(step);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await runSmoke(); }
  catch (error) { console.error('FAIL', error.message); process.exitCode = 1; }
}

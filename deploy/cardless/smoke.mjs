// Node 22+. Reuses one synthetic account per invite. No real posting, approval or submission.
import { createHash, createHmac } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { makePdf } from '../../frontend/e2e/synthetic-resume-pdf.mjs';

const local = 'http://127.0.0.1:18184';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const profile = {
  fullName: 'Synthetic Test Candidate', graduationYear: 2028, location: 'Remote',
  preferredRoles: ['Backend Intern'], preferredLocations: ['Remote'], jobType: 'Internship'
};

export async function smoke({
  origin = process.env.RENDER_ORIGIN ?? local, invite = process.env.CARDLESS_INVITE,
  verifyOnly = false, send = fetch, report = console.log
} = {}) {
  if (origin !== local && !/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.onrender\.com$/.test(origin))
    throw new Error('Expected isolated local endpoint or a single HTTPS Render service origin');
  if (!invite || invite.length < 32) throw new Error('Missing or invalid CARDLESS_INVITE');

  const derive = label => createHmac('sha256', invite).update('cardless-smoke:' + label).digest('hex');
  const email = 'cardless-smoke-' + derive('email').slice(0, 16) + '@example.test';
  const credentials = { email, password: 'Test!2' + derive('password') };
  let token;
  let step;
  function check(ok, name) {
    step = name;
    if (!ok) throw new Error(name);
    report('PASS', name);
  }
  async function call(path, method = 'GET', body, expected = [200]) {
    step = method + ' ' + path;
    if (verifyOnly && method !== 'GET' && !['/api/auth/login', '/api/auth/logout'].includes(path))
      throw new Error('Missing persisted fixture');
    const headers = token ? { Authorization: 'Bearer ' + token } : {};
    if (path === '/api/auth/register') headers['X-ApplyPilot-Invite'] = invite;
    if (body !== undefined && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    const response = await send(origin + path, {
      method, headers, body, redirect: 'error', signal: AbortSignal.timeout(120_000)
    });
    check(expected.includes(response.status), step + ' HTTP ' + response.status);
    return response;
  }
  const get = async path => (await call(path)).json();
  const create = async (path, body) => (await call(path, 'POST', body, [201])).json();
  const logout = refreshToken => call('/api/auth/logout', 'POST', { refreshToken }, [204]);
  try {
    const live = await call('/api/live');
    check(live.headers.get('X-ApplyPilot-Environment') === 'cardless-synthetic', 'synthetic environment marker');
    check((await get('/api/health')).status === 'UP', 'API dependencies');
    check((await (await call('/')).text()).includes('id="root"'), 'React HTML shell');
    await call('/api/resumes', 'GET', undefined, [401]);
    if (!verifyOnly) {
      const registration = await call('/api/auth/register', 'POST', credentials, [201, 409]);
      if (registration.status === 201) await logout((await registration.json()).refreshToken);
    }
    const session = await (await call('/api/auth/login', 'POST', credentials)).json();
    check(session.email === email && session.accessToken && session.refreshToken, 'synthetic session');
    token = session.accessToken;
    const settings = await get('/api/agent/settings');
    check(settings.autoSubmissionEnabled === false && settings.realSubmissionEnabled === false,
      'automated submission disabled');
    if (!verifyOnly && !(await get('/api/profile')).fullName) await call('/api/profile', 'PUT', profile);
    const saved = await get('/api/profile');
    check(saved.fullName === profile.fullName && saved.graduationYear === 2028, 'synthetic profile');

    const pdf = makePdf();
    let [resume] = await get('/api/resumes');
    if (!resume && !verifyOnly) {
      const form = new FormData();
      form.append('file', new Blob([pdf], { type: 'application/pdf' }), 'synthetic.pdf');
      resume = await create('/api/resumes', form);
    }
    check(resume?.sha256 === hash(pdf) && resume.size === pdf.length, 'synthetic PDF metadata');
    const path = '/api/resumes/' + resume.id;
    const versions = await get(path + '/versions');
    const version = n => versions.find(item => item.version === n);
    check(version(1)?.extractedText?.includes('Student Task Tracker'), 'worker parsed fictional coursework');
    const jobs = await get('/api/jobs');
    const bundles = await get('/api/bundles');
    const apps = await get('/api/applications');
    let exported = version(3);
    for (const company of ['Synthetic Alpha', 'Synthetic Beta']) {
      const jobUrl = 'https://example.test/cardless/' + company.split(' ')[1];
      const title = 'Backend Intern';
      const description = 'Fictional listing. Graduation between 2027 and 2029. Required: Java, Spring Boot, SQL, Docker.';
      const job = jobs.find(j => j.jobUrl === jobUrl) ?? await create('/api/jobs', {
        title, company, location: 'Remote', jobUrl, description, source: 'Synthetic fixture', jobType: 'Internship'
      });
      const match = await get('/api/jobs/' + job.id + '/match');
      check(match.eligibilityStatus === 'ELIGIBLE' && match.matchingRequirements.includes('Java') &&
        match.missingRequirements.includes('Docker'), 'graduation eligibility and evidence-based skill gap');
      if (!exported) {
        const tailored = version(2) ?? await create(path + '/versions/1/tailor', { jobDescription: description, targetRole: title });
        check(tailored.structuredData?.tailored && !tailored.extractedText.includes('Docker'), 'tailoring omits unsupported skill');
        exported = await create(path + '/versions/2/export?format=pdf', {});
      }
      check(exported.version === 3 && exported.structuredData?.targetRole === title &&
        exported.extractedText.includes('Student Task Tracker') && !exported.extractedText.includes('Docker'),
        'tailored version retained synthetic evidence');
      const answer = 'My fictional coursework includes Student Task Tracker.';
      const evidence = { resumeId: resume.id, version: exported.version, sha256: exported.sha256 };
      const bundle = bundles.find(b => b.jobId === job.id) ?? await create('/api/bundles', {
        jobId: job.id, resumeId: resume.id, resumeVersionNumber: exported.version,
        applicationAnswers: [{ question: 'Describe your coursework.', answer, evidence: [evidence] }]
      });
      check(bundle.status === 'DRAFT' && bundle.resumeId === resume.id &&
        bundle.resumeVersionNumber === exported.version, 'draft linked to exact tailored file');
      if (!apps.some(a => a.job_id === job.id))
        await create('/api/applications', { jobId: job.id, bundleId: bundle.id, status: 'SAVED' });
      const history = (await get('/api/applications')).find(a => a.job_id === job.id);
      let answers = history?.answer_snapshot?.value ?? history?.answer_snapshot;
      if (typeof answers === 'string') answers = JSON.parse(answers);
      check(history?.status === 'SAVED' && !history.applied_at && history.bundle_id === bundle.id &&
        history.resume_id === resume.id && history.resume_version_number === exported.version &&
        answers?.[0]?.answer === answer && answers[0].evidence[0].sha256 === exported.sha256,
        company + ' saved history and answer snapshot');
    }
    const dashboard = await get('/api/applications/dashboard');
    check(dashboard.total === 2 && dashboard.byStatus.SAVED === 2, 'two saved records, no submissions');
    for (const [suffix, digest] of [['/download', hash(pdf)], ['/versions/3/download', exported.sha256]]) {
      const bytes = Buffer.from(await (await call(path + suffix)).arrayBuffer());
      check(bytes.subarray(0, 5).toString('ascii') === '%PDF-' && hash(bytes) === digest,
        suffix + ' PDF signature and SHA-256 ' + digest);
    }
    await logout(session.refreshToken);
  } catch {
    // Never echo API bodies, credentials, network errors or session tokens.
    throw new Error(step);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length > 3 || (process.argv[2] && process.argv[2] !== '--verify-only'))
      throw new Error('Usage: node deploy/cardless/smoke.mjs [--verify-only]');
    await smoke({ verifyOnly: process.argv[2] === '--verify-only' });
  } catch (error) {
    console.error('FAIL', error.message);
    process.exitCode = 1;
  }
}

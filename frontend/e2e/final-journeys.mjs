import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const api = process.env.APPLYPILOT_API ?? 'http://localhost:8081/api';
const artifactDir = join(process.cwd(), '..', '..', 'QA_ARTIFACTS');
const output = join(artifactDir, `candidate-journeys-${new Date().toISOString().replaceAll(':', '').replaceAll('.', '-')}.json`);
const journeys = [];
await mkdir(artifactDir, { recursive: true });

function pdf(label) {
  const text = `Synthetic Journey ${label}. Fictional candidate. Verified skills: Java, Spring Boot, SQL. Fictional project: student task tracker.`;
  const words = text.split('. ');
  const content = `BT /F1 12 Tf 50 750 Td (${words[0]}. ) Tj 0 -20 Td (${words[1]}. ) Tj 0 -20 Td (${words[2]}. ) Tj 0 -20 Td (${words[3]}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`
  ];
  let value = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(value)); value += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(value); value += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach(offset => { value += `${String(offset).padStart(10, '0')} 00000 n \n`; });
  value += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(value, 'ascii');
}

async function call(path, { method = 'GET', token, body, form, raw = false, timeout = 120_000 } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${api}${path}`, { method, headers, body: form ?? (body === undefined ? undefined : JSON.stringify(body)), signal: AbortSignal.timeout(timeout) });
  const bytes = Buffer.from(await response.arrayBuffer());
  let data = null;
  if (!raw) { try { data = bytes.length ? JSON.parse(bytes.toString('utf8')) : null; } catch { data = bytes.toString('utf8'); } }
  return { status: response.status, data, bytes, headers: response.headers };
}

async function must(path, options = {}, expected = [200, 201, 204]) {
  const result = await call(path, options);
  if (!expected.includes(result.status)) throw new Error(`${options.method ?? 'GET'} ${path} returned HTTP ${result.status}`);
  return result;
}

function digest(bytes) { return createHash('sha256').update(bytes).digest('hex'); }

async function runJourney(number) {
  const tag = randomUUID();
  const email = `qa-final-journey-${number}-${tag}@example.test`;
  const password = randomBytes(32).toString('base64url');
  let auth = await must('/auth/register', { method: 'POST', body: { email, password } }, [201]);
  let token = auth.data.accessToken;
  const record = { journey: number, candidate: 'synthetic', blockers: [], steps: [] };
  const step = (name, status, evidence) => record.steps.push({ name, status, evidence });

  await must('/profile', { method: 'PUT', token, body: {
    fullName: `Synthetic Journey ${number}`, phone: null, location: 'Synthetic City', graduationYear: 2028,
    linkedinUrl: null, githubUrl: null, portfolioUrl: null,
    preferredRoles: ['Java Backend Intern'], preferredLocations: ['Remote'], jobType: 'Internship', salaryPreference: null
  } });
  const profile = await must('/profile', { token });
  if (profile.data.fullName !== `Synthetic Journey ${number}` || profile.data.graduationYear !== 2028) throw new Error('Profile confirmation did not persist the fictional values.');
  step('registration_profile_confirmation', 'PASS', { http: [201, 200], graduationYear: profile.data.graduationYear });

  const original = pdf(number);
  const form = new FormData(); form.append('file', new File([original], `synthetic-journey-${number}.pdf`, { type: 'application/pdf' }));
  const resume = (await must('/resumes', { method: 'POST', token, form }, [201])).data;
  const expectedOriginalHash = digest(original);
  if (resume.sha256 !== expectedOriginalHash) throw new Error('Uploaded resume SHA-256 differs from source bytes.');
  const versions = (await must(`/resumes/${resume.id}/versions`, { token })).data;
  const source = versions.find(item => item.version === 1);
  if (!source?.extractedText) throw new Error('Document worker did not produce extracted resume evidence.');
  if (!source.extractedText.includes('Java') || !source.extractedText.includes('task tracker')) throw new Error('Synthetic resume evidence did not parse as expected.');
  step('resume_upload_parse_and_primary_hash', 'PASS', { http: [201, 200], resumeId: resume.id, version: 1, sha256: expectedOriginalHash, parsedEvidence: 'fictional Java/Spring/SQL task-tracker text' });

  let discovery = await must('/jobs/discover', { method: 'POST', token, body: { query: 'internship' } });
  let listing = discovery.data.jobs?.find(job => job.title && /\b(intern|graduate)\b/i.test(job.title) && job.applicationUrl && job.description);
  if (!listing) {
    discovery = await must('/jobs/discover', { method: 'POST', token, body: { query: 'intern' } });
    listing = discovery.data.jobs?.find(job => job.title && /\b(intern|graduate)\b/i.test(job.title) && job.applicationUrl && job.description);
  }
  let job;
  if (listing) {
    job = (await must('/jobs', { method: 'POST', token, body: {
      title: listing.title, company: listing.company || null, location: listing.location || null,
      jobUrl: listing.applicationUrl, description: listing.description,
      source: `${discovery.data.source} public feed`, jobType: /\bintern(?:ship)?\b/i.test(listing.title) ? 'Internship' : null
    } }, [201])).data;
    step('public_job_discovery', 'PASS', { source: discovery.data.source, retrievedAt: discovery.data.retrievedAt, title: listing.title, applicationUrl: listing.applicationUrl });
  } else {
    record.blockers.push(`Live public discovery returned no usable Java posting for journey ${number} (source=${discovery.data.source}; results=${discovery.data.jobs?.length ?? 0}). The remaining flow uses a clearly labeled synthetic job fixture.`);
    job = (await must('/jobs', { method: 'POST', token, body: { title: `Synthetic Java Backend Intern ${number}`, company: 'Synthetic QA Company', location: 'Remote', jobUrl: `https://example.test/synthetic-job/${tag}`, description: 'Synthetic fixture only. Required: Java, Spring Boot, SQL. Eligibility details are intentionally unspecified.', source: 'Synthetic QA fallback (not a real job)', jobType: 'Internship', requiredSkills: ['Java', 'Spring Boot', 'SQL'], preferredSkills: ['Docker'] } }, [201])).data;
    step('public_job_discovery', 'BLOCKED', { source: discovery.data.source, retrievedAt: discovery.data.retrievedAt, resultCount: discovery.data.jobs?.length ?? 0, fallbackJobId: job.id, realJobClaimed: false });
  }
  const match = (await must(`/jobs/${job.id}/match`, { token })).data;
  if (!['ELIGIBLE', 'NOT_ELIGIBLE', 'UNKNOWN'].includes(match.eligibilityStatus) || !Array.isArray(match.missingRequirements)) throw new Error('Matching/eligibility result was malformed.');
  step('matching_eligibility', 'PASS', { http: [200, 201, 200], jobId: job.id, title: job.title, eligibility: match.eligibilityStatus, matched: match.matchingRequirements, missing: match.missingRequirements });

  const reviewText = `${source.extractedText}\nCandidate-confirmed synthetic profile: Java, Spring Boot, SQL.`;
  const review = (await must(`/resumes/${resume.id}/versions/1/review`, { method: 'POST', token, body: { extractedText: reviewText, structuredData: source.structuredData ?? {}, evidence: source.evidence ?? [] } }, [201])).data;
  const afterReview = (await must(`/resumes/${resume.id}/download`, { token, raw: true })).bytes;
  if (digest(afterReview) !== expectedOriginalHash) throw new Error('Primary original resume bytes changed after creating a review version.');
  const tailored = (await must(`/resumes/${resume.id}/versions/${review.version}/tailor`, { method: 'POST', token, body: { jobDescription: job.description, targetRole: job.title } }, [201])).data;
  const tailoredBytes = (await must(`/resumes/${resume.id}/versions/${tailored.version}/download`, { token, raw: true })).bytes;
  const tailoredHash = digest(tailoredBytes);
  const exported = (await must(`/resumes/${resume.id}/versions/${tailored.version}/export?format=pdf`, { method: 'POST', token, body: {} }, [201])).data;
  const exportedBytes = (await must(`/resumes/${resume.id}/versions/${exported.version}/download`, { token, raw: true })).bytes;
  const exportedHash = digest(exportedBytes);
  if (!exportedBytes.subarray(0, 5).toString('ascii').startsWith('%PDF-') || exportedHash !== exported.sha256) throw new Error('Exported tailored PDF signature or hash did not match version metadata.');
  const originalAgain = (await must(`/resumes/${resume.id}/download`, { token, raw: true })).bytes;
  if (digest(originalAgain) !== expectedOriginalHash) throw new Error('Primary original resume hash changed during tailoring/export.');
  step('review_tailor_export_hash_integrity', 'PASS', { sourceVersion: 1, reviewedVersion: review.version, tailoredVersion: tailored.version, exportedVersion: exported.version, originalSha256BeforeAfter: [expectedOriginalHash, digest(originalAgain)], tailoredSha256: tailoredHash, exportedPdfSha256: exportedHash, pdfSignature: exportedBytes.subarray(0, 5).toString('ascii') });

  const answers = [{ question: 'Why this role?', answer: `Synthetic response ${number}, based only on the fictional task-tracker evidence.`, evidence: [{ resumeId: resume.id, version: exported.version, sha256: exportedHash, excerpt: 'Fictional student task tracker; Java, Spring Boot, SQL.' }] }];
  const bundle = (await must('/bundles', { method: 'POST', token, body: { jobId: job.id, resumeId: resume.id, resumeVersionNumber: exported.version, jobUrl: job.jobUrl, coverLetterText: `Synthetic cover note ${number}`, notes: 'QA fixture only', applicationAnswers: answers } }, [201])).data;
  const ready = (await must(`/bundles/${bundle.id}`, { method: 'PATCH', token, body: { status: 'READY', resumeId: resume.id, resumeVersionNumber: exported.version, applicationAnswers: answers, resumeVersionApproved: true } })).data;
  if (ready.status !== 'READY' || ready.resumeId !== resume.id || ready.resumeVersionNumber !== exported.version) throw new Error('Candidate-approved READY bundle did not retain the selected resume version.');
  const application = (await must('/applications', { method: 'POST', token, body: { jobId: job.id, bundleId: bundle.id, status: 'SAVED', notes: 'Synthetic candidate journey; no employer submission.' } }, [201])).data;
  if (application.resume_id !== resume.id || application.resume_version_number !== exported.version || JSON.stringify(application.answer_snapshot).indexOf(`Synthetic response ${number}`) < 0) throw new Error('Application did not snapshot the exact resume and answers.');
  step('candidate_approval_application_snapshot', 'PASS', { bundleId: bundle.id, applicationId: application.id, bundleStatus: ready.status, resumeId: application.resume_id, resumeVersion: application.resume_version_number, answerSnapshotMatches: true, status: application.status });

  // This is a synthetic candidate confirmation of a simulated event only; no employer site is contacted.
  await must(`/applications/${application.id}`, { method: 'PATCH', token, body: { status: 'APPLIED', candidateConfirmedApplied: true, notes: 'SIMULATED QA confirmation; no application was submitted externally.' } });
  await must(`/bundles/${bundle.id}`, { method: 'PATCH', token, body: { status: 'SUBMITTED_BY_CANDIDATE' } });
  const conversation = (await must('/conversations', { method: 'POST', token, body: { title: `Synthetic historical resume QA ${number}` } }, [201])).data;
  const historyMessage = await must(`/conversations/${conversation.id}/messages`, { method: 'POST', token, body: { content: `Show the exact historical resume version recorded for application ${application.id}.` } });
  const history = historyMessage.data.toolExecutions?.find(item => item.toolName === 'get_resume_versions')?.result;
  if (!Array.isArray(history) || history.length !== 1 || history[0].resumeId !== resume.id || history[0].version !== exported.version || history[0].sha256 !== exportedHash) throw new Error('Chat historical resume retrieval did not return the exact confirmed application version.');

  const secondJob = (await must('/jobs', { method: 'POST', token, body: { title: `Synthetic reuse role ${number}`, company: 'Synthetic Reuse Lab', location: 'Remote', jobUrl: `https://example.test/reuse/${tag}`, description: 'Fictional testing role: Java, Spring Boot, SQL.', source: 'Synthetic QA reuse fixture', requiredSkills: ['Java'], preferredSkills: ['Spring Boot', 'SQL'] } }, [201])).data;
  const secondAnswers = [{ question: 'Why this role?', answer: `Separate synthetic reuse answer ${number}.`, evidence: [{ resumeId: resume.id, version: exported.version, sha256: exportedHash }] }];
  const reused = (await must('/bundles', { method: 'POST', token, body: { jobId: secondJob.id, resumeId: resume.id, resumeVersionNumber: exported.version, applicationAnswers: secondAnswers, notes: 'Synthetic exact-version reuse QA.' } }, [201])).data;
  await must(`/bundles/${reused.id}`, { method: 'PATCH', token, body: { status: 'READY', resumeId: resume.id, resumeVersionNumber: exported.version, applicationAnswers: secondAnswers, resumeVersionApproved: true } });
  const reusedApp = (await must('/applications', { method: 'POST', token, body: { jobId: secondJob.id, bundleId: reused.id, status: 'SAVED', notes: 'Synthetic test only.' } }, [201])).data;
  const downloadedReuse = (await must(`/resumes/${resume.id}/versions/${exported.version}/download`, { token, raw: true })).bytes;
  if (digest(downloadedReuse) !== exportedHash || reusedApp.resume_version_number !== exported.version || reusedApp.job_id === application.job_id) throw new Error('Resume reuse did not preserve the exact file and separate application.');
  step('historical_retrieval_reuse_and_simulated_submission', 'PASS', { applicationId: application.id, historyTool: 'get_resume_versions', historySha256: history[0].sha256, simulatedConfirmation: true, employerSubmission: false, reusedApplicationId: reusedApp.id, reusedResumeVersion: reusedApp.resume_version_number, reusedFileSha256: digest(downloadedReuse), reusedForDifferentJob: true });

  execFileSync('docker', ['restart', 'applypilot-api-1'], { stdio: 'ignore', timeout: 45_000 });
  const deadline = Date.now() + 90_000;
  let readyApi = false;
  while (Date.now() < deadline) {
    try { readyApi = (await fetch(`${api}/health`, { signal: AbortSignal.timeout(4000) })).status === 200; } catch { readyApi = false; }
    if (readyApi) break;
    await new Promise(resolve => setTimeout(resolve, 2500));
  }
  if (!readyApi) throw new Error('Primary API did not become ready after its container-only restart.');
  auth = await must('/auth/login', { method: 'POST', body: { email, password } }, [200]); token = auth.data.accessToken;
  const persisted = (await must('/applications', { token })).data;
  const persistedFirst = persisted.find(item => item.id === application.id);
  const persistedSecond = persisted.find(item => item.id === reusedApp.id);
  const afterRestartFile = (await must(`/resumes/${resume.id}/versions/${exported.version}/download`, { token, raw: true })).bytes;
  const afterRestartOriginal = (await must(`/resumes/${resume.id}/download`, { token, raw: true })).bytes;
  let persistedAnswers = persistedFirst?.answer_snapshot;
  if (persistedAnswers && typeof persistedAnswers === 'object' && !Array.isArray(persistedAnswers) && typeof persistedAnswers.value === 'string') {
    try { persistedAnswers = JSON.parse(persistedAnswers.value); } catch { persistedAnswers = null; }
  }
  if (typeof persistedAnswers === 'string') { try { persistedAnswers = JSON.parse(persistedAnswers); } catch { persistedAnswers = null; } }
  const persistenceChecks = {
    firstApplicationFound: Boolean(persistedFirst), secondApplicationFound: Boolean(persistedSecond),
    resumeVersion: persistedFirst?.resume_version_number, expectedResumeVersion: exported.version,
    answerSnapshotMatches: Array.isArray(persistedAnswers) && persistedAnswers[0]?.answer === answers[0].answer,
    exportedFileHashMatches: digest(afterRestartFile) === exportedHash,
    originalFileHashMatches: digest(afterRestartOriginal) === expectedOriginalHash
  };
  if (Object.values(persistenceChecks).some(value => value === false) || persistenceChecks.resumeVersion !== persistenceChecks.expectedResumeVersion)
    throw new Error(`Database/file persistence failed after API-only restart: ${JSON.stringify(persistenceChecks)}`);
  step('api_restart_persistence', 'PASS', { loginHttp: 200, applicationsSurvived: [application.id, reusedApp.id], historicalResumeSha256: digest(afterRestartFile), expectedHistoricalSha256: exportedHash, originalResumeSha256: digest(afterRestartOriginal), expectedOriginalSha256: expectedOriginalHash, databaseOrResumeVolumesRestarted: false });

  record.status = record.blockers.length ? 'BLOCKED' : 'PASS';
  return record;
}

const journeyCount = Math.max(1, Math.min(3, Number(process.env.QA_JOURNEY_COUNT ?? 3)));
for (let n = 1; n <= journeyCount; n++) {
  try { const result = await runJourney(n); journeys.push(result); }
  catch (error) { journeys.push({ journey: n, candidate: 'synthetic', status: 'FAIL', error: error instanceof Error ? error.message : 'Unknown failure', steps: [] }); }
  await writeFile(output, JSON.stringify({ status: journeys.every(item => item.status === 'PASS') ? 'IN_PROGRESS' : 'FAIL', completedJourneys: journeys.length, journeys }, null, 2));
  console.log(`journey ${n}: ${journeys.at(-1).status}`);
}
const status = journeys.length === journeyCount && journeys.every(item => ['PASS', 'BLOCKED'].includes(item.status))
  ? journeys.some(item => item.status === 'BLOCKED') ? 'BLOCKED' : 'PASS'
  : 'FAIL';
await writeFile(output, JSON.stringify({ status, completedJourneys: journeys.length, journeys }, null, 2));
console.log(JSON.stringify({ status, completedJourneys: journeys.length, report: output }));
if (status !== 'PASS') process.exitCode = 1;

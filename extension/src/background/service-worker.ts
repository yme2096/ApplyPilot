import { ApplicationBundleData, CandidateProfile } from '../types';
import { hasExactResumeDownloadPath } from '../resume-version';

const API_BASE = 'http://localhost:8081/api';
const SESSION_KEYS = ['accessToken', 'refreshToken', 'email'];

// Restrict all traffic carrying candidates' credentials or saved answers to the configured API.
const apiFetch = (url:string, init:RequestInit) => fetch(url,{signal:AbortSignal.timeout(120000),...init,redirect:'error'});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('popup.html')) {
    sendResponse({success:false, error:'Open ApplyPilot to authorize this action.'});
    return false;
  }
  const handlers: Record<string, () => Promise<unknown>> = {
    LOGIN: () => handleLogin(message.email, message.password),
    LOGOUT: () => handleLogout(),
    GET_AUTH_STATUS: () => handleGetAuthStatus(),
    FETCH_PROFILE: () => handleFetchProfile(),
    FETCH_BUNDLES: () => handleFetchBundles(),
    GET_APPROVED_RESUME: () => handleGetApprovedResume(message.bundleId),
    CHECK_REVIEW: () => checkReview(message.bundle),
    CONFIRM_BUNDLE: () => confirmBundle(message.bundle,message.candidateConfirmed),
    SYNC_BUNDLE_STATUS: () => handleUpdateBundleStatus(message.bundleId, message.status)
  };
  const handler = handlers[message.type];
  if (!handler) {
    sendResponse({ success: false, error: 'Unsupported ApplyPilot action.' });
    return false;
  }
  handler().then(sendResponse).catch(() => sendResponse({ success: false, error: 'ApplyPilot could not complete that request.' }));
  return true;
});

async function handleLogin(email: string, password: string): Promise<{ success: boolean; error?: string }> {
  try {
    const response = await apiFetch(`${API_BASE}/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    if (!response.ok) return { success: false, error: response.status === 401 ? 'Email or password was not accepted.' : 'ApplyPilot could not sign you in.' };
    const session = await response.json();
    if (!session.accessToken || !session.refreshToken || !session.email) return {success:false,error:'Incomplete session. Retry sign-in.'};
    await chrome.storage.session.set({ accessToken: session.accessToken, refreshToken: session.refreshToken, email: session.email });
    return { success: true };
  } catch {
    return { success: false, error: 'Cannot reach ApplyPilot. Allow time for the service to wake, then try again.' };
  }
}

async function handleLogout(): Promise<{ success: boolean }> {
  const session = await chrome.storage.session.get(['refreshToken']);
  if (session.refreshToken) {
    try {
      await apiFetch(`${API_BASE}/auth/logout`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: session.refreshToken })
      });
    } catch { /* Local sign-out still clears the browser session when the API is offline. */ }
  }
  await chrome.storage.session.remove(SESSION_KEYS);
  return { success: true };
}

async function handleGetAuthStatus(): Promise<{ authenticated: boolean; email?: string }> {
  const session = await chrome.storage.session.get(SESSION_KEYS);
  if (session.accessToken) { try { await authenticatedFetch('/system/contacts/CHROME_EXTENSION',{method:'POST'}); } catch {} }
  return { authenticated: Boolean(session.accessToken), email: session.email };
}

let refreshing: Promise<string | undefined> | undefined;
async function refreshAccess(): Promise<string | undefined> {
  if (!refreshing) refreshing = (async () => {
    const session = await chrome.storage.session.get(['refreshToken']);
    if (!session.refreshToken) return undefined;
    try {
      const response = await apiFetch(`${API_BASE}/auth/refresh`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: session.refreshToken })
      });
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) await chrome.storage.session.remove(SESSION_KEYS);
        return undefined;
      }
      const next = await response.json();
      if (!next.accessToken || !next.refreshToken) return undefined;
      await chrome.storage.session.set({accessToken:next.accessToken,refreshToken:next.refreshToken,email:next.email});
      return next.accessToken as string;
    } catch { return undefined; }
  })().finally(() => { refreshing = undefined; });
  return refreshing;
}
async function authenticatedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const session = await chrome.storage.session.get(['accessToken']);
  if (!session.accessToken) throw new Error('SESSION_MISSING');
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${session.accessToken}`);
  const response = await apiFetch(`${API_BASE}${path}`, { ...init, headers });
  if (response.status !== 401) return response;
  const access = await refreshAccess();
  if (!access) return response;
  headers.set('Authorization', `Bearer ${access}`);
  return apiFetch(`${API_BASE}${path}`, { ...init, headers });
}

async function closedJobs(): Promise<Set<string>> {
  const response=await authenticatedFetch('/applications');
  if(!response.ok) throw new Error('History unavailable');
  const rows=await response.json();
  return new Set(rows.filter((row:any)=>row.applied_at ||
    ['APPLIED','SHORTLISTED','INTERVIEW','REJECTED','OFFER','WITHDRAWN'].includes(row.status))
    .map((row:any)=>row.job_id));
}

async function handleFetchProfile(): Promise<{ success: boolean; profile?: CandidateProfile; error?: string }> {
  try {
    const [profileResp, skillsResp, educationResp, experienceResp, projectResp] = await Promise.all([
      authenticatedFetch('/profile'), authenticatedFetch('/profile/records/skills'),
      authenticatedFetch('/profile/records/education'), authenticatedFetch('/profile/records/experience'),
      authenticatedFetch('/profile/records/projects')
    ]);
    if ([profileResp, skillsResp, educationResp, experienceResp, projectResp].some((r) => r.status === 401)) {
      await handleLogout();
      return { success: false, error: 'Your session expired. Sign in again.' };
    }
    if ([profileResp, skillsResp, educationResp, experienceResp, projectResp].some((r) => !r.ok)) {
      return { success: false, error: 'Could not load verified profile records. Retry before filling.' };
    }
    const [base, skills, education, experience, projects] = await Promise.all([
      profileResp.json(), skillsResp.json(), educationResp.json(), experienceResp.json(), projectResp.json()
    ]);
    const session = await chrome.storage.session.get(['email']);
    const profile: CandidateProfile = {
      ...base,
      email: session.email,
      skills: skills.filter((row: any) => row.verified === true).map((row: any) => String(row.name)),
      education: education.map((row: any) => ({
        institution: row.institution, degree: row.degree, fieldOfStudy: row.field_of_study,
        graduationYear: row.graduation_year == null ? undefined : Number(row.graduation_year)
      })),
      experience: experience.map((row: any) => ({
        company: row.company, title: row.title, description: row.description,
        startDate: row.start_date, endDate: row.end_date
      })),
      projects: projects.map((row: any) => ({ name: row.name, description: row.description, technologies: row.technologies }))
    };
    return { success: true, profile };
  } catch (error) {
    return { success: false, error: error instanceof Error && error.message === 'SESSION_MISSING'
      ? 'Sign in to load your verified profile.' : 'ApplyPilot could not load your profile. Check your connection and retry.' };
  }
}

async function handleFetchBundles(): Promise<{ success: boolean; bundles: ApplicationBundleData[]; error?: string }> {
  try {
    const response = await authenticatedFetch('/bundles');
    if (response.status === 401) {
      await handleLogout();
      return { success: false, bundles: [], error: 'Your session expired. Sign in again.' };
    }
    if (!response.ok) return { success: false, bundles: [], error: 'Could not load application bundles.' };
    const closed=await closedJobs();
    return { success: true, bundles:(await response.json() as ApplicationBundleData[]).filter(bundle=>!closed.has(bundle.jobId)) };
  } catch {
    return { success: false, bundles: [], error: 'Cannot reach ApplyPilot. Check your connection and retry.' };
  }
}

async function handleGetApprovedResume(bundleId: string): Promise<{ success: boolean; jobUrl?:string; bundleId?: string; resumeId?: string; version?: number; filename?: string; mimeType?: string; bytesBase64?: string; error?: string }> {
  try {
    const response = await authenticatedFetch('/bundles');
    if (response.status === 401) {
      await handleLogout();
      return { success: false, error: 'Your session expired. Sign in again.' };
    }
    if (!response.ok) return { success: false, error: 'Could not verify the selected application bundle.' };
    const bundles = await response.json() as ApplicationBundleData[];
    const bundle = bundles.find((item) => item.id === bundleId);
    if (!bundle || !['READY', 'IN_REVIEW'].includes(bundle.status) || !bundle.resumeId || !Number.isInteger(bundle.resumeVersionNumber) || !bundle.resumeDownloadUrl) {
      return { success: false, error: 'This reviewed bundle does not identify an exact approved resume version.' };
    }
    if (!hasExactResumeDownloadPath(bundle)) return { success: false, error: 'Resume version reference did not match the selected bundle.' };
    if (bundles.some(b=>b.jobId===bundle.jobId && b.status==='SUBMITTED_BY_CANDIDATE') ||
        !(await checkReview(bundle)).success) return {success:false,error:'Review paused, already submitted or changed. Check your pending bundles.'};
    const fileResponse = await authenticatedFetch(bundle.resumeDownloadUrl.slice('/api'.length), { signal: AbortSignal.timeout(20000) });
    if (fileResponse.status === 401) {
      await handleLogout();
      return { success: false, error: 'Your session expired. Sign in again.' };
    }
    if (!fileResponse.ok) return { success: false, error: 'The exact approved resume file could not be retrieved.' };
    const mimeType = fileResponse.headers.get('content-type')?.split(';')[0].trim().toLowerCase() || '';
    if (!['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'].includes(mimeType)) {
      return { success: false, error: 'The selected resume version is not a supported PDF or DOCX file.' };
    }
    const filename = fileResponse.headers.get('content-disposition')?.match(/filename="?([^";]+)"?/i)?.[1] || `resume-v${bundle.resumeVersionNumber}.${mimeType === 'application/pdf' ? 'pdf' : 'docx'}`;
    const bytes = await fileResponse.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength > 15 * 1024 * 1024) return { success: false, error: 'Resume file is empty or exceeds the 15 MB attachment limit.' };
    const signature = new Uint8Array(bytes,0,Math.min(bytes.byteLength,5));
    if (mimeType === 'application/pdf' ? String.fromCharCode(...signature)!=='%PDF-' : signature[0]!==80 || signature[1]!==75)
      return {success:false,error:'The approved file did not match its format.'};
    return { success: true, jobUrl:bundle.jobUrl, bundleId: bundle.id, resumeId: bundle.resumeId, version: bundle.resumeVersionNumber, filename, mimeType, bytesBase64: encodeBase64(bytes) };
  } catch (error) {
    return { success: false, error: error instanceof DOMException && error.name === 'TimeoutError' ? 'Resume retrieval timed out. Retry when ApplyPilot is available.' : 'Could not retrieve the exact resume version. Check your connection and retry.' };
  }
}

function encodeBase64(bytes: ArrayBuffer): string {
  const data = new Uint8Array(bytes);
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < data.length; offset += chunkSize) {
    binary += String.fromCharCode(...data.subarray(offset, Math.min(offset + chunkSize, data.length)));
  }
  return btoa(binary);
}

async function handleUpdateBundleStatus(bundleId: string, status: string): Promise<{ success: boolean; error?: string }> {
  if (status !== 'IN_REVIEW') {
    return { success: false, error: 'That application state can only be recorded from ApplyPilot.' };
  }
  try {
    const response = await authenticatedFetch(`/bundles/${encodeURIComponent(bundleId)}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status })
    });
    if (response.status === 401) {
      await handleLogout();
      return { success: false, error: 'Your session expired. Sign in again.' };
    }
    return response.ok ? { success: true } : { success: false, error: 'Application status was not updated.' };
  } catch {
    return { success: false, error: 'Cannot reach ApplyPilot to update application status.' };
  }
}

async function checkReview(selected: ApplicationBundleData) {
  const [state, current, closed] = await Promise.all([
    authenticatedFetch('/agent/bridge-state'),
    authenticatedFetch('/bundles/' + encodeURIComponent(selected.id)),closedJobs()
  ]);
  if (!state.ok || !current.ok) return {success:false,error:'Could not recheck approval. Reopen the extension and sign in.'};
  if ((await state.json()).reviewAllowed !== true)
    return {success:false,error:'ApplyPilot is paused or stopped. Resume before preparing this form.'};
  const fresh = await current.json() as ApplicationBundleData;
  if (closed.has(fresh.jobId) || !['READY','IN_REVIEW'].includes(fresh.status) || fresh.resumeId !== selected.resumeId ||
      fresh.resumeVersionNumber !== selected.resumeVersionNumber || !hasExactResumeDownloadPath(fresh) ||
      fresh.jobUrl !== selected.jobUrl || fresh.jobId !== selected.jobId ||
      fresh.coverLetterText !== selected.coverLetterText ||
      JSON.stringify(fresh.applicationAnswers) !== JSON.stringify(selected.applicationAnswers) ||
      JSON.stringify(fresh.certificationsSnapshot) !== JSON.stringify(selected.certificationsSnapshot))
    return {success:false,error:'This bundle changed. Reopen ApplyPilot and review the new version.'};
  return {success:true};
}

async function confirmBundle(bundle: ApplicationBundleData, candidateConfirmed: boolean) {
  if (candidateConfirmed !== true || !hasExactResumeDownloadPath(bundle))
    return {success:false,error:'Confirm the exact PDF and submitted answers first.'};
  const response = await authenticatedFetch('/applications/confirm-bundle', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({bundleId:bundle.id,resumeId:bundle.resumeId,resumeVersionNumber:bundle.resumeVersionNumber,
      answerSnapshot:bundle.applicationAnswers,certificationsSnapshot:bundle.certificationsSnapshot,candidateConfirmed:true})
  });
  if (!response.ok) return {success:false,error:'Confirmation could not be verified. Check your history before trying again.'};
  const saved = await response.json();
  return {success:saved.status==='APPLIED' && saved.resume_id===bundle.resumeId && saved.resume_version_number===bundle.resumeVersionNumber};
}

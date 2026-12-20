import { ApplicationBundleData, CandidateProfile } from '../types';
import { CHAT_WORKSPACE_URL, chatUrlForPublicJob, matchesBundleResume, selectableBundles } from './workflow';
import { samePostingScope } from '../posting';

document.addEventListener('DOMContentLoaded', () => { void initialize(); });

async function initialize(): Promise<void> {
  const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  el<HTMLButtonElement>('open-chat-btn')?.addEventListener('click', () => { void chrome.tabs.create({ url: CHAT_WORKSPACE_URL }); });
  const authSection = el<HTMLDivElement>('auth-section');
  const mainSection = el<HTMLDivElement>('main-section');
  const feedback = el<HTMLDivElement>('feedback');
  const loginError = el<HTMLDivElement>('login-error');
  const bundleSelect = el<HTMLSelectElement>('bundle-select');
  const autofillButton = el<HTMLButtonElement>('autofill-btn');
  const attachResumeButton = el<HTMLButtonElement>('attach-resume-btn');
  const resumeApproved = el<HTMLInputElement>('resume-approved');
  const submittedConfirmed = el<HTMLInputElement>('submitted-confirmed');
  const submittedButton = el<HTMLButtonElement>('submitted-btn');
  const resumeInfo = el<HTMLDivElement>('resume-review-info');
  let bundles: ApplicationBundleData[] = [];
  let currentTabId: number | undefined;

  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTabId = activeTab?.id;
  const jobChatUrl = chatUrlForPublicJob(activeTab?.url ?? '');
  const sendJobButton = el<HTMLButtonElement>('send-job-to-chat-btn');
  sendJobButton.disabled = !jobChatUrl;
  sendJobButton.addEventListener('click', () => {
    if (jobChatUrl) void chrome.tabs.create({ url: jobChatUrl });
  });

  // The unauthenticated view returns below, so its login handler must be bound
  // before the account-state branch.
  el<HTMLFormElement>('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    loginError.textContent = 'Connecting to ApplyPilot…';
    const email = el<HTMLInputElement>('login-email').value.trim();
    const passwordInput = el<HTMLInputElement>('login-pass');
    const result = await chrome.runtime.sendMessage({ type: 'LOGIN', email, password: passwordInput.value });
    passwordInput.value = '';
    loginError.textContent = result.success ? 'Connected. Reopen the extension to continue.' : (result.error || 'Sign in failed.');
    if (result.success) window.location.reload();
  });

  const authStatus = await chrome.runtime.sendMessage({ type: 'GET_AUTH_STATUS' });
  authSection.style.display = authStatus.authenticated ? 'none' : 'block';
  mainSection.style.display = authStatus.authenticated ? 'block' : 'none';
  if (!authStatus.authenticated) return;
  el<HTMLSpanElement>('user-email').textContent = authStatus.email || 'Candidate account';

  const profileResult = await chrome.runtime.sendMessage({ type: 'FETCH_PROFILE' });
  if (!profileResult.success) {
    feedback.textContent = profileResult.error || 'Could not load verified profile data.';
    autofillButton.disabled = true;
  }
  const candidateProfile = profileResult.success ? profileResult.profile as CandidateProfile : undefined;

  const bundleResult = await chrome.runtime.sendMessage({ type: 'FETCH_BUNDLES' });
  if (bundleResult.success && Array.isArray(bundleResult.bundles)) {
    const allBundles = bundleResult.bundles as ApplicationBundleData[];
    bundles = selectableBundles(allBundles);
    const blockedDuplicates = allBundles.filter((bundle) => bundle.status === 'READY' && allBundles.some((prior) => prior.jobId === bundle.jobId && prior.status === 'SUBMITTED_BY_CANDIDATE'));
    if (blockedDuplicates.length) feedback.textContent = 'A candidate-confirmed submission already exists for one or more jobs; those bundles are hidden to reduce duplicate applications.';
    for (const bundle of bundles) {
      const option = document.createElement('option');
      option.value = bundle.id;
      option.textContent = `${bundle.jobTitle} (${bundle.company || 'Employer'}) · resume v${bundle.resumeVersionNumber ?? 'original'}`;
      bundleSelect.appendChild(option);
    }
  } else {
    feedback.textContent = bundleResult.error || 'Could not load application bundles.';
  }

  let detectedPage: any;
  if (currentTabId == null) {
    el<HTMLDivElement>('ats-badge').textContent = 'No active webpage';
  } else {
    try {
      detectedPage = await detectActivePage(currentTabId);
      const badge = el<HTMLDivElement>('ats-badge');
      const title = el<HTMLDivElement>('job-title');
      const info = el<HTMLDivElement>('ats-info');
      if (detectedPage?.blocked) {
        badge.textContent = 'Candidate intervention required';
        info.textContent = 'Complete the verification step yourself. Reopen ApplyPilot to continue.';
        title.textContent = 'Preparation paused';
      } else if (detectedPage?.confirmed) {
        badge.textContent = 'Confirmation detected';
        title.textContent = 'Review the bundle before recording history';
        info.textContent = 'Only record the exact document and answers you personally submitted.';
      } else if (detectedPage?.detected) {
        badge.textContent = `Detected ${String(detectedPage.ats).toUpperCase()} application form`;
        badge.className = 'status-badge detected';
        title.textContent = detectedPage.jobTitle || 'Application page';
        info.textContent = `${detectedPage.fieldsCount} fields detected. Unsupported questions will be left for you.`;
      } else {
        badge.textContent = 'No supported application form detected';
        title.textContent = 'This page is not ready for field preparation';
        info.textContent = 'Open an application form on a supported public portal. Sign-in, CAPTCHA, and access restrictions are not bypassed.';
      }
    } catch {
      el<HTMLDivElement>('ats-badge').textContent = 'Form detector unavailable on this page';
      el<HTMLDivElement>('job-title').textContent = 'Unsupported or restricted page';
      el<HTMLDivElement>('ats-info').textContent = 'Reload the page and try a supported application form. ApplyPilot does not bypass access controls.';
    }
  }

  let busy = false;
  const updateReadyState = () => {
    const selected = bundles.find((bundle) => bundle.id === bundleSelect.value);
    const sameJob = samePostingScope(selected?.jobUrl,activeTab?.url);
    const hasApprovedResume = Boolean(selected?.resumeId && selected.resumeVersionNumber && resumeApproved.checked && sameJob && !busy);
    resumeInfo.textContent = selected && !sameJob
      ? 'Open this bundle’s exact employer posting before preparing the form. Other postings are blocked.'
      : selected
      ? selected.resumeId && selected.resumeVersionNumber
        ? `Selected application bundle uses resume version ${selected.resumeVersionNumber}. Attach only after reviewing this exact version.`
        : 'This bundle has no selected resume version. Choose a prepared bundle with an approved resume.'
      : 'Choose a READY bundle prepared in ApplyPilot before autofill.';
    autofillButton.disabled = !candidateProfile || !detectedPage?.detected || currentTabId == null || !hasApprovedResume;
    attachResumeButton.disabled = !detectedPage?.detected || !detectedPage?.hasResumeUpload || currentTabId == null || !hasApprovedResume;
    submittedButton.disabled = !selected || !submittedConfirmed.checked || !sameJob || !detectedPage?.confirmed || busy;
    bundleSelect.disabled = busy;
    resumeApproved.disabled = busy;
    submittedConfirmed.disabled = busy;
  };
  bundleSelect.addEventListener('change', () => {
    resumeApproved.checked = submittedConfirmed.checked = false;
    feedback.textContent = '';
    updateReadyState();
  });
  resumeApproved.addEventListener('change', updateReadyState);
  submittedConfirmed.addEventListener('change', updateReadyState);
  updateReadyState();

  const checkReview = async (bundle: ApplicationBundleData) => {
    const review = await chrome.runtime.sendMessage({type:'CHECK_REVIEW',bundle});
    if (!review?.success) throw new Error(review?.error || 'Approval could not be rechecked.');
  };
  attachResumeButton.addEventListener('click', async () => {
    const selected = bundles.find((bundle) => bundle.id === bundleSelect.value);
    if (!selected || currentTabId == null || !resumeApproved.checked) return;
    busy=true; updateReadyState();
    feedback.textContent = `Retrieving the exact resume version ${selected.resumeVersionNumber}…`;
    try {
      await checkReview(selected);
      const file = await chrome.runtime.sendMessage({ type: 'GET_APPROVED_RESUME', bundleId: selected.id });
      if (!file?.success) throw new Error(file?.error || 'The approved resume could not be retrieved.');
      if (!matchesBundleResume(selected, file)) throw new Error('The returned resume version did not match the selected bundle.');
      const result = await chrome.tabs.sendMessage(currentTabId, { type: 'ATTACH_APPROVED_RESUME', jobUrl:selected.jobUrl, bytesBase64: file.bytesBase64, filename: file.filename, mimeType: file.mimeType, version: file.version });
      feedback.textContent = result?.success
        ? `Resume v${result.version} selected and checked against the downloaded file. Check the employer’s upload status before proceeding.`
        : (result?.error || 'The portal did not confirm attachment. Attach the selected version manually.');
    } catch (error) {
      feedback.textContent = error instanceof Error ? error.message : 'Resume attachment failed. Attach the selected version manually.';
    } finally {
      busy=false; updateReadyState();
    }
  });

  el<HTMLButtonElement>('logout-btn').addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'LOGOUT' });
    window.location.reload();
  });

  autofillButton.addEventListener('click', async () => {
    const selected = bundles.find((bundle) => bundle.id === bundleSelect.value);
    if (!selected || !candidateProfile || currentTabId == null || !resumeApproved.checked) return;
    busy=true; updateReadyState();
    feedback.textContent = 'Preparing verified fields. Existing entries and unsupported questions will be left unchanged.';
    try {
      await checkReview(selected);
      const result = await chrome.tabs.sendMessage(currentTabId, {
        type: 'TRIGGER_AUTOFILL', profile: candidateProfile, bundle: selected,
        confirmLegalAnswers: false
      });
      if (!result?.success) throw new Error(result?.error || 'Preparation did not complete.');
      const details = `${result.filledCount} fields prepared. ${result.uncertainCount} need review. ${result.missing} required fields remain invalid.`;
      feedback.textContent = `${details} Check every field and the attachment before submitting manually.`;
      if (result.filledCount > 0 && selected.status==='READY') {
        const state = await chrome.runtime.sendMessage({type:'SYNC_BUNDLE_STATUS',bundleId:selected.id,status:'IN_REVIEW'});
        if (state?.success) selected.status='IN_REVIEW';
        else feedback.textContent += ' Review status could not be synchronized.';
      }
    } catch (error) {
      feedback.textContent = error instanceof Error ? error.message : 'Field preparation failed. Check the form before retrying.';
    } finally {
      busy=false; updateReadyState();
    }
  });

  submittedButton.addEventListener('click', async () => {
    const selected = bundles.find((bundle) => bundle.id === bundleSelect.value);
    if (!selected || currentTabId == null || !submittedConfirmed.checked) return;
    busy=true; updateReadyState();
    try {
      const page = await detectActivePage(currentTabId);
      if (!page?.confirmed || !samePostingScope(selected.jobUrl,page.url)) throw new Error('Employer confirmation could not be verified on this posting.');
      const result = await chrome.runtime.sendMessage({type:'CONFIRM_BUNDLE',bundle:selected,candidateConfirmed:true});
      if (!result?.success) throw new Error(result?.error || 'Check history before trying again.');
      feedback.textContent = 'Candidate-confirmed application and exact resume recorded in history.';
      bundles = bundles.filter(bundle => bundle.jobId !== selected.jobId);
      bundleSelect.selectedOptions[0]?.remove();
      bundleSelect.value='';
    } catch (error) {
      feedback.textContent = error instanceof Error ? error.message : 'Check your history. Do not resubmit.';
    } finally {
      submittedConfirmed.checked = resumeApproved.checked = busy = false;
      updateReadyState();
    }
  });
}

async function detectActivePage(tabId: number): Promise<any> {
  return chrome.tabs.sendMessage(tabId, { type: 'DETECT_PAGE' });
}

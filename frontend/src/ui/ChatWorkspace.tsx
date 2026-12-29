import ActionIcon from './ActionIcon';
import { agentChatAction, type AgentChatAction } from './agentCommands';
import { interpretSearch, type SearchContext } from './conversationSearch';
import { profileStatement } from './profileStatements';
import { conversationIntent } from './conversationIntent';
import { compareJobMatches, verifiedOverlaps } from './jobRanking';
import JobResults from './JobResults';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, streamChat } from '../api';
import { Copy, FileText, MessageSquarePlus, Pencil, Paperclip, Search, Send, Trash2, UploadCloud, PanelLeft, Moon, Sun, Square, RotateCcw, Settings2, LogOut } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import './chat.css';
import './workspace.css';
import { consumeExtensionJobContext } from './extension-context';
import ProfileRecords from './ProfileRecords';
import CertificationVault from './CertificationVault';
import ApplicationsDashboard from './ApplicationsDashboard';
import ApplicationBundles from './ApplicationBundles';
import ApplicationAgentDashboard from './ApplicationAgentDashboard';
import AnswerLibrary from './AnswerLibrary';
import MaintenanceDashboard from './MaintenanceDashboard';
import DeleteAccount from './DeleteAccount';
import ResumeVault from './ResumeVault';
import { localModels, localAnswer } from './localOllama';

type Conversation = { id: string; title: string; createdAt: string; updatedAt: string };
type Message = { id: string; role: 'USER' | 'ASSISTANT'; content: string; createdAt: string };
type ToolExecution = { id: string; messageId: string; toolName: string; status: string; result: unknown; createdAt: string };
type ConfirmedActionView = { actionKey: string; type: string; status: string; result: any; createdAt: string; completedAt?: string };
type PendingAction = { actionKey: string; kind: 'import'; tailorAfter?:boolean; bundleAfter?:boolean; listing?: { title:string; company?:string; location?:string; description?:string; jobUrl:string; source:string; deadlineAt?:string }; importer: 'URL' | 'GREENHOUSE' | 'LEVER' | 'RSS'; url: string } | { actionKey: string; kind: 'bundle'; jobId: string; resumeId: string; version: number } | { actionKey: string; kind: 'tailor'; jobId: string; resumeId: string; version: number } | { actionKey: string; kind: 'profile'; field: string; value: string } | { actionKey: string; kind: 'track'; jobId: string; bundleId: string; jobTitle: string } | { actionKey: string; kind: 'status'; applicationId: string; status: string } | { actionKey: string; kind: 'agent'; action: AgentChatAction };

function snapshotItems(value: unknown): Record<string, unknown>[] {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return Array.isArray(parsed) ? parsed.filter(item => item && typeof item === 'object') : [];
  } catch { return []; }
}

const agentActionLabels = {
  AGENT_DISCOVER: 'Queue discovery using your saved search preferences.',
  AGENT_PREPARE_ELIGIBLE: 'Queue drafts for confirmed eligible saved jobs, using your selected master resume and daily limit.',
  AGENT_START: 'Start Autopilot using your saved preferences and daily limit. Select Autopilot mode and save your preferences first.',
  AGENT_PAUSE: 'Pause Autopilot and preserve queued work for later.',
  AGENT_STOP: 'Stop Autopilot and cancel queued work.',
  AGENT_RESUME: 'Resume pending work under your existing Autopilot settings.'
};

async function processOwnPreparations(count: number): Promise<void> {
  for (let i = 0; i < Math.min(count, 20); i++) {
    try {
      const { data } = await api.post('/agent/tasks/process-own-preparation', {});
      if (!data.processed) return;
    } catch {
      // The scheduled worker can resume the persisted queue later.
      return;
    }
    if (i + 1 < count) await new Promise(resolve => setTimeout(resolve, 6000));
  }
}

function actionSummary(action:ConfirmedActionView):[string,string] {
  const result=action.result ?? {};
  const labels:Record<string,string>={
    CREATE_APPLICATION:'Application tracking',UPDATE_APPLICATION_STATUS:'Application status',
    AGENT_DISCOVER:'Job discovery',AGENT_PREPARE_ELIGIBLE:'Eligible job preparation',
    AGENT_STOP:'Stop Autopilot',AGENT_RESUME:'Resume Autopilot',
    CREATE_BUNDLE:'Application draft preparation', UPDATE_PROFILE:'Confirmed profile edit', TAILOR_RESUME:'Resume tailoring'
  };
  if (action.type.startsWith('IMPORT_')) return ['Public job import',result.message ?? result.status ?? ''];
  let details='';
  if (action.type==='CREATE_BUNDLE') details='Draft for '+(result.jobTitle ?? 'selected job')+' · resume version '+(result.resumeVersionNumber ?? 'unknown');
  if (action.type==='UPDATE_PROFILE') details='Updated profile field '+(result.field ?? '')+'.';
  if (action.type==='TAILOR_RESUME') details='Tailored resume for '+(result.jobTitle ?? 'selected job')+' · version '+(result.resumeVersionNumber ?? 'unknown');
  if (action.type==='AGENT_PREPARE_ELIGIBLE' && typeof result.queued==='number') details=result.queued+' preparation tasks queued.';
  if (action.type==='AGENT_DISCOVER' && result.taskId) details='Discovery queued.';
  if (action.type==='AGENT_STOP'||action.type==='AGENT_RESUME') details=result.state ?? '';
  if (action.type==='CREATE_APPLICATION'||action.type==='UPDATE_APPLICATION_STATUS') details=result.status ?? '';
  return [labels[action.type] ?? 'Confirmed action',details];
}

type ChatPanel = 'resumes'|'profile records'|'certifications'|'applications'|'bundles'|'autopilot'|'answers'|'system health'|'account';
export default function ChatWorkspace({onSignout}:{onSignout?:()=>void} = {}) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationId, setConversationId] = useState('');
  const initializedThread = useRef('');
  const [searchContext, setSearchContext] = useState<SearchContext|null>(null);
  const [selectedPublicJob, setSelectedPublicJob] = useState<any>(null);
  const [selectedMatchKey, setSelectedMatchKey] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [executions, setExecutions] = useState<ToolExecution[]>([]);
  const [confirmedActions, setConfirmedActions] = useState<ConfirmedActionView[]>([]);
  const [draft, setDraft] = useState('');
  const [sidebarOpen,setSidebarOpen]=useState(()=>window.innerWidth>=800);
  const [theme,setTheme]=useState<'light'|'dark'>(()=>localStorage.getItem('applypilot-theme')==='dark'?'dark':'light');
  const [diagnostic,setDiagnostic]=useState('');
  const [diagnosticBusy,setDiagnosticBusy]=useState(false);
  const streamAbort=useRef<AbortController|null>(null);
  const composerRef=useRef<HTMLTextAreaElement>(null);
  const resizeComposer=()=>{
    const el=composerRef.current;if(!el)return;
    el.style.height='auto';
    const height=el.scrollHeight;
    el.style.height=Math.min(Math.max(height,30),180)+'px';
    el.style.overflowY=height>180?'auto':'hidden';
  };
  useEffect(resizeComposer,[draft]);
  useEffect(()=>{
    window.addEventListener('resize',resizeComposer);
    return ()=>window.removeEventListener('resize',resizeComposer);
  },[]);
  useEffect(()=>{localStorage.setItem('applypilot-theme',theme);document.documentElement.dataset.applypilotTheme=theme;},[theme]);
  const checkProvider=async()=>{
    setDiagnosticBusy(true);
    try {const {data}=await api.post('/conversations/ai-diagnostics',{});setDiagnostic(data.message);}
    catch {setDiagnostic('Live Gemini check unavailable. Local tools remain available.');}
    finally {setDiagnosticBusy(false);}
  };
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [aiMode, setAiMode] = useState<'gemini' | 'ollama' | 'disabled'>('disabled');
  const [browserModel, setBrowserModel] = useState('');
  const [localMessages, setLocalMessages] = useState<Message[]>([]);
  const connectLocal = async () => {
    try {
      const models = await localModels();
      if (!models.includes('qwen2.5:3b')) throw new Error('The local qwen2.5:3b model is required.');
      setBrowserModel('qwen2.5:3b');
      setError('');
    } catch {
      setError('Cannot connect to qwen2.5:3b. Check that Ollama is running, the model is installed, and this website origin is allowed.');
    }
  };
  const aiAvailable = aiMode !== 'disabled';
  const [streamingText, setStreamingText] = useState('');
  const [error, setError] = useState('');
  const [uploadMessage, setUploadMessage] = useState('');
  const [uploadPercent, setUploadPercent] = useState(0);
  const [resumeReview, setResumeReview] = useState<{ resumeId:string; sourceVersion:number; extractedText:string; structuredData:Record<string,unknown>; evidence:unknown[] } | null>(null);
  const [reviewSaving, setReviewSaving] = useState(false);
  const [confirmedResumeSkills, setConfirmedResumeSkills] = useState<string[]>([]);
  const [certFormOpen, setCertFormOpen] = useState(false);
  const [uploadPrompt,setUploadPrompt]=useState(false);
  const [searchOpen,setSearchOpen]=useState(false);
  const [panel,setPanel]=useState<ChatPanel|null>(null);
  const [helpOpen,setHelpOpen]=useState(false);
  const [certName, setCertName] = useState('');
  const [certIssuer, setCertIssuer] = useState('');
  const [certBusy, setCertBusy] = useState(false);
  const [pendingCertUploadId, setPendingCertUploadId] = useState('');
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [pendingMaster, setPendingMaster] = useState<{resumeId:string; version:number; filename:string} | null>(null);
  const [retryAction, setRetryAction] = useState(false);
  const [actionResult, setActionResult] = useState('');
  const [bundlePicker, setBundlePicker] = useState(false);
  const [trackPicker, setTrackPicker] = useState(false);
  const [tailorPicker, setTailorPicker] = useState(false);
  const [jobs, setJobs] = useState<any[]>([]);
  const [resumes, setResumes] = useState<any[]>([]);
  const [resumeVersions, setResumeVersions] = useState<any[]>([]);
  const [selectedJob, setSelectedJob] = useState('');
  const [selectedResume, setSelectedResume] = useState('');
  const [selectedVersion, setSelectedVersion] = useState(0);
  const [answerComposer, setAnswerComposer] = useState(false);
  const [answerQuestion, setAnswerQuestion] = useState('');
  const [answerDraft, setAnswerDraft] = useState('');
  const [answerEvidence, setAnswerEvidence] = useState<any[]>([]);
  const [evidenceSnippets, setEvidenceSnippets] = useState<string[]>([]);
  const [selectedEvidence, setSelectedEvidence] = useState<string[]>([]);
  const [candidateBundles, setCandidateBundles] = useState<any[]>([]);
  const [resumeComparisons, setResumeComparisons] = useState<Record<string, { fromVersion: number; latestVersion: number; added: string[]; removed: string[] }>>({});
  const [selectedBundle, setSelectedBundle] = useState('');
  const [bundleAnswers, setBundleAnswers] = useState<any[]>([]);
  const [actionJobs, setActionJobs] = useState<any[]>([]);
  const [discoveryQuery, setDiscoveryQuery] = useState('');
  const [discoveryBoardUrl, setDiscoveryBoardUrl] = useState('');
  const [discoveryResults, setDiscoveryResults] = useState<any[]>([]);
  const [discoverySource, setDiscoverySource] = useState<{name:string;url:string;retrievedAt:string;stale:boolean}|null>(null);
  const [searchMessageId,setSearchMessageId]=useState('');
  const [regeneratable,setRegeneratable]=useState<{id:string;prompt:string}|null>(null);
  const [responseMode,setResponseMode]=useState('local');
  const [intentSource,setIntentSource]=useState('');
  const [providerNotice,setProviderNotice]=useState('');
  const [discoveryBusy, setDiscoveryBusy] = useState(false);
  const [profileWizardOpen, setProfileWizardOpen] = useState(false);
  const [profileWizardDraft, setProfileWizardDraft] = useState({ fullName:'', phone:'', linkedinUrl:'', githubUrl:'', portfolioUrl:'', location:'', graduationYear:'', preferredRoles:'', preferredLocations:'', jobType:'', salaryPreference:'' });
  const [jobMatchResults, setJobMatchResults] = useState<Record<string, any>>({});
  const [matchBusy, setMatchBusy] = useState('');
  const [tailoredResume, setTailoredResume] = useState<{resumeId:string;version:number;jobTitle:string;exported:boolean}|null>(null);
  const [batchPicker,setBatchPicker]=useState<any[]|null>(null);
  const [batchReviewed,setBatchReviewed]=useState(false);
  const [batchResults,setBatchResults]=useState<{title:string;resumeId?:string;version?:number;error?:string}[]>([]);
  const [followupFor, setFollowupFor] = useState('');
  const [followupDueAt, setFollowupDueAt] = useState('');
  const [followupNote, setFollowupNote] = useState('');
  const [followupReminder, setFollowupReminder] = useState(true);
  const [completedFollowups, setCompletedFollowups] = useState<Record<string, boolean>>({});
  const [readNotifications, setReadNotifications] = useState<Record<string, boolean>>({});
  const [applicationStatusChoices, setApplicationStatusChoices] = useState<Record<string, string>>({});
  const [applicationHistoryQuery, setApplicationHistoryQuery] = useState('');
  const [applicationHistoryStatus, setApplicationHistoryStatus] = useState('ALL');
  const [extensionJobContext, setExtensionJobContext] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const profileFormRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const jobUrl = consumeExtensionJobContext(window.location.hash);
    if (!jobUrl) return;
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`);
    setExtensionJobContext(jobUrl);
    setDraft(`Import and analyze this public job posting: ${jobUrl}`);
  }, []);

  const uploadResume = async (file?: File) => {
    if (!file) return;
    const ext = file.name.toLowerCase().split('.').pop();
    if (!['pdf', 'docx'].includes(ext ?? '') || file.size > 8 * 1024 * 1024) { setError('Choose a PDF or DOCX resume up to 8 MB.'); return; }
    const form = new FormData(); form.append('file', file); setUploadPercent(0); setUploadMessage('Uploading resume to your private Resume Vault…'); setError('');
    let uploaded: any;
    try { uploaded = await api.post('/resumes', form, { onUploadProgress: e => setUploadPercent(e.total ? Math.round(e.loaded * 100 / e.total) : 0) }); }
    catch (e: any) { setUploadMessage(''); setError(e.response?.data?.message ?? 'Resume upload failed. Your existing resumes were not changed.'); return; }
    setConfirmedResumeSkills([]); setUploadMessage('Resume uploaded privately. Loading parsed evidence for your review; its contents were not sent to Gemini.');
    try {
      const { data: versions } = await api.get(`/resumes/${uploaded.data.id}/versions`);
      const parsed = versions.find((version: any) => version.version === 1);
      if (parsed) setResumeReview({ resumeId: uploaded.data.id, sourceVersion: parsed.version, extractedText: parsed.extractedText ?? '', structuredData: parsed.structuredData ?? {}, evidence: parsed.evidence ?? [] });
      setUploadMessage(parsed?.extractedText ? 'Resume uploaded and parsed. Review the extracted evidence below; nothing was added to your profile automatically.' : file.name.toLowerCase().endsWith('.pdf') ? 'No selectable text was extracted. This may be a scanned or image-only PDF; local OCR is not enabled. The original is safe. You can enter text manually or upload a text-based PDF.' : 'Resume uploaded, but no text was extracted. The original is safe; you can enter text manually or retry after checking the document.');
    } catch { setUploadMessage('Resume uploaded successfully. Parsed evidence could not be loaded yet; the original file is safe.'); setError('Resume saved, but parsed evidence could not be retrieved. Retry from your resume list; no duplicate upload is needed.'); }
  };

  const refreshResumeReview = async () => {
    if (!resumeReview) return;
    try { const { data } = await api.get(`/resumes/${resumeReview.resumeId}/versions`); const parsed = data.find((version: any) => version.version === resumeReview.sourceVersion); if (!parsed?.extractedText) { setError('Parsed text is not available yet. The original upload remains stored privately; retry after processing completes.'); return; } setResumeReview({ ...resumeReview, extractedText: parsed.extractedText, structuredData: parsed.structuredData ?? {}, evidence: parsed.evidence ?? [] }); setError(''); setUploadMessage('Parsed resume evidence refreshed. Review it before saving a corrected version.'); } catch { setError('Parsed evidence could not be refreshed. Your original resume remains unchanged.'); }
  };

  const saveResumeReview = async () => {
    if (!resumeReview || !resumeReview.extractedText.trim() || reviewSaving) return;
    setReviewSaving(true);
    try { const { data } = await api.post(`/resumes/${resumeReview.resumeId}/versions/${resumeReview.sourceVersion}/review`, { extractedText: resumeReview.extractedText, structuredData: resumeReview.structuredData, evidence: resumeReview.evidence }); setUploadMessage(`Reviewed resume saved as a separate version ${data.version}. The original file and source version remain unchanged.`); setResumeReview(null); setError(''); }
    catch (e: any) { setError(e.response?.data?.message ?? 'The reviewed version could not be saved. The original resume remains unchanged.'); }
    finally { setReviewSaving(false); }
  };

  const confirmParsedSkill = async (skill: string) => {
    if (!resumeReview || !skill.trim() || confirmedResumeSkills.includes(skill)) return;
    try {
      const { data: existing } = await api.get('/profile/records/skills');
      const duplicate = existing.find((item: any) => String(item.name).toLocaleLowerCase() === skill.toLocaleLowerCase());
      if (duplicate && !duplicate.verified) { setError('This skill already exists. Verify it under Profile records → Skills after checking your evidence.'); return; }
      if (duplicate) { setConfirmedResumeSkills(current => [...current, skill]); setUploadMessage(`${skill} is already in your verified skill records; no duplicate was added.`); return; }
      const proof = resumeReview.evidence.find((item: any) => item?.field === 'skill' && String(item?.value).toLocaleLowerCase() === skill.toLocaleLowerCase()) as any;
      await api.post('/profile/records/skills', { name: skill, verified: true, evidence: `Candidate-confirmed resume ${resumeReview.resumeId} v${resumeReview.sourceVersion} — ${proof?.excerpt ?? skill}` });
      setConfirmedResumeSkills(current => [...current, skill]); setUploadMessage(`${skill} added to verified skills with a reference to resume version ${resumeReview.sourceVersion}.`); setError('');
    } catch (e: any) { setError(e.response?.data?.message ?? `Could not save ${skill}. The parsed resume remains available for review.`); }
  };

  const uploadCertificate = async (file?: File) => {
    if (!file) return;
    if (!pendingCertUploadId && (!certName.trim() || !certIssuer.trim())) { setError('Enter the certification name and issuer before adding its PDF.'); return; }
    if (!file.name.toLowerCase().endsWith('.pdf') || file.size > 10 * 1024 * 1024) { setError('Choose a PDF certificate up to 10 MB.'); return; }
    setCertBusy(true); setError(''); setUploadMessage('Saving certification metadata and uploading its private PDF…');
    let certId = pendingCertUploadId;
    try {
      if (!certId) { const { data } = await api.post('/certifications', { name: certName.trim(), issuer: certIssuer.trim(), candidateVerified: false, reminderDays: [90, 30, 7] }); certId = data.id; setPendingCertUploadId(certId); }
      const form = new FormData(); form.append('file', file);
      await api.post(`/certifications/${certId}/file`, form);
      setUploadMessage('Certification and PDF saved in your private Certification Vault. No authenticity claim was made.'); setCertName(''); setCertIssuer(''); setPendingCertUploadId(''); setCertFormOpen(false);
    } catch (e: any) { setUploadMessage(''); setError(certId ? (e.response?.data?.message ?? 'Certification metadata is saved, but its PDF upload failed. Retry the PDF; no duplicate record will be created.') : (e.response?.data?.message ?? 'Certificate could not be saved.')); }
    finally { setCertBusy(false); }
  };

  const openBundlePicker = async (jobId = '', resumeId = '', version = 0) => {
    setError(''); setAnswerComposer(false); setTailorPicker(false); setTrackPicker(false); setBundlePicker(true);
    try {
      const [jobRows, resumeRows, versionRows] = await Promise.all([api.get('/jobs'), api.get('/resumes'), resumeId ? api.get(`/resumes/${resumeId}/versions`) : Promise.resolve({ data: [] })]);
      const files = versionRows.data.filter((item: any) => item.fileAvailable !== false);
      const sourceVersion = version ? files.find((item: any) => item.version === version) : null;
      if (resumeId && !sourceVersion) throw new Error('Historical resume version is unavailable.');
      setJobs(jobRows.data); setResumes(resumeRows.data); setSelectedJob(jobId); setSelectedResume(resumeId); setResumeVersions(files); setSelectedVersion(version || (files.length ? Math.max(...files.map((item: any) => item.version)) : 0));
    }
    catch { setError('Jobs and resumes could not be loaded. No bundle was created.'); setBundlePicker(false); }
  };

  const compareHistoricalResume = async (applicationId: string, resumeId: string, version: number) => {
    setError('');
    try {
      const { data } = await api.get(`/resumes/${resumeId}/versions`);
      const historical = data.find((item: any) => item.version === version);
      const latest = data.reduce((current: any, item: any) => item.version > current.version ? item : current, data[0]);
      if (!historical || !latest) throw new Error('Resume versions unavailable.');
      const oldLines = new Set(String(historical.extractedText ?? '').split(/\r?\n/).map((line: string) => line.trim()).filter(Boolean));
      const newLines = new Set(String(latest.extractedText ?? '').split(/\r?\n/).map((line: string) => line.trim()).filter(Boolean));
      setResumeComparisons(current => ({ ...current, [applicationId]: { fromVersion: version, latestVersion: latest.version, added: [...newLines].filter(line => !oldLines.has(line)), removed: [...oldLines].filter(line => !newLines.has(line)) } }));
    } catch { setError('These resume versions could not be compared. No resume content was sent to AI.'); }
  };

  const openTailorPicker = async (jobId = '') => {
    setError(''); setAnswerComposer(false); setBundlePicker(false); setTrackPicker(false); setTailorPicker(true);
    try { const [jobRows, resumeRows] = await Promise.all([api.get('/jobs'), api.get('/resumes')]); setJobs(jobRows.data); setResumes(resumeRows.data); setSelectedJob(jobId); setSelectedResume(''); setResumeVersions([]); setSelectedVersion(0); }
    catch { setError('Jobs and resumes could not be loaded. No resume version was created.'); setTailorPicker(false); }
  };

  const reviewTailorAction = () => {
    if (!selectedJob || !selectedResume || !selectedVersion) { setError('Choose a saved job and exact resume version before tailoring.'); return; }
    setPendingAction({ actionKey: crypto.randomUUID(), kind: 'tailor', jobId: selectedJob, resumeId: selectedResume, version: selectedVersion });
    setRetryAction(false); setTailorPicker(false); setActionResult('');
  };

  const openTrackPicker = async () => {
    setError(''); setAnswerComposer(false); setBundlePicker(false); setTailorPicker(false); setTrackPicker(true);
    try { const { data } = await api.get('/bundles'); setCandidateBundles(data.filter((bundle: any) => ['READY', 'IN_REVIEW', 'SUBMITTED_BY_CANDIDATE'].includes(bundle.status))); setSelectedBundle(''); }
    catch { setError('Prepared applications could not be loaded. No tracking record was created.'); setTrackPicker(false); }
  };

  const reviewTrackAction = () => {
    const bundle = candidateBundles.find(row => row.id === selectedBundle);
    if (!bundle) { setError('Choose a prepared application bundle first.'); return; }
    setPendingAction({ actionKey: crypto.randomUUID(), kind: 'track', jobId: bundle.jobId, bundleId: bundle.id, jobTitle: bundle.jobTitle ?? bundle.title ?? 'selected job' });
    setRetryAction(false); setTrackPicker(false); setActionResult('');
  };

  const requestAppliedConfirmation = (applicationId: string) => {
    requestStatusConfirmation(applicationId, 'APPLIED');
  };
  const requestStatusConfirmation = (applicationId: string, status: string) => {
    setPendingAction({ actionKey: crypto.randomUUID(), kind: 'status', applicationId, status }); setRetryAction(false); setActionResult('');
  };

  const analyzeJob = async (jobId: string) => {
    setSelectedMatchKey(jobId);
    setMatchBusy(jobId); setError('');
    try { const { data } = await api.get(`/jobs/${jobId}/match`); setJobMatchResults(current => ({ ...current, [jobId]: data })); }
    catch { setError('This job could not be matched. Only jobs saved to your account can be analyzed.'); }
    finally { setMatchBusy(''); }
  };

  const runPublicSearch = async (query:string, boardUrl='') => {
    if (discoveryBusy || query.trim().length < 2) return;
    setDiscoveryBusy(true); setError(''); setDiscoveryResults([]); setDiscoverySource(null);setSearchMessageId('');
    try {
      const request = { query: query.trim(), ...(boardUrl.trim() ? { boardUrl: boardUrl.trim() } : {}) };
      const { data } = await api.post('/jobs/discover', request);
      setSearchOpen(false); setDiscoveryResults(data.jobs ?? []); setDiscoverySource({ name: data.source, url: data.sourceUrl, retrievedAt: data.retrievedAt, stale: Boolean(data.stale) });
    } catch (e: any) { setError(e.response?.data?.message ?? 'Public job search is temporarily unavailable. Your search was not saved.'); }
    finally { setDiscoveryBusy(false); }
  };
  const searchPublicJobs = (event:React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();void runPublicSearch(discoveryQuery,discoveryBoardUrl);
  };

  const openProfileWizard = async (overrides:Partial<typeof profileWizardDraft> = {}) => {
    setError('');
    try {
      const { data } = await api.get('/profile');
      setProfileWizardDraft({ fullName:data.fullName ?? '', phone:data.phone ?? '', linkedinUrl:data.linkedinUrl ?? '', githubUrl:data.githubUrl ?? '', portfolioUrl:data.portfolioUrl ?? '', location:data.location ?? '', graduationYear:data.graduationYear ? String(data.graduationYear) : '', preferredRoles:(data.preferredRoles ?? []).join(', '), preferredLocations:(data.preferredLocations ?? []).join(', '), jobType:data.jobType ?? '', salaryPreference:data.salaryPreference ?? '', ...overrides });
      setProfileWizardOpen(true);
    } catch { setError('Profile details could not be loaded. No information was changed.'); }
  };

  const saveProfileWizard = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError('');
    const year = profileWizardDraft.graduationYear.trim();
    if (year && (!/^\d{4}$/.test(year) || Number(year) < 1950 || Number(year) > 2100)) { setBusy(false); setError('Enter a graduation year between 1950 and 2100, or leave it blank.'); return; }
    const split = (text:string) => text.split(',').map(value => value.trim()).filter(Boolean);
    const roleValues = split(profileWizardDraft.preferredRoles), locationValues = split(profileWizardDraft.preferredLocations);
    if (roleValues.length > 20 || locationValues.length > 20 || [...roleValues, ...locationValues].some(value => value.length > 120)) { setBusy(false); setError('Use at most 20 role and location entries, with no entry longer than 120 characters.'); return; }
    // PUT replaces the profile. Keep contact details that this wizard does not edit.
    const payload = { phone:profileWizardDraft.phone.trim() || null, linkedinUrl:profileWizardDraft.linkedinUrl.trim() || null, githubUrl:profileWizardDraft.githubUrl.trim() || null, portfolioUrl:profileWizardDraft.portfolioUrl.trim() || null, fullName:profileWizardDraft.fullName.trim() || null, location:profileWizardDraft.location.trim() || null, graduationYear:year ? Number(year) : null, preferredRoles:roleValues, preferredLocations:locationValues, jobType:profileWizardDraft.jobType.trim() || null, salaryPreference:profileWizardDraft.salaryPreference.trim() || null };
    try { await api.put('/profile', payload); setProfileWizardOpen(false); setUploadMessage('Profile details saved to your account. They were not sent to an AI provider.'); }
    catch (e:any) { setError(e.response?.data?.message ?? 'Profile details could not be saved. No resume or application records were changed.'); }
    finally { setBusy(false); }
  };

  const analyzePublicJob = async (job: any) => {
    setSelectedPublicJob(job); setSelectedMatchKey(job.applicationUrl);
    setMatchBusy(job.applicationUrl); setError('');
    try {
      const { data } = await api.post('/jobs/analyze', { title: job.title, location: job.location, description: job.description });
      setJobMatchResults(current => ({ ...current, [job.applicationUrl]: data }));
    } catch { setError('This public posting could not be analyzed. No job was saved.'); }
    finally { setMatchBusy(''); }
  };

  const confirmPublicJobImport = (job: any, tailorAfter = false, bundleAfter = false) => {
    const direct = /^https:\/\/(?:job-boards|boards)\.greenhouse\.io\/[\w-]+\/jobs\/\d+(?:[/?#]|$)|^https:\/\/jobs\.lever\.co\/[\w-]+\/[\da-f-]{36}(?:[/?#]|$)/i.test(job.applicationUrl);
    if (!/^https:\/\//i.test(job.applicationUrl) || !job.title) { setError('Open the source and verify the title and secure application URL before saving.'); return; }
    const listing = direct ? undefined : { title:job.title, company:job.company, location:job.location, description:job.description,
      jobUrl:job.applicationUrl, source:(discoverySource?.name || 'Public board').slice(0,80), deadlineAt:job.deadlineAt };
    setPendingAction({ actionKey: crypto.randomUUID(), kind: 'import', importer: 'URL', url: job.applicationUrl, listing, tailorAfter, bundleAfter });
    setRetryAction(false); setActionResult('');
  };

  const versionRequest=useRef(0);
  const selectResume = async (id: string) => {
    const current=++versionRequest.current;
    setSelectedResume(id); setSelectedVersion(0); setResumeVersions([]);
    if (!id) return;
    try {
      const { data } = await api.get(`/resumes/${id}/versions`);
      if(current!==versionRequest.current)return;
      const versions=bundlePicker ? data.filter((v:any)=>v.fileAvailable!==false) : data;
      setResumeVersions(versions);
      if(versions.length)setSelectedVersion(Math.max(...versions.map((v:any)=>v.version)));
      else if(bundlePicker)setError('Ask to open resume studio and export a PDF before attaching a text draft.');
    }
    catch { setError('Resume versions could not be retrieved.'); }
  };

  const reviewBundleAction = () => {
    if (!selectedJob || !selectedResume || !selectedVersion) { setError('Choose an owned job, resume, and exact resume version.'); return; }
    setPendingAction({ actionKey: crypto.randomUUID(), kind: 'bundle', jobId: selectedJob, resumeId: selectedResume, version: selectedVersion }); setRetryAction(false); setBundlePicker(false); setActionResult('');
  };

  const selectAnswerResume = async (id: string) => {
    setSelectedResume(id); setSelectedVersion(0); setEvidenceSnippets([]); setSelectedEvidence([]); setAnswerDraft(''); setAnswerEvidence([]);
    if (!id) return;
    try {
      const { data } = await api.get(`/resumes/${id}/versions`);
      setResumeVersions(data);
      setSelectedVersion(0);
    } catch { setError('Resume evidence could not be retrieved.'); }
  };

  const selectAnswerVersion = (versionNumber: number) => {
    setSelectedVersion(versionNumber); setSelectedEvidence([]); setAnswerEvidence([]); setAnswerDraft('');
    const version = resumeVersions.find(v => v.version === versionNumber);
    const snippets = String(version?.extractedText ?? '').split(/(?<=[.!?])\s+|\n+/).map((x: string) => x.trim()).filter((x: string) => x.length >= 20 && x.length <= 1000).slice(0, 30);
    setEvidenceSnippets(snippets);
  };

  const selectAnswerJob = async (id: string) => {
    setSelectedJob(id); setSelectedBundle(''); setCandidateBundles([]); setBundleAnswers([]);
    if (!id) return;
    try { const { data } = await api.get('/bundles', { params: { jobId: id } }); setCandidateBundles(data.filter((b: any) => b.status === 'DRAFT')); }
    catch { setError('Draft bundles could not be loaded.'); }
  };

  const selectAnswerBundle = async (id: string) => {
    setSelectedBundle(id); setBundleAnswers([]);
    if (!id) return;
    try { const { data } = await api.get(`/bundles/${id}`); setBundleAnswers(data.applicationAnswers ?? []); }
    catch { setError('The selected draft bundle could not be retrieved.'); setSelectedBundle(''); }
  };

  const draftEvidenceAnswer = async () => {
    const job = jobs.find(j => j.id === selectedJob);
    if (!answerQuestion.trim() || !job || !selectedResume || !selectedVersion || !selectedEvidence.length) { setError('Choose a job, exact resume version, question, and at least one evidence excerpt.'); return; }
    const evidence = selectedEvidence.map(excerpt => ({ sourceType: 'resume', sourceId: selectedResume, version: selectedVersion, excerpt }));
    setBusy(true); setError(''); setAnswerDraft(''); setAnswerEvidence([]);
    try {
      const { data } = await api.post('/answer-library/draft', { question: answerQuestion.trim(), jobTitle: job.title, company: job.company, evidence });
      setAnswerDraft(data.answer ?? ''); setAnswerEvidence(data.evidenceUsed ?? []);
    } catch (e: any) { setError(e.response?.data?.message ?? 'Local Ollama could not draft an answer. You can still write an answer yourself using the selected evidence.'); setAnswerEvidence(evidence); }
    finally { setBusy(false); }
  };

  const saveEvidenceAnswer = async () => {
    if (!answerDraft.trim() || !answerQuestion.trim() || !answerEvidence.length) { setError('A written answer and selected evidence are required before saving.'); return; }
    setBusy(true); setError(''); let librarySaved = false;
    try {
      await api.post('/answer-library', { question: answerQuestion.trim(), answer: answerDraft.trim(), category: 'application', evidence: answerEvidence });
      librarySaved = true;
      if (selectedBundle) {
        const savedAnswer = { question: answerQuestion.trim(), answer: answerDraft.trim(), category: 'Application', evidence: answerEvidence };
        try {
          const latest = await api.get(`/bundles/${selectedBundle}`);
          if (latest.data.status !== 'DRAFT' || latest.data.jobId !== selectedJob || latest.data.resumeId !== selectedResume || latest.data.resumeVersionNumber !== selectedVersion) throw new Error('Draft materials changed.');
          const current = latest.data.applicationAnswers ?? bundleAnswers;
          const next = [...current.filter((a: any) => String(a.question).toLowerCase() !== savedAnswer.question.toLowerCase()), savedAnswer];
          await api.patch(`/bundles/${selectedBundle}`, { status: 'DRAFT', applicationAnswers: next });
        }
        catch { setUploadMessage('Answer and evidence were saved to your Answer Library. Bundle attachment failed; the saved draft answer is still available for recovery.'); setAnswerComposer(false); return; }
        setUploadMessage('Answer saved with evidence in your Answer Library and selected DRAFT bundle. Review before marking the bundle ready.');
      } else setUploadMessage('Your editable application answer was saved with its resume evidence references.');
      setAnswerComposer(false); setAnswerDraft('');
    }
    catch (e: any) { setError(librarySaved ? 'The answer was saved in your Answer Library, but the remaining action failed. Review the saved record before retrying.' : (e.response?.data?.message ?? 'The answer was not saved.')); }
    finally { setBusy(false); }
  };

  const loadConversations = async (selectLatest = false) => {
    try {
      const response = await api.get('/conversations');
      if (!Array.isArray(response.data)) throw new Error('Invalid conversation list');
      const rows = response.data as Conversation[];
      setConversations(rows);
      if (selectLatest && rows.length) setConversationId(rows[0].id);
    } catch {
      setError('Chat history could not be loaded. Retry in a moment.');
    }
  };

  useEffect(() => {
    let active=true;
    setSearchContext(null);
    if(conversationId) void api.get(`/conversations/${conversationId}/search-context`)
      .then(({data})=>{if(active && data?.role) setSearchContext(data as SearchContext);}).catch(()=>{});
    return ()=>{active=false;};
  }, [conversationId]);
  useEffect(() => { void loadConversations(true); void api.get('/conversations/ai-status').then(({data})=>setAiMode(data.provider === 'gemini' || data.provider === 'ollama' ? data.provider : 'disabled')).catch(()=>setAiMode('disabled')); }, []);
  useEffect(() => {
    if (!conversationId) { setMessages([]); setExecutions([]); setConfirmedActions([]); return; }
    if(initializedThread.current===conversationId) {initializedThread.current='';return;}
    let active = true;
    setBusy(true); setError('');
    api.get(`/conversations/${conversationId}`).then(({ data }) => {
      if (active) {
        setMessages(data.messages ?? []); setExecutions(data.toolExecutions ?? []); setConfirmedActions(data.confirmedActions ?? []);
        const searchExecution=(data.toolExecutions??[]).filter((x:ToolExecution)=>x.toolName==='public_job_search').at(-1);
        const last=searchExecution?.result as {search?:any;matches?:Record<string,any>}|undefined;
        if(last?.search) {
          setSearchMessageId(searchExecution.messageId);
          setDiscoveryResults(last.search.jobs??[]);
          setDiscoverySource({name:last.search.source,url:last.search.sourceUrl,retrievedAt:last.search.retrievedAt,stale:!!last.search.stale});
          setJobMatchResults(last.matches??{});
        }
      }
    }).catch(() => { if (active) setError('This conversation is unavailable. It may have been removed.'); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [conversationId]);
  useEffect(() => {
    const area=scrollAreaRef.current;
    const tool=area?.querySelector<HTMLElement>('[data-chat-tool-active]');
    if (area&&tool) area.scrollTop += tool.getBoundingClientRect().top-area.getBoundingClientRect().top-12;
  }, [uploadPrompt,searchOpen,certFormOpen,bundlePicker,trackPicker,tailorPicker,answerComposer,panel,helpOpen]);

  useEffect(() => {
    if (!profileWizardOpen || !scrollAreaRef.current || !profileFormRef.current) return;
    const area=scrollAreaRef.current, form=profileFormRef.current;
    area.scrollTop += form.getBoundingClientRect().top-area.getBoundingClientRect().top-12;
    form.querySelector('input')?.focus({preventScroll:true});
  }, [profileWizardOpen]);

  useEffect(() => { if (endRef.current && typeof endRef.current.scrollIntoView === 'function') endRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, busy]);

  const visibleConversations = useMemo(() => conversations.filter(c => c.title.toLowerCase().includes(filter.toLowerCase())), [conversations, filter]);
  const resetChatTools = () => {
    setProfileWizardOpen(false);setCertFormOpen(false);setUploadPrompt(false);setSearchOpen(false);
    setBundlePicker(false);setTrackPicker(false);setTailorPicker(false);setAnswerComposer(false);
    setPanel(null);setHelpOpen(false);setPendingAction(null);setActionResult('');setUploadMessage('');
    setDiscoverySource(null);setDiscoveryResults([]);setActionJobs([]);setResumeReview(null);setTailoredResume(null);
    setSelectedPublicJob(null);setSelectedMatchKey('');
    setBatchPicker(null);setBatchResults([]);
  };

  // Save only explicitly approved listings and re-check eligibility against the current profile.
  const prepareSearchResumes=async()=>{
    if(!batchPicker || !selectedResume || !selectedVersion || busy) return;
    const selected=batchPicker, sourceId=selectedResume, sourceVersion=selectedVersion;
    setBusy(true);setError('');setBatchPicker(null);setBatchResults([]);
    try {
      let thread=conversationId;
      if(!thread) {
        const created=await api.post('/conversations',{});
        thread=created.data.id;initializedThread.current=thread;setConversationId(thread);
      }
      const {data:saved}=await api.get('/jobs');
      for(const job of selected) {
        try {
          const {data:match}=await api.post('/jobs/analyze',{title:job.title,location:job.location,description:job.description});
          if(match.eligibilityStatus==='NOT_ELIGIBLE' ||
            (match.eligibilityStatus!=='ELIGIBLE' && !batchReviewed))
            throw new Error('Eligibility needs review before tailoring.');
          let owned=(saved as any[]).find(row=>row.jobUrl===job.applicationUrl);
          if(!owned) {
            const {data}=await api.post('/jobs',{title:job.title,company:job.company,location:job.location,
              description:job.description,jobUrl:job.applicationUrl,source:'Public search'});
            owned=data;saved.push(data);
          }
          const {data:action}=await api.post(`/conversations/${thread}/actions`,{
            type:'TAILOR_RESUME',actionKey:crypto.randomUUID(),jobId:owned.id,resumeId:sourceId,resumeVersionNumber:sourceVersion});
          const result=action.result;
          const {data:pdf}=await api.post(`/resumes/${result.resumeId}/versions/${result.resumeVersionNumber}/export?format=pdf`);
          setBatchResults(rows=>[...rows,{title:job.title,resumeId:result.resumeId,version:pdf.version}]);
        } catch(e:any) {
          setBatchResults(rows=>[...rows,{title:job.title,error:e.message||'Preparation failed. Check saved versions before retrying.'}]);
        }
      }
    } catch {setError('Resume preparation could not start. Check saved versions before retrying.');}
    finally {setBusy(false);}
  };
  const newChat = async () => {
    try {
      const { data } = await api.post('/conversations', {});
      resetChatTools(); setConversations(current => [data, ...current]); setConversationId(data.id); setMessages([]); setExecutions([]); setConfirmedActions([]); setError('');
    } catch { setError('Could not start a new conversation.'); }
  };

  const openAnswerComposer = async () => {
    setError('');
    try {
      const [jobRows,resumeRows]=await Promise.all([api.get('/jobs'),api.get('/resumes')]);
      setJobs(jobRows.data);setResumes(resumeRows.data);setSelectedJob('');setSelectedResume('');
      setSelectedBundle('');setSelectedVersion(0);setCandidateBundles([]);setResumeVersions([]);
      setSelectedEvidence([]);setAnswerEvidence([]);setAnswerDraft('');
      setTailorPicker(false);setBundlePicker(false);setTrackPicker(false);setAnswerComposer(true);
    } catch {setError('Jobs and resumes could not be loaded.');}
  };

  const send = async (text = draft, routed = false) => {
    const content = text.trim();
    if (!content || busy) return;
    setActionResult('');setResponseMode('local');setIntentSource('');setProviderNotice('');
    const reply = (answer:string) => {
      setDraft(''); setError('');
      const createdAt=new Date().toISOString();
      setMessages(current=>[...current,{id:crypto.randomUUID(),role:'USER',content,createdAt},
        {id:crypto.randomUUID(),role:'ASSISTANT',content:answer,createdAt}]);
    };
    const intent=conversationIntent(content);
    if(intent==='identity') {
      setDraft('');setBusy(true);
      try {
        let id=conversationId;
        if(!id) {const created=await api.post('/conversations',{});id=created.data.id;initializedThread.current=id;}
        const {data}=await api.post(`/conversations/${id}/messages`,{content});
        if(!data?.userMessage?.id || !data?.assistantMessage?.id) throw new Error('Invalid conversation response');
        setConversationId(id);setMessages(current=>[...current,data.userMessage,data.assistantMessage]);await loadConversations();
      } catch {reply("I'm ApplyPilot, your job application assistant. I can search public opportunities, compare verified qualifications and help prepare applications. You control every submission.");}
      finally {setBusy(false);}
      return;
    }
    if(intent==='compare') {
      const ranked=discoveryResults.map(job=>({job,match:jobMatchResults[job.applicationUrl]}))
        .filter(row=>row.match && row.match.eligibilityStatus!=='NOT_ELIGIBLE')
        .sort((a,b)=>compareJobMatches(a.match,b.match));
      if(!ranked.length) {reply('There are no current search results to compare. Find internships first, then I can compare their verified requirements.');return;}
      const top=ranked.slice(0,3);
      reply('Closest matches from this search, using recorded skills and the available requirements:\n\n'+
        top.map(({job,match},i)=>`${i+1}. **${job.company||'Company unavailable'} · ${job.title}** — ${match.eligibilityStatus??'UNKNOWN'}. `+
          `Verified overlaps: ${verifiedOverlaps(match).join(', ')||'none identified'}. `+
          `Missing: ${(match.missingRequirements??[]).join(', ')||'none identified'}.`).join('\n')+
        '\n\nA higher match score does not confirm eligibility. Review each card for unresolved conditions.');
      if(top.length===1) {setSelectedPublicJob(top[0].job);setSelectedMatchKey(top[0].job.applicationUrl);}
      return;
    }
    if (content.startsWith('/local ')) {
      if (!browserModel) { setError('Connect local Ollama in Chat settings first.'); return; }
      const prompt = content.slice(7).trim();
      if (!prompt) return;
      setBusy(true); setError('');
      try {
        const answer = await localAnswer(browserModel, prompt);
        const createdAt = new Date().toISOString();
        setLocalMessages(current => [...current,
          {id: crypto.randomUUID(), role: 'USER', content: prompt, createdAt},
          {id: crypto.randomUUID(), role: 'ASSISTANT', content: answer, createdAt}]);
        setDraft('');
      } catch { setError('Local Ollama could not answer. Check the local service and retry.'); }
      finally { setBusy(false); }
      return;
    }
    const command=content.toLowerCase().replace(/^please\s+/,'').replace(/[.!?]+$/,'').trim();
    const open = (action:()=>void) => {
      setDraft('');setError('');setActionResult('');setUploadMessage('');setPanel(null);setHelpOpen(false);
      setUploadPrompt(false);setSearchOpen(false);setCertFormOpen(false);
      setProfileWizardOpen(false);setBundlePicker(false);setTrackPicker(false);
      setTailorPicker(false);setAnswerComposer(false);action();
    };
    if (/^(?:hi|hello|hey|hiya)[!. ]*$/i.test(content)) {
      setDraft('');setError('');setBusy(true);
      try {
        let id=conversationId;
        if(!id) {const created=await api.post('/conversations',{});id=created.data.id;initializedThread.current=id;}
        const {data}=await api.post(`/conversations/${id}/messages`,{content});
        setConversationId(id);setMessages(current=>[...current,data.userMessage,data.assistantMessage]);
        await loadConversations();
      } catch {reply('Hello! I can find internships, check eligibility, tailor resumes and review applications. What would you like to do?');}
      finally {setBusy(false);}
      return;
    }
    if (intent==='eligibility') {
      const last=jobMatchResults[selectedMatchKey];
      if(last){reply(`Eligibility: ${last.eligibilityStatus??'UNKNOWN'}. ${(last.eligibilityReasons??[]).join(' ')} Matched skills: ${(last.matchingRequirements??[]).join(', ')||'none verified'}. Review the selected job card for details.`);return;}
      reply('No job is selected for an eligibility explanation. Search for a role or choose Match & eligibility on a job card first.');return;
    }
    if(discoverySource && /\b(?:prepare|generate|tailor|customize|create)\b.*\bresumes?\b.*\b(?:suitable|eligible|matching|matches)\b/i.test(content)) {
      const eligible=discoveryResults.filter(job=>{
        const match=jobMatchResults[job.applicationUrl];
        return match && (match.eligibilityStatus==='ELIGIBLE' ||
          (match.eligibilityStatus==='UNKNOWN' && ((match.matchingRequirements?.length??0)>0 || (match.partialMatches?.length??0)>0)));
      }).slice(0,5);
      if(!eligible.length) {reply('No listings have confirmed eligibility or verified skill matches yet. Review the requirements and add verified skills to your profile before tailoring.');return;}
      setDraft('');setBusy(true);setError('');setBatchResults([]);
      try {
        const {data}=await api.get('/resumes');
        setResumes(data);setSelectedResume('');setSelectedVersion(0);setResumeVersions([]);
        if(!data.length) {setError('Upload and review a source resume before preparing these jobs.');return;}
        setBatchReviewed(false);setBatchPicker(eligible);
      } catch {setError('Your source resumes could not be loaded.');}
      finally {setBusy(false);}
      return;
    }
    if (/^(?:please )?(?:prepare|tailor|customize|create) (?:a |my )?resume for (?:this|that) company[.!]?$/i.test(content)) {
      if(selectedPublicJob) {setDraft(''); setActionResult('Confirm saving the selected listing before choosing a resume.'); confirmPublicJobImport(selectedPublicJob,true);return;}
      if(selectedMatchKey && actionJobs.some(j=>j.id===selectedMatchKey)) {open(()=>void openTailorPicker(selectedMatchKey));return;}
      reply('No company is selected. Choose Match & eligibility on a job card first, then ask me to prepare its resume.');return;
    }
    if (/^(?:please )?download (?:that|the|this) resume[.!]?$/i.test(content)) {
      if(tailoredResume?.exported) {setDraft('');await downloadVersion(tailoredResume.resumeId,tailoredResume.version);return;}
      if(tailoredResume) {reply('The tailored version is saved. Review it and choose Export reviewed version as PDF before downloading.');return;}
      const versions=executions.filter(e=>e.toolName==='review_application_materials' && Array.isArray(e.result))
        .flatMap(e=>e.result as any[]).filter(r=>r.resume_id && r.resume_version_number);
      const unique=Array.from(new Map(versions.map(r=>[r.resume_id+':'+r.resume_version_number,r])).values());
      if(unique.length===1) {setDraft('');await downloadVersion(unique[0].resume_id,unique[0].resume_version_number);return;}
      reply('There is no single generated resume selected to download. Prepare and export a resume first, or select a recorded version from your application history.');return;
    }
    if (/^(?:please )?(?:start|pause|resume|stop) autopilot[.!]?$/i.test(content) &&
        sessionStorage.getItem('recruiterGuest')==='true') {
      reply('Autopilot is disabled in the public demo. No background tasks were started or changed.');return;
    }
    if (/^(?:please )?(?:show|list|view) (?:me )?(?:my )?(?:pending|unsubmitted|outstanding) applications[.!]?$/i.test(content)) {
      setDraft('');setError('');setBusy(true);
      try {
        let id=conversationId;
        if(!id) {const created=await api.post('/conversations',{});id=created.data.id;initializedThread.current=id;}
        const {data}=await api.post(`/conversations/${id}/messages`,{content});
        setConversationId(id);
        setMessages(current=>[...current,data.userMessage,data.assistantMessage]);
        setExecutions(current=>[...current,...(data.toolExecutions??[])]);
        await loadConversations();
      } catch {setError('Pending applications could not be retrieved. No application was changed.');}
      finally {setBusy(false);}
      return;
    }
    const statement=profileStatement(content);
    if(statement) {
      if(sessionStorage.getItem('recruiterGuest')==='true') {
        reply(statement.field==='fullName'
          ? `Nice to meet you, ${statement.value}! This demo uses a fictional profile. Sign in to save your name to your own account.`
          : 'This public demo uses a fictional profile. Sign in to your own account to save personal details.');return;
      }
      setDraft('');setError('');setBusy(true);
      try {
        let id=conversationId;
        if(!id) {const created=await api.post('/conversations',{});id=created.data.id;initializedThread.current=id;}
        const {data}=await api.post(`/conversations/${id}/messages`,{content});
        setConversationId(id);setMessages(current=>[...current,data.userMessage,data.assistantMessage]);
        setPendingAction({actionKey:crypto.randomUUID(),kind:'profile',field:statement.field,value:statement.value});
        setRetryAction(false);await loadConversations();
      } catch {setError('Your profile was not changed. The chat could not be saved; please try again.');}
      finally {setBusy(false);}
      return;
    }
    const profileDetail=content.match(/^(?:please\s+)?update my (phone|linkedin url|github url|portfolio url|preferred roles|preferred locations) to\s+(.+)$/i);
    if(profileDetail) {
      const fields:Record<string,keyof typeof profileWizardDraft>={'phone':'phone','linkedin url':'linkedinUrl',
        'github url':'githubUrl','portfolio url':'portfolioUrl','preferred roles':'preferredRoles','preferred locations':'preferredLocations'};
      open(()=>void openProfileWizard({[fields[profileDetail[1].toLowerCase()]]:profileDetail[2].trim()}));return;
    }
    if (/^(?:set up|edit|update|manage) (?:my )?profile$/.test(command)) {open(()=>void openProfileWizard());return;}
    if (/^(?:use|select|set) (?:my |the )?(?:only |original )?resume (?:as|for) (?:the |my )?(?:automatic )?master$/.test(command)) {
      setDraft(''); setError(''); setBusy(true);
      try {
        const {data: documents} = await api.get('/resumes');
        if (documents.length !== 1) throw new Error('This shortcut requires exactly one saved resume.');
        const {data: versions} = await api.get(`/resumes/${documents[0].id}/versions`);
        const original = versions.filter((v:any) => v.extractedText?.trim() && !v.structuredData?.tailored)
          .sort((a:any,b:any) => b.version-a.version)[0];
        if (!original) throw new Error('No parsed original resume version is available. Review your resume first.');
        setPendingMaster({resumeId:documents[0].id, version:original.version, filename:documents[0].filename});
      } catch (e:any) { setError(e.message ?? 'Could not load your resume.'); }
      finally { setBusy(false); }
      return;
    }
    if (/^(?:upload|add) (?:my |a )?resume$/.test(command)) {open(()=>setUploadPrompt(true));return;}
    if (/^(?:upload|add) (?:a |my )?certificate$/.test(command)) {open(()=>setCertFormOpen(true));return;}
    if (/^prepare (?:an? |my )?application(?: draft)?$/.test(command)) {open(()=>void openBundlePicker());return;}
    if (/^track (?:a |my )?(?:prepared )?application$/.test(command)) {open(()=>void openTrackPicker());return;}
    if (/^(?:tailor|customize) (?:my |a )?resume(?: for (?:a |my )?job)?$/.test(command)) {open(()=>void openTailorPicker());return;}
    if (/^(?:draft|write) (?:an? )?(?:application )?answer(?: with evidence)?$/.test(command)) {open(()=>void openAnswerComposer());return;}
    if (/^(?:find|search|discover) (?:for )?jobs$/.test(command)) {open(()=>setSearchOpen(true));return;}
    if (/^(?:open resume studio|manage (?:my )?resumes|edit (?:my |a )?resume|export (?:my |a )?resume)$/.test(command)) {
      open(()=>{void api.get('/resumes').then(({data})=>{setResumes(data);setPanel('resumes');})
        .catch(()=>setError('Your resumes could not be loaded.'));});return;
    }
    const panels:Record<string,ChatPanel>={
      'manage profile records':'profile records','edit my skills':'profile records','manage my skills':'profile records','manage certifications':'certifications','manage my certifications':'certifications',
      'open certifications':'certifications','open application dashboard':'applications',
      'open application bundles':'bundles','open autopilot':'autopilot',
      'manage answer library':'answers','show system health':'system health','system health':'system health','account settings':'account'
    };
    if (panels[command]) {open(()=>setPanel(panels[command]));return;}
    if (/^(?:help|what can you do)$/.test(command)) {open(()=>setHelpOpen(true));return;}
    const search = interpretSearch(content,searchContext);
    if (search) {
      setDraft(''); setError(''); setDiscoveryBusy(true); setDiscoveryResults([]); setDiscoverySource(null);
      try {
        // Gemini sees only server-selected action labels. Filters stay in the Java tool request.
        // A provider failure or uncertain selection leaves the validated local search intact.
        if (aiMode === 'gemini' && !searchContext) {
          try {
            const intent=await api.post('/conversations/ai-intent',
              {content:search.internshipsOnly ? 'Find internships' : 'Find jobs'},{timeout:15000});
            if(intent.data.source==='gemini' && intent.data.intent==='SEARCH') setIntentSource('gemini');
            // The validated local filters remain authoritative even if the model is uncertain.
          } catch { /* Continue with deterministic intent recognition. */ }
        }
        let threadId=conversationId;
        if(!threadId) {
          const created=await api.post('/conversations',{});
          threadId=created.data.id as string; initializedThread.current=threadId; setConversationId(threadId);
        }
        setSearchContext(search);
        const { data } = await api.post(`/conversations/${threadId}/search`, {filters:search,message:content});
        const result = data.search;
        if(!result || !data.userMessage || !data.assistantMessage || !data.toolExecution) throw new Error('Invalid search response');
        const listings = result.jobs ?? [];
        const confirmed = listings.filter((job:any) => data.matches?.[job.applicationUrl]?.eligibilityStatus === 'ELIGIBLE');
        const uncertain = listings.filter((job:any) => !data.matches?.[job.applicationUrl]?.eligibilityStatus || data.matches[job.applicationUrl].eligibilityStatus === 'UNKNOWN');
        const shown = search.suitable ? [...confirmed, ...uncertain].sort((a:any,b:any) => {
          const ma=data.matches?.[a.applicationUrl], mb=data.matches?.[b.applicationUrl];
          return compareJobMatches(ma,mb);
        }) : listings;
        setSelectedPublicJob(shown.length===1 ? shown[0] : null);
        setSelectedMatchKey(shown.length===1 ? shown[0].applicationUrl : '');
        setDiscoveryResults(shown);
        setDiscoverySource({ name: result.source, url: result.sourceUrl, retrievedAt: result.retrievedAt, stale: Boolean(result.stale) });
        setJobMatchResults(current => ({ ...current, ...data.matches }));
        setSearchContext(data.filters ?? search);
        setSearchMessageId(data.assistantMessage.id);
        setMessages(current=>[...current,data.userMessage,data.assistantMessage]);
        setExecutions(current=>[...current,data.toolExecution]);
      } catch (e: any) { setError(e.response?.data?.message ?? 'Public internship search is temporarily unavailable.'); }
      finally { setDiscoveryBusy(false); }
      return;
    }    const jobSearch=content.match(/^(?:please\s+)?(?:find|search(?: for)?|discover)\s+(.+?)\s+(?:jobs|opportunities|vacancies)(?:\s+in\s+(.+?))?[.!]?$/i);
    if(jobSearch && !/https?:\/\//i.test(content)) {
      const query=[jobSearch[1],jobSearch[2]].filter(Boolean).join(' ').slice(0,100);
      setDraft('');setError('');setActionResult('');setDiscoveryQuery(query);setDiscoveryBoardUrl('');
      void runPublicSearch(query);return;
    }
    const profileMatch = content.match(/^update my (full name|name|location|graduation year|job type|salary preference) to\s+(.+)$/i);
    const importMatch = content.match(/https?:\/\/[^\s<>"']+/i);
    const bundleMatch = content.match(/^prepare bundle:\s*job=([\da-f-]{36});\s*resume=([\da-f-]{36});\s*version=(\d+)$/i);
    const agentAction = agentChatAction(content);
    if (agentAction) {
      setPendingAction({ actionKey: crypto.randomUUID(), kind: 'agent', action: agentAction });
      setRetryAction(false); setActionResult(''); setDraft(''); setError(''); return;
    }
    if (profileMatch) {
      const field = ({'full name':'fullName',name:'fullName',location:'location','graduation year':'graduationYear','job type':'jobType','salary preference':'salaryPreference'} as Record<string,string>)[profileMatch[1].toLowerCase()];
      setPendingAction({ actionKey: crypto.randomUUID(), kind: 'profile', field, value: profileMatch[2].trim() }); setRetryAction(false); setActionResult(''); setDraft(''); setError(''); return;
    }
    if (importMatch && /\b(import|analy[sz]e|fetch|retrieve|job|posting|vacancy|feed|greenhouse|lever|rss)\b/i.test(content)) {
      try {
        const url = new URL(importMatch[0].replace(/[),.;]+$/, ''));
        if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
        const intent = content.toLowerCase();
        const singlePosting = /^(?:jobs\.lever\.co|(?:job-boards|boards)\.greenhouse\.io)$/.test(url.hostname) && /\/(?:jobs\/\d+|[a-f0-9-]{36})(?:\/apply)?\/?$/i.test(url.pathname);
        const importer: 'URL' | 'GREENHOUSE' | 'LEVER' | 'RSS' =
          singlePosting ? 'URL' : intent.includes('greenhouse') || url.hostname.includes('greenhouse.io') ? 'GREENHOUSE'
          : intent.includes('lever') || url.hostname.includes('lever.co') ? 'LEVER'
          : intent.includes('rss') || intent.includes('atom') || intent.includes('feed') ? 'RSS' : 'URL';
        setPendingAction({ actionKey: crypto.randomUUID(), kind: 'import', importer, url: url.toString() }); setExtensionJobContext(''); setRetryAction(false); setActionResult(''); setDraft(''); setError(''); return;
      }
      catch { setError('Enter a valid public HTTP or HTTPS job URL. Nothing was imported.'); return; }
    }
    if (bundleMatch) { setPendingAction({ actionKey: crypto.randomUUID(), kind: 'bundle', jobId: bundleMatch[1], resumeId: bundleMatch[2], version: Number(bundleMatch[3]) }); setRetryAction(false); setActionResult(''); setDraft(''); setError(''); return; }
    if (!routed && /^(?:please\s+)?(?:find|search|discover|look for|show|list|view|download|retrieve|prepare|generate|create|tailor|customize|start|enable|pause|resume|continue)\b/i.test(content)) {
      try {
        const { data } = await api.post('/conversations/ai-intent', { content });
        if (data.intent === 'PREPARE') { await send('Prepare resumes for all eligible jobs', true); return; }
        if (data.intent === 'START') { await send('Start Autopilot', true); return; }
        if (data.intent === 'PAUSE') { await send('Pause Autopilot', true); return; }
        if (data.intent === 'RESUME') { await send('Resume Autopilot', true); return; }
        if (data.intent === 'PENDING') { await send('Show my pending applications', true); return; }
        if (data.intent === 'DOWNLOAD' && /\b(?:this|that) company\b/i.test(content)) {
          const rows = executions.filter(e => e.toolName === 'review_application_materials' && Array.isArray(e.result))
            .flatMap(e => e.result as any[]).filter(r => r.resume_id && r.resume_version_number);
          const unique = Array.from(new Map(rows.map(r => [r.resume_id + ':' + r.resume_version_number, r])).values());
          if (unique.length === 1) { setDraft(''); await downloadVersion(unique[0].resume_id, unique[0].resume_version_number); return; }
          setError('Which company do you mean? Include its name or select a recorded resume from the application history.'); return;
        }
      } catch { /* Continue with deterministic command handling if intent service is unavailable. */ }
    }
    setDraft(''); setError(''); setBusy(true);
    try {
      let id = conversationId;
      if (!id) {
        const created = await api.post('/conversations', {});
        id = created.data.id;
      }
      setStreamingText('');
      const controller=new AbortController();streamAbort.current=controller;
      const data = await streamChat(`/conversations/${id}/stream`, { content }, event => {
        if (event.userMessage) setMessages(current => [...current, event.userMessage]);
      }, text => setStreamingText(current => current + text),controller.signal);
      setConversationId(id);
      setMessages(current => [...current, data.assistantMessage]);
      setExecutions(current => [...current, ...(data.toolExecutions ?? [])]);
      setResponseMode(data.responseMode??'local');
      setProviderNotice((data.notices??[]).join(' '));
      setRegeneratable((data.toolExecutions??[]).length===0 ? {id:data.assistantMessage.id,prompt:content} : null);
      setStreamingText('');
      await loadConversations();
    } catch (e: any) {
      if(e.name==='AbortError') {
        setStreamingText('');setError('Response display stopped. The server may finish saving the message; refresh the chat to check.');return;
      }
      setDraft(content);
      setError(e.message ?? e.response?.data?.message ?? 'The response stopped. If the message was sent, it may already be saved.');
    } finally { streamAbort.current=null;setBusy(false); }
  };

  const confirmAction = async () => {
    if (!pendingAction || busy) return;
    setBusy(true); setError(''); setActionResult('');
    try {
      if (pendingAction.kind === 'import' && pendingAction.listing) {
        const {data} = await api.post('/jobs', pendingAction.listing);
        setActionJobs([data]); setActionResult('Public listing saved to your account. Review the original link before applying.');
        setPendingAction(null); setRetryAction(false);
        if(pendingAction.tailorAfter) {setSelectedPublicJob(null);setSelectedMatchKey(data.id);void openTailorPicker(data.id);}
        if(pendingAction.bundleAfter) void openBundlePicker(data.id);
        return;
      }
      if (pendingAction.kind === 'agent' && (pendingAction.action === 'AGENT_START' || pendingAction.action === 'AGENT_PAUSE')) {
        const start = pendingAction.action === 'AGENT_START';
        const {data} = await api.post(start ? '/agent/start' : '/agent/pause', {});
        if (data.state !== (start ? 'RUNNING' : 'PAUSED')) throw new Error('Unexpected agent state');
        setActionResult(start ? 'Autopilot started with your saved preferences.' : 'Autopilot paused. Your queue is preserved.');
        setPendingAction(null); setRetryAction(false); return;
      }
      let threadId = conversationId;
      if (!threadId) { const created = await api.post('/conversations', {}); threadId = created.data.id; setConversationId(threadId); }
      const actionRequest = pendingAction.kind === 'agent'
        ? { type: pendingAction.action, actionKey: pendingAction.actionKey }
        : pendingAction.kind === 'import'
        ? { type: pendingAction.importer === 'URL' ? 'IMPORT_JOB_URL' : `IMPORT_${pendingAction.importer}`, actionKey: pendingAction.actionKey, url: pendingAction.url }
        : pendingAction.kind === 'bundle'
          ? { type: 'CREATE_BUNDLE', actionKey: pendingAction.actionKey, jobId: pendingAction.jobId, resumeId: pendingAction.resumeId, resumeVersionNumber: pendingAction.version }
          : pendingAction.kind === 'profile'
            ? { type: 'UPDATE_PROFILE', actionKey: pendingAction.actionKey, profileField: pendingAction.field, profileValue: pendingAction.value }
            : pendingAction.kind === 'tailor'
              ? { type: 'TAILOR_RESUME', actionKey: pendingAction.actionKey, jobId: pendingAction.jobId, resumeId: pendingAction.resumeId, resumeVersionNumber: pendingAction.version }
              : pendingAction.kind === 'track'
                ? { type: 'CREATE_APPLICATION', actionKey: pendingAction.actionKey, jobId: pendingAction.jobId, bundleId: pendingAction.bundleId }
                : { type: 'UPDATE_APPLICATION_STATUS', actionKey: pendingAction.actionKey, applicationId: pendingAction.applicationId, status: pendingAction.status, candidateConfirmedApplied: pendingAction.status === 'APPLIED' };
      const { data } = await api.post(`/conversations/${threadId}/actions`, actionRequest);
      const savedAction: ConfirmedActionView = {
        ...data,
        actionKey: data.actionKey ?? pendingAction.actionKey,
        type: data.type ?? actionRequest.type,
        status: data.status ?? 'COMPLETED',
      };
      setConfirmedActions(current => [savedAction, ...current.filter(item => item.actionKey !== savedAction.actionKey)]);
      if (pendingAction.kind === 'agent') {
        const result = data.result;
        setActionResult(result.taskId ? `Discovery queued as task ${result.taskId}.`
          : typeof result.queued === 'number' ? `${result.queued} preparation tasks queued for review.`
          : result.state === 'MANUAL_QUEUE_RESUMED' ? 'Manual queue resumed. Scheduled Autopilot remains disabled.'
          : `Autopilot state: ${result.state}.`);
        if (typeof result.queued === 'number' && result.queued > 0) {
          // The durable queue remains available to the scheduled worker if this tab closes.
          void processOwnPreparations(result.queued);
        }
        setPendingAction(null); setRetryAction(false);
      } else if (pendingAction.kind === 'import') {
        const result = data.result;
        setActionJobs(result.importedJobs ?? []);
        if(pendingAction.tailorAfter && result.importedJobs?.length===1) {
          setSelectedPublicJob(null);setSelectedMatchKey(result.importedJobs[0].id);
          void openTailorPicker(result.importedJobs[0].id);
        }
        if(pendingAction.bundleAfter && result.importedJobs?.length===1) void openBundlePicker(result.importedJobs[0].id);
        setActionResult(result.status === 'SUCCESS' ? `Imported ${result.importedCount} job${result.importedCount === 1 ? '' : 's'}; ${result.skippedCount} duplicate or unsupported entries were skipped.` : `Import ${result.status?.toLowerCase() ?? 'finished'}: ${result.message ?? 'No jobs were added.'}`);
        if (result.status === 'FAILED') { setPendingAction({ ...pendingAction, actionKey: crypto.randomUUID() }); setRetryAction(true); }
        else { setPendingAction(null); setRetryAction(false); }
      } else if (pendingAction.kind === 'bundle') {
        const result = data.result;
        setActionResult(`Draft bundle created for ${result.jobTitle ?? 'the selected job'} using resume version ${result.resumeVersionNumber}. No application was submitted.`);
        setPendingAction(null); setRetryAction(false);
      } else if (pendingAction.kind === 'tailor') {
        const result = data.result;
        setTailoredResume({ resumeId: result.resumeId, version: result.resumeVersionNumber, jobTitle: result.jobTitle, exported: false });
        setActionResult(`Created tailored resume version ${result.resumeVersionNumber} for ${result.jobTitle}. The source version was preserved; review the tailored content before using it.`);
        setPendingAction(null); setRetryAction(false);
      } else if (pendingAction.kind === 'track') {
        const result = data.result;
        setActionResult(`Application tracking started for ${result.job_title ?? pendingAction.jobTitle}. The saved bundle's exact resume and answer snapshots were recorded.`);
        setPendingAction(null); setRetryAction(false);
      } else if (pendingAction.kind === 'status') {
        setActionResult(pendingAction.status === 'APPLIED' ? 'Your candidate-confirmed submission is recorded as APPLIED. ApplyPilot did not submit anything to the employer.' : `Application status updated to ${pendingAction.status}.`);
        setPendingAction(null); setRetryAction(false);
      } else {
        setActionResult(pendingAction.field==='fullName' ? 'Your profile name was saved.'
          : `Your ${pendingAction.field} profile field was updated after confirmation.`); setPendingAction(null); setRetryAction(false);
      }
    } catch (e: any) { setRetryAction(true); setError(e.response?.data?.message ?? 'The confirmed action could not be completed. No application was submitted.'); }
    finally { setBusy(false); }
  };

  const rename = async (conversation: Conversation) => {
    const title = window.prompt('Rename conversation', conversation.title);
    if (!title?.trim() || title.trim() === conversation.title) return;
    try { const { data } = await api.patch(`/conversations/${conversation.id}`, { title: title.trim() }); setConversations(rows => rows.map(row => row.id === data.id ? data : row)); }
    catch { setError('Conversation could not be renamed.'); }
  };

  const remove = async (conversation: Conversation) => {
    if (!window.confirm(`Delete chat “${conversation.title}”? This removes only conversation messages. Application and resume records are retained.`)) return;
    try { await api.delete(`/conversations/${conversation.id}`); setConversations(rows => rows.filter(row => row.id !== conversation.id)); if (conversationId === conversation.id) { setConversationId(''); setMessages([]); setExecutions([]); setConfirmedActions([]); } }
    catch { setError('Conversation could not be deleted.'); }
  };

  const executionFor = (message: Message) => executions.filter(x => x.messageId === message.id && x.status === 'SUCCEEDED');
  const renderJobs=()=>discoverySource && <JobResults jobs={discoveryResults} matches={jobMatchResults} source={discoverySource}
    onAnalyze={job=>void analyzePublicJob(job)} onTailor={job=>confirmPublicJobImport(job,true)}
    onBundle={job=>confirmPublicJobImport(job,false,true)} onImport={job=>confirmPublicJobImport(job)}/>;
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); } catch { setError('Clipboard access is unavailable in this browser.'); } };
  const [previewUrl, setPreviewUrl] = useState('');
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);
  const previewVersion = async (resumeId: string, version: number) => {
    try {
      const { data } = await api.get(`/resumes/${resumeId}/versions/${version}/download`, { responseType: 'blob' });
      if (!data.type?.startsWith('application/pdf')) { setError('This version is not a PDF. Export it as PDF first.'); return; }
      setPreviewUrl(URL.createObjectURL(data)); setError('');
    } catch { setError('That exact resume version could not be previewed.'); }
  };
  const downloadVersion = async (resumeId: string, version: number) => {
    try { const response = await api.get(`/resumes/${resumeId}/versions/${version}/download`, { responseType: 'blob' }); const url = URL.createObjectURL(response.data); const link = document.createElement('a'); link.href = url; link.download = `resume-v${version}${response.data.type?.startsWith('application/pdf') ? '.pdf' : response.data.type?.includes('wordprocessingml') ? '.docx' : ''}`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 30000); }
    catch { setError('That exact resume version could not be retrieved.'); }
  };
  const saveFollowup = async (applicationId: string) => {
    if (!followupDueAt) { setError('Choose a date and time for this follow-up.'); return; }
    setBusy(true); setError('');
    try {
      await api.post(`/applications/${applicationId}/followups`, { dueAt: new Date(followupDueAt).toISOString(), reminderEnabled: followupReminder, note: followupNote.trim() || null });
      setActionResult('Follow-up saved to this application.'); setFollowupFor(''); setFollowupDueAt(''); setFollowupNote('');
    } catch (e: any) { setError(e.response?.data?.message ?? 'Follow-up could not be saved. Your application history was not changed.'); }
    finally { setBusy(false); }
  };
  const completeFollowup = async (id: string) => {
    setError('');
    try { await api.patch(`/followups/${id}`, { completed: true }); setCompletedFollowups(current => ({ ...current, [id]: true })); }
    catch (e: any) { setError(e.response?.data?.message ?? 'Follow-up could not be marked complete.'); }
  };
  const markNotificationRead = async (id: string) => {
    setError('');
    try { await api.patch(`/notifications/${id}/read`, {}); setReadNotifications(current => ({ ...current, [id]: true })); }
    catch (e: any) { setError(e.response?.data?.message ?? 'Notification could not be marked read.'); }
  };

  const exportTailoredResume = async () => {
    if (!tailoredResume) return;
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`/resumes/${tailoredResume.resumeId}/versions/${tailoredResume.version}/export?format=pdf`);
      setTailoredResume({ ...tailoredResume, version: data.version, exported: true });
      setActionResult(`PDF export created as resume version ${data.version}. Review and download it before preparing an application.`);
    } catch (e: any) { setError(e.response?.data?.message ?? 'Resume PDF export failed. The original and tailored source versions remain available.'); }
    finally { setBusy(false); }
  };

  return <div className={`chat-workspace chat-focused ${sidebarOpen?'sidebar-open':'sidebar-closed'}`}>
    {sidebarOpen && <button className="sidebar-backdrop" aria-label="Close sidebar" onClick={()=>setSidebarOpen(false)}/>}
    <aside className="chat-history" aria-label="Chat history" hidden={!sidebarOpen}>
      <div className="chat-sidebar-brand"><span className="brandmark">✦</span><b>ApplyPilot</b>
        <button className="chat-icon-button" aria-label="Collapse sidebar" onClick={()=>setSidebarOpen(false)}><PanelLeft size={18}/></button></div>
      <button className="button dark full" onClick={() => void newChat()}><MessageSquarePlus size={16}/> New chat</button>
      <label className="chat-search"><Search size={15}/><span className="sr-only">Search conversations</span><input value={filter} onChange={e => setFilter(e.target.value)} placeholder="Search chats" /></label>
      <div className="chat-history-list" role={visibleConversations.length ? 'list' : 'region'} aria-label="Conversations">
        {visibleConversations.length ? visibleConversations.map(c => <div className={`chat-history-row ${c.id === conversationId ? 'selected' : ''}`} key={c.id} role="listitem">
          <button className="chat-history-select" onClick={() => {if(c.id!==conversationId){resetChatTools();setConversationId(c.id);}}} aria-current={c.id === conversationId ? 'page' : undefined}>{c.title}</button>
          <button className="chat-mini-action" aria-label={`Rename ${c.title}`} onClick={() => void rename(c)}><Pencil size={13}/></button>
          <button className="chat-mini-action" aria-label={`Delete ${c.title}`} onClick={() => void remove(c)}><Trash2 size={13}/></button>
        </div>) : <p className="chat-history-empty">{filter ? 'No matching chats.' : 'Your conversations will appear here.'}</p>}
      </div>
      <p className="chat-privacy-note">Private to your account. Deleting a chat does not delete applications or resumes.</p>
    </aside>
    <section className="chat-main" aria-labelledby="chat-title">
      <header className="chat-heading"><div><button className="chat-icon-button" aria-label={sidebarOpen?'Hide sidebar':'Open sidebar'} onClick={()=>setSidebarOpen(!sidebarOpen)}><PanelLeft size={19}/></button><h2 id="chat-title">ApplyPilot chat</h2>{sessionStorage.getItem('recruiterGuest')==='true'&&<span className="guest-badge">Fictional demo</span>}</div>
        <div><button className="chat-icon-button" aria-label={theme==='light'?'Use dark theme':'Use light theme'} onClick={()=>setTheme(theme==='light'?'dark':'light')}>{theme==='light'?<Moon size={18}/>:<Sun size={18}/>}</button>
      <details className="chat-settings"><summary aria-label="AI settings"><Settings2 size={18}/></summary><div>
        <b>AI connection</b><p>{aiMode==='gemini'?'Gemini is configured for public guidance. Private account data stays in ApplyPilot.':aiMode==='ollama'?'Local Ollama configured.':'Local tools are available. Cloud inference is not configured.'}</p>
        <button className="button outline" disabled={diagnosticBusy} onClick={()=>void checkProvider()}>{diagnosticBusy?'Checking…':'Test Gemini connection'}</button>
        {diagnostic && <p role="status">{diagnostic}</p>}
        {browserModel && <p>Local Ollama connected: {browserModel}</p>}
        <button className="button outline" onClick={()=>void connectLocal()}>Connect local Ollama</button>
        {browserModel && <button className="button outline" onClick={()=>{setBrowserModel('');setLocalMessages([]);}}>Disconnect</button>}
        <p>Use /local followed by your message. Local replies stay in this tab and cannot change your account.</p>
      </div></details>{onSignout&&<button className="chat-icon-button" aria-label="Sign out" title="Sign out" onClick={onSignout}><LogOut size={18}/></button>}</div></header>
      {error && <div role="alert" className="chat-error">{error}<button onClick={() => setError('')} aria-label="Dismiss error">×</button></div>}
      {providerNotice && <div role="status" className="chat-provider-notice">{providerNotice}<button onClick={()=>setProviderNotice('')} aria-label="Dismiss provider notice">×</button></div>}
      {extensionJobContext && <div className="chat-extension-context" role="status">A public job link from the extension is ready. Review the message and press Send to continue; it will ask before importing.</div>}
      <div className="chat-scroll-area" ref={scrollAreaRef} tabIndex={0} role="region" aria-label="Chat messages and tools">
      <div className="chat-transcript" aria-live="polite" aria-relevant="additions text">
          {!messages.length && <div className="chat-welcome"><h3>How can I help?</h3><p>Ask me about your profile, resumes, jobs or applications.</p><small>Type “help” for examples.</small></div>}
        {messages.map(message => <article className={`chat-message ${message.role.toLowerCase()}`} key={message.id}>
          <div className="chat-message-label">{message.role === 'USER' ? 'You' : 'ApplyPilot'}</div>
          {message.role==='ASSISTANT' ? <div className="message-markdown"><ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown></div> : <p>{message.content}</p>}
          {message.role === 'ASSISTANT' && <div className="chat-message-actions"><button onClick={() => void copy(message.content)} aria-label="Copy response"><Copy size={14}/> Copy</button>
            {regeneratable?.id===message.id && <button disabled={busy} onClick={()=>void send(regeneratable.prompt,true)}><RotateCcw size={14}/> Regenerate</button>}</div>}
          {message.role === 'ASSISTANT' && executionFor(message).map(tool => {
            const payload=tool.result as {search?:any;matches?:Record<string,any>;filters?:SearchContext}|null;
            if(tool.toolName==='public_job_search' && payload?.search) {
              const {search,matches}=payload;
              const visible=(search.jobs??[]).filter((job:any)=>!payload.filters?.suitable || matches?.[job.applicationUrl]?.eligibilityStatus!=='NOT_ELIGIBLE');
              return <JobResults key={tool.id} jobs={visible} matches={{...matches,...jobMatchResults}}
                source={{name:search.source,url:search.sourceUrl,retrievedAt:search.retrievedAt,stale:!!search.stale}}
                onAnalyze={job=>void analyzePublicJob(job)} onTailor={job=>confirmPublicJobImport(job,true)}
                onBundle={job=>confirmPublicJobImport(job,false,true)} onImport={job=>confirmPublicJobImport(job)}/>;
            }
            if (tool.toolName === 'daily_activity') return null;
            if (tool.toolName === 'review_application_materials' && Array.isArray(tool.result)) return <div className="chat-card-list" key={tool.id} aria-label="Application documents">
              {tool.result.map(row => <article className="chat-document-card" key={row.id}>
                <div><b>{row.job_title} · {row.company || 'Company unavailable'}</b>
                  <small>{String(row.status).replaceAll('_',' ')} · {row.applied_at ? 'Submitted '+new Date(row.applied_at).toLocaleDateString() : 'No confirmed submission'}</small>
                </div>
                {row.resume_id && row.resume_version_number
                  ? <button className="button outline" onClick={() => void downloadVersion(row.resume_id, row.resume_version_number)}>Download version {row.resume_version_number}</button>
                  : <small>No exact resume selected</small>}
              </article>)}
            </div>;
            if (tool.toolName === 'list_resumes' && Array.isArray(tool.result)) return tool.result.length ? <div className="chat-card-list" key={tool.id} aria-label="Resume documents">{(tool.result as any[]).map(row => <div className="chat-document-card" key={row.id}><FileText size={18}/><div><b>{row.filename}</b><small>Private Resume Vault · {row.size ? `${Math.max(1, Math.round(row.size / 1024))} KB` : 'saved resume'}</small></div><button className="button outline" onClick={async () => { try { const response = await api.get(`/resumes/${row.id}/download`, { responseType: 'blob' }); const url = URL.createObjectURL(response.data); const link = document.createElement('a'); link.href = url; link.download = row.filename || 'resume'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 30000); } catch { setError('This resume could not be downloaded.'); } }}>Download</button></div>)}</div> : null;
            if (tool.toolName === 'list_saved_jobs' && Array.isArray(tool.result)) return <div className="chat-card-list" key={tool.id} aria-label="Saved job opportunities">{(tool.result as any[]).map(row => <article className="chat-document-card chat-job-card" key={row.id}><div><b>{row.title}</b><small>{row.company ?? 'Company unavailable'} · {row.location ?? 'Location unavailable'}</small>{jobMatchResults[row.id] && <div className="chat-match-result"><b>Eligibility: {jobMatchResults[row.id].eligibilityStatus ?? 'UNKNOWN'}</b><span>Matched: {(jobMatchResults[row.id].matchingRequirements ?? []).join(', ') || 'No verified matches listed'}</span><span>Missing: {(jobMatchResults[row.id].missingRequirements ?? []).join(', ') || 'None identified'}</span>{(jobMatchResults[row.id].eligibilityReasons ?? []).map((reason: string, i: number) => <small key={i}>{reason}</small>)}</div>}</div><div><button className="button outline" disabled={matchBusy === row.id} onClick={() => void analyzeJob(row.id)}>{matchBusy === row.id ? 'Checking…' : 'Match & eligibility'}</button><button className="button outline" onClick={() => void openBundlePicker(row.id)}>Prepare draft</button></div></article>)}</div>;
            if (tool.toolName === 'get_resume_versions' && Array.isArray(tool.result)) return <div className="chat-card-list" key={tool.id} aria-label="Historical resume versions">{(tool.result as any[]).map(row => <div className="chat-document-card" key={`${row.resumeId}-${row.version}`}><FileText size={18}/><div><b>Resume version {row.version}</b><small>Saved {row.createdAt ? new Date(row.createdAt).toLocaleDateString() : 'date unavailable'}</small></div>{row.fileAvailable===false?<small>Text draft · ask to open resume studio to export</small>:<button className="button outline" onClick={() => void downloadVersion(row.resumeId, row.version)}>Download exact version</button>}</div>)}</div>;
            if (tool.toolName === 'list_applications' && Array.isArray(tool.result)) {
              const query = applicationHistoryQuery.trim().toLocaleLowerCase();
              const rows = (tool.result as any[]).filter(row => (applicationHistoryStatus === 'ALL' || row.status === applicationHistoryStatus) && (!query || `${row.job_title ?? ''} ${row.company ?? ''}`.toLocaleLowerCase().includes(query)));
              return <div className="chat-card-list" key={tool.id} aria-label="Application history">
                <div className="chat-history-filters"><label>Search application history<input aria-label="Search applications by company or role" value={applicationHistoryQuery} onChange={e => setApplicationHistoryQuery(e.target.value)} placeholder="Company or role"/></label><label>Filter by status<select aria-label="Filter applications by status" value={applicationHistoryStatus} onChange={e => setApplicationHistoryStatus(e.target.value)}><option value="ALL">All statuses</option>{['SAVED','PREPARING','READY_FOR_REVIEW','APPLIED','SHORTLISTED','INTERVIEW','REJECTED','OFFER','WITHDRAWN'].map(status => <option key={status} value={status}>{status.replaceAll('_',' ')}</option>)}</select></label><span role="status">Showing {rows.length} of {(tool.result as any[]).length} recent records</span></div>
                {rows.length ? rows.map(row => <article className="chat-document-card chat-application-card" key={row.id}><div><b>{row.job_title ?? 'Application'} · {row.company ?? 'Company unavailable'}</b><small>Status: {row.status} · {row.applied_at ? `Applied ${new Date(row.applied_at).toLocaleDateString()}` : 'Not marked submitted'}</small>{row.resume_id && <small>Recorded resume · version {row.resume_version_number ?? 'unknown'}</small>}{(snapshotItems(row.answer_snapshot).length>0||snapshotItems(row.certifications_snapshot).length>0)&&<details><summary>Confirmed application details</summary>
                  {snapshotItems(row.answer_snapshot).map((a,i)=><p key={'answer-'+i}><b>{String(a.question??'Question')}</b><br/>{String(a.answer??'')}</p>)}
                  {snapshotItems(row.certifications_snapshot).map((c,i)=><p key={'cert-'+i}>{String(c.name??'Certification')}{c.issuer?' · '+String(c.issuer):''}</p>)}
                </details>}{resumeComparisons[row.id] && <details open><summary>Resume comparison · version {resumeComparisons[row.id].fromVersion} to {resumeComparisons[row.id].latestVersion}</summary><b>Added lines</b><pre>{resumeComparisons[row.id].added.join('\n') || 'No added lines.'}</pre><b>Removed lines</b><pre>{resumeComparisons[row.id].removed.join('\n') || 'No removed lines.'}</pre></details>}{followupFor === row.id && <section className="chat-followup-form" aria-label={`Schedule follow-up for ${row.job_title ?? 'application'}`}><label>Follow-up date and time<input type="datetime-local" required value={followupDueAt} onChange={e => setFollowupDueAt(e.target.value)}/></label><label>Note<input value={followupNote} maxLength={1000} onChange={e => setFollowupNote(e.target.value)} placeholder="Optional note"/></label><label><input type="checkbox" checked={followupReminder} onChange={e => setFollowupReminder(e.target.checked)}/> Enable reminder</label><button className="button dark" disabled={busy || !followupDueAt} onClick={() => void saveFollowup(row.id)}>Save follow-up</button><button className="button outline" onClick={() => setFollowupFor('')}><ActionIcon name="Cancel"/>Cancel</button></section>}</div><div>{row.resume_id && row.resume_version_number && <><button className="button outline" onClick={() => void downloadVersion(row.resume_id, row.resume_version_number)}>Download recorded resume</button><button className="button outline" onClick={() => void openBundlePicker('', row.resume_id, row.resume_version_number)}>Reuse exact version in a new draft</button><button className="button outline" onClick={() => void compareHistoricalResume(row.id, row.resume_id, row.resume_version_number)}>Compare with latest</button></>}{followupFor !== row.id && <button className="button outline" onClick={() => setFollowupFor(row.id)}>Schedule follow-up</button>}<label>Application status<select aria-label={`Status for ${row.job_title ?? 'application'}`} value={applicationStatusChoices[row.id] ?? row.status} onChange={e => setApplicationStatusChoices(current => ({ ...current, [row.id]: e.target.value }))}>{row.status === 'APPLIED' && <option value="APPLIED">APPLIED</option>}{['SAVED','PREPARING','READY_FOR_REVIEW','SHORTLISTED','INTERVIEW','REJECTED','OFFER','WITHDRAWN'].map(status => <option key={status} value={status}>{status.replaceAll('_',' ')}</option>)}</select></label><button className="button outline" disabled={(applicationStatusChoices[row.id] ?? row.status) === row.status} onClick={() => requestStatusConfirmation(row.id, applicationStatusChoices[row.id] ?? row.status)}>Review status update</button>{row.status !== 'APPLIED' && <button className="button outline" onClick={() => requestAppliedConfirmation(row.id)}>I already submitted this application</button>}</div></article>) : <p>No applications match these filters.</p>}
              </div>;
            }
            if (tool.toolName === 'list_followups' && Array.isArray(tool.result)) return <div className="chat-card-list" key={tool.id} aria-label="Follow-up reminders">{(tool.result as any[]).map(row => <article className="chat-document-card" key={row.id}><div><b>{row.note || 'Application follow-up'}</b><small>Due {row.due_at ? new Date(row.due_at).toLocaleString() : 'date unavailable'} · Reminder {row.reminder_enabled ? 'on' : 'off'}</small><small>{row.completed_at || completedFollowups[row.id] ? 'Completed' : 'Open'}</small></div>{!row.completed_at && !completedFollowups[row.id] && <button className="button outline" onClick={() => void completeFollowup(row.id)}>Mark complete</button>}</article>)}</div>;
            if (tool.toolName === 'list_notifications' && Array.isArray(tool.result)) return <div className="chat-card-list" key={tool.id} aria-label="Notifications">{(tool.result as any[]).map(row => <article className="chat-document-card" key={row.id}><div><b>{row.title ?? row.kind ?? 'Notification'}</b><small>{row.body ?? ''}</small>{row.scheduled_at && <small>Scheduled {new Date(row.scheduled_at).toLocaleString()}</small>}</div>{!readNotifications[row.id] && <button className="button outline" onClick={() => void markNotificationRead(row.id)}>Mark read</button>}</article>)}</div>;
            return null;
          })}
        </article>)}
        {streamingText && <article className="chat-message assistant streaming"><div className="chat-message-label">ApplyPilot</div><div className="message-markdown"><ReactMarkdown remarkPlugins={[remarkGfm]}>{streamingText}</ReactMarkdown></div></article>}
        {localMessages.map(message => <article className="chat-message" key={message.id}><div className="chat-message-label">{message.role === 'USER' ? 'You · local' : 'Ollama · local'}</div><p>{message.content}</p></article>)}
        {busy && !streamingText && <div className="chat-thinking" role="status"><span/> {aiAvailable?'Preparing a response…':'Checking your account data…'}</div>}
        <div ref={endRef}/>
      </div>
      {discoverySource && !searchMessageId && renderJobs()}
      {batchPicker && <section className="chat-confirm-card" aria-label="Review resume preparation">
        <h3>Prepare tailored PDFs</h3><p>Each job gets a separate draft PDF; your source remains unchanged. Eligibility is not confirmed by tailoring.</p>
        <ul>{batchPicker.map(job=><li key={job.applicationUrl}>{job.company} · {job.title} · {jobMatchResults[job.applicationUrl]?.eligibilityStatus??'UNKNOWN'}</li>)}</ul>
        {batchPicker.some(job=>jobMatchResults[job.applicationUrl]?.eligibilityStatus!=='ELIGIBLE') &&
          <label><input type="checkbox" checked={batchReviewed} onChange={e=>setBatchReviewed(e.target.checked)}/> I understand some eligibility requirements remain unverified. Prepare drafts for review only.</label>}
        <label>Source resume<select value={selectedResume} onChange={e=>void selectResume(e.target.value)}>
          <option value="">Choose a resume</option>{resumes.map(r=><option key={r.id} value={r.id}>{r.filename}</option>)}
        </select></label>
        {selectedResume && <label>Source version<select value={selectedVersion||''} onChange={e=>setSelectedVersion(Number(e.target.value))}>
          <option value="">Choose a version</option>{resumeVersions.map(v=><option key={v.version} value={v.version}>Version {v.version}</option>)}
        </select></label>}
        <button className="button dark" disabled={!selectedVersion||busy||(batchPicker.some(job=>jobMatchResults[job.applicationUrl]?.eligibilityStatus!=='ELIGIBLE')&&!batchReviewed)} onClick={()=>void prepareSearchResumes()}>Confirm and generate PDFs</button>
        <button className="button outline" onClick={()=>setBatchPicker(null)}><ActionIcon name="Cancel"/>Cancel</button>
      </section>}
      {!!batchResults.length && <section className="chat-confirm-card" aria-label="Prepared resumes">
        <h3>Resume preparation results</h3>{batchResults.map((r,i)=><p key={i}>{r.title} · {r.error
          ? `Not completed: ${r.error}` : <button className="button outline" onClick={()=>void downloadVersion(r.resumeId!,r.version!)}>Download PDF · v{r.version}</button>}</p>)}
      </section>}
      {pendingMaster && <section className="chat-confirm-card" aria-label="Confirm master resume">
        <h3>Review master resume</h3><p>Use {pendingMaster.filename}, version {pendingMaster.version}, for future preparation? Existing versions stay unchanged.</p>
        <button className="button dark" disabled={busy} onClick={async () => {
          setBusy(true);
          try { await api.put('/agent/master-resume', {resumeId:pendingMaster.resumeId,version:pendingMaster.version});
            setPendingMaster(null); setActionResult('Master resume saved. No applications were submitted.');
          } catch (e:any) { setError(e.response?.data?.message ?? 'Could not save the master resume.'); }
          finally { setBusy(false); }
        }}>Confirm master resume</button>
        <button className="button outline" onClick={()=>setPendingMaster(null)}><ActionIcon name="Cancel"/>Cancel</button>
      </section>}
      {confirmedActions.length > 0 && <section className="chat-confirmed-actions" aria-label="Confirmed actions"><h3>Confirmed actions</h3>{confirmedActions.map(action => {
        const [label,details]=actionSummary(action);
        return <article key={action.actionKey}><b>{label}</b><small>{action.status} · {action.completedAt ? new Date(action.completedAt).toLocaleString() : action.createdAt ? new Date(action.createdAt).toLocaleString() : 'Saved confirmation'}</small>{details && <p>{details}</p>}</article>;
      })}</section>}
      {pendingAction && <section className="chat-confirm-card" aria-label="Confirm requested action"><h3>Review before continuing</h3>{pendingAction.kind === 'agent' ? <p>{agentActionLabels[pendingAction.action]} Employer submission remains disabled.</p> : pendingAction.kind === 'import' && pendingAction.listing ? <p>Save the listed details of <b>{pendingAction.listing.title}</b> from {pendingAction.listing.source} with application link <b>{pendingAction.url}</b>? Check the original posting before using the saved details.</p> : pendingAction.kind === 'import' ? <p>ApplyPilot will retrieve this public {pendingAction.importer === 'URL' ? 'job page' : `${pendingAction.importer} source`} at <b>{pendingAction.url}</b> and save extracted job details to your account. The site will not be accessed until you confirm.</p> : pendingAction.kind === 'bundle' ? <p>Create a separate DRAFT application bundle for job <code>{pendingAction.jobId}</code> using resume <code>{pendingAction.resumeId}</code>, version {pendingAction.version}. Review it before any use. Nothing will be submitted to an employer.</p> : pendingAction.kind === 'tailor' ? <p>Create a new evidence-preserving tailored version of resume <code>{pendingAction.resumeId}</code>, version {pendingAction.version}, for saved job <code>{pendingAction.jobId}</code>. The original version remains unchanged; no employer submission occurs.</p> : pendingAction.kind === 'profile' ? <p>Update your profile field <b>{pendingAction.field}</b> to <b>{pendingAction.value}</b>. This value will be saved only after you confirm.</p> : pendingAction.kind === 'track' ? <p>Create an application history record for <b>{pendingAction.jobTitle}</b> from the selected preparation bundle, preserving its exact resume version and answer snapshots. This does not submit to an employer.</p> : pendingAction.status === 'APPLIED' ? <p>Only if you already submitted this application on the employer's site, confirm that fact to record its status as APPLIED. ApplyPilot will not submit the application.</p> : <p>After reviewing the application history, confirm changing the status to <b>{pendingAction.status.replaceAll('_',' ')}</b>. This records a tracking update only and does not contact the employer.</p>}<div><button className="button dark" disabled={busy} onClick={() => void confirmAction()}>{busy?'Working…':retryAction?'Retry action':'Confirm'}</button><button className="button outline" disabled={busy} onClick={() => {setPendingAction(null);setRetryAction(false);}}><ActionIcon name="Cancel"/>Cancel</button></div></section>}
      {bundlePicker && <section data-chat-tool-active className="chat-confirm-card chat-bundle-picker" aria-label="Prepare application draft"><h3>Choose the exact materials</h3><label>Saved job<select value={selectedJob} onChange={e => setSelectedJob(e.target.value)}><option value="">Select a saved job</option>{jobs.map(j => <option key={j.id} value={j.id}>{j.title} · {j.company}</option>)}</select></label><label>Resume<select value={selectedResume} onChange={e => void selectResume(e.target.value)}><option value="">Select a resume</option>{resumes.map(r => <option key={r.id} value={r.id}>{r.filename}</option>)}</select></label><label>Exact version<select value={selectedVersion || ''} onChange={e => setSelectedVersion(Number(e.target.value))}><option value="">Select a resume version</option>{resumeVersions.map(v => <option key={v.version} value={v.version}>Version {v.version} · {new Date(v.createdAt).toLocaleDateString()}</option>)}</select></label><div><button className="button dark" disabled={!selectedJob || !selectedResume || !selectedVersion} onClick={reviewBundleAction}>Review draft details</button><button className="button outline" onClick={() => setBundlePicker(false)}><ActionIcon name="Cancel"/>Cancel</button></div></section>}
      {trackPicker && <section data-chat-tool-active className="chat-confirm-card chat-bundle-picker" aria-label="Track prepared application"><h3>Choose a prepared application</h3>{candidateBundles.length ? <label>Prepared application<select value={selectedBundle} onChange={e => setSelectedBundle(e.target.value)}><option value="">Select a ready bundle</option>{candidateBundles.map(b => <option key={b.id} value={b.id}>{b.jobTitle ?? b.title} · {b.status} · resume version {b.resumeVersionNumber}</option>)}</select></label> : <p>No ready preparation bundles are available yet. Prepare and approve a bundle first.</p>}<div><button className="button dark" disabled={!selectedBundle} onClick={reviewTrackAction}>Review tracking record</button><button className="button outline" onClick={() => setTrackPicker(false)}><ActionIcon name="Cancel"/>Cancel</button></div></section>}
      {tailorPicker && <section data-chat-tool-active className="chat-confirm-card chat-bundle-picker" aria-label="Tailor resume for saved job"><h3>Select source evidence and target job</h3><label>Saved job<select value={selectedJob} onChange={e => setSelectedJob(e.target.value)}><option value="">Select a saved job</option>{jobs.map(j => <option key={j.id} value={j.id}>{j.title} · {j.company}</option>)}</select></label><label>Resume<select value={selectedResume} onChange={e => void selectResume(e.target.value)}><option value="">Select a resume</option>{resumes.map(r => <option key={r.id} value={r.id}>{r.filename}</option>)}</select></label><label>Exact source version<select value={selectedVersion || ''} onChange={e => setSelectedVersion(Number(e.target.value))}><option value="">Select a resume version</option>{resumeVersions.map(v => <option key={v.version} value={v.version}>Version {v.version} · {new Date(v.createdAt).toLocaleDateString()}</option>)}</select></label><p>Tailoring uses only the saved job description and exact resume version. No unsupported qualifications are added.</p><div><button className="button dark" disabled={!selectedJob || !selectedResume || !selectedVersion} onClick={reviewTailorAction}>Review tailoring</button><button className="button outline" onClick={() => setTailorPicker(false)}><ActionIcon name="Cancel"/>Cancel</button></div></section>}
      {answerComposer && <section data-chat-tool-active className="chat-confirm-card chat-bundle-picker" aria-label="Draft an evidence-based answer"><h3>Draft from verified resume evidence</h3><label>Saved job<select value={selectedJob} onChange={e => void selectAnswerJob(e.target.value)}><option value="">Select a saved job</option>{jobs.map(j => <option key={j.id} value={j.id}>{j.title} · {j.company}</option>)}</select></label>{candidateBundles.length > 0 && <label>Optional DRAFT bundle<select value={selectedBundle} onChange={e => void selectAnswerBundle(e.target.value)}><option value="">Save to Answer Library only</option>{candidateBundles.map(b => <option key={b.id} value={b.id}>{b.jobTitle} · exact resume version {b.resumeVersionNumber}</option>)}</select></label>}<label>Resume<select value={selectedResume} onChange={e => void selectAnswerResume(e.target.value)}><option value="">Select a resume</option>{resumes.map(r => <option key={r.id} value={r.id}>{r.filename}</option>)}</select></label>{selectedResume && <label>Exact resume version<select value={selectedVersion || ''} onChange={e => selectAnswerVersion(Number(e.target.value))}><option value="">Select an exact version</option>{resumeVersions.map(v => <option key={v.version} value={v.version}>Version {v.version} · {new Date(v.createdAt).toLocaleDateString()}</option>)}</select></label>}<label>Application question<input value={answerQuestion} onChange={e => setAnswerQuestion(e.target.value)} maxLength={800}/></label><div className="chat-evidence-picker" aria-label="Choose supporting resume excerpts">{evidenceSnippets.map((excerpt, index) => <label key={index}><input type="checkbox" checked={selectedEvidence.includes(excerpt)} onChange={e => setSelectedEvidence(current => e.target.checked ? [...current, excerpt] : current.filter(x => x !== excerpt))}/><span>{excerpt}</span></label>)}{selectedResume && selectedVersion && !evidenceSnippets.length && <p>This resume version has no extracted text. Review or correct it in Resume Studio first.</p>}</div><div><button className="button dark" disabled={busy || !selectedEvidence.length || !answerQuestion.trim() || import.meta.env.VITE_REALCLOUD === 'true'} title={aiMode === 'ollama' ? undefined : 'This workspace has no local Ollama. Choose Write answer yourself.'} onClick={() => void draftEvidenceAnswer()}>{busy?'Drafting with local AI…':'Draft with local Ollama'}</button><button className="button outline" disabled={!selectedEvidence.length} onClick={() => { setAnswerEvidence(selectedEvidence.map(excerpt => ({ sourceType: 'resume', sourceId: selectedResume, version: selectedVersion, excerpt }))); setAnswerDraft(''); }}>Write answer yourself</button><button className="button outline" onClick={() => setAnswerComposer(false)}><ActionIcon name="Cancel"/>Cancel</button></div>{answerEvidence.length > 0 && <div className="chat-answer-editor"><label>Edit your answer before saving<textarea aria-label="Edit answer draft" value={answerDraft} onChange={e => setAnswerDraft(e.target.value)} maxLength={10000}/></label><small>Drafts are editable and remain unverified until you review every claim.</small><button className="button dark" disabled={!answerDraft.trim() || busy} onClick={() => void saveEvidenceAnswer()}>Save answer and evidence</button></div>}</section>}
      {actionResult && <div className="chat-action-result" role="status">{actionResult}<button className="button outline" onClick={() => setActionResult('')}>Dismiss</button></div>}
      {previewUrl && <section className="chat-confirm-card" aria-label="PDF preview"><h3>PDF preview</h3><button className="button outline" onClick={()=>setPreviewUrl('')}>Close preview</button><iframe title="Generated resume PDF" src={previewUrl} style={{width:'100%',height:'65vh',border:'1px solid #cbd5e1'}}/></section>}
      {tailoredResume && <section className="chat-confirm-card" aria-label="Tailored resume version"><h3>{tailoredResume.jobTitle} resume</h3><p>Tailored version {tailoredResume.version} is saved separately from its source.</p>{tailoredResume.exported ? <><button className="button dark" onClick={() => void downloadVersion(tailoredResume.resumeId, tailoredResume.version)}>Download tailored PDF</button><button className="button outline" onClick={() => void previewVersion(tailoredResume.resumeId, tailoredResume.version)}>Preview PDF</button></> : <button className="button dark" disabled={busy} onClick={() => void exportTailoredResume()}>{busy?'Exporting…':'Export reviewed version as PDF'}</button>}</section>}
      {actionJobs.length > 0 && <div className="chat-card-list chat-imported-jobs" aria-label="Imported job postings">{actionJobs.map(job => <article className="chat-document-card chat-job-card" key={job.id}><div><b>{job.title}</b><small>{job.company ?? 'Company unavailable'} · {job.location ?? 'Location unavailable'}</small>{jobMatchResults[job.id] && <div className="chat-match-result"><b>Eligibility: {jobMatchResults[job.id].eligibilityStatus ?? 'UNKNOWN'}</b>{(jobMatchResults[job.id].eligibilityReasons ?? []).map((reason:string,i:number)=><small key={i}>{reason}</small>)}</div>}</div><button className="button outline" onClick={() => void analyzeJob(job.id)}>Match & eligibility</button><button className="button outline" onClick={() => void openBundlePicker(job.id)}>Prepare draft</button></article>)}</div>}
      {searchOpen && <form data-chat-tool-active className="chat-public-search" aria-label="Search public job listings" onSubmit={e => void searchPublicJobs(e)}><label>Find public job listings<input aria-label="Job search keywords" value={discoveryQuery} maxLength={100} onChange={e => setDiscoveryQuery(e.target.value)} placeholder="Role, company, location or skill"/></label><label>Company careers board (optional)<input aria-label="Company careers board URL" type="url" value={discoveryBoardUrl} maxLength={2000} onChange={e => setDiscoveryBoardUrl(e.target.value)} placeholder="Greenhouse, Lever or SmartRecruiters careers URL"/></label><button className="button outline" disabled={discoveryBusy || discoveryQuery.trim().length < 2}>{discoveryBusy?'Searching…':'Search jobs'}</button></form>}

      {profileWizardOpen && <form ref={profileFormRef} className="chat-confirm-card chat-bundle-picker" aria-label="Guided profile setup" onSubmit={saveProfileWizard}><h3>Let’s set up your candidate profile</h3><p>Use only details you choose to share. This form saves directly to your account and does not send your profile to AI.</p><label>Name<input value={profileWizardDraft.fullName} maxLength={160} onChange={e => setProfileWizardDraft(v=>({...v,fullName:e.target.value}))}/></label>{([['phone','Phone'],['linkedinUrl','LinkedIn URL'],['githubUrl','GitHub URL'],['portfolioUrl','Portfolio URL']] as const).map(([key,label])=><label key={key}>{label}<input value={profileWizardDraft[key]} maxLength={500} onChange={e=>setProfileWizardDraft(v=>({...v,[key]:e.target.value}))}/></label>)}
        <label>Location<input value={profileWizardDraft.location} maxLength={160} onChange={e => setProfileWizardDraft(v=>({...v,location:e.target.value}))}/></label><label>Graduation year (optional)<input inputMode="numeric" value={profileWizardDraft.graduationYear} onChange={e => setProfileWizardDraft(v=>({...v,graduationYear:e.target.value}))}/></label><label>Roles you prefer (comma separated)<input value={profileWizardDraft.preferredRoles} maxLength={1000} onChange={e => setProfileWizardDraft(v=>({...v,preferredRoles:e.target.value}))}/></label><label>Locations you prefer (comma separated)<input value={profileWizardDraft.preferredLocations} maxLength={1000} onChange={e => setProfileWizardDraft(v=>({...v,preferredLocations:e.target.value}))}/></label><label>Job type<input value={profileWizardDraft.jobType} maxLength={40} onChange={e => setProfileWizardDraft(v=>({...v,jobType:e.target.value}))}/></label><label>Salary preference (optional)<input value={profileWizardDraft.salaryPreference} maxLength={120} onChange={e => setProfileWizardDraft(v=>({...v,salaryPreference:e.target.value}))}/></label><div><button className="button dark" disabled={busy}>{busy?'Saving…':'Save profile details'}</button><button className="button outline" type="button" onClick={()=>setProfileWizardOpen(false)}><ActionIcon name="Cancel"/>Cancel</button></div></form>}

      {uploadMessage && <div className="chat-upload-status" role="status">{uploadMessage}{uploadPercent > 0 && uploadPercent < 100 ? ` ${uploadPercent}%` : ''}</div>}
      {resumeReview && <section className="chat-confirm-card chat-resume-review" aria-label="Review parsed resume evidence"><h3>Review parsed resume</h3><p>Check the extracted text and correct it if needed. ApplyPilot will save a separate version only when you choose to save. Candidate profile facts are not automatically inferred or changed.</p>{Array.isArray(resumeReview.structuredData.skills) && resumeReview.structuredData.skills.length > 0 && <fieldset className="chat-confirm-skills"><legend>Skills found in this resume</legend><p>Confirm each skill before it is added to your verified profile.</p>{(resumeReview.structuredData.skills as string[]).map(skill => <button type="button" className="button outline" key={skill} disabled={confirmedResumeSkills.includes(skill)} onClick={() => void confirmParsedSkill(skill)}>{confirmedResumeSkills.includes(skill) ? `Confirmed: ${skill}` : `Confirm skill: ${skill}`}</button>)}</fieldset>}<label>Extracted resume text<textarea aria-label="Correct extracted resume text" maxLength={100000} value={resumeReview.extractedText} onChange={e => setResumeReview({ ...resumeReview, extractedText:e.target.value })}/></label><small>{resumeReview.evidence.length} source evidence item(s) · source version {resumeReview.sourceVersion}</small><div><button className="button outline" onClick={() => void refreshResumeReview()}>Refresh parsed evidence</button><button className="button dark" disabled={reviewSaving || !resumeReview.extractedText.trim()} onClick={() => void saveResumeReview()}>{reviewSaving?'Saving…':'Save reviewed version'}</button><button className="button outline" disabled={reviewSaving} onClick={() => setResumeReview(null)}><ActionIcon name="Close"/>Close</button></div></section>}
      {uploadPrompt && <div data-chat-tool-active className="chat-confirm-card"><h3>Upload a resume</h3><p>Choose a PDF or DOCX up to 8 MB.</p>
        <label className="button outline chat-attach"><UploadCloud size={15}/> Choose file<input aria-label="Upload resume PDF or DOCX" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={e=>{void uploadResume(e.target.files?.[0]);e.currentTarget.value='';setUploadPrompt(false);}}/></label>
        <button className="button outline" onClick={()=>setUploadPrompt(false)}><ActionIcon name="Cancel"/>Cancel</button></div>}
      {helpOpen && <div data-chat-tool-active className="chat-confirm-card"><h3>Try asking</h3><p>Edit my profile · Upload resume · Add certificate · Find Java internships · Tailor my resume · Prepare an application · Show my applications · Start Autopilot</p>
        <p>For more tools, ask to open resume studio, manage profile records, manage certifications, open application dashboard, open Autopilot or show system health.</p>
        <button className="button outline" onClick={()=>setHelpOpen(false)}><ActionIcon name="Close"/>Close</button></div>}
      {panel && <section data-chat-tool-active className="chat-inline-panel" aria-label={panel}>
        <div className="chat-panel-heading"><h3>{panel}</h3><button className="button outline" onClick={()=>setPanel(null)}><ActionIcon name="Close"/>Close</button></div>
        {panel==='resumes'&&<ResumeVault resumes={resumes} guest={sessionStorage.getItem('recruiterGuest')==='true'} reload={async()=>{const {data}=await api.get('/resumes');setResumes(data);}}/>}
        {panel==='profile records'&&<ProfileRecords/>}{panel==='certifications'&&<CertificationVault/>}
        {panel==='applications'&&<ApplicationsDashboard/>}{panel==='bundles'&&<ApplicationBundles/>}
        {panel==='autopilot'&&<ApplicationAgentDashboard/>}{panel==='answers'&&<AnswerLibrary/>}
        {panel==='system health'&&<MaintenanceDashboard/>}
        {panel==='account'&&<DeleteAccount onDeleted={()=>onSignout?.()}/>}
      </section>}
      {certFormOpen && <div data-chat-tool-active className="chat-certificate-form" aria-label="Certificate upload details"><label>Certification name<input value={certName} onChange={e => setCertName(e.target.value)} maxLength={200} disabled={certBusy || Boolean(pendingCertUploadId)}/></label><label>Issuing organization<input value={certIssuer} onChange={e => setCertIssuer(e.target.value)} maxLength={200} disabled={certBusy || Boolean(pendingCertUploadId)}/></label>{pendingCertUploadId && <small>Certification record is saved. Choose its PDF again to retry attachment.</small>}<label className="button outline chat-attach"><UploadCloud size={15}/>{certBusy?'Saving…':pendingCertUploadId?'Retry certificate PDF':'Choose certificate PDF'}<input aria-label="Upload certificate PDF" type="file" accept=".pdf,application/pdf" disabled={certBusy} onChange={e => { void uploadCertificate(e.target.files?.[0]); e.currentTarget.value = ''; }}/></label></div>}
      </div>
      <form className="chat-composer" onSubmit={e => { e.preventDefault(); void send(); }}>
        <label className="sr-only" htmlFor="chat-message">Message ApplyPilot</label>
        <textarea ref={composerRef} id="chat-message" value={draft} maxLength={4000} rows={1} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} placeholder="Ask ApplyPilot anything about your job search…" />
        <div className="composer-toolbar"><label className="chat-icon-button composer-attach" title="Attach resume"><Paperclip size={18}/><span className="sr-only">Attach resume</span><input aria-label="Attach resume" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" disabled={busy} onChange={e=>{void uploadResume(e.target.files?.[0]);e.currentTarget.value='';}}/></label>
          <small>Review before submitting</small>
          {busy&&streamAbort.current ? <button className="chat-icon-button stop-stream" type="button" aria-label="Stop generating" onClick={()=>streamAbort.current?.abort()}><Square size={16}/></button>
            : <button className="button dark chat-send" type="submit" disabled={!draft.trim() || busy} aria-label="Send message"><Send size={16}/></button>}</div>
      </form>
    </section>
  </div>;
}

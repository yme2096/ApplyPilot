import { useEffect, useState } from 'react';
import { api } from '../api';
import { AlertTriangle, Bot, LoaderCircle, Pause, Play, Search, ShieldAlert, Square, TimerReset } from 'lucide-react';

type Settings = {
  mode: 'MANUAL' | 'ASSISTED' | 'AUTOPILOT';
  enabled: boolean;
  discoveryEnabled: boolean;
  autoSubmissionEnabled: boolean;
  dailyApplicationLimit: number;
  searchQuery: string;
  targetRoles: string[];
  targetLocations: string[];
  graduationYear: number | null;
  internshipsOnly: boolean;
  discoveryIntervalMinutes: number;
  globalAutopilotEnabled: boolean;
  realSubmissionEnabled: boolean;
};
type Job = { id: string; title: string; company?: string | null };
type Resume = { id: string; filename: string };
type ResumeVersion = { version: number };
const defaults: Settings = {
  mode: 'MANUAL', enabled: false, discoveryEnabled: false, autoSubmissionEnabled: false,
  dailyApplicationLimit: 0, searchQuery: 'java internship',
  targetRoles: ['software engineer', 'backend engineer', 'full-stack engineer'],
  targetLocations: [], graduationYear: null, internshipsOnly: true,
  discoveryIntervalMinutes: 720, globalAutopilotEnabled: false, realSubmissionEnabled: false,
};

export default function ApplicationAgentDashboard() {
  const [roleText,setRoleText]=useState('');
  const [locationText,setLocationText]=useState('');
  const [master,setMaster]=useState<{resumeId:string;version:number}|null>(null);
  const [settings, setSettings] = useState<Settings>(defaults);
  const [tasks, setTasks] = useState<any[]>([]);
  const [activity, setActivity] = useState<any[]>([]);
  const [runtime,setRuntime]=useState<any>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [versions, setVersions] = useState<ResumeVersion[]>([]);
  const [jobId, setJobId] = useState('');
  const [resumeId, setResumeId] = useState('');
  const [resumeVersion, setResumeVersion] = useState('');
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const refresh = async () => {
    setBusy(true); setError('');
    try {
      const [s, t, a, j, r, m] = await Promise.all([api.get('/agent/settings'), api.get('/agent/tasks'), api.get('/agent/activity'), api.get('/jobs'), api.get('/resumes'), api.get('/agent/master-resume')]);
      setMaster(m.data?.resumeId ? m.data : null);
      setRoleText((s.data.targetRoles ?? []).join(', ')); setLocationText((s.data.targetLocations ?? []).join(', '));
      setSettings({ ...defaults, ...s.data }); setTasks(Array.isArray(t.data) ? t.data : []); setActivity(Array.isArray(a.data) ? a.data : []);
      setJobs(Array.isArray(j.data) ? j.data : []); setResumes(Array.isArray(r.data) ? r.data : []);
    } catch { setError('Agent settings are unavailable. Check the API and migration state.'); }
    finally { setBusy(false); }
  };
  useEffect(() => { void refresh(); }, []);
  useEffect(()=>{
    let live=true;
    const read=()=>void api.get('/agent/runtime-status').then(({data})=>{if(live)setRuntime(data?.counts?data:null);})
      .catch(()=>{if(live)setRuntime(null);});
    read();const timer=window.setInterval(read,15000);
    return ()=>{live=false;window.clearInterval(timer);};
  },[]);
  const save = async () => {
    setBusy(true); setMessage(''); setError('');
    try { const { data } = await api.put('/agent/settings', {...settings, targetRoles:roleText.split(',').map(s=>s.trim()).filter(Boolean),targetLocations:locationText.split(',').map(s=>s.trim()).filter(Boolean)}); setSettings({ ...defaults, ...data }); setMessage('Preferences saved. Background automation stays off unless all safety gates are enabled.'); }
    catch (e: any) { setError(e.response?.data?.message ?? 'Could not save agent preferences.'); }
    finally { setBusy(false); }
  };
  const action = async (path: string, success: string) => {
    setBusy(true); setMessage(''); setError('');
    try { await api.post(path); setMessage(success); await refresh(); }
    catch (e: any) { setError(e.response?.data?.message ?? 'Could not complete the agent action.'); }
    finally { setBusy(false); }
  };
  const selectResume = async (id: string) => {
    setResumeId(id); setResumeVersion(''); setVersions([]);
    if (!id) return;
    try {
      const { data } = await api.get(`/resumes/${id}/versions`);
      const rows: ResumeVersion[] = Array.isArray(data) ? data : [];
      setVersions(rows); if (rows.length) setResumeVersion(String(rows[0].version));
    } catch { setError('Resume versions could not be loaded.'); }
  };
  const queuePreparation = async () => {
    setBusy(true); setError(''); setMessage('');
    try {
      await api.post('/agent/tasks/prepare', { jobId, resumeId, resumeVersion: Number(resumeVersion), idempotencyKey: `prepare:${jobId}:${resumeId}:${resumeVersion}` });
      setMessage('Preparation queued. Eligibility and resume evidence will be checked; the result stays DRAFT for your review.');
      await refresh();
    } catch (e: any) { setError(e.response?.data?.message ?? 'Could not queue preparation.'); }
    finally { setBusy(false); }
  };
  if (busy && tasks.length === 0 && activity.length === 0) return <div className="card" role="status"><LoaderCircle className="spin" size={18}/> Loading automation settings…</div>;
  return <div className="agent-page">
    <section className="card agent-hero">
      <div className="agent-title"><span className="fileicon"><Bot size={20}/></span><div><div className="eyebrow">APPLICATION AGENT</div><h2>Application automation</h2><p>Choose how much help ApplyPilot provides. Employer submission is not available in this build.</p></div></div>
      <div className={runtime?.state==='Enabled' ? 'agent-state active' : 'agent-state'} aria-live="polite"><span className="statusdot"/>{runtime?.state??'Current status unavailable'}</div>
      {runtime && <p>Active tasks: {runtime.counts.active} · Queued: {runtime.counts.queued} · Expired leases: {runtime.counts.expired}<br/>
        Today (India time): {runtime.counts.completed_today} completed · {runtime.counts.failed_today} failed · {runtime.counts.attention_today} need attention
        {runtime.lastTask?.length>0 && <><br/>Last task: {runtime.lastTask[0].task_type} · {runtime.lastTask[0].status} · {new Date(runtime.lastTask[0].updated_at).toLocaleString()}</>}</p>}
      <div className="agent-controls">
        <button className="button dark" onClick={() => void action('/agent/start', 'Agent started.')} disabled={!settings.globalAutopilotEnabled || settings.mode !== 'AUTOPILOT'}><Play size={15}/> Start</button>
        <button className="button outline" onClick={() => void action('/agent/resume', 'Queued work resumed.')}><Play size={15}/> Resume queued work</button>
        <button className="button outline" onClick={() => void action('/agent/pause', 'Agent paused.')}><Pause size={15}/> Pause</button>
        <button className="button outline danger" onClick={() => void action('/agent/stop', 'Emergency stop applied; queued tasks were cancelled.')}><Square size={14}/> Emergency stop</button>
      </div>
      {!settings.globalAutopilotEnabled && <div className="agent-warning" role="status"><ShieldAlert size={17}/><span>Autopilot is disabled until safety and overnight tests pass. You can still queue public job discovery and exact-version resume preparation manually.</span></div>}
      {!settings.realSubmissionEnabled && <div className="agent-warning" role="status"><AlertTriangle size={17}/><span>Automatic employer submission is disabled. Unknown legal answers remain unanswered; every prepared bundle stays DRAFT for candidate review.</span></div>}
    </section>
    {(message || error) && <div className={error ? 'notice error' : 'notice'} role={error ? 'alert' : 'status'}>{error || message}</div>}
    <section className="card">
      <div className="eyebrow">PREFERENCES</div><h2>Target opportunities</h2>
      <div className="fields agent-fields">
        <label>Mode<select value={settings.mode} onChange={e => {
          const mode=e.target.value as Settings['mode'];
          setSettings({ ...settings, mode, ...(mode!=='AUTOPILOT'?{enabled:false,discoveryEnabled:false}:{}) });
        }}><option value="MANUAL">Manual</option><option value="ASSISTED">Assisted</option><option value="AUTOPILOT" disabled={!settings.globalAutopilotEnabled}>Autopilot</option></select></label>
        <label>Search phrase<input maxLength={200} value={settings.searchQuery} onChange={e => setSettings({ ...settings, searchQuery: e.target.value })}/></label>
        <label>Target roles, comma separated<input value={roleText} onChange={e => setRoleText(e.target.value)}/></label>
        <label>Target locations, comma separated<input value={locationText} onChange={e => setLocationText(e.target.value)}/></label>
        <label>Graduation year<input type="number" min="1950" max="2100" value={settings.graduationYear ?? ''} onChange={e => setSettings({ ...settings, graduationYear: e.target.value ? Number(e.target.value) : null })}/></label>
        <label>Daily automatic preparation limit<input type="number" min="0" max="20" value={settings.dailyApplicationLimit} onChange={e => setSettings({ ...settings, dailyApplicationLimit: Number(e.target.value) })}/></label>
        <label>Discovery interval in minutes<input type="number" min="60" max="1440" value={settings.discoveryIntervalMinutes} onChange={e => setSettings({ ...settings, discoveryIntervalMinutes: Number(e.target.value) })}/></label>
      </div>
      <label className="agent-check"><input type="checkbox" checked={settings.internshipsOnly} onChange={e => setSettings({ ...settings, internshipsOnly: e.target.checked })}/> Prefer internship listings</label>
      <label className="agent-check"><input type="checkbox" disabled={settings.mode!=='AUTOPILOT'} checked={settings.discoveryEnabled} onChange={e => setSettings({ ...settings, discoveryEnabled:e.target.checked })}/> Schedule discovery and preparation</label>
      <div className="agent-actions"><button className="button dark" onClick={() => void save()} disabled={busy}>Save preferences</button><button className="button outline" onClick={() => void action('/agent/tasks/discover', 'A discovery task was queued.')}><Search size={15}/> Discover jobs now</button></div>
      <p className="integrity"><TimerReset size={14}/> Scheduled discovery runs only when Autopilot passes its global gate. Preparation uses an exact source resume version and deterministic tailoring; it never marks a bundle READY or APPLIED.</p>
    </section>
    <section className="card">
      <div className="eyebrow">CANDIDATE-REVIEW PREPARATION</div><h2>Prepare one saved opportunity</h2>
      <p className="integrity">Only jobs and resumes owned by your account appear here. Unknown or ineligible requirements move to review instead of being assumed.</p>
      <div className="fields agent-fields">
        <label>Saved job<select value={jobId} onChange={e => setJobId(e.target.value)}><option value="">Choose a job</option>{jobs.map(job => <option key={job.id} value={job.id}>{job.title}{job.company ? ` — ${job.company}` : ''}</option>)}</select></label>
        <label>Source resume<select value={resumeId} onChange={e => void selectResume(e.target.value)}><option value="">Choose a resume</option>{resumes.map(resume => <option key={resume.id} value={resume.id}>{resume.filename}</option>)}</select></label>
        <label>Exact source version<select value={resumeVersion} onChange={e => setResumeVersion(e.target.value)} disabled={!versions.length}><option value="">Choose a version</option>{versions.map(version => <option key={version.version} value={version.version}>Version {version.version}</option>)}</select></label>
      </div>
      <div className="agent-actions"><button className="button dark" onClick={() => void queuePreparation()} disabled={busy || !jobId || !resumeId || !resumeVersion}>Queue preparation</button></div>
      <div className="agent-actions"><button className="button outline" disabled={busy || !resumeId || !resumeVersion} onClick={async () => {
        try {
          await api.put('/agent/master-resume', { resumeId, version: Number(resumeVersion) });
          setMaster({resumeId,version:Number(resumeVersion)}); setMessage('Master version saved for automatic preparation.');
          setError('');
        } catch (e: any) { setError(e.response?.data?.message ?? 'Choose an original parsed resume.'); }
      }}>Use as automatic master</button></div>
      {master && <p className="integrity">Automatic master · {resumes.find(r=>r.id===master.resumeId)?.filename ?? 'Saved resume'} · Version {master.version}</p>}
      <p className="integrity">Choose an original version for Autopilot. Scheduled discovery queues eligible jobs up to your daily limit. Every draft requires review.</p>
    </section>
    <section className="card"><div className="eyebrow">PERSISTENT QUEUE</div><h2>Recent tasks</h2>
      {tasks.length ? <div className="agent-task-list">{tasks.map(task => <div className="agent-task" key={task.id}><div><b>{task.task_type}</b><small>{task.last_error_code ?? task.idempotency_key}</small></div><span className="status-pill">{task.status==='RUNNING'&&(!task.lease_until||Date.parse(task.lease_until)<=Date.now())?'Lease expired':task.status}</span></div>)}</div> : <p className="records-empty">No background tasks yet. Queue a public discovery run to begin.</p>}
    </section>
    <section className="card"><div className="eyebrow">ACTIVITY</div><h2>Recent activity</h2>{activity.length ? activity.map(row => <div className="agent-task" key={row.id}><div><b>{row.event_type}</b><small>{row.safe_summary}</small></div><time>{new Date(row.created_at).toLocaleString()}</time></div>) : <p className="records-empty">No agent activity yet.</p>}</section>
  </div>;
}

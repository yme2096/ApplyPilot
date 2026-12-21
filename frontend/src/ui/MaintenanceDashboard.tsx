import { useEffect, useState } from 'react';
import { api } from '../api';

type TaskCount = { type:string; status:string; count:number };
type Failed = {id:string; task_type:string; status:string; last_error_code?:string};
type Contact = {component:string; last_seen_at:string};
type Feed = {source:string; fetched_at:string; entry_count:number};
type Import = {source:string; status:string; created_at:string};
type Status = {
  backend:string; database:string; mode:string; resourcesNormal:boolean; ai:string;
  settings:{enabled:boolean; mode:string}; tasks:TaskCount[]; failedTasks:Failed[];
  lastTick:string|null; lastPrepared:string|null; lastDiscovery:string|null;
  contacts:Contact[]; publicFeed:Feed[]; imports:Import[];
  documentBytes:number|null; documentLimitBytes:number|null;
};
const date = (value:string|null|undefined) => value ? new Date(value).toLocaleString() : 'Not recorded';
const help = 'Check Autopilot settings and your master resume. If the service is waking up, wait and refresh.';

export default function MaintenanceDashboard() {
  const [data,setData]=useState<Status|null>(null);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const load=async()=>{const response=await api.get<Status>('/system');setData(response.data);};
  useEffect(()=>{let mounted=true;api.get<Status>('/system').then(r=>{if(mounted)setData(r.data);})
    .catch(()=>{if(mounted)setError('System information is unavailable. Refresh to retry.');});
    return()=>{mounted=false;};},[]);
  const action=async(path?:string,download?:string)=>{
    setBusy(true);setError('');setNotice('');
    try {
      if(download){
        const r=await api.get(path!,{responseType:'blob'});
        const url=URL.createObjectURL(r.data);const a=document.createElement('a');
        a.href=url;a.download=download;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
        setNotice('Download requested.');
      } else if(path) {
        const r=await api.post(path);
        setNotice(r.data?.status==='QUEUED'?'Task queued. Check status after processing.':'Action completed.');
        await load();
      } else {await load();setNotice('System information refreshed.');}
    } catch {setError('The request could not be completed. '+help);}
    finally {setBusy(false);}
  };
  const count=(status:string)=>data?.tasks.filter(t=>t.status===status).reduce((n,t)=>n+Number(t.count),0)??0;
  return <section className="maintenance-page" aria-labelledby="maintenance-title">
    <div className="card"><div className="eyebrow">WORKSPACE OPERATIONS</div><h2 id="maintenance-title">System health</h2>
      <p>Operational status for your account. Last contact shows when a device last connected, not whether it is currently running.</p>
      <button className="button outline" disabled={busy} onClick={()=>void action()}>Refresh status</button>
      {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
      {!data&&!error&&<p role="status">Loading system status…</p>}
    </div>
    {data&&<>
      <div className="card"><h3>Services and scheduling</h3>
        <dl className="maintenance-facts">
          <div><dt>Backend</dt><dd>{data.backend}</dd></div>
          <div><dt>Database</dt><dd>{data.database}</dd></div>
          <div><dt>Scheduler mode</dt><dd>{data.mode} · {data.settings.enabled?'Enabled':'Disabled'}</dd></div>
          <div><dt>Resource gate</dt><dd>{data.resourcesNormal?'Available':'Paused or unavailable'}</dd></div>
          <div><dt>Last completed cloud tick</dt><dd>{date(data.lastTick)}</dd></div>
          <div><dt>AI provider</dt><dd>{data.ai}</dd></div>
          <div><dt>Last successful discovery</dt><dd>{date(data.lastDiscovery)}</dd></div>
          <div><dt>Last successful preparation</dt><dd>{date(data.lastPrepared)}</dd></div>
          <div><dt>Encrypted document storage</dt><dd>{data.documentBytes===null?'Not reported':(data.documentBytes/1048576).toFixed(2)+' MiB'}{data.documentLimitBytes?' / '+(data.documentLimitBytes/1048576)+' MiB account limit':''}</dd></div>
        </dl>
      </div>
      <div className="card"><h3>Connected tools</h3>
        {['WINDOWS_BRIDGE','CHROME_EXTENSION'].map(c=><p key={c}><strong>{c==='WINDOWS_BRIDGE'?'Windows bridge':'Chrome extension'}</strong> · {date(data.contacts.find(x=>x.component===c)?.last_seen_at)}</p>)}
        <p>Sign in and open the tool to record its latest contact.</p>
      </div>
      <div className="card"><h3>Job sources</h3>
        {!data.publicFeed.length&&!data.imports.length&&<p>No source activity recorded yet.</p>}
        {data.publicFeed.map(f=><p key={f.source}>{f.source} · {f.entry_count} cached entries · {date(f.fetched_at)}</p>)}
        {data.imports.map((f,i)=><p key={i}>{f.source} · {f.status} · {date(f.created_at)}</p>)}
        <button className="button outline" disabled={busy} onClick={()=>void action('/system/refresh-sources')}>Queue discovery refresh</button>
        <button className="button outline" disabled={busy} onClick={()=>void action('/system/clear-expired-cache')}>Clear expired public cache</button>
      </div>
      <div className="card"><h3>Background tasks</h3><p>{count('QUEUED')} queued · {count('RUNNING')} running · {count('FAILED')} failed · {count('NEEDS_ATTENTION')} need attention</p>
        {data.failedTasks.map(t=><div key={t.id} className="agent-task"><div><b>{t.task_type} · {t.status}</b><small>{t.last_error_code||'Review required'}</small></div>
          {t.task_type==='PREPARE'&&t.status==='FAILED'&&<button className="button outline" disabled={busy} onClick={()=>void action('/system/retry/'+encodeURIComponent(t.id))}>Retry preparation</button>}</div>)}
        <p>{help} Use Autopilot to resume paused processing.</p>
        {data.settings.mode==='AUTOPILOT'&&!data.settings.enabled&&<button className="button outline" disabled={busy} onClick={()=>void action('/agent/resume')}>Resume Autopilot</button>}
      </div>
      <div className="card"><h3>Export and diagnostics</h3><p>Account exports contain private documents. Store them securely. Diagnostics omit document contents and credentials.</p>
        <button className="button outline" disabled={busy} onClick={()=>void action('/account/export','applypilot-account.zip')}>Export my data</button>
        <button className="button outline" disabled={busy} onClick={()=>void action('/system/diagnostics','applypilot-diagnostics.json')}>Download diagnostics</button>
      </div>
    </>}
  </section>;
}

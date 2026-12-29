import {useEffect,useMemo,useState} from 'react';
import {api} from '../api';
import AccessibleDialog from './AccessibleDialog';

type Job={title:string;company:string;location:string;description:string;applicationUrl:string;sourceUrl:string;postedAt?:string;tags:string[];deadlineAt?:string;salary?:string};
type Match={matchingRequirements:string[];missingRequirements:string[];partialMatches:string[];eligibilityStatus:string;eligibilityReasons:string[];score:number};
type Item={job:Job;match:Match;score:{value:number;components:Record<string,number>;explanations:string[]};eligibility:string;verifiedAt?:string};
type Source={board:string;status:string;checkedAt?:string;matchingSampleCount:number};
type View={status:string;categories:string[];items:Item[];completedAt?:string;nextRunAt?:string;error?:string;sources?:Source[]};
const label=(s:string)=>s.replaceAll('_',' ').toLowerCase().replace(/^./,c=>c.toUpperCase());
const date=(s?:string)=>s&&!Number.isNaN(Date.parse(s))?new Date(s).toLocaleDateString(): 'Unavailable';
const roles=['software','java','java-backend','backend','full-stack','cloud','systems'];
function kind(j:Job){const text=[j.title,...j.tags].join(' ');return /\bintern(?:ship)?s?\b/i.test(text)?'Internship':
  /full[ -]?time|fulltime/i.test(text)?'Full-time':/part[ -]?time/i.test(text)?'Part-time':/contract/i.test(text)?'Contract':'Unspecified';}
function arrangement(j:Job){const t=j.location+' '+j.tags.join(' ');return /hybrid/i.test(t)?'Hybrid':/remote/i.test(t)?'Remote':/on.?site/i.test(t)?'On-site':'Unspecified';}
function level(j:Job){return /\b(senior|staff|principal|lead|director)\b/i.test(j.title)?'Experienced':/\b(intern|internship|entry|graduate|junior|fresher)\b/i.test(j.title)?'Entry-level':'Unspecified';}

export default function RecommendationDashboard({explore=false,onNavigate}:{explore?:boolean;onNavigate?:(page:string)=>void}) {
  const [view,setView]=useState<View|null>(null);
  const [items,setItems]=useState<Item[]>([]);
  const [error,setError]=useState(''); const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(true); const [selected,setSelected]=useState<Item|null>(null);
  const [saved,setSaved]=useState<Set<string>>(new Set());
  const [resumes,setResumes]=useState<any[]>([]); const [versions,setVersions]=useState<any[]>([]);
  const [resumeId,setResumeId]=useState(''); const [version,setVersion]=useState(0);
  const [tailorOpen,setTailorOpen]=useState(false);
  const [pdf,setPdf]=useState<{url:string;version:number}|null>(null);
  useEffect(()=>()=>{if(pdf)URL.revokeObjectURL(pdf.url);},[pdf]);
  const [role,setRole]=useState('software'); const [place,setPlace]=useState('');
  const [onlyIntern,setOnlyIntern]=useState(false); const [work,setWork]=useState('All');
  const [experience,setExperience]=useState('All');const [minimum,setMinimum]=useState(0);
  const [employment,setEmployment]=useState('All');
  const [sort,setSort]=useState('match');const [page,setPage]=useState(0);const [query,setQuery]=useState('');
  const load=async()=>{try{const {data}=await api.get<View>('/recommendations');setView(data);setItems(data.items??[]);setError('');}catch{setError('Recommendations could not be loaded. Retry when the service is available.');}finally{setBusy(false);}};
  useEffect(()=>{setBusy(true);if(!explore)void load();else {setItems([]);setBusy(false);}
    if(explore)void api.get('/profile').then(({data})=>{
      const locations=(data.preferredLocations??[]).filter((x:string)=>/^[a-z ,.-]+$/i.test(x)&&!/^(remote|hybrid|on.?site)$/i.test(x));
      setPlace(locations.join(', ').slice(0,80));setOnlyIntern(/intern/i.test(data.jobType??''));
    }).catch(()=>{});
    void api.get('/jobs').then(r=>setSaved(new Set((r.data??[]).map((j:any)=>j.jobUrl).filter(Boolean)))).catch(()=>{});
  },[explore]);
  useEffect(()=>{if(explore||!view||!['QUEUED','RUNNING'].includes(view.status))return;
    const started=Date.now();let pending=false;
    const timer=setInterval(()=>{
      if(Date.now()-started>180000){clearInterval(timer);setView(v=>v?{...v,status:'FAILED'}:v);
        setError('The refresh is taking longer than expected. Previous results remain available. Try refreshing again.');return;}
      if(!pending){pending=true;void load().finally(()=>{pending=false;});}
    },5000);return()=>clearInterval(timer);},[explore,view?.status]);
  const refresh=async()=>{setBusy(true);setError('');try{const {data}=await api.post<View>('/recommendations/refresh');
    setView(data);setItems(data.items??[]);setNotice('Refresh requested. Recent results remain visible while sources are checked.');
  }catch{setError('Could not request a refresh.');}finally{setBusy(false);}};
  const search=async(e:React.FormEvent)=>{e.preventDefault();setBusy(true);setError('');setPage(0);
    try{const {data}=await api.post('/jobs/discover/curated',{role,location:place.trim(),internshipsOnly:onlyIntern});
      setItems((data.search.jobs??[]).map((job:Job)=>{const match=data.matches[job.applicationUrl];return {job,match,
        score:{value:Math.round(Number(match?.score??0)),components:{},explanations:['Existing match score; review the requirements below.']},
        eligibility:match?.eligibilityStatus==='ELIGIBLE'?'CONFIRMED_ELIGIBLE':match?.eligibilityStatus==='NOT_ELIGIBLE'?'INELIGIBLE':match?.matchingRequirements?.length&&!match?.missingRequirements?.length?'POTENTIALLY_ELIGIBLE':'UNKNOWN',
        verifiedAt:data.search.retrievedAt};}).filter((i:Item)=>i.eligibility!=='INELIGIBLE'));
      setNotice(data.search.stale?'Source data is cached. Check the official posting.':'Public sources checked.');
    }catch{setError('Public sources are temporarily unavailable. Try again later.');}finally{setBusy(false);}};
  const filtered=useMemo(()=>items.filter(({job,score})=>
    (!query||[job.title,job.company,job.location].join(' ').toLowerCase().includes(query.toLowerCase())) &&
    (work==='All'||arrangement(job)===work) && (experience==='All'||level(job)===experience) &&
    (employment==='All'||kind(job)===employment) && score.value>=minimum)
    .sort((a,b)=>sort==='recent'?(Date.parse(b.job.postedAt??'')||0)-(Date.parse(a.job.postedAt??'')||0):b.score.value-a.score.value),
    [items,query,work,experience,employment,minimum,sort]);
  useEffect(()=>{setPage(0);},[query,work,experience,employment,minimum,sort,items]);
  const save=async(job:Job)=>{setError('');try{
    if(!saved.has(job.applicationUrl))await api.post('/jobs',{title:job.title,company:job.company,location:job.location,
      jobUrl:job.applicationUrl,description:job.description?.slice(0,30000),source:job.sourceUrl?.slice(0,80)});
    setSaved(s=>new Set([...s,job.applicationUrl]));setNotice('Job saved to your account.');
  }catch(e:any){if(e.response?.status===409){setSaved(s=>new Set([...s,job.applicationUrl]));setNotice('This job is already saved.');}
    else setError('Could not save the job.');}};
  const openTailor=async()=>{setError('');try{const {data}=await api.get('/resumes');setResumes(data);setResumeId('');setVersions([]);setVersion(0);setTailorOpen(true);}
    catch{setError('Resume Vault could not be loaded.');}};
  const chooseResume=async(id:string)=>{setResumeId(id);setVersion(0);setVersions([]);if(!id)return;
    try{const {data}=await api.get(`/resumes/${id}/versions`);setVersions(data);setVersion(data[0]?.version??0);}
    catch{setError('Resume versions could not be loaded.');}};
  const generate=async()=>{if(!selected||!resumeId||!version)return;setBusy(true);setError('');
    try{const {data:tailored}=await api.post(`/resumes/${resumeId}/versions/${version}/tailor`,
      {targetRole:selected.job.title.slice(0,200),jobDescription:selected.job.description.slice(0,10000)});
      const {data:pdf}=await api.post(`/resumes/${resumeId}/versions/${tailored.version}/export?format=pdf`);
      const file=await api.get(`/resumes/${resumeId}/versions/${pdf.version}/download`,{responseType:'blob'});
      const url=URL.createObjectURL(file.data);setPdf({url,version:pdf.version});
      setNotice(`PDF version ${pdf.version} generated. Your original is preserved.`);
    }catch(e:any){setError(e.response?.data?.message??'PDF generation failed. The original resume is unchanged.');}
    finally{setBusy(false);}};
  return <section className="recommendations">
    <header className="product-heading"><div><div className="product-eyebrow">JOB DISCOVERY</div>
      <h1>{explore?'Explore jobs':'Your recommendations'}</h1>
      <p>{explore?'Search public employer boards and review the evidence behind each match.':'Personalized opportunities based on your saved preferences and verified skills.'}</p></div>
      {!explore&&<button className="button dark" onClick={()=>void refresh()} disabled={busy||view?.status==='RUNNING'||view?.status==='QUEUED'}>Refresh recommendations</button>}</header>
    {!explore&&<div className="recommendation-status" role="status">
      <b>{view?.status==='RUNNING'||view?.status==='QUEUED'?'Checking public boards':view?.status==='FAILED'?'Refresh needs attention':'Recommendation status'}</b>
      <span>Last successful check: {date(view?.completedAt)} · Next eligible refresh: {date(view?.nextRunAt)}</span>
      {!!view?.categories?.length&&<span>Suggested categories · {view.categories.map(label).join(', ')}</span>}
      {!!view?.sources?.length&&<details><summary>Public source checks · {view.sources.filter(s=>s.status==='CHECKED').length}/{view.sources.length} available</summary>
        {view.sources.map(s=><p key={s.board}>{s.board} · {label(s.status)} · {s.matchingSampleCount} matching sample listings · {date(s.checkedAt)}</p>)}
      </details>}
      {view?.status==='FAILED'&&<span>Refresh did not complete. Previous results, if any, are retained.</span>}
    </div>}
    {explore&&<form className="product-filters" onSubmit={search}>
      <label>Role<select value={role} onChange={e=>setRole(e.target.value)}>{roles.map(r=><option key={r} value={r}>{label(r)}</option>)}</select></label>
      <label>Country or city<input value={place} maxLength={80} onChange={e=>setPlace(e.target.value)} placeholder="e.g. India"/></label>
      <label><input type="checkbox" checked={onlyIntern} onChange={e=>setOnlyIntern(e.target.checked)}/> Internships only</label>
      <button className="button dark" disabled={busy}>Search public boards</button>
    </form>}
    {error&&<p role="alert" className="notice">{error}</p>}{notice&&<p role="status" className="notice">{notice}</p>}
    <div className="product-filters">
      <label>Filter results<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Company, title or location"/></label>
      <label>Work arrangement<select value={work} onChange={e=>setWork(e.target.value)}>{['All','Remote','Hybrid','On-site','Unspecified'].map(x=><option key={x}>{x}</option>)}</select></label>
      <label>Experience<select value={experience} onChange={e=>setExperience(e.target.value)}>{['All','Entry-level','Experienced','Unspecified'].map(x=><option key={x}>{x}</option>)}</select></label>
      <label>Employment<select value={employment} onChange={e=>setEmployment(e.target.value)}>{['All','Internship','Full-time','Part-time','Contract','Unspecified'].map(x=><option key={x}>{x}</option>)}</select></label>
      <label>Min score<input type="number" min={0} max={100} value={minimum} onChange={e=>setMinimum(Math.max(0,Math.min(100,Number(e.target.value))))}/></label>
      <label>Sort<select value={sort} onChange={e=>setSort(e.target.value)}><option value="match">Match score</option><option value="recent">Most recent</option></select></label>
    </div>
    {busy&&<p role="status">Loading opportunities…</p>}
    {!busy&&!filtered.length&&<div className="product-empty"><h2>No matching opportunities yet</h2>
      <p>{view&&['QUEUED','RUNNING'].includes(view.status)?'Public boards are being checked. Results will appear here automatically.':'Upload and review a resume, update your preferences, or broaden your filters.'}</p>
      {!explore&&<button className="button outline" onClick={()=>onNavigate?.('Resume Analyzer')}>Review resume</button>}</div>}
    <div className="recommendation-grid">{filtered.slice(page*9,page*9+9).map(item=><article className="recommendation-card" key={item.job.applicationUrl}>
      <div className="product-eyebrow">{item.job.company||'Employer not specified'}</div><h2>{item.job.title}</h2>
      <p>{item.job.location||'Location unavailable'} · {kind(item.job)} · {arrangement(item.job)}</p>
      {item.job.salary&&<p>Published compensation: {item.job.salary}</p>}
      <div className="match-pill">{item.score.value}/100 match · {label(item.eligibility)}</div>
      <p><b>Verified overlap</b> {[...new Set([...item.match.matchingRequirements,...item.match.partialMatches])].join(', ')||'None identified'}</p>
      <p><b>Missing skills</b> {item.match.missingRequirements.join(', ')||'None identified'}</p>
      <small>Source checked {date(item.verifiedAt)} · Posted {date(item.job.postedAt)}</small>
      <div className="product-actions"><button className="button dark" onClick={()=>{setSelected(item);setTailorOpen(false);setError('');}}>View details</button>
        <button className="button outline" disabled={saved.has(item.job.applicationUrl)} onClick={()=>void save(item.job)}>{saved.has(item.job.applicationUrl)?'Saved':'Save job'}</button></div>
    </article>)}</div>
    {filtered.length>9&&<div className="product-actions"><button className="button outline" disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
      <span>Page {page+1} of {Math.ceil(filtered.length/9)}</span><button className="button outline" disabled={(page+1)*9>=filtered.length} onClick={()=>setPage(page+1)}>Next</button></div>}
    {selected&&<AccessibleDialog title="Job details" onClose={()=>{setSelected(null);setPdf(null);}}>
      <button className="button outline" data-dialog-initial-focus onClick={()=>{setSelected(null);setPdf(null);}}>Close</button>
      <h2>{selected.job.title}</h2><p>{selected.job.company} · {selected.job.location}</p>
      {selected.job.salary&&<p>Published compensation: {selected.job.salary}</p>}
      <p>{selected.score.value}/100 · {label(selected.eligibility)}</p>
      <h3>Match explanation</h3>{Object.entries(selected.score.components).map(([k,v])=><p key={k}>{k} · {v}</p>)}
      {[...selected.score.explanations,...selected.match.eligibilityReasons].map((r,i)=><p key={i}>{r}</p>)}
      <p>Missing requirements: {selected.match.missingRequirements.join(', ')||'None identified'}</p>
      <h3>Resume improvement suggestions</h3>
      <p>{selected.match.missingRequirements.length?'Review these requirements. Add evidence only if you have actually used the skills: '+selected.match.missingRequirements.join(', ')+'.':
        'Emphasize relevant projects and verified skills already present in your resume. Confirm any remaining requirements with the employer.'}</p>
      <h3>Posting description</h3><p className="posting-text">{selected.job.description||'Description unavailable.'}</p>
      <a href={selected.job.applicationUrl} target="_blank" rel="noreferrer">Open official application</a>
      <div className="product-actions"><button className="button outline" onClick={()=>void save(selected.job)} disabled={saved.has(selected.job.applicationUrl)}>Save job</button>
        <button className="button dark" onClick={()=>void openTailor()}>Customize resume</button></div>
      {tailorOpen&&<section><h3>Choose an exact source version</h3>
        {!resumes.length&&<p>Upload a resume in Resume Analyzer first.</p>}
        <label>Resume<select value={resumeId} onChange={e=>void chooseResume(e.target.value)}><option value="">Choose a resume</option>{resumes.map(r=><option key={r.id} value={r.id}>{r.filename}</option>)}</select></label>
        <label>Version<select value={version} onChange={e=>setVersion(Number(e.target.value))}><option value={0}>Choose a version</option>{versions.map(v=><option key={v.version} value={v.version}>Version {v.version}</option>)}</select></label>
        <p>Only existing resume evidence is used. Review the generated PDF before applying.</p>
        <button className="button dark" disabled={busy||!resumeId||!version||!selected.job.description} onClick={()=>void generate()}>Generate PDF</button>
        {pdf&&<div className="pdf-preview"><h3>Generated resume preview</h3>
          <iframe title="Generated resume PDF preview" src={pdf.url}/>
          <a className="button outline" href={pdf.url} download={`resume-v${pdf.version}.pdf`}>Download PDF</a></div>}
      </section>}
      {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    </AccessibleDialog>}
  </section>;
}

import ActionIcon from './ActionIcon';
import { ArrowUpRight, ChevronDown, MapPin, FileText } from 'lucide-react';
import { useMemo, useState } from 'react';
import { compareJobMatches } from './jobRanking';

type Props = {
  jobs:any[]; matches:Record<string,any>; source:{name:string;url:string;retrievedAt:string;stale:boolean};
  onAnalyze:(job:any)=>void; onTailor:(job:any)=>void; onBundle:(job:any)=>void; onImport:(job:any)=>void;
};
const dateLabel=(value?:string)=>value && !Number.isNaN(Date.parse(value))
  ? new Intl.DateTimeFormat(undefined,{day:'numeric',month:'short',year:'numeric'}).format(new Date(value)) : '';
export default function JobResults({jobs,matches,source,onAnalyze,onTailor,onBundle,onImport}:Props) {
  const [sort,setSort]=useState('match');
  const [page,setPage]=useState(0);
  const rows=useMemo(()=>[...jobs].sort((a,b)=>sort==='recent'
    ? (Date.parse(b.postedAt??'')||0)-(Date.parse(a.postedAt??'')||0)
    : compareJobMatches(matches[a.applicationUrl],matches[b.applicationUrl])),[jobs,matches,sort]);
  return <section className="chat-job-results" aria-label="Public job search results">
    <div className="job-results-heading"><span>{jobs.length} {jobs.length===1?'opportunity':'opportunities'}</span>
      {jobs.length>1 && <label>Sort <select value={sort} onChange={e=>{setSort(e.target.value);setPage(0);}}>
        <option value="match">Match score</option><option value="recent">Most recent</option></select></label>}</div>
    <small>Source · {source.name}{source.stale?' · Cached listing':''}</small>
    {!jobs.length && <p>No listings matched these filters. Try a broader role or location.</p>}
    {rows.slice(page*5,page*5+5).map(job=>{
      const match=matches[job.applicationUrl]??{};
      return <article className="job-result-card" key={job.applicationUrl}>
        <div className="job-card-top"><div><span className="job-company">{job.company||'Company unavailable'}</span>
          <h4>{job.title||'Title unavailable'}</h4></div>
          <span className={'job-status '+String(match.eligibilityStatus??'UNKNOWN').toLowerCase()}>Eligibility: {String(match.eligibilityStatus??'UNKNOWN').replaceAll('_',' ')}</span></div>
        <p className="job-meta"><MapPin size={14}/> {job.location||'Location unavailable'}{dateLabel(job.postedAt)&&` · ${dateLabel(job.postedAt)}`}</p>
        <small>{/\bremote\b/i.test(job.location??'')?'Remote':/\bhybrid\b/i.test(job.location??'')?'Hybrid':/\bon.?site\b/i.test(job.location??'')?'On-site':'Work arrangement unspecified'}</small>
        {!!match.matchingRequirements?.length && <p>Verified matches · {match.matchingRequirements.join(', ')}</p>}
        {!!match.partialMatches?.length && <p>Other verified skill overlaps · {match.partialMatches.join(', ')}</p>}
        <details><summary>Eligibility details <ChevronDown size={14}/></summary>
          <p>Missing mandatory skills · {match.missingRequirements?.join(', ')||'None identified'}</p>
          {(match.eligibilityReasons??[]).map((reason:string,i:number)=><p key={i}>{reason}</p>)}
          <p>Source · {source.stale?'Cached listing':dateLabel(source.retrievedAt)} · {source.name}</p>
          <button onClick={()=>onImport(job)}>Review import</button>
        </details>
        <div className="job-card-actions">
          <button aria-label="Match & eligibility" onClick={()=>onAnalyze(job)}>Analyze</button><button onClick={()=>onTailor(job)}><FileText size={14}/> Tailor</button>
          <button onClick={()=>onBundle(job)}>Prepare</button>
          <a aria-label="View source" href={job.applicationUrl} target="_blank" rel="noreferrer">Posting <ArrowUpRight size={14}/></a>
        </div>
      </article>;
    })}
    {rows.length>5 && <div className="job-pagination"><button disabled={!page} onClick={()=>setPage(page-1)}><ActionIcon name="Previous"/>Previous</button>
      <span>{page+1} / {Math.ceil(rows.length/5)}</span><button disabled={(page+1)*5>=rows.length} onClick={()=>setPage(page+1)}><ActionIcon name="Next"/>Next</button></div>}
  </section>;
}

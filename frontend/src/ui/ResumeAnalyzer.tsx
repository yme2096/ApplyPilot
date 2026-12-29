import {useEffect,useState} from 'react';
import {api} from '../api';
import ResumeVault from './ResumeVault';

type Review={id:string;version:number;text:string;data:Record<string,any>;evidence:unknown[]};
export default function ResumeAnalyzer({vault=false,guest=false,targetJob}:{vault?:boolean;guest?:boolean;targetJob?:{title:string;company:string|null;description:string|null}|null}) {
  const [resumes,setResumes]=useState<any[]>([]); const [review,setReview]=useState<Review|null>(null);
  const [busy,setBusy]=useState(false);const [loading,setLoading]=useState(true);const [message,setMessage]=useState('');const [error,setError]=useState('');
  const [confirmed,setConfirmed]=useState<string[]>([]);const [year,setYear]=useState('');
  const load=async()=>{const {data}=await api.get('/resumes');setResumes(data);};
  useEffect(()=>{void load().catch(()=>setError('Resume Vault could not be loaded.')).finally(()=>setLoading(false));},[]);
  const open=async(id:string)=>{setBusy(true);setError('');setConfirmed([]);setYear('');
    try{const {data}=await api.get(`/resumes/${id}/versions`);const v=data[0];
      if(!v)throw new Error();setReview({id,version:v.version,text:v.extractedText??'',data:v.structuredData??{},evidence:v.evidence??[]});
    }catch{setError('Extracted resume could not be loaded. The original remains in the vault.');}finally{setBusy(false);}};
  const upload=async(file?:File)=>{if(!file)return;if(!/\.(pdf|docx)$/i.test(file.name)||file.size>8*1024*1024){setError('Choose a PDF or DOCX up to 8 MB.');return;}
    setBusy(true);setError('');setMessage('Uploading and analyzing privately…');
    try{const form=new FormData();form.append('file',file);const {data}=await api.post('/resumes',form);
      await load();if(!vault)await open(data.id);setMessage(vault?'Resume uploaded.':'Original saved. Review extracted information before confirming it.');
    }catch(e:any){setMessage('');setError(e.response?.data?.message??'Upload could not be completed. Check the vault before retrying.');}finally{setBusy(false);}};
  const confirmSkill=async(skill:string)=>{if(!review)return;setError('');try{
    const {data}=await api.get('/profile/records/skills');const existing=data.find((s:any)=>s.name.toLowerCase()===skill.toLowerCase());
    if(existing&&!existing.verified){await api.put(`/profile/records/skills/${existing.id}`,{name:skill,verified:true,evidence:`Candidate reviewed resume ${review.id} v${review.version}`});}
    else if(!existing)await api.post('/profile/records/skills',{name:skill,verified:true,evidence:`Candidate reviewed resume ${review.id} v${review.version}`});
    setConfirmed(c=>[...c,skill]);setMessage('Skill confirmed. Recommendations will use your updated profile.');
    await api.post('/recommendations/refresh').catch(()=>{});
  }catch{setError('Could not confirm this skill.');}};
  const saveReview=async()=>{if(!review)return;setBusy(true);setError('');try{
    await api.post(`/resumes/${review.id}/versions/${review.version}/review`,{extractedText:review.text,structuredData:review.data,evidence:review.evidence});
    setMessage('Review saved as a separate version. The original is unchanged.');setReview(null);
  }catch{setError('Could not save the reviewed version.');}finally{setBusy(false);}};
  const saveYear=async()=>{if(!/^\d{4}$/.test(year))return;setError('');try{
    const {data}=await api.get('/profile');await api.put('/profile',{...data,graduationYear:Number(year)});
    setMessage('Graduation year confirmed in your profile.');setYear('');
  }catch{setError('Could not update graduation year.');}};
  if(vault)return <><div className="vault-upload">{!guest&&<label className="button outline">Upload resume<input type="file" accept=".pdf,.docx" disabled={busy} onChange={e=>{void upload(e.target.files?.[0]);e.currentTarget.value='';}}/></label>}</div>
    {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}{(loading||busy)&&<p role="status">{loading?'Loading resumes…':'Uploading resume…'}</p>}
    {!loading&&<ResumeVault resumes={resumes} guest={guest} reload={load} targetJob={targetJob}/>}</>;
  return <section className="product-section"><header className="product-heading"><div>
    <h1>Resume Analyzer</h1></div></header>
    {guest?<p>Fictional sample resume · uploads and profile changes are disabled in the demo.</p>:
      <label className="product-upload">Upload resume<input type="file" accept=".pdf,.docx" disabled={busy} onChange={e=>{void upload(e.target.files?.[0]);e.currentTarget.value='';}}/></label>}
    {busy&&<p role="status">Processing resume…</p>}{message&&<p role="status" className="notice">{message}</p>}{error&&<p role="alert" className="notice">{error}</p>}
    {!resumes.length&&!busy&&<div className="product-empty">No resumes yet. Upload a text-based PDF or DOCX to start.</div>}
    <div className="resume-list">{resumes.map(r=><article className="recommendation-card" key={r.id}><b>{r.filename}</b>
      <small>Original · {new Date(r.createdAt).toLocaleDateString()}</small>
      <button className="button outline" onClick={()=>void open(r.id)}>Review extracted information</button></article>)}</div>
    {review&&<section className="review-panel"><h2>Review extracted information</h2>
      <p>Extraction can be incomplete. Confirm only information you can support. No inferred skill is automatically verified.</p>
      <h3>Skills</h3>{Object.entries(review.data.skillGroups??{Skills:review.data.skills??[]}).map(([group,values])=><div key={group}><b>{group}</b>
        <div className="product-actions">{(Array.isArray(values)?values:[]).map((skill:string)=><button key={skill} className="button outline" disabled={guest||confirmed.includes(skill)} onClick={()=>void confirmSkill(skill)}>{guest?'Sample':confirmed.includes(skill)?'Confirmed':'Confirm'} {skill}</button>)}</div></div>)}
      {Object.entries(review.data.sections??{}).map(([name,value])=><label key={name} className="review-field">{name}
        <textarea value={String(value)} onChange={e=>setReview({...review,data:{...review.data,sections:{...review.data.sections,[name]:e.target.value}}})}/></label>)}
      <div className="product-actions"><label>Graduation year<input value={year} inputMode="numeric" maxLength={4} onChange={e=>setYear(e.target.value)}/></label>
        {!guest&&review.data.possibleGraduationYear&&<button className="button outline" onClick={()=>setYear(String(review.data.possibleGraduationYear))}>Review suggested year {review.data.possibleGraduationYear}</button>}
        <button className="button outline" disabled={guest||!/^\d{4}$/.test(year)} onClick={()=>void saveYear()}>Confirm year</button></div>
      <label className="review-field">Extracted text<textarea value={review.text} onChange={e=>setReview({...review,text:e.target.value})}/></label>
      <div className="product-actions"><button className="button dark" disabled={guest||busy||!review.text.trim()} onClick={()=>void saveReview()}>Save reviewed version</button>
        <button className="button outline" onClick={()=>setReview(null)}>Close review</button></div>
    </section>}
  </section>;
}

import {useState,type ReactNode} from 'react';
import {api} from '../api';
import ActionIcon from './ActionIcon';
import VaultMoreActions from './VaultMoreActions';
type Resume={id:string;filename:string;createdAt:string};
type Version={version:number;extractedText:string;structuredData:Record<string,any>;evidence:unknown[];fileAvailable:boolean};
type Certification={id:string;name:string;issuer:string|null};

export default function ResumeVault({resumes,guest,reload,targetJob,uploadControl}:{resumes:Resume[];guest:boolean;reload:()=>Promise<void>;targetJob?:{title:string;description:string|null}|null;uploadControl?:ReactNode}){
 const [selected,setSelected]=useState<Resume|null>(null);
 const [versions,setVersions]=useState<Version[]>([]);
 const [version,setVersion]=useState<Version|null>(null);
 const [mode,setMode]=useState<'preview'|'edit'|'history'|'rename'|'delete'|'tailor'|'download'|null>(null);
 const [text,setText]=useState('');const [name,setName]=useState('');const [role,setRole]=useState(targetJob?.title??'');
 const [description,setDescription]=useState(targetJob?.description??'');const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [certifications,setCertifications]=useState<Certification[]>([]);
 const [certificationIds,setCertificationIds]=useState<string[]>([]);
 const load=async(r:Resume)=>{const {data}=await api.get<Version[]>(`/resumes/${r.id}/versions`);setVersions(data);setVersion(data[0]??null);setText(data[0]?.extractedText??'');return data[0];};
 const run=async(fn:()=>Promise<void>)=>{setBusy(true);setError('');setNotice('');try{await fn();}catch(e:any){setError(e.response?.data?.message??'Could not complete the action. Please try again.');}finally{setBusy(false);}};
 const open=(r:Resume,m:NonNullable<typeof mode>)=>void run(async()=>{setSelected(r);setName(r.filename);setCertificationIds([]);const v=await load(r);setText(v?.extractedText??'');setMode(m);
  if(m==='download'){try{const {data}=await api.get('/certifications');setCertifications(data);}catch{setCertifications([]);}}
 });

 const close=()=>{setMode(null);setSelected(null);setError('');};
 const save=()=>void run(async()=>{if(!selected||!version)return;
  await api.post(`/resumes/${selected.id}/versions/${version.version}/review`,{extractedText:text,structuredData:version.structuredData??{},evidence:version.evidence??[]});
  await load(selected);close();setNotice('Saved as a new version.');});
 const download=(format:'pdf'|'docx')=>void run(async()=>{if(!selected||!version)return;
  const params=new URLSearchParams({format});certificationIds.forEach(id=>params.append('certificationIds',id));
  const {data}=await api.post(`/resumes/${selected.id}/versions/${version.version}/export?${params}`);
  const file=await api.get(`/resumes/${selected.id}/versions/${data.version}/download`,{responseType:'blob'});
  const url=URL.createObjectURL(file.data);const a=document.createElement('a');a.href=url;a.download=`resume-v${data.version}.${format}`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  await load(selected);setNotice('Download ready.');});
 const original=()=>void run(async()=>{if(!selected)return;
  const file=await api.get(`/resumes/${selected.id}/download`,{responseType:'blob'});
  const url=URL.createObjectURL(file.data);const a=document.createElement('a');a.href=url;a.download=selected.filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 });
 const rename=()=>void run(async()=>{if(!selected)return;await api.patch(`/resumes/${selected.id}`,{filename:name});await reload();close();setNotice('Resume renamed.');});
 const remove=()=>void run(async()=>{if(!selected)return;await api.delete(`/resumes/${selected.id}`);await reload();close();setNotice('Removed from the vault. Application history is preserved.');});
 const tailor=()=>void run(async()=>{if(!selected||!version)return;
  await api.post(`/resumes/${selected.id}/versions/${version.version}/tailor`,{targetRole:role.trim(),jobDescription:description.trim()});
  await load(selected);setMode('preview');setNotice('Tailored version created.');});
 return <section className="vault-clean"><header className="vault-heading"><h1>Resume Vault</h1>{uploadControl}</header>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {targetJob&&resumes.length>0&&<p role="status">Choose the resume you want to tailor for {targetJob.title}.</p>}
  {!resumes.length&&<p>No resumes yet. Upload a resume to get started.</p>}
  <div className="vault-list">{resumes.map(r=><article className="vault-row" key={r.id}>
   <div><strong>{r.filename}</strong><small>Uploaded {new Date(r.createdAt).toLocaleDateString()}</small></div>
   <div className="vault-actions">
    {(['Preview','Edit','Download'] as const).map(label=><button type="button" className="button outline" key={label}
     onClick={()=>open(r,label.toLowerCase() as NonNullable<typeof mode>)} disabled={busy}><ActionIcon name={label}/>{label}</button>)}
    <VaultMoreActions filename={r.filename} disabled={busy} onAction={action=>open(r,action)}/>
   </div>
  </article>)}</div>
  {mode&&selected&&<section className="vault-editor" aria-label="Resume workspace">
   <header><h2>{mode==='history'?'Version history':mode==='delete'?'Remove resume?':mode[0].toUpperCase()+mode.slice(1)}</h2><button className="button outline" onClick={close}>Close</button></header>
   {mode==='delete'&&<><p>Remove this resume from the vault? Existing application records and files will be preserved.</p><button className="button dark" disabled={busy} onClick={remove}>Confirm removal</button></>}
   {mode==='rename'&&<><label>Filename<input value={name} maxLength={200} onChange={e=>setName(e.target.value)}/></label><button className="button dark" disabled={busy||!name.trim()} onClick={rename}>Save name</button></>}
   {mode==='history'&&versions.map(v=><button className="button outline" key={v.version} onClick={()=>{setVersion(v);setText(v.extractedText??'');setMode('preview');}}>Version {v.version}</button>)}
   {mode==='download'&&<>{certifications.length>0&&<details><summary>Include certifications</summary><fieldset className="vault-certifications"><legend>Choose certifications for the exported file</legend>{certifications.map(c=><label key={c.id}><input type="checkbox" checked={certificationIds.includes(c.id)} onChange={e=>setCertificationIds(ids=>e.target.checked?[...ids,c.id]:ids.filter(id=>id!==c.id))}/> {c.name}{c.issuer?' · '+c.issuer:''}</label>)}</fieldset></details>}<div className="vault-actions"><button className="button outline" disabled={busy} onClick={original}>Original file</button>{(['pdf','docx'] as const).map(f=><button key={f} disabled={busy} className="button outline" onClick={()=>download(f)}>Download {f.toUpperCase()}</button>)}</div></>}
   {mode==='preview'&&<><p>Version {version?.version}</p><div className="document-preview">{version?.extractedText||'No preview available.'}</div>
    <div className="vault-actions"><button className="button outline" onClick={()=>setMode('edit')}>Edit</button>
    <button className="button outline" onClick={()=>setMode('history')}>Version history</button>
    {(['pdf','docx'] as const).map(f=><button key={f} disabled={busy} className="button outline" onClick={()=>download(f)}>Download {f.toUpperCase()}</button>)}</div></>}
   {mode==='edit'&&<><label>Resume content<textarea rows={16} value={text} onChange={e=>setText(e.target.value)}/></label>
    <button className="button dark" disabled={busy||!text.trim()} onClick={save}>Save new version</button></>}
   {mode==='tailor'&&<><label>Target role<input value={role} onChange={e=>setRole(e.target.value)}/></label>
    <label>Job description<textarea rows={6} value={description} onChange={e=>setDescription(e.target.value)}/></label>
    <button className="button dark" disabled={busy||!role.trim()||!description.trim()} onClick={tailor}>Create tailored version</button></>}
  </section>}
 </section>;
}

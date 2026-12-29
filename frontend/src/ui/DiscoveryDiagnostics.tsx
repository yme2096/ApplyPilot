import {useEffect,useState} from 'react';
import {api} from '../api';

export default function DiscoveryDiagnostics(){
 const [data,setData]=useState<any>(null);
 const [provider,setProvider]=useState<any>(null);
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  void api.get('/recommendations').then(r=>setData(r.data)).catch(()=>setFailed(true));
  void api.get('/conversations/ai-status').then(r=>setProvider(r.data)).catch(()=>{});
 },[]);
 return <section className="settings-diagnostics">
  <h2>Service information</h2>
  {failed&&<p role="alert">Discovery information is unavailable.</p>}
  {provider&&<p>Assistant provider: {String(provider.provider??'Unavailable')}</p>}
  {data&&<><p>Last discovery: {data.completedAt?new Date(data.completedAt).toLocaleString():'Not available'}</p>
   <details><summary>Public source checks</summary>
    {(data.sources??[]).map((s:any)=><p key={s.board}>{s.board} · {String(s.status).toLowerCase().replaceAll('_',' ')}</p>)}
   </details></>}
 </section>;
}

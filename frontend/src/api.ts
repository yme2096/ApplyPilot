import axios from 'axios';
import type { InternalAxiosRequestConfig } from 'axios';
// Allow a free-host cold start while keeping interrupted requests bounded.
export const api=axios.create({baseURL:import.meta.env.VITE_API_URL??'http://localhost:8081/api',timeout:90000});
type SessionRequest=InternalAxiosRequestConfig & {_sessionToken?:string;_sessionRetried?:boolean};
let refreshing:{token:string;promise:Promise<boolean>}|null=null;
function expireSession(token:string|null){
 if(sessionStorage.getItem('accessToken')!==token)return;
 for(const key of ['accessToken','refreshToken','email','recruiterGuest'])sessionStorage.removeItem(key);
 window.dispatchEvent(new Event('applypilot:session-expired'));
}
/** Rotate once for concurrent requests. Never restore a session after sign-out. */
export async function refreshSession(sentToken:string|null):Promise<boolean>{
 const current=sessionStorage.getItem('accessToken');
 if(!sentToken||!current)return false;
 if(current!==sentToken)return true;
 const token=sessionStorage.getItem('refreshToken');
 if(!token){expireSession(sentToken);return false;}
 if(refreshing?.token===token)return refreshing.promise;
 const promise=(async()=>{
  try{
   const {data}=await axios.post(`${api.defaults.baseURL}/auth/refresh`,{refreshToken:token},{timeout:15000});
   if(!data?.accessToken||!data?.refreshToken){expireSession(sentToken);return false;}
   if(sessionStorage.getItem('refreshToken')!==token||sessionStorage.getItem('accessToken')!==sentToken)return false;
   sessionStorage.setItem('accessToken',data.accessToken);sessionStorage.setItem('refreshToken',data.refreshToken);
   return true;
  }catch(e){if(axios.isAxiosError(e)&&[401,403].includes(e.response?.status??0))expireSession(sentToken);return false;}
 })();
 refreshing={token,promise};
 try{return await promise;}finally{if(refreshing?.promise===promise)refreshing=null;}
}
api.interceptors.request.use((c:SessionRequest)=>{const t=sessionStorage.getItem('accessToken');c._sessionToken=t??undefined;if(t)c.headers.Authorization=`Bearer ${t}`;return c;});
api.interceptors.response.use(r=>r,async e=>{
 const c=e.config as SessionRequest|undefined;
 if(e.response?.status===401&&c?._sessionToken&&!c._sessionRetried&&!String(c.url??'').startsWith('/auth/')){
  c._sessionRetried=true;
  if(await refreshSession(c._sessionToken))return api.request(c);
 }
 else if(e.response?.status===401&&c?._sessionToken&&c._sessionRetried)expireSession(c._sessionToken);
 return Promise.reject(e);
});

export async function streamChat(path:string,body:unknown,onStart:(value:any)=>void,onDelta:(text:string)=>void,signal?:AbortSignal):Promise<any>{
 const base=(api.defaults.baseURL??'').replace(/\/$/,''); const token=sessionStorage.getItem('accessToken');
 const send=(access:string|null)=>fetch(`${base}${path}`,{method:'POST',signal,headers:{'Content-Type':'application/json','Accept':'text/event-stream',...(access?{Authorization:`Bearer ${access}`}:{})},body:JSON.stringify(body)});
 let sent=token;let response=await send(sent);
 if(response.status===401&&await refreshSession(sent)){
  sent=sessionStorage.getItem('accessToken');response=await send(sent);
  if(response.status===401)expireSession(sent);
 }
 if(response.status===401)throw new Error('Could not renew your session. Retry or sign in again.');
 if(!response.ok||!response.body)throw new Error('The message could not be sent. Try again in a moment.');
 const reader=response.body.getReader();const decoder=new TextDecoder();let buffer='';let result:any=null;const notices:string[]=[];
 const handle=(frame:string)=>{let eventName='';let data='';for(const line of frame.split(/\r?\n/)){if(line.startsWith('event:'))eventName=line.slice(6).trim();else if(line.startsWith('data:'))data+=line.slice(5).trim();}if(!data)return;const parsed=JSON.parse(data);if(eventName==='start')onStart(parsed);else if(eventName==='delta')onDelta(String(parsed.text??''));else if(eventName==='notice')notices.push(String(parsed.message??''));else if(eventName==='done')result=parsed;};
 try{while(true){const {value,done}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});let boundary;while((boundary=buffer.indexOf('\n\n'))>=0){const frame=buffer.slice(0,boundary);buffer=buffer.slice(boundary+2);handle(frame);}}if(buffer.trim())handle(buffer);}
 finally{reader.releaseLock();}
 if(!result)throw new Error('The response stream ended before completion. Your sent message may already be saved.');return {...result,notices};
}

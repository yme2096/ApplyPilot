import axios from 'axios';
// Allow a free-host cold start while keeping interrupted requests bounded.
export const api=axios.create({baseURL:import.meta.env.VITE_API_URL??'http://localhost:8081/api',timeout:90000});
api.interceptors.request.use(c=>{const t=sessionStorage.getItem('accessToken');if(t)c.headers.Authorization=`Bearer ${t}`;return c;});
api.interceptors.response.use(r=>r,e=>{if(e.response?.status===401){sessionStorage.removeItem('accessToken');sessionStorage.removeItem('refreshToken');sessionStorage.removeItem('email');window.dispatchEvent(new Event('applypilot:session-expired'));}return Promise.reject(e);});

export async function streamChat(path:string,body:unknown,onStart:(value:any)=>void,onDelta:(text:string)=>void,signal?:AbortSignal):Promise<any>{
 const base=(api.defaults.baseURL??'').replace(/\/$/,''); const token=sessionStorage.getItem('accessToken');
 const response=await fetch(`${base}${path}`,{method:'POST',signal,headers:{'Content-Type':'application/json','Accept':'text/event-stream',...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body)});
 if(response.status===401){sessionStorage.removeItem('accessToken');sessionStorage.removeItem('refreshToken');sessionStorage.removeItem('email');window.dispatchEvent(new Event('applypilot:session-expired'));throw new Error('Your session expired. Sign in again.');}
 if(!response.ok||!response.body)throw new Error('The message could not be sent. Try again in a moment.');
 const reader=response.body.getReader();const decoder=new TextDecoder();let buffer='';let result:any=null;const notices:string[]=[];
 const handle=(frame:string)=>{let eventName='';let data='';for(const line of frame.split(/\r?\n/)){if(line.startsWith('event:'))eventName=line.slice(6).trim();else if(line.startsWith('data:'))data+=line.slice(5).trim();}if(!data)return;const parsed=JSON.parse(data);if(eventName==='start')onStart(parsed);else if(eventName==='delta')onDelta(String(parsed.text??''));else if(eventName==='notice')notices.push(String(parsed.message??''));else if(eventName==='done')result=parsed;};
 try{while(true){const {value,done}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});let boundary;while((boundary=buffer.indexOf('\n\n'))>=0){const frame=buffer.slice(0,boundary);buffer=buffer.slice(boundary+2);handle(frame);}}if(buffer.trim())handle(buffer);}
 finally{reader.releaseLock();}
 if(!result)throw new Error('The response stream ended before completion. Your sent message may already be saved.');return {...result,notices};
}

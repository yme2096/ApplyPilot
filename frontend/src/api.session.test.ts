// @vitest-environment jsdom
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import axios,{AxiosError} from 'axios';
import {api,refreshSession} from './api';

describe('session renewal',()=>{
 const adapter=api.defaults.adapter;
 beforeEach(()=>{sessionStorage.clear();sessionStorage.setItem('accessToken','old');sessionStorage.setItem('refreshToken','refresh-old');});
 afterEach(()=>{api.defaults.adapter=adapter;sessionStorage.clear();vi.restoreAllMocks();});
 it('rotates once for concurrent unauthorized requests and retries with the new token',async()=>{
  const post=vi.spyOn(axios,'post').mockResolvedValue({data:{accessToken:'new',refreshToken:'refresh-new'}});
  api.defaults.adapter=async config=>{
   if(config.headers.get('Authorization')==='Bearer old')throw new AxiosError('expired','ERR_BAD_REQUEST',config,undefined,{status:401,config,data:{},statusText:'',headers:{}});
   return {data:{ok:true},status:200,statusText:'OK',headers:{},config};
  };
  const results=await Promise.all([api.get('/profile'),api.get('/resumes')]);
  expect(results.every(r=>r.data.ok)).toBe(true);expect(post).toHaveBeenCalledTimes(1);
  expect(sessionStorage.getItem('refreshToken')).toBe('refresh-new');
 });
 it('clears an invalid refresh session without retrying credentials',async()=>{
  const expired=vi.fn();window.addEventListener('applypilot:session-expired',expired);
  vi.spyOn(axios,'post').mockRejectedValue(new AxiosError('invalid','ERR_BAD_REQUEST',undefined,undefined,{status:401} as any));
  try{expect(await refreshSession('old')).toBe(false);expect(sessionStorage.getItem('accessToken')).toBeNull();expect(expired).toHaveBeenCalledOnce();}
  finally{window.removeEventListener('applypilot:session-expired',expired);}
 });
 it('does not restore a session after sign-out during renewal',async()=>{
  let finish!:(v:any)=>void;
  vi.spyOn(axios,'post').mockReturnValue(new Promise(resolve=>{finish=resolve;}));
  const pending=refreshSession('old');sessionStorage.clear();finish({data:{accessToken:'new',refreshToken:'refresh-new'}});
  expect(await pending).toBe(false);expect(sessionStorage.getItem('accessToken')).toBeNull();
 });
});

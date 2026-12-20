import { api } from '../api';

export async function privateArchive(selection?: {bundleId:string;resumeId:string;version:number}[]) {
  const {data} = selection
    ? await api.post<Blob>('/bundles/download',selection,{responseType:'blob'})
    : await api.get<Blob>('/account/export',{responseType:'blob'});
  if (data.type !== 'application/zip' || !(await data.slice(-160).text()).includes('COMPLETE.txt'))
    throw Error('Archive incomplete. Please retry.');
  const url=URL.createObjectURL(data);
  const link=document.createElement('a');
  link.href=url;
  link.download=selection?'applypilot-resumes.zip':'applypilot-account.zip';
  link.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),60000);
}

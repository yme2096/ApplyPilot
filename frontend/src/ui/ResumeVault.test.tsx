// @vitest-environment jsdom
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {api} from '../api';
import ResumeVault from './ResumeVault';

vi.mock('../api',()=>({api:{get:vi.fn(),post:vi.fn(),patch:vi.fn(),delete:vi.fn()}}));
const resumes=[{id:'first',filename:'First.pdf',createdAt:'2026-01-01'},{id:'second',filename:'Second.pdf',createdAt:'2026-01-02'}];
const version={version:2,extractedText:'Java developer',structuredData:{},evidence:[],fileAvailable:false};
describe('Resume Vault',()=>{
 beforeEach(()=>{
  vi.resetAllMocks();
  vi.mocked(api.get).mockImplementation(async(path:string)=>({data:path==='/certifications'?[{id:'cert',name:'Java',issuer:'Example'}]:[version]}) as any);
  vi.mocked(api.post).mockResolvedValue({data:{version:3}} as any);
  vi.mocked(api.delete).mockResolvedValue({data:{}} as any);
 });
 afterEach(cleanup);
 it('requires a deliberate source selection for a job',async()=>{
  render(<ResumeVault resumes={resumes} guest={false} reload={async()=>{}} targetJob={{title:'Java Engineer',description:'Java APIs'}}/>);
  expect(screen.getByRole('status').textContent).toContain('Choose the resume');
  expect(api.get).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByText('Second.pdf').closest('article')!).getByRole('button',{name:'Tailor'}));
  expect(await screen.findByRole('textbox',{name:'Target role'})).toHaveProperty('value','Java Engineer');
  fireEvent.click(screen.getByRole('button',{name:'Create tailored version'}));
  await waitFor(()=>expect(api.post).toHaveBeenCalledWith('/resumes/second/versions/2/tailor',{targetRole:'Java Engineer',jobDescription:'Java APIs'}));
 });
 it('requires confirmation before archiving the selected resume',async()=>{
  const reload=vi.fn(async()=>{});
  render(<ResumeVault resumes={resumes} guest={false} reload={reload}/>);
  fireEvent.click(within(screen.getByText('Second.pdf').closest('article')!).getByRole('button',{name:'Delete'}));
  await screen.findByRole('button',{name:'Confirm removal'});
  expect(api.delete).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Confirm removal'}));
  await waitFor(()=>expect(api.delete).toHaveBeenCalledWith('/resumes/second'));
  await waitFor(()=>expect(reload).toHaveBeenCalled());
 });
});

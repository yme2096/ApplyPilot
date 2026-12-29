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
  fireEvent.click(screen.getByRole('button',{name:'More actions for Second.pdf'}));
  fireEvent.click(screen.getByRole('menuitem',{name:'Tailor'}));
  expect(await screen.findByRole('textbox',{name:'Target role'})).toHaveProperty('value','Java Engineer');
  fireEvent.click(screen.getByRole('button',{name:'Create tailored version'}));
  await waitFor(()=>expect(api.post).toHaveBeenCalledWith('/resumes/second/versions/2/tailor',{targetRole:'Java Engineer',jobDescription:'Java APIs'}));
 });
 it('requires confirmation before archiving the selected resume',async()=>{
  const reload=vi.fn(async()=>{});
  render(<ResumeVault resumes={resumes} guest={false} reload={reload}/>);
  fireEvent.click(screen.getByRole('button',{name:'More actions for Second.pdf'}));
  fireEvent.click(screen.getByRole('menuitem',{name:'Delete'}));
  await screen.findByRole('button',{name:'Confirm removal'});
  expect(api.delete).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Confirm removal'}));
  await waitFor(()=>expect(api.delete).toHaveBeenCalledWith('/resumes/second'));
  await waitFor(()=>expect(reload).toHaveBeenCalled());
 });
 it('keeps frequent actions visible and supports keyboard navigation in the menu',()=>{
  render(<ResumeVault resumes={resumes} guest={false} reload={async()=>{}}/>);
  const row=within(screen.getByText('First.pdf').closest('article')!);
  for(const name of ['Preview','Edit','Download'])expect(row.getByRole('button',{name})).toBeTruthy();
  const trigger=row.getByRole('button',{name:'More actions for First.pdf'});
  fireEvent.click(trigger);
  expect(document.activeElement).toBe(screen.getByRole('menuitem',{name:'Version history'}));
  fireEvent.keyDown(document.activeElement!,{key:'ArrowDown'});
  expect(document.activeElement).toBe(screen.getByRole('menuitem',{name:'Tailor'}));
  fireEvent.keyDown(document.activeElement!,{key:'Escape'});
  expect(screen.queryByRole('menu')).toBeNull();
  expect(document.activeElement).toBe(trigger);
 });
 it.each([['Version history','Version history'],['Rename','Rename']])('opens %s from the menu',async(label,heading)=>{
  render(<ResumeVault resumes={resumes} guest={false} reload={async()=>{}}/>);
  fireEvent.click(screen.getByRole('button',{name:'More actions for First.pdf'}));
  fireEvent.click(screen.getByRole('menuitem',{name:label}));
  expect(await screen.findByRole('heading',{name:heading})).toBeTruthy();
  expect(api.get).toHaveBeenCalledWith('/resumes/first/versions');
 });
 it.each([['Preview','Preview'],['Edit','Edit'],['Download','Download']])('opens %s for the selected resume',async(label,heading)=>{
  render(<ResumeVault resumes={resumes} guest={false} reload={async()=>{}}/>);
  const row=within(screen.getByText('Second.pdf').closest('article')!);
  fireEvent.click(row.getByRole('button',{name:label}));
  expect(await screen.findByRole('heading',{name:heading})).toBeTruthy();
  expect(api.get).toHaveBeenCalledWith('/resumes/second/versions');
 });
});

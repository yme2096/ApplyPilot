// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ChatWorkspace from './ChatWorkspace';
import { api, streamChat } from '../api';

vi.mock('../api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }, streamChat: vi.fn() }));

const get = vi.mocked(api.get);
const post = vi.mocked(api.post);
const put = vi.mocked(api.put);
const stream = vi.mocked(streamChat);
async function ask(user:ReturnType<typeof userEvent.setup>, text:string) {
  await user.type(screen.getByLabelText('Message ApplyPilot'),text);
  await user.click(screen.getByRole('button',{name:'Send message'}));
}
function searchResponse(data:any) {
  return {...data,userMessage:{id:'search-user',role:'USER',content:'Search'},
    assistantMessage:{id:'search-answer',role:'ASSISTANT',content:'Search results'},
    toolExecution:{id:'search-tool',messageId:'search-answer',toolName:'public_job_search',status:'SUCCEEDED',result:data}};
}


describe('chat workspace', () => {
  it('offers to save a volunteered name and writes only after confirmation', async () => {
    post.mockImplementation(async (path:string)=>({data:path==='/conversations'
      ? {id:'name-thread'} : path.endsWith('/messages') ? {
        userMessage:{id:'u',role:'USER',content:'my name is subbu'},
        assistantMessage:{id:'a',role:'ASSISTANT',content:'Nice to meet you, subbu! You can confirm saving this as your profile name in chat.'}
      } : {result:{updated:true,field:'fullName'}}}) as any);
    const user=userEvent.setup(); render(<ChatWorkspace/>);
    await ask(user,'my name is subbu');
    expect(await screen.findByText(/Nice to meet you, subbu/)).toBeTruthy();
    expect(post).not.toHaveBeenCalledWith(expect.stringContaining('/actions'),expect.anything());
    await user.click(await screen.findByRole('button',{name:'Confirm'}));
    expect(post).toHaveBeenCalledWith('/conversations/name-thread/actions',
      expect.objectContaining({type:'UPDATE_PROFILE',profileField:'fullName',profileValue:'subbu'}));
    expect(stream).not.toHaveBeenCalled();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    get.mockResolvedValue({ data: [] } as any);
    put.mockResolvedValue({ data: {} } as any);
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('explains unavailable guest controls and missing contextual downloads', async () => {
    sessionStorage.setItem('recruiterGuest','true');
    try {
      const user=userEvent.setup();render(<ChatWorkspace/>);
      await ask(user,'Stop Autopilot.');
      expect(await screen.findByText(/Autopilot is disabled in the public demo/)).toBeTruthy();
      await ask(user,'Download that resume.');
      expect(await screen.findByText(/no single generated resume selected/)).toBeTruthy();
      expect(post).not.toHaveBeenCalled();
    } finally {sessionStorage.removeItem('recruiterGuest');}
  });

  it('retrieves pending applications through the deterministic conversation tool', async () => {
    post.mockImplementation(async (path:string)=>({data:path==='/conversations'?{id:'thread'}:{
      userMessage:{id:'u',role:'USER',content:'Show my pending applications.'},
      assistantMessage:{id:'a',role:'ASSISTANT',content:'No matching pending applications were found.'},
      toolExecutions:[]
    }}) as any);
    const user=userEvent.setup();render(<ChatWorkspace/>);
    await ask(user,'Show my pending applications.');
    expect(await screen.findByText(/No matching pending applications/)).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/conversations/thread/messages',{content:'Show my pending applications.'});
    expect(stream).not.toHaveBeenCalled();
  });

  it.each([
    ['Start Autopilot','/agent/start','RUNNING'],
    ['Pause Autopilot','/agent/pause','PAUSED'],
  ])('routes %s to the account control only after confirmation', async (text,path,state)=>{
    post.mockResolvedValue({data:{state}} as any);
    const user=userEvent.setup(); render(<ChatWorkspace/>);
    await user.type(screen.getByLabelText('Message ApplyPilot'),text);
    await user.click(screen.getByRole('button',{name:'Send message'}));
    expect(post).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button',{name:'Confirm'}));
    expect(post).toHaveBeenCalledWith(path,{});
    expect(await screen.findByText(/Autopilot (started|paused)/)).toBeTruthy();
    expect(stream).not.toHaveBeenCalled();
  });

  it.each([
    ['Resume Autopilot','AGENT_RESUME',{state:'RUNNING'}],
    ['Prepare resumes for eligible jobs','AGENT_PREPARE_ELIGIBLE',{queued:0}],
  ])('executes confirmed %s using the persistent conversation action',async (text,type,result)=>{
    post.mockImplementation(async (path:string)=>({data:path==='/conversations'?{id:'thread'}:{result}}) as any);
    const user=userEvent.setup(); render(<ChatWorkspace/>);
    await user.type(screen.getByLabelText('Message ApplyPilot'),text);
    await user.click(screen.getByRole('button',{name:'Send message'}));
    expect(post).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button',{name:'Confirm'}));
    expect(post).toHaveBeenCalledWith('/conversations/thread/actions',expect.objectContaining({type,actionKey:expect.any(String)}));
    expect(stream).not.toHaveBeenCalled();
  });

  it('shows unknown matches for review and saves a public listing only on confirmation',async ()=>{
    const job={title:'Software intern',company:'Example Labs',applicationUrl:'https://jobs.smartrecruiters.com/Example/123',location:'Remote',description:'Java internship',deadlineAt:'2028-01-01T00:00:00Z'};
    const excluded={...job,title:'Unclear role',applicationUrl:'https://jobs.smartrecruiters.com/Example/456'};
    post.mockImplementation(async (path:string)=>({data:path.endsWith('/search')?searchResponse({
      search:{source:'Curated boards',jobs:[job,excluded]},matches:{[job.applicationUrl]:{eligibilityStatus:'ELIGIBLE'},[excluded.applicationUrl]:{eligibilityStatus:'UNKNOWN'}}
    }):path==='/conversations'?{id:'thread'}:{id:'owned-id',...job}}) as any);
    const user=userEvent.setup(); render(<ChatWorkspace/>);
    await user.type(screen.getByLabelText('Message ApplyPilot'),'Find eligible internships in Chennai');
    await user.click(screen.getByRole('button',{name:'Send message'}));
    expect(post).toHaveBeenCalledWith('/conversations/thread/search',expect.objectContaining({filters:expect.objectContaining({role:'software',location:'chennai',internshipsOnly:true})}));
    expect(await screen.findByText('Software intern')).toBeTruthy();
    expect(screen.getByText('Unclear role')).toBeTruthy();
    await user.click(screen.getAllByText('Eligibility details')[0]);
    await user.click(screen.getAllByRole('button',{name:'Review import'})[0]);
    expect(post).not.toHaveBeenCalledWith('/jobs',expect.anything());
    await user.click(screen.getByRole('button',{name:'Confirm'}));
    expect(post).toHaveBeenCalledWith('/jobs',expect.objectContaining({jobUrl:job.applicationUrl,source:'Curated boards',deadlineAt:job.deadlineAt}));
    expect(stream).not.toHaveBeenCalled();
  });

  it('keeps the home focused on chat without exposing provider controls', async () => {
    get.mockImplementation(async (path: string) => path === '/conversations/ai-status'
      ? { data: { provider: 'ollama', available: true, ollamaAvailable: true, geminiAvailable: false } } as any
      : { data: [] } as any);
    render(<ChatWorkspace/>);
    expect(await screen.findByText('How can I help?')).toBeTruthy();
    expect(screen.queryByText(/Private local AI/)).toBeNull();
    expect(screen.queryByRole('button',{name:'Set up profile'})).toBeNull();
  });

  it('announces an empty conversation history as a named region rather than an invalid empty list', async () => {
    render(<ChatWorkspace/>);
    expect(await screen.findByRole('region', { name: 'Conversations' })).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Conversations' })).toBeNull();
  });

  it('persists a conversation message and displays the executed account tool result', async () => {
    const conversation = { id: 'conv-1', title: 'New chat', createdAt: '2026-12-03T00:00:00Z', updatedAt: '2026-12-03T00:00:00Z' };
    const userMessage = { id: 'msg-u', role: 'USER', content: 'List my resumes', createdAt: '2026-12-03T00:00:00Z' };
    const assistantMessage = { id: 'msg-a', role: 'ASSISTANT', content: 'There are no resumes in your Resume Vault yet.', createdAt: '2026-12-03T00:00:01Z' };
    const tool = { id: 'tool-1', messageId: 'msg-a', toolName: 'list_resumes', status: 'SUCCEEDED', result: [], createdAt: '2026-12-03T00:00:01Z' };
    get.mockImplementation(async (path: string) => path === '/conversations/conv-1'
      ? { data: { conversation, messages: [userMessage, assistantMessage], toolExecutions: [tool] } } as any
      : { data: [] } as any);
    post.mockImplementation(async (path: string) => path === '/conversations'
      ? { data: conversation } as any
      : { data: { userMessage, assistantMessage, toolExecutions: [tool] } } as any);
    stream.mockImplementation(async (_path, _body, onStart, onDelta) => {
      onStart({ userMessage }); onDelta('There are no resumes in your Resume Vault yet.');
      return { assistantMessage, toolExecutions: [tool] };
    });
    const user = userEvent.setup();
    render(<ChatWorkspace/>);
    await ask(user,'List my resumes');
    expect(post).toHaveBeenCalledWith('/conversations', {});
    expect(stream).toHaveBeenCalledWith('/conversations/conv-1/stream', { content: 'List my resumes' }, expect.any(Function), expect.any(Function), expect.any(AbortSignal));
    expect(await screen.findByText('There are no resumes in your Resume Vault yet.')).toBeTruthy();
    expect(screen.getByText('You')).toBeTruthy();
    expect(screen.getAllByText('ApplyPilot').length).toBeGreaterThan(0);
  });

  it('searches public jobs directly from a chat request',async()=>{
    post.mockImplementation(async path=>({data:path==='/conversations'?{id:'thread'}:searchResponse({search:{source:'Public feed',sourceUrl:'https://example.test',retrievedAt:'2026-12-03T00:00:00Z',jobs:[]},matches:{}})}) as any);
    const user=userEvent.setup();render(<ChatWorkspace/>);
    await ask(user,'Find Java jobs in Bangalore');
    expect(post).toHaveBeenCalledWith('/conversations/thread/search',{filters:{role:'java',location:'bangalore',internshipsOnly:false},message:'Find Java jobs in Bangalore'});
    expect(await screen.findByText(/No listings matched/)).toBeTruthy();
    expect(stream).not.toHaveBeenCalled();
  });

  it('searches attributed public listings without putting search terms into chat or asking AI', async () => {
    post.mockImplementation(async (path: string) => path === '/jobs/discover'
      ? { data: { source: 'Arbeitnow', sourceUrl: 'https://www.arbeitnow.com/remote-jobs', retrievedAt: '2026-12-03T00:00:00Z', stale: false, jobs: [{ title: 'Synthetic Java Engineer', company: 'Example Lab', location: 'Remote', description: 'Build Java services', applicationUrl: 'https://www.arbeitnow.com/jobs/example' }] } } as any
      : path === '/jobs/analyze' ? { data: { eligibilityStatus: 'UNKNOWN', matchingRequirements: ['Java'], missingRequirements: ['Kubernetes'] } } as any
      : { data: {} } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    await ask(user,'Find jobs');
    expect((screen.getByLabelText('Job search keywords') as HTMLInputElement).value).toBe('');
    await user.clear(screen.getByLabelText('Job search keywords'));
    await user.type(await screen.findByLabelText('Job search keywords'), 'Java engineer');
    await user.click(screen.getByRole('button', { name: 'Search jobs' }));
    expect(await screen.findByText('Synthetic Java Engineer')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'View source' }).getAttribute('href')).toBe('https://www.arbeitnow.com/jobs/example');
    expect(post).toHaveBeenCalledWith('/jobs/discover', { query: 'Java engineer' });
    await user.click(screen.getByRole('button', { name: 'Match & eligibility' }));
    expect(await screen.findByText('Eligibility: UNKNOWN')).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/jobs/analyze', { title: 'Synthetic Java Engineer', location: 'Remote', description: 'Build Java services' });
    await user.click(screen.getByText('Eligibility details'));
    await user.click(screen.getByRole('button', { name: 'Review import' }));
    expect(await screen.findByRole('region', { name: 'Confirm requested action' })).toBeTruthy();
    expect(post.mock.calls.some(([path]) => String(path).endsWith('/actions'))).toBe(false);
    expect(stream).not.toHaveBeenCalled();
  });

  it('searches public internship boards from chat and displays actual eligibility', async () => {
    const url='https://boards.greenhouse.io/example/jobs/123';
    post.mockImplementation(async path=>({ data:path==='/conversations'?{id:'thread'}:searchResponse({
      search: { source: 'Curated public boards', sourceUrl: '', retrievedAt: '2026-12-03T00:00:00Z',
        jobs: [{ title: 'Java Intern', company: 'Example', location: 'Bangalore', applicationUrl: url }] },
      matches: { [url]: { eligibilityStatus: 'UNKNOWN', matchingRequirements: ['Java'], missingRequirements: [] } }
    }) } as any));
    const user=userEvent.setup(); render(<ChatWorkspace/>);
    await user.type(await screen.findByPlaceholderText(/Ask ApplyPilot anything/), 'Find Java internships in Bangalore');
    await user.click(screen.getByRole('button',{name:'Send message'}));
    expect(post).toHaveBeenCalledWith('/conversations/thread/search',expect.objectContaining({filters:expect.objectContaining({role:'java',location:'bangalore',internshipsOnly:true})}));
    expect(await screen.findByText('Eligibility: UNKNOWN')).toBeTruthy();
    expect(screen.getByText('Java Intern')).toBeTruthy();
    expect(stream).not.toHaveBeenCalled();
  });

  it('prepares separate PDFs only after reviewing confirmed matches and an exact source version', async () => {
    const url='https://boards.greenhouse.io/example/jobs/123';
    const job={title:'Java Intern',company:'Example',location:'India',description:'Java services',applicationUrl:url};
    get.mockImplementation(async path=>({data:path==='/resumes'?[{id:'resume-1',filename:'source.pdf'}]:
      path==='/resumes/resume-1/versions'?[{version:2}]:[]}) as any);
    post.mockImplementation(async path=>({data:path==='/conversations'?{id:'thread'}:
      path.endsWith('/search')?searchResponse({search:{source:'Public',jobs:[job]},matches:{[url]:{eligibilityStatus:'ELIGIBLE'}}}):
      path==='/jobs/analyze'?{eligibilityStatus:'ELIGIBLE'}:path==='/jobs'?{id:'job-1'}:
      path.endsWith('/actions')?{result:{resumeId:'resume-1',resumeVersionNumber:3}}:{version:4}}) as any);
    const user=userEvent.setup();render(<ChatWorkspace/>);
    await ask(user,'Find Java internships in India');
    await screen.findByText('Java Intern');
    await ask(user,'Prepare resumes for suitable companies');
    await user.selectOptions(await screen.findByLabelText('Source resume'),'resume-1');
    await screen.findByRole('option',{name:'Version 2'});
    expect(post.mock.calls.some(([path])=>String(path).endsWith('/actions'))).toBe(false);
    await user.click(screen.getByRole('button',{name:'Confirm and generate PDFs'}));
    expect(await screen.findByRole('button',{name:/Download PDF · v4/})).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/conversations/thread/actions',expect.objectContaining({
      type:'TAILOR_RESUME',jobId:'job-1',resumeId:'resume-1',resumeVersionNumber:2}));
    expect(post).toHaveBeenCalledWith('/resumes/resume-1/versions/3/export?format=pdf');
  });

  it('answers identity and explains when comparison has no search context', async () => {
    post.mockImplementation(async path=>({data:path==='/conversations'?{id:'identity-thread'}:{
      userMessage:{id:'u',role:'USER',content:'Who are you?'},
      assistantMessage:{id:'a',role:'ASSISTANT',content:"I'm ApplyPilot, your job application assistant."}
    }}) as any);
    const user=userEvent.setup();render(<ChatWorkspace/>);
    await ask(user,'Who are you?');
    expect(await screen.findByText(/I.m ApplyPilot, your job application assistant/)).toBeTruthy();
    await ask(user,'Which company is best for me?');
    expect(await screen.findByText(/no current search results to compare/)).toBeTruthy();
    expect(stream).not.toHaveBeenCalled();
  });

  it('searches a candidate-selected Greenhouse or Lever company board through its official feed', async () => {
    post.mockResolvedValue({ data: { source: 'Greenhouse public board', sourceUrl: 'https://boards.greenhouse.io/acme', retrievedAt: '2026-12-09T00:00:00Z', stale: false, jobs: [] } } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    await ask(user,'Find jobs');
    await user.type(await screen.findByLabelText('Job search keywords'), 'Java internship');
    await user.type(screen.getByLabelText('Company careers board URL'), 'https://boards.greenhouse.io/acme');
    await user.click(screen.getByRole('button', { name: 'Search jobs' }));
    expect(post).toHaveBeenCalledWith('/jobs/discover', { query: 'Java internship', boardUrl: 'https://boards.greenhouse.io/acme' });
    expect(await screen.findByText(/Greenhouse public board/)).toBeTruthy();
    expect(stream).not.toHaveBeenCalled();
  });

  it('prefills a private profile update requested in chat',async()=>{
    get.mockImplementation(async path=>({data:path==='/profile'?{fullName:'Example',phone:'123',preferredRoles:[],preferredLocations:[]}:[]}) as any);
    const user=userEvent.setup();render(<ChatWorkspace/>);
    await ask(user,'Update my phone to 456');
    expect((await screen.findByLabelText('Phone') as HTMLInputElement).value).toBe('456');
    expect(put).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button',{name:'Save profile details'}));
    expect(put).toHaveBeenCalledWith('/profile',expect.objectContaining({phone:'456',fullName:'Example'}));
  });

  it('collects onboarding details in a private form and saves only after candidate action', async () => {
    get.mockImplementation(async (path: string) => path === '/profile'
      ? { data: { fullName: '', location: '', preferredRoles: [], preferredLocations: [] } } as any
      : { data: [] } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    await ask(user,'Edit my profile');
    await user.type(await screen.findByLabelText('Name'), 'Synthetic Candidate');
    await user.type(screen.getByLabelText('Location'), 'Remote');
    expect(put).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save profile details' }));
    expect(put).toHaveBeenCalledWith('/profile', expect.objectContaining({ fullName: 'Synthetic Candidate', location: 'Remote', preferredRoles: [], preferredLocations: [] }));
    expect(stream).not.toHaveBeenCalled();
  });

  it('shows a recoverable message when chat history cannot load', async () => {
    get.mockRejectedValueOnce(new Error('offline'));
    render(<ChatWorkspace/>);
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('uploads a resume into the private vault without sending file contents to Gemini', async () => {
    post.mockResolvedValue({ data: { id: 'resume-1' } } as any);
    get.mockImplementation(async (path: string) => path === '/resumes/resume-1/versions'
      ? { data: [{ version: 1, extractedText: 'Synthetic selectable resume text', structuredData: {}, evidence: [] }] } as any
      : { data: [] } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    const pdf = new File(['%PDF-1.4 synthetic'], 'synthetic-resume.pdf', { type: 'application/pdf' });
    await ask(user,'Upload resume');
    await user.upload(screen.getByLabelText('Upload resume PDF or DOCX'), pdf);
    expect((await screen.findByRole('status')).textContent).toContain('Resume uploaded');
    expect(post).toHaveBeenCalledWith('/resumes', expect.any(FormData), expect.objectContaining({ onUploadProgress: expect.any(Function) }));
    expect(stream).not.toHaveBeenCalled();
  });

  it('shows parsed resume evidence for candidate correction and saves a separate reviewed version', async () => {
    post.mockImplementation(async (path: string) => path === '/resumes' ? { data: { id: 'resume-review' } } as any : { data: { version: 2 } } as any);
    get.mockImplementation(async (path: string) => path === '/resumes/resume-review/versions' ? { data: [{ version: 1, extractedText: 'Synthetic candidate built a sample Java service.', structuredData: { skills: ['Java'] }, evidence: [{ field: 'skill', value: 'Java', excerpt: 'built a sample Java service' }] }] } as any : { data: [] } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    const pdf = new File(['%PDF-1.4 synthetic'], 'synthetic-resume.pdf', { type: 'application/pdf' });
    await ask(user,'Upload resume');
    await user.upload(screen.getByLabelText('Upload resume PDF or DOCX'), pdf);
    const extracted = await screen.findByLabelText('Correct extracted resume text');
    expect((extracted as HTMLTextAreaElement).value).toContain('sample Java service');
    expect(screen.getByText(/Candidate profile facts are not automatically inferred/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirm skill: Java' })).toBeTruthy();
    expect(post).not.toHaveBeenCalledWith('/profile/records/skills', expect.anything());
    await user.click(screen.getByRole('button', { name: 'Confirm skill: Java' }));
    expect(post).toHaveBeenCalledWith('/profile/records/skills', { name: 'Java', verified: true, evidence: 'Candidate-confirmed resume resume-review v1 — built a sample Java service' });
    await user.clear(extracted);
    await user.type(extracted, 'Synthetic candidate built and tested a Java service.');
    await user.click(screen.getByRole('button', { name: 'Save reviewed version' }));
    expect(post).toHaveBeenCalledWith('/resumes/resume-review/versions/1/review', { extractedText: 'Synthetic candidate built and tested a Java service.', structuredData: { skills: ['Java'] }, evidence: [{ field: 'skill', value: 'Java', excerpt: 'built a sample Java service' }] });
    expect(await screen.findByText(/saved as a separate version 2/)).toBeTruthy();
  });

  it('clearly explains that scanned PDFs have no local OCR instead of implying the parser is pending', async () => {
    post.mockResolvedValue({ data: { id: 'scan-resume' } } as any);
    get.mockImplementation(async (path: string) => path === '/resumes/scan-resume/versions'
      ? { data: [{ version: 1, extractedText: '', structuredData: {}, evidence: [] }] } as any
      : { data: [] } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    await ask(user,'Upload resume');
    await user.upload(screen.getByLabelText('Upload resume PDF or DOCX'), new File(['%PDF-1.4 synthetic image-only fixture'], 'scanned-fixture.pdf', { type: 'application/pdf' }));
    expect(await screen.findByText(/No selectable text was extracted.*local OCR is not enabled/)).toBeTruthy();
    expect(screen.getByLabelText('Correct extracted resume text')).toBeTruthy();
    expect(stream).not.toHaveBeenCalled();
  });

  it('requires the candidate to enter certification metadata and uploads through the private vault endpoint', async () => {
    post.mockResolvedValue({ data: { id: 'cert-1' } } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    await ask(user,'Add certificate');
    await user.type(screen.getByLabelText('Certification name'), 'Synthetic Cloud Fundamentals');
    await user.type(screen.getByLabelText('Issuing organization'), 'Example Learning Lab');
    await user.upload(screen.getByLabelText('Upload certificate PDF'), new File(['%PDF-1.4 synthetic'], 'certificate.pdf', { type: 'application/pdf' }));
    expect((await screen.findByRole('status')).textContent).toContain('Certification and PDF saved');
    expect(post).toHaveBeenNthCalledWith(1, '/certifications', expect.objectContaining({ name: 'Synthetic Cloud Fundamentals', issuer: 'Example Learning Lab', candidateVerified: false }));
    expect(post).toHaveBeenNthCalledWith(2, '/certifications/cert-1/file', expect.any(FormData));
    expect(stream).not.toHaveBeenCalled();
  });

  it('retries a failed certificate PDF upload without creating duplicate metadata', async () => {
    post.mockImplementation(async (path: string) => {
      if (path === '/certifications') return { data: { id: 'cert-retry' } } as any;
      if (path === '/certifications/cert-retry/file' && post.mock.calls.filter(([calledPath]) => calledPath === path).length === 1) throw new Error('temporary upload failure');
      return { data: {} } as any;
    });
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    await ask(user,'Add certificate');
    await user.type(screen.getByLabelText('Certification name'), 'Synthetic Data Basics');
    await user.type(screen.getByLabelText('Issuing organization'), 'Example Academy');
    const picker = screen.getByLabelText('Upload certificate PDF');
    await user.upload(picker, new File(['%PDF-1.4 synthetic'], 'certificate.pdf', { type: 'application/pdf' }));
    expect((await screen.findByRole('alert')).textContent).toContain('metadata is saved');
    expect(screen.getByText('Certification record is saved. Choose its PDF again to retry attachment.')).toBeTruthy();
    await user.upload(picker, new File(['%PDF-1.4 synthetic'], 'certificate.pdf', { type: 'application/pdf' }));
    expect((await screen.findByRole('status')).textContent).toContain('Certification and PDF saved');
    expect(post.mock.calls.filter(([path]) => path === '/certifications')).toHaveLength(1);
    expect(post.mock.calls.filter(([path]) => path === '/certifications/cert-retry/file')).toHaveLength(2);
    expect(stream).not.toHaveBeenCalled();
  });

  it('requires explicit confirmation before fetching and saving a public job URL', async () => {
    post.mockImplementation(async (path: string) => path === '/conversations' ? { data: { id: 'conv-import' } } as any
      : { data: { actionKey: 'action-1', type: 'IMPORT_JOB_URL', status: 'COMPLETED', replayed: false, result: { status: 'SUCCESS', importedCount: 1, skippedCount: 0, importedJobs: [] } } } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    const composer = screen.getByLabelText('Message ApplyPilot');
    await user.type(composer, 'Import job URL: https://jobs.example.test/posting/1');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByRole('region', { name: 'Confirm requested action' })).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/conversations/conv-import/actions', expect.objectContaining({ type: 'IMPORT_JOB_URL', url: 'https://jobs.example.test/posting/1', actionKey: expect.any(String) }));
    expect(stream).not.toHaveBeenCalled();
  });

  it('routes a provided Greenhouse board URL through the public ATS importer after confirmation', async () => {
    post.mockImplementation(async (path: string) => path === '/conversations' ? { data: { id: 'conv-greenhouse' } } as any
      : { data: { result: { status: 'SUCCESS', importedCount: 3, skippedCount: 1, message: 'Imported 3 jobs.', importedJobs: [] } } } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    await user.type(screen.getByLabelText('Message ApplyPilot'), 'Find jobs from this Greenhouse board https://boards.greenhouse.io/example');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByText(/public GREENHOUSE source/)).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await screen.findByRole('status');
    expect(post).toHaveBeenCalledWith('/conversations/conv-greenhouse/actions', expect.objectContaining({ type: 'IMPORT_GREENHOUSE', url: 'https://boards.greenhouse.io/example' }));
  });

  it('retries a confirmed chat action with the same idempotency key', async () => {
    let attempts = 0;
    get.mockImplementation(async (path: string) => path === '/conversations' ? { data: [] } as any
      : path === '/conversations/ai-status' ? { data: { geminiAvailable: false } } as any
      : { data: { messages: [], toolExecutions: [], confirmedActions: [] } } as any);
    post.mockImplementation(async (path: string) => {
      if (path === '/conversations') return { data: { id: 'conv-retry-action' } } as any;
      attempts++;
      if (attempts === 1) throw { response: { data: { message: 'Temporary timeout.' } } };
      return { data: { result: { status: 'SUCCESS', importedCount: 1, skippedCount: 0, importedJobs: [] } } } as any;
    });
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    await user.type(screen.getByLabelText('Message ApplyPilot'), 'Import job URL: https://jobs.example.test/retry');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    await user.click(await screen.findByRole('button', { name: 'Confirm' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    const actionCalls = post.mock.calls.filter(([path]) => path === '/conversations/conv-retry-action/actions');
    expect(actionCalls).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Retry action' }));
    expect(await screen.findByText(/Imported 1 job/)).toBeTruthy();
    const retriedCalls = post.mock.calls.filter(([path]) => path === '/conversations/conv-retry-action/actions');
    expect(retriedCalls).toHaveLength(2);
    expect(retriedCalls[1][1]).toEqual(retriedCalls[0][1]);
  });

  it('saves a profile edit only after an explicit chat confirmation', async () => {
    post.mockImplementation(async (path: string) => path === '/conversations' ? { data: { id: 'conv-profile' } } as any
      : { data: { result: { updated: true, field: 'location' } } } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    await user.type(screen.getByLabelText('Message ApplyPilot'), 'Update my location to Bengaluru');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect((await screen.findByRole('region', { name: 'Confirm requested action' })).textContent).toContain('Update your profile field location to Bengaluru');
    expect(post).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('Your location profile field was updated after confirmation.')).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/conversations/conv-profile/actions', expect.objectContaining({ type: 'UPDATE_PROFILE', profileField: 'location', profileValue: 'Bengaluru' }));
    expect(stream).not.toHaveBeenCalled();
  });

  it('tailors an exact resume version for a saved job and exports a separate PDF only after confirmation', async () => {
    get.mockImplementation(async (path: string) => path === '/conversations' ? { data: [] } as any
      : path === '/conversations/ai-status' ? { data: { geminiAvailable: false } } as any
      : path.startsWith('/conversations/') ? { data: { messages: [], toolExecutions: [], confirmedActions: [] } } as any
      : path === '/jobs' ? { data: [{ id: 'job-tailor', title: 'Synthetic Backend Engineer', company: 'Example Lab' }] } as any
      : path === '/resumes' ? { data: [{ id: 'resume-tailor', filename: 'synthetic.pdf' }] } as any
      : path.endsWith('/versions') ? { data: [{ version: 2, createdAt: '2026-12-01T00:00:00Z' }] } as any
      : { data: new Blob(['%PDF-1.4 synthetic']) } as any);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    post.mockImplementation(async (path: string) => path === '/conversations' ? { data: { id: 'conv-tailor' } } as any
      : path === '/conversations/conv-tailor/actions' ? { data: { result: { resumeId: 'resume-tailor', resumeVersionNumber: 3, jobTitle: 'Synthetic Backend Engineer', sha256: 'synthetic' } } } as any
      : { data: { version: 4 } } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    await ask(user,'Tailor my resume');
    await user.selectOptions(await screen.findByLabelText('Saved job'), 'job-tailor');
    await user.selectOptions(screen.getByLabelText('Resume'), 'resume-tailor');
    await user.selectOptions(await screen.findByLabelText('Exact source version'), '2');
    await user.click(screen.getByRole('button', { name: 'Review tailoring' }));
    expect(screen.getByRole('region', { name: 'Confirm requested action' })).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText(/Created tailored resume version 3/)).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/conversations/conv-tailor/actions', expect.objectContaining({ type: 'TAILOR_RESUME', jobId: 'job-tailor', resumeId: 'resume-tailor', resumeVersionNumber: 2 }));
    await user.click(screen.getByRole('button', { name: 'Export reviewed version as PDF' }));
    await user.click(await screen.findByRole('button', { name: 'Download tailored PDF' }));
    expect(post).toHaveBeenCalledWith('/resumes/resume-tailor/versions/3/export?format=pdf');
    expect(get).toHaveBeenCalledWith('/resumes/resume-tailor/versions/4/download', { responseType: 'blob' });
  });

  it('tracks a ready bundle and preserves candidate-controlled application submission', async () => {
    get.mockImplementation(async (path: string) => path === '/conversations' ? { data: [] } as any
      : path === '/conversations/ai-status' ? { data: { geminiAvailable: false } } as any
      : path === '/bundles' ? { data: [{ id: 'bundle-ready', jobId: 'job-ready', jobTitle: 'Synthetic QA Engineer', resumeVersionNumber: 5, status: 'READY' }] } as any
      : path === '/conversations/conv-track' ? { data: { messages: [{ id: 'assistant-history', role: 'ASSISTANT', content: 'Here are your applications.' }], toolExecutions: [{ id: 'tool-history', messageId: 'assistant-history', toolName: 'list_applications', status: 'SUCCEEDED', result: [{ id: 'app-ready', job_title: 'Synthetic QA Engineer', company: 'Example Lab', status: 'PREPARING', resume_id: 'resume-ready', resume_version_number: 5, answer_snapshot: [], certifications_snapshot: [] }] }] } } as any
      : path.startsWith('/conversations/') ? { data: { messages: [], toolExecutions: [], confirmedActions: [] } } as any
      : { data: [] } as any);
    post.mockImplementation(async (path: string) => path === '/conversations' ? { data: { id: 'conv-track' } } as any
      : path.endsWith('/actions') ? { data: { actionKey: 'action-track', type: 'CREATE_APPLICATION', status: 'COMPLETED', result: { job_title: 'Synthetic QA Engineer', resume_id: 'resume-ready', resume_version_number: 5, answer_snapshot: [] } } } as any
      : { data: {} } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    await ask(user,'Track prepared application');
    await user.selectOptions(await screen.findByLabelText('Prepared application'), 'bundle-ready');
    await user.click(screen.getByRole('button', { name: 'Review tracking record' }));
    expect(screen.getByRole('region', { name: 'Confirm requested action' }).textContent).toContain('Synthetic QA Engineer');
    expect(post).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText(/Application tracking started/)).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/conversations/conv-track/actions', expect.objectContaining({ type: 'CREATE_APPLICATION', jobId: 'job-ready', bundleId: 'bundle-ready' }));
    expect(screen.getByText(/exact resume and answer snapshots were recorded/)).toBeTruthy();
  });

  it('requires an explicit second confirmation before recording APPLIED', async () => {
    const conversation = { id: 'conv-applied', title: 'History', createdAt: '2026-12-03T00:00:00Z', updatedAt: '2026-12-03T00:00:00Z' };
    get.mockImplementation(async (path: string) => path === '/conversations' ? { data: [conversation] } as any
      : path === '/conversations/ai-status' ? { data: { geminiAvailable: false } } as any
      : { data: { conversation, messages: [{ id: 'm-applied', role: 'ASSISTANT', content: 'Here are your applications.' }], toolExecutions: [{ id: 't-applied', messageId: 'm-applied', toolName: 'list_applications', status: 'SUCCEEDED', result: [{ id: 'app-pending', job_title: 'Synthetic Role', company: 'Example Co', status: 'PREPARING', resume_id: 'resume-1', resume_version_number: 2, answer_snapshot: [], certifications_snapshot: [] }] }], confirmedActions: [] } } as any);
    post.mockResolvedValue({ data: { actionKey: 'applied-key', type: 'UPDATE_APPLICATION_STATUS', status: 'COMPLETED', result: { status: 'APPLIED' } } } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    await user.click(await screen.findByRole('button', { name: 'I already submitted this application' }));
    expect(screen.getByRole('region', { name: 'Confirm requested action' }).textContent).toContain('Only if you already submitted');
    expect(post).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText(/candidate-confirmed submission is recorded as APPLIED/)).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/conversations/conv-applied/actions', expect.objectContaining({ type: 'UPDATE_APPLICATION_STATUS', applicationId: 'app-pending', status: 'APPLIED', candidateConfirmedApplied: true }));
  });

  it('compares an exact historical resume locally and reuses that version for a new draft', async () => {
    const conversation = { id: 'conv-compare', title: 'History', createdAt: '2026-12-03T00:00:00Z', updatedAt: '2026-12-03T00:00:00Z' };
    const savedVersions = [{ version: 3, createdAt: '2026-12-03T00:00:00Z', extractedText: 'Shared experience\nLatest project' }, { version: 2, createdAt: '2026-12-02T00:00:00Z', extractedText: 'Shared experience\nHistorical project' }];
    get.mockImplementation(async (path: string) => path === '/conversations' ? { data: [conversation] } as any
      : path === '/conversations/ai-status' ? { data: { geminiAvailable: false } } as any
      : path === '/resumes/resume-history/versions' ? { data: savedVersions } as any
      : path === '/jobs' ? { data: [{ id: 'job-new', title: 'New role', company: 'New Co' }] } as any
      : path === '/resumes' ? { data: [{ id: 'resume-history', filename: 'historical.pdf' }] } as any
      : { data: { conversation, messages: [{ id: 'm-history', role: 'ASSISTANT', content: 'Here is the history.' }], toolExecutions: [{ id: 't-history', messageId: 'm-history', toolName: 'list_applications', status: 'SUCCEEDED', result: [{ id: 'app-history', job_title: 'Old role', company: 'Old Co', status: 'APPLIED', resume_id: 'resume-history', resume_version_number: 2, answer_snapshot: [], certifications_snapshot: [] }] }], confirmedActions: [] } } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    await user.click(await screen.findByRole('button', { name: 'Compare with latest' }));
    expect(await screen.findByText('Latest project')).toBeTruthy();
    expect(screen.getByText('Historical project')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Reuse exact version in a new draft' }));
    expect(await screen.findByLabelText('Saved job')).toBeTruthy();
    expect((screen.getByLabelText('Resume') as HTMLSelectElement).value).toBe('resume-history');
    expect((screen.getByLabelText('Exact version') as HTMLSelectElement).value).toBe('2');
    expect(get).toHaveBeenCalledWith('/resumes/resume-history/versions');
  });

  it('schedules a follow-up from an application history card', async () => {
    const conversation = { id: 'conv-followup', title: 'History', createdAt: '2026-12-03T00:00:00Z', updatedAt: '2026-12-03T00:00:00Z' };
    get.mockImplementation(async (path: string) => path === '/conversations' ? { data: [conversation] } as any
      : path === '/conversations/ai-status' ? { data: { geminiAvailable: false } } as any
      : { data: { conversation, messages: [{ id: 'm-followup', role: 'ASSISTANT', content: 'Your application history.' }], toolExecutions: [{ id: 't-followup', messageId: 'm-followup', toolName: 'list_applications', status: 'SUCCEEDED', result: [{ id: 'app-followup', job_title: 'Synthetic Engineer', company: 'Example Co', status: 'PREPARING', answer_snapshot: [], certifications_snapshot: [] }] }], confirmedActions: [] } } as any);
    post.mockResolvedValue({ data: { id: 'followup-1' } } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    await user.click(await screen.findByRole('button', { name: 'Schedule follow-up' }));
    await user.type(screen.getByLabelText('Follow-up date and time'), '2026-12-10T10:00');
    await user.type(screen.getByPlaceholderText('Optional note'), 'Check application status');
    await user.click(screen.getByRole('button', { name: 'Save follow-up' }));
    expect(await screen.findByText('Follow-up saved to this application.')).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/applications/app-followup/followups', expect.objectContaining({ dueAt: new Date('2026-12-10T10:00').toISOString(), reminderEnabled: true, note: 'Check application status' }));
  });

  it('requires review before changing application status and never treats it as employer submission', async () => {
    const conversation = { id: 'conv-status', title: 'History', createdAt: '2026-12-03T00:00:00Z', updatedAt: '2026-12-03T00:00:00Z' };
    get.mockImplementation(async (path: string) => path === '/conversations' ? { data: [conversation] } as any
      : path === '/conversations/ai-status' ? { data: { geminiAvailable: false } } as any
      : { data: { conversation, messages: [{ id: 'm-status', role: 'ASSISTANT', content: 'Your application history.' }], toolExecutions: [{ id: 't-status', messageId: 'm-status', toolName: 'list_applications', status: 'SUCCEEDED', result: [{ id: 'app-status', job_title: 'Synthetic Engineer', company: 'Example Co', status: 'PREPARING', answer_snapshot: [], certifications_snapshot: [] }] }], confirmedActions: [] } } as any);
    post.mockResolvedValue({ data: { actionKey: 'status-key', type: 'UPDATE_APPLICATION_STATUS', status: 'COMPLETED', result: { status: 'SHORTLISTED' } } } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    await user.selectOptions(await screen.findByLabelText('Status for Synthetic Engineer'), 'SHORTLISTED');
    await user.click(screen.getByRole('button', { name: 'Review status update' }));
    expect(screen.getByRole('region', { name: 'Confirm requested action' }).textContent).toContain('tracking update only');
    expect(post).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('Application status updated to SHORTLISTED.')).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/conversations/conv-status/actions', expect.objectContaining({ type: 'UPDATE_APPLICATION_STATUS', applicationId: 'app-status', status: 'SHORTLISTED', candidateConfirmedApplied: false }));
  });

  it('completes a follow-up and marks a notification read using their owner-scoped APIs', async () => {
    const conversation = { id: 'conv-reminders', title: 'Reminders', createdAt: '2026-12-03T00:00:00Z', updatedAt: '2026-12-03T00:00:00Z' };
    get.mockImplementation(async (path: string) => path === '/conversations' ? { data: [conversation] } as any
      : path === '/conversations/ai-status' ? { data: { geminiAvailable: false } } as any
      : { data: { conversation, messages: [{ id: 'm-reminders', role: 'ASSISTANT', content: 'Here are your reminders.' }], toolExecutions: [
        { id: 't-followups', messageId: 'm-reminders', toolName: 'list_followups', status: 'SUCCEEDED', result: [{ id: 'followup-1', note: 'Check application status', due_at: '2026-12-10T10:00:00Z', reminder_enabled: true, completed_at: null }] },
        { id: 't-notifications', messageId: 'm-reminders', toolName: 'list_notifications', status: 'SUCCEEDED', result: [{ id: 'notification-1', title: 'Upcoming follow-up', body: 'Check application status' }] },
      ], confirmedActions: [] } } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    await user.click(await screen.findByRole('button', { name: 'Mark complete' }));
    expect(await screen.findByText('Completed')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Mark read' }));
    expect(await screen.findByText('Upcoming follow-up')).toBeTruthy();
    expect(api.patch).toHaveBeenNthCalledWith(1, '/followups/followup-1', { completed: true });
    expect(api.patch).toHaveBeenNthCalledWith(2, '/notifications/notification-1/read', {});
  });

  it('creates an exact-version DRAFT bundle only after the candidate reviews and confirms it', async () => {
    get.mockImplementation(async (path: string) => {
      if (path === '/jobs') return { data: [{ id: '00000000-0000-4000-8000-000000000001', title: 'Engineer', company: 'Example Co' }] } as any;
      if (path === '/resumes') return { data: [{ id: '00000000-0000-4000-8000-000000000002', filename: 'synthetic.pdf' }] } as any;
      if (path.endsWith('/versions')) return { data: [{ version: 1, createdAt: '2026-01-01T00:00:00Z' }, { version: 2, createdAt: '2026-02-01T00:00:00Z' }] } as any;
      return { data: [] } as any;
    });
    post.mockImplementation(async (path: string) => path === '/conversations' ? { data: { id: 'conv-bundle' } } as any
      : { data: { result: { jobTitle: 'Engineer', resumeVersionNumber: 2 } } } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    await ask(user,'Prepare application draft');
    await user.selectOptions(await screen.findByLabelText('Saved job'), '00000000-0000-4000-8000-000000000001');
    await user.selectOptions(screen.getByLabelText('Resume'), '00000000-0000-4000-8000-000000000002');
    await screen.findByRole('option', { name: /Version 2/ });
    await user.selectOptions(screen.getByLabelText('Exact version'), '2');
    await user.click(screen.getByRole('button', { name: 'Review draft details' }));
    expect(screen.getByRole('region', { name: 'Confirm requested action' })).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/conversations/conv-bundle/actions', expect.objectContaining({ type: 'CREATE_BUNDLE', jobId: '00000000-0000-4000-8000-000000000001', resumeId: '00000000-0000-4000-8000-000000000002', resumeVersionNumber: 2, actionKey: expect.any(String) }));
    expect(stream).not.toHaveBeenCalled();
  });

  it('shows immutable application snapshots and downloads the exact recorded resume version', async () => {
    const conversation = { id: 'conv-history', title: 'Applications', createdAt: '2026-12-03T00:00:00Z', updatedAt: '2026-12-03T00:00:00Z' };
    const applicationRows = [{ id: 'app-1', job_title: 'Synthetic Role', company: 'Example Co', status: 'APPLIED', resume_id: 'resume-exact', resume_version_number: 4, applied_at: '2026-12-01T00:00:00Z', answer_snapshot: '[{"question":"Why?","answer":"Synthetic answer"}]', certifications_snapshot: '[]' }];
    get.mockImplementation(async (path: string) => path === '/conversations' ? { data: [conversation] } as any : path === '/conversations/conv-history'
      ? { data: { conversation, messages: [{ id: 'm1', role: 'ASSISTANT', content: 'Here is your application history.', createdAt: '2026-12-03T00:00:00Z' }], toolExecutions: [{ id: 't1', messageId: 'm1', toolName: 'list_applications', status: 'SUCCEEDED', result: applicationRows, createdAt: '2026-12-03T00:00:00Z' }] } } as any
      : { data: new Blob(['%PDF-1.4 synthetic']) } as any);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    expect(await screen.findByText('Synthetic Role · Example Co')).toBeTruthy();
    expect(screen.getByText('Recorded resume · version 4')).toBeTruthy();
    await user.click(screen.getByText('Confirmed application details'));
    expect(screen.getByText('Synthetic answer')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Download recorded resume' }));
    expect(get).toHaveBeenCalledWith('/resumes/resume-exact/versions/4/download', { responseType: 'blob' });
  });

  it('filters application history by company or role and by status', async () => {
    const conversation = { id: 'conv-history-filter', title: 'Applications', createdAt: '2026-12-03T00:00:00Z', updatedAt: '2026-12-03T00:00:00Z' };
    const applicationRows = [
      { id: 'app-a', job_title: 'Backend Developer', company: 'Example Systems', status: 'APPLIED', answer_snapshot: [], certifications_snapshot: [] },
      { id: 'app-b', job_title: 'QA Engineer', company: 'Sample Works', status: 'PREPARING', answer_snapshot: [], certifications_snapshot: [] },
    ];
    get.mockImplementation(async (path: string) => path === '/conversations' ? { data: [conversation] } as any : path === '/conversations/conv-history-filter'
      ? { data: { conversation, messages: [{ id: 'm-filter', role: 'ASSISTANT', content: 'Here is your history.' }], toolExecutions: [{ id: 't-filter', messageId: 'm-filter', toolName: 'list_applications', status: 'SUCCEEDED', result: applicationRows }] } } as any : { data: [] } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    expect(await screen.findByText('Backend Developer · Example Systems')).toBeTruthy();
    expect(screen.getByText('QA Engineer · Sample Works')).toBeTruthy();
    await user.type(screen.getByLabelText('Search applications by company or role'), 'sample');
    expect(screen.queryByText('Backend Developer · Example Systems')).toBeNull();
    expect(screen.getByText('QA Engineer · Sample Works')).toBeTruthy();
    await user.clear(screen.getByLabelText('Search applications by company or role'));
    await user.selectOptions(screen.getByLabelText('Filter applications by status'), 'APPLIED');
    expect(screen.getByText('Backend Developer · Example Systems')).toBeTruthy();
    expect(screen.queryByText('QA Engineer · Sample Works')).toBeNull();
  });

  it('keeps evidence-based answer drafting editable when local Ollama is unavailable', async () => {
    get.mockImplementation(async (path: string) => path === '/jobs' ? { data: [{ id: 'job-1', title: 'Synthetic Analyst', company: 'Example Lab' }] } as any
      : path === '/resumes' ? { data: [{ id: 'resume-1', filename: 'synthetic.pdf' }] } as any
      : path.endsWith('/versions') ? { data: [{ version: 3, createdAt: '2026-12-01T00:00:00Z', extractedText: 'Synthetic candidate used Java to build a sample service. The local exercise included writing SQL queries.' }] } as any : { data: [] } as any);
    post.mockImplementation(async (path: string) => { if (path === '/answer-library/draft') throw { response: { data: { message: 'Local Ollama is unavailable.' } } }; return { data: {} } as any; });
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    await ask(user,'Draft answer with evidence');
    await user.selectOptions(await screen.findByLabelText('Saved job'), 'job-1');
    await user.selectOptions(screen.getByLabelText('Resume'), 'resume-1');
    await user.selectOptions(await screen.findByLabelText('Exact resume version'), '3');
    const evidence = await screen.findByLabelText(/Synthetic candidate used Java/);
    await user.click(evidence);
    await user.type(screen.getByLabelText('Application question'), 'Describe a relevant skill');
    await user.click(screen.getByRole('button', { name: 'Draft with local Ollama' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Local Ollama is unavailable');
    await user.click(screen.getByRole('button', { name: 'Write answer yourself' }));
    await user.type(screen.getByLabelText('Edit answer draft'), 'I used Java to build a sample service.');
    await user.click(screen.getByRole('button', { name: 'Save answer and evidence' }));
    expect(post).toHaveBeenCalledWith('/answer-library', expect.objectContaining({ answer: 'I used Java to build a sample service.', evidence: [{ sourceType: 'resume', sourceId: 'resume-1', version: 3, excerpt: 'Synthetic candidate used Java to build a sample service.' }] }));
  });

  it('runs explainable match and eligibility on an owned saved job from its chat card', async () => {
    const conversation = { id: 'conv-jobs', title: 'Saved jobs', createdAt: '2026-12-03T00:00:00Z', updatedAt: '2026-12-03T00:00:00Z' };
    const jobs = [{ id: 'job-owned', title: 'Synthetic Engineer', company: 'Example Lab', location: 'Remote' }];
    get.mockImplementation(async (path: string) => path === '/conversations' ? { data: [conversation] } as any
      : path === '/conversations/conv-jobs' ? { data: { conversation, messages: [{ id: 'm1', role: 'ASSISTANT', content: 'Here are your saved opportunities.', createdAt: '2026-12-03T00:00:00Z' }], toolExecutions: [{ id: 't1', messageId: 'm1', toolName: 'list_saved_jobs', status: 'SUCCEEDED', result: jobs, createdAt: '2026-12-03T00:00:00Z' }] } } as any
      : { data: { score: 62, matchingRequirements: ['Java'], missingRequirements: ['SQL'], eligibilityStatus: 'UNKNOWN', eligibilityReasons: ['Work authorization is not stated in verified profile evidence.'] } } as any);
    const user = userEvent.setup(); render(<ChatWorkspace/>);
    await user.click(await screen.findByRole('button', { name: 'Match & eligibility' }));
    expect(await screen.findByText('Eligibility: UNKNOWN')).toBeTruthy();
    expect(screen.getByText('Matched: Java')).toBeTruthy();
    expect(screen.getByText('Missing: SQL')).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/jobs/job-owned/match');
  });
});

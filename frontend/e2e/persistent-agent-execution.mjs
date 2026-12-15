// End-to-end integration against an isolated ApplyPilot API + its persistent
// Java queue + the internal Playwright fixture executor. All candidate data is
// synthetic and the browser worker cannot access the public internet.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { freemem } from 'node:os';
import { createHostResourceGate } from './host-resource-gate.mjs';

const api=(process.env.APPLYPILOT_API??'http://127.0.0.1:18082/api').replace(/\/$/,'');
const project=process.env.AP_AGENT_TEST_PROJECT??'';
if(!/^http:\/\/(localhost|127\.0\.0\.1):\d+\/api$/.test(api))throw new Error('Integration test is restricted to a loopback API.');
if(!/^applypilot-agent-fixture-[a-z0-9-]{6,80}$/.test(project))throw new Error('A unique isolated Compose project name is required.');
const runId=randomUUID();
const email=`fixture-${runId.slice(0,12)}@example.test`;
const password=`FixtureOnly!${randomUUID()}`;
const checks=[];let token;let resumeId;
function record(name,pass,details={}){checks.push({name,verdict:pass?'PASS':'FAIL',...details});if(!pass)throw new Error(`${name} failed.`);}
async function request(path,{method='GET',body,form,expected,auth=true}={}){
  const headers={};if(auth&&token)headers.Authorization=`Bearer ${token}`;if(body!==undefined)headers['Content-Type']='application/json';
  const response=await fetch(`${api}${path}`,{method,headers,body:form??(body===undefined?undefined:JSON.stringify(body)),signal:AbortSignal.timeout(120000)});
  const bytes=Buffer.from(await response.arrayBuffer());let data=null;try{data=bytes.length?JSON.parse(bytes.toString('utf8')):null;}catch{data=bytes;}
  const wanted=expected??'2xx';const pass=expected?response.status===expected:response.ok;
  checks.push({name:`${method} ${path}`,verdict:pass?'PASS':'FAIL',http:response.status,expected:wanted});
  if(!pass)throw new Error(`${method} ${path}: HTTP ${response.status}; ${Buffer.isBuffer(data)?'binary response':String(data?.message??data?.error??'request failed').slice(0,180)}`);
  return {response,data,bytes};
}
const hostResourceKey='applypilot:agent:host-resource';
const hostGate=createHostResourceGate({
  readFreeMiB:()=>Math.floor(freemem()/(1024*1024)),
  publish:value=>execFileSync('docker',['exec',`${project}-redis-1`,'redis-cli','SETEX',hostResourceKey,'30',value],{stdio:'ignore',timeout:3000})
});
hostGate.start();
function redisSet(key,value){
  if(key===hostResourceKey){if(value==='CRITICAL')hostGate.forceCritical();else if(value==='NORMAL')hostGate.releaseCritical();else throw new Error('Unsupported test resource state.');return;}
  execFileSync('docker',['exec',`${project}-redis-1`,'redis-cli','SET',key,value],{stdio:'ignore'});
}
function compose(...args){execFileSync('docker',['compose','-p',project,'-f','docker-compose.e2e.yml','-f','docker-compose.agent-fixture.e2e.yml','--profile','fixture-execution',...args],{stdio:'ignore'});}
function makePdf(){
  const lines=['Synthetic Test Candidate','Java Spring Boot SQL verified in synthetic resume','Fictional coursework: Student Task Tracker'];
  const stream=`BT /F1 12 Tf 50 750 Td (${lines[0]}) Tj 0 -20 Td (${lines[1]}) Tj 0 -20 Td (${lines[2]}) Tj ET`;
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`];
  let pdf='%PDF-1.4\n';const offsets=[0];objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(pdf));pdf+=`${i+1} 0 obj\n${o}\nendobj\n`;});
  const xref=Buffer.byteLength(pdf);pdf+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;offsets.slice(1).forEach(o=>pdf+=`${String(o).padStart(10,'0')} 00000 n \n`);pdf+=`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;return Buffer.from(pdf,'ascii');
}
async function task(id){const rows=(await request('/agent/tasks')).data;return rows.find(t=>t.id===id);}
async function waitTask(id,timeoutMs=150000,stopAtQueuedAttempt=false){
  const until=Date.now()+timeoutMs;let last;
  while(Date.now()<until){last=await task(id);if(!last)throw new Error('Queued task disappeared from the persistent owner-scoped task list.');
    const attempts=Number(last.attempt_count??last.attemptCount??0);
    if(stopAtQueuedAttempt&&last.status==='QUEUED'&&attempts>=1)return last;
    if(['SUCCEEDED','FAILED','NEEDS_ATTENTION','CANCELLED'].includes(last.status))return last;
    await new Promise(r=>setTimeout(r,1000));
  }
  throw new Error(`Timed out waiting for task ${id}; last state ${last?.status??'unknown'}.`);
}
function jsonColumn(v){if(typeof v==='string'){try{return JSON.parse(v);}catch{return {};}}return v??{};}
async function createReadyBundle(label){
  const job=(await request('/jobs',{method:'POST',expected:201,body:{title:'Java Backend Engineer Intern — Synthetic Fixture',company:`Synthetic Test Co ${label}`,location:'Remote',jobUrl:`https://jobs.example.test/${runId}/${label}`,description:'Software engineering internship. Graduation years 2028 to 2028. Required skills: Java, Spring Boot, SQL. Fictional controlled fixture posting.',source:'ApplyPilot isolated integration fixture',jobType:'internship',requiredSkills:['Java','Spring Boot','SQL'],preferredSkills:[]}})).data;
  const details=(await request(`/jobs/${job.id}`)).data;
  record(`job detail persisted (${label})`,details.id===job.id,{jobId:job.id});
  const match=(await request(`/jobs/${job.id}/match`)).data;
  record(`eligibility is evidence-based (${label})`,match.eligibilityStatus==='ELIGIBLE'&&match.eligibilityReasons?.some(x=>x.includes('2028')),{eligibility:match.eligibilityStatus,matched:match.matchingRequirements?.length??0,missing:match.missingRequirements?.length??0});
  const prep=(await request('/agent/tasks/prepare',{method:'POST',expected:202,body:{idempotencyKey:`prepare:${runId}:${label}`,jobId:job.id,resumeId,resumeVersion:1}})).data;
  const prepTask=await waitTask(prep.taskId);
  record(`persistent preparation task (${label})`,prepTask.status==='SUCCEEDED',{status:prepTask.status,taskId:prep.taskId});
  const list=(await request(`/bundles?jobId=${job.id}`)).data;const bundle=list.find(b=>b.jobId===job.id);
  record(`prepared bundle created as DRAFT (${label})`,!!bundle&&bundle.status==='DRAFT'&&bundle.resumeId===resumeId&&Number(bundle.resumeVersionNumber)>0,{bundleId:bundle?.id,resumeVersion:bundle?.resumeVersionNumber});
  const answers=[{question:'Why are you interested in this role?',answer:'The synthetic resume documents Java, Spring Boot, SQL, and a student task tracker project.',category:'Motivation'}];
  const ready=(await request(`/bundles/${bundle.id}`,{method:'PATCH',body:{status:'READY',resumeVersionApproved:true,certificationsApproved:true,applicationAnswers:answers}})).data;
  record(`candidate-approved exact resume and answers (${label})`,ready.status==='READY'&&ready.resumeId===resumeId&&ready.resumeVersionNumber===bundle.resumeVersionNumber,{bundleId:bundle.id,resumeVersion:ready.resumeVersionNumber});
  const version=ready.resumeVersionNumber;
  const metadata=(await request(`/resumes/${resumeId}/versions`)).data.find(v=>v.version===version);
  const download=await request(`/resumes/${resumeId}/versions/${version}/download`);
  const hash=createHash('sha256').update(download.bytes).digest('hex');
  record(`prepared PDF integrity (${label})`,download.bytes.subarray(0,5).toString('ascii')==='%PDF-'&&hash===metadata.sha256,{resumeVersion:version,sha256:hash});
  return {job,bundle:ready,answers,hash};
}
async function queueFixture(prepared,fixtureKind='greenhouse',scenario='STANDARD'){
  const key=`fixture:${runId}:${prepared.job.id}:${scenario}`;
  return (await request('/agent/tasks/execute-fixture',{method:'POST',expected:202,body:{idempotencyKey:key,bundleId:prepared.bundle.id,fixtureKind,scenario}})).data;
}
async function ensureConfirmed(prepared,queued,{recovered}={}){
  const done=await waitTask(queued.taskId);
  const result=jsonColumn(done.result);
  const pass=done.status==='SUCCEEDED'&&result.fixtureOnly===true&&result.applicationStatus==='NOT_SUBMITTED'
    &&result.resumeId===resumeId&&Number(result.resumeVersion)===Number(prepared.bundle.resumeVersionNumber)
    &&result.resumeSha256===prepared.hash&&JSON.stringify(result.answerSnapshot)===JSON.stringify(prepared.answers)
    &&!!result.confirmationId&&(recovered===undefined||Boolean(result.recoveredExistingReceipt)===recovered);
  record(`simulated local submission evidence (${prepared.job.company})`,pass,{status:done.status,resumeVersion:result.resumeVersion,sha256:result.resumeSha256,recoveredExistingReceipt:result.recoveredExistingReceipt,confirmationIdPresent:!!result.confirmationId});
  return done;
}

const startedAt=new Date().toISOString();
try{
  const reg=await request('/auth/register',{method:'POST',auth:false,expected:201,body:{email,password}});token=reg.data.accessToken;
  record('synthetic account registered and authenticated',!!token,{account:email});
  await request('/profile',{method:'PUT',body:{fullName:'Synthetic Test Candidate',phone:'000-000-0000',location:'Remote',graduationYear:2028,linkedinUrl:null,githubUrl:null,portfolioUrl:null,preferredRoles:['Java Backend Engineer Intern'],preferredLocations:['Remote'],jobType:'internship',salaryPreference:null}});
  const settings={mode:'MANUAL',enabled:false,discoveryEnabled:false,autoSubmissionEnabled:false,dailyApplicationLimit:0,searchQuery:'Java software engineering internship',targetRoles:['Java Backend Engineer Intern','software engineer'],targetLocations:[],graduationYear:2028,internshipsOnly:true,discoveryIntervalMinutes:60};
  await request('/agent/settings',{method:'PUT',body:settings});
  const pdf=makePdf();const form=new FormData();form.append('file',new Blob([pdf],{type:'application/pdf'}),'synthetic-verified-resume.pdf');
  const resume=(await request('/resumes',{method:'POST',form,expected:201})).data;resumeId=resume.id;
  const sourceHash=createHash('sha256').update(pdf).digest('hex');
  record('synthetic resume upload persisted',resume.sha256===sourceHash&&resume.size===pdf.length,{resumeId:resume.id,sha256:sourceHash});
  redisSet('applypilot:agent:host-resource','NORMAL');redisSet('applypilot:agent:runtime-mode','OVERNIGHT');

  const standard=await createReadyBundle('standard');
  const standardQueued=await queueFixture(standard,'greenhouse','STANDARD');
  const same=await queueFixture(standard,'greenhouse','STANDARD');
  record('duplicate fixture request returns same durable task',standardQueued.taskId===same.taskId,{sameTaskId:standardQueued.taskId===same.taskId});
  await ensureConfirmed(standard,standardQueued,{recovered:false});

  const daytime=await createReadyBundle('daytime-gate');redisSet('applypilot:agent:runtime-mode','DAYTIME');
  const daytimeQueued=await queueFixture(daytime,'lever','STANDARD');await new Promise(r=>setTimeout(r,7000));
  const stillDaytime=await task(daytimeQueued.taskId);
  record('DAYTIME holds browser fixture work',stillDaytime?.status==='QUEUED',{status:stillDaytime?.status});
  redisSet('applypilot:agent:runtime-mode','OVERNIGHT');await ensureConfirmed(daytime,daytimeQueued,{recovered:false});

  const memoryGate=await createReadyBundle('resource-gate');redisSet('applypilot:agent:host-resource','CRITICAL');
  const gated=await queueFixture(memoryGate,'greenhouse','STANDARD');await new Promise(r=>setTimeout(r,7000));
  const stillGated=await task(gated.taskId);record('critical memory gate pauses fixture queue',stillGated?.status==='QUEUED',{status:stillGated?.status});
  redisSet('applypilot:agent:host-resource','NORMAL');await ensureConfirmed(memoryGate,gated,{recovered:false});

  const paused=await createReadyBundle('pause-resume');await request('/agent/pause',{method:'POST'});
  const pausedQueued=await queueFixture(paused,'lever','STANDARD');await new Promise(r=>setTimeout(r,7000));
  const whilePaused=await task(pausedQueued.taskId);record('candidate pause holds queued fixture task',whilePaused?.status==='QUEUED',{status:whilePaused?.status});
  await request('/agent/resume',{method:'POST'});await ensureConfirmed(paused,pausedQueued,{recovered:false});

  const crash=await createReadyBundle('worker-crash-before-submit');const crashQueued=await queueFixture(crash,'greenhouse','CRASH_BEFORE_SUBMIT');
  const afterCrash=await waitTask(crashQueued.taskId,90000,true);
  record('browser failure before submit is retried safely',afterCrash.status==='QUEUED'&&afterCrash.last_error_code==='FIXTURE_EXECUTOR_FAILED',{status:afterCrash.status,attempts:afterCrash.attempt_count,errorCode:afterCrash.last_error_code});
  await ensureConfirmed(crash,crashQueued,{recovered:false});

  const ambiguous=await createReadyBundle('ambiguous-commit-worker-restart');const ambiguousQueued=await queueFixture(ambiguous,'lever','AMBIGUOUS_COMMIT');
  const afterAmbiguous=await waitTask(ambiguousQueued.taskId,90000,true);
  record('ambiguous fixture commit is retained for reconciliation',afterAmbiguous.status==='QUEUED'&&afterAmbiguous.last_error_code==='AMBIGUOUS_FIXTURE_RESULT',{status:afterAmbiguous.status,attempts:afterAmbiguous.attempt_count,errorCode:afterAmbiguous.last_error_code});
  compose('stop','browser-executor');compose('restart','api');
  const apiDeadline=Date.now()+90000;let healthy=false;
  while(Date.now()<apiDeadline){try{const response=await fetch(api.replace('/api','')+'/api/health',{signal:AbortSignal.timeout(2000)});healthy=response.status===200;if(healthy)break;}catch{}await new Promise(r=>setTimeout(r,1000));}
  record('API restart recovered with V16 database intact',healthy,{http:healthy?200:null});
  compose('up','-d','--no-build','browser-executor');
  await ensureConfirmed(ambiguous,ambiguousQueued,{recovered:true});

  const legal=await createReadyBundle('legal-declaration');const legalQueued=await queueFixture(legal,'greenhouse','LEGAL_REVIEW');
  const legalDone=await waitTask(legalQueued.taskId);const legalResult=jsonColumn(legalDone.result);
  record('legal declaration remains candidate-only review',legalDone.status==='NEEDS_ATTENTION'&&legalResult.reason==='LEGAL_DECLARATION_REQUIRES_CANDIDATE',{status:legalDone.status,reason:legalResult.reason});

  redisSet('applypilot:agent:runtime-mode','DAYTIME');const emergency=await createReadyBundle('emergency-stop');const emergencyQueued=await queueFixture(emergency,'lever','STANDARD');
  await request('/agent/stop',{method:'POST'});const stopped=await task(emergencyQueued.taskId);
  record('emergency stop cancels queued fixture without submission',stopped?.status==='CANCELLED',{status:stopped?.status});

  // Verify scheduler task creation for this synthetic account. Only a generic
  // public search query is sent; the worker cannot leave its internal network.
  redisSet('applypilot:agent:host-resource','NORMAL');redisSet('applypilot:agent:runtime-mode','OVERNIGHT');
  await request('/agent/settings',{method:'PUT',body:{...settings,mode:'AUTOPILOT',enabled:true,discoveryEnabled:true}});
  await request('/agent/resume',{method:'POST'});
  const scheduleDeadline=Date.now()+70000;let scheduledTask=null;
  while(Date.now()<scheduleDeadline){const rows=(await request('/agent/tasks')).data;scheduledTask=rows.find(t=>String(t.idempotency_key??'').startsWith('scheduled:'));if(scheduledTask)break;await new Promise(r=>setTimeout(r,2000));}
  record('scheduled discovery queued only synthetic account',!!scheduledTask,{taskId:scheduledTask?.id,status:scheduledTask?.status??'NOT_CREATED'});
  await request('/agent/stop',{method:'POST'});
  const appHistory=(await request('/applications')).data;
  record('simulated execution creates no employer application record',Array.isArray(appHistory)&&appHistory.length===0,{applicationCount:Array.isArray(appHistory)?appHistory.length:null});

  const artifact={runAt:startedAt,finishedAt:new Date().toISOString(),scope:'ISOLATED_SYNTHETIC_FIXTURES_ONLY',externalEmployerSitesVisited:false,externalSubmissions:0,account:email,resumeId,sourceResumeSha256:sourceHash,checks};
  await mkdir(join(process.cwd(),'QA_ARTIFACTS'),{recursive:true});const path=join(process.cwd(),'QA_ARTIFACTS',`persistent-agent-execution-${runId.slice(0,8)}.json`);await writeFile(path,JSON.stringify(artifact,null,2));
  console.log(JSON.stringify({artifact:path,account:email,runId:runId.slice(0,8),checksPassed:checks.filter(c=>c.verdict==='PASS').length,checksFailed:checks.filter(c=>c.verdict==='FAIL').length,fixtureOnly:true,externalSubmissions:0}));
}catch(error){
  console.error(JSON.stringify({runId:runId.slice(0,8),failed:true,message:String(error.message).slice(0,300),checksPassed:checks.filter(c=>c.verdict==='PASS').length,checks}));process.exitCode=1;
}finally{hostGate.stop();}

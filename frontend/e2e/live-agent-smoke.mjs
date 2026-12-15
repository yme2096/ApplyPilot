// Live local API smoke test. Creates retained synthetic records only; never submits externally.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const api=(process.env.APPLYPILOT_API??'http://localhost:8081/api').replace(/\/$/,'');
if(!api.startsWith('http://localhost:')&&!api.startsWith('http://127.0.0.1:'))throw new Error('This smoke test is restricted to a localhost ApplyPilot API.');
const runId=randomUUID();
const email=`agent-smoke-${runId.slice(0,12)}@example.test`;
const password=`SyntheticOnly!${randomUUID()}`;
const checks=[];
let token;

async function request(path,{method='GET',body,form,expected,auth=true}={}){
  const headers={};if(auth&&token)headers.Authorization=`Bearer ${token}`;if(body!==undefined)headers['Content-Type']='application/json';
  const response=await fetch(`${api}${path}`,{method,headers,body:form??(body===undefined?undefined:JSON.stringify(body)),signal:AbortSignal.timeout(120_000)});
  const bytes=Buffer.from(await response.arrayBuffer());let data=null;try{data=bytes.length?JSON.parse(bytes.toString('utf8')):null;}catch{data=bytes;}
  checks.push({method,path,status:response.status,expected:expected??'2xx',pass:expected?response.status===expected:response.ok});
  if(expected?response.status!==expected:!response.ok)throw new Error(`${method} ${path} returned HTTP ${response.status}: ${Buffer.isBuffer(data)?data.toString('utf8').slice(0,250):JSON.stringify(data).slice(0,250)}`);
  return {response,data,bytes};
}
function makePdf(){
  const lines=['Synthetic Test Candidate','Verified skills: Java, Spring Boot, SQL','Fictional coursework project: student task tracker'];
  const stream=`BT /F1 12 Tf 50 750 Td (${lines[0]}) Tj 0 -20 Td (${lines[1]}) Tj 0 -20 Td (${lines[2]}) Tj ET`;
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`];
  let pdf='%PDF-1.4\n';const offsets=[0];objects.forEach((object,index)=>{offsets.push(Buffer.byteLength(pdf));pdf+=`${index+1} 0 obj\n${object}\nendobj\n`;});
  const xref=Buffer.byteLength(pdf);pdf+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;offsets.slice(1).forEach(offset=>pdf+=`${String(offset).padStart(10,'0')} 00000 n \n`);pdf+=`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;return Buffer.from(pdf,'ascii');
}

const registered=await request('/auth/register',{method:'POST',auth:false,expected:201,body:{email,password}});token=registered.data.accessToken;
const setting=await request('/agent/settings');
if(setting.data.mode!=='MANUAL'||setting.data.enabled!==false)throw new Error('Agent did not default to disabled MANUAL mode.');
const preferences={mode:'MANUAL',enabled:false,discoveryEnabled:false,autoSubmissionEnabled:false,dailyApplicationLimit:0,searchQuery:'java internship',targetRoles:['java developer intern','backend engineer'],targetLocations:[],graduationYear:2028,internshipsOnly:true,discoveryIntervalMinutes:720};
await request('/agent/settings',{method:'PUT',body:preferences});
await request('/profile',{method:'PUT',body:{fullName:'Synthetic Test Candidate',phone:null,location:'Remote',graduationYear:2028,linkedinUrl:null,githubUrl:null,portfolioUrl:null,preferredRoles:['Java Developer Intern'],preferredLocations:['Remote'],jobType:'internship',salaryPreference:null}});

let denied=await request('/agent/settings',{method:'PUT',expected:409,body:{...preferences,mode:'AUTOPILOT',enabled:true,discoveryEnabled:true}});
denied=await request('/agent/settings',{method:'PUT',expected:409,body:{...preferences,mode:'AUTOPILOT',enabled:false,discoveryEnabled:false,autoSubmissionEnabled:true}});

const key=`agent-smoke:${runId}`;
const discovery=await request('/agent/tasks/discover',{method:'POST',expected:202,body:{idempotencyKey:key}});
const duplicate=await request('/agent/tasks/discover',{method:'POST',expected:202,body:{idempotencyKey:key}});
if(discovery.data.taskId!==duplicate.data.taskId)throw new Error('Idempotent retry returned a different task ID.');

await request('/agent/pause',{method:'POST'});await request('/agent/resume',{method:'POST'});await request('/agent/stop',{method:'POST'});await request('/agent/resume',{method:'POST'});

const pdf=makePdf();const form=new FormData();form.append('file',new Blob([pdf],{type:'application/pdf'}),'synthetic-agent-resume.pdf');
const resume=(await request('/resumes',{method:'POST',form,expected:201})).data;
const job=(await request('/jobs',{method:'POST',body:{title:'Java Developer Intern — Synthetic Fixture',company:'Synthetic Example Co',location:'Remote',jobUrl:`https://jobs.example.test/${runId}`,description:'Remote software engineering internship. Graduation year must be between 2028 and 2028. Required skills: Java, Spring Boot, SQL. This fictional controlled listing is only for local ApplyPilot testing.',source:'ApplyPilot local synthetic fixture',jobType:'internship',requiredSkills:['Java','Spring Boot','SQL'],preferredSkills:[]},expected:201})).data;
const task=await request('/agent/tasks/prepare',{method:'POST',expected:202,body:{idempotencyKey:`prepare:${job.id}:${resume.id}:1`,jobId:job.id,resumeId:resume.id,resumeVersion:1}});
let taskRows=[];let taskState;
for(let attempt=0;attempt<40;attempt++){
  taskRows=(await request('/agent/tasks')).data;taskState=taskRows.find(row=>row.id===task.data.taskId);
  if(taskState&&['SUCCEEDED','FAILED','NEEDS_ATTENTION','CANCELLED'].includes(taskState.status))break;
  await new Promise(resolve=>setTimeout(resolve,1500));
}
if(taskState?.status!=='SUCCEEDED')throw new Error(`Preparation task ended in ${taskState?.status??'unknown'} state.`);
const bundles=(await request('/bundles')).data;
const bundle=bundles.find(row=>row.jobId===job.id);
if(!bundle||bundle.status!=='DRAFT'||bundle.resumeId!==resume.id||!bundle.resumeVersionNumber)throw new Error('Prepared bundle did not preserve the expected owned resume version as DRAFT.');
const versions=(await request(`/resumes/${resume.id}/versions`)).data;
const version=versions.find(row=>row.version===bundle.resumeVersionNumber);
const download=await request(`/resumes/${resume.id}/versions/${bundle.resumeVersionNumber}/download`);
const downloadedHash=createHash('sha256').update(download.bytes).digest('hex');
if(!download.bytes.subarray(0,5).equals(Buffer.from('%PDF-'))||downloadedHash!==version.sha256)throw new Error('Prepared resume PDF signature or hash did not match version metadata.');
const applications=(await request('/applications')).data;
if(applications.length!==0)throw new Error('Preparation unexpectedly created application tracking or submission records.');
const web=await fetch('http://localhost:5174/',{signal:AbortSignal.timeout(10000)});checks.push({method:'GET',path:'http://localhost:5174/',status:web.status,expected:200,pass:web.status===200});
const artifact={runAt:new Date().toISOString(),syntheticOnly:true,externalSubmission:false,account:email,jobId:job.id,resumeId:resume.id,sourceResumeVersion:1,preparedResumeVersion:bundle.resumeVersionNumber,bundleId:bundle.id,bundleStatus:bundle.status,preparedPdfSha256:downloadedHash,discoveryTaskId:discovery.data.taskId,discoveryRetrySameId:discovery.data.taskId===duplicate.data.taskId,discoveryTaskStatus:taskRows.find(row=>row.id===discovery.data.taskId)?.status??'may still be running',preparationTaskId:task.data.taskId,preparationTaskStatus:taskState.status,checks};
await mkdir(join(process.cwd(),'QA_ARTIFACTS'),{recursive:true});
const output=join(process.cwd(),'QA_ARTIFACTS',`live-agent-smoke-${runId.slice(0,8)}.json`);await writeFile(output,JSON.stringify(artifact,null,2));
console.log(JSON.stringify({artifact:output,syntheticOnly:true,externalSubmission:false,account:email,jobId:job.id,resumeId:resume.id,preparedResumeVersion:bundle.resumeVersionNumber,bundleId:bundle.id,bundleStatus:bundle.status,preparedPdfSha256:downloadedHash,discoveryTaskStatus:artifact.discoveryTaskStatus,preparationTaskStatus:taskState.status,checksPassed:checks.filter(c=>c.pass).length,checksTotal:checks.length}));

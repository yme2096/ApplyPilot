// Local isolated synthetic database only. The API must expose the cardless marker.
import { randomUUID, createHash } from 'node:crypto';
import { makePdf } from '../../frontend/e2e/synthetic-resume-pdf.mjs';
const base = process.env.RENDER_ORIGIN ?? 'http://127.0.0.1:18184';
if (!['http://127.0.0.1:18184','https://applypilot-cardless-pilot.onrender.com'].includes(base))
  throw Error('Unexpected test origin.');
const invite = process.env.CARDLESS_INVITE;
const tickSecret = process.env.CARDLESS_TICK_SECRET;
if (!invite || !tickSecret || process.env.APPLYPILOT_ISOLATED_BATCH_TEST !== 'yes')
  throw Error('Use the isolated batch test configuration.');
let token;
async function call(path, method='GET', body, extra={}) {
  const headers = { ...extra, ...(token ? {Authorization:'Bearer '+token} : {}) };
  if (body !== undefined && !(body instanceof FormData)) { headers['Content-Type']='application/json'; body=JSON.stringify(body); }
  const r=await fetch(base+path,{method,headers,body,signal:AbortSignal.timeout(120000)});
  if (!r.ok) throw Error(method+' '+path+' HTTP '+r.status);
  return r;
}
const json=async (...args)=>(await call(...args)).json();
const check=(condition,label)=>{if(!condition)throw Error(label);console.log('PASS',label);};
const live=await call('/api/live');
check(live.headers.get('X-ApplyPilot-Environment')==='cardless-synthetic','isolated pilot marker');
const id=randomUUID();
const session=await json('/api/auth/register','POST',{email:'batch-'+id+'@example.test',password:'Synthetic!'+randomUUID()},{'X-ApplyPilot-Invite':invite});
token=session.accessToken;
await json('/api/profile','PUT',{fullName:'Synthetic Test Candidate',graduationYear:2028,location:'Remote',preferredRoles:['Backend Intern'],preferredLocations:['Remote'],jobType:'Internship'});
const form=new FormData();
form.append('file',new Blob([makePdf()],{type:'application/pdf'}),'synthetic.pdf');
const resume=await json('/api/resumes','POST',form);
await call('/api/agent/master-resume','PUT',{resumeId:resume.id,version:1});
for (const company of ['Alpha','Beta']) {
  await json('/api/jobs','POST',{title:'Backend Intern',company:'Fictional '+company,location:'Remote',
    jobUrl:'https://example.test/'+id+'/'+company,source:'Synthetic fixture',
    description:'Fictional listing. Graduation between 2027 and 2029. Required: '+(company==='Alpha'?'Java, Spring Boot':'Java, SQL')+'.',jobType:'Internship'});
}
await json('/api/agent/settings','PUT',{mode:'AUTOPILOT',enabled:true,discoveryEnabled:true,
  dailyApplicationLimit:2,searchQuery:'java internship',targetRoles:['Backend Intern'],targetLocations:[],
  graduationYear:2028,internshipsOnly:true,discoveryIntervalMinutes:720});
await json('/api/agent/tasks/discover','POST',{idempotencyKey:'batch-test:'+id});
for(let i=0;i<5;i++){
  await new Promise(r=>setTimeout(r,5500));
  await json('/api/agent/internal/cardless/tick','POST',{},{
    'X-ApplyPilot-Tick':tickSecret,'X-ApplyPilot-Invocation':createHash('sha256').update(id+':'+i).digest('hex')
  });
}
const bundles=await json('/api/bundles');
check(bundles.length===2,'two eligible drafts within daily limit');
const hashes=new Set();
const versions=await json('/api/resumes/'+resume.id+'/versions');
for(const bundle of bundles){
  const r=await call('/api/resumes/'+resume.id+'/versions/'+bundle.resumeVersionNumber+'/download');
  const bytes=Buffer.from(await r.arrayBuffer());
  check(bytes.subarray(0,5).toString()==='%PDF-','generated PDF signature');
  const digest=createHash('sha256').update(bytes).digest('hex');
  check(versions.find(v=>v.version===bundle.resumeVersionNumber)?.sha256===digest,'exact PDF checksum');
  hashes.add(bundle.resumeVersionNumber);
}
check(hashes.size===2,'separate immutable versions per job');
check(bundles.every(b=>b.status==='DRAFT'&&b.resumeId===resume.id),'drafts preserve selected master identity');
await call('/api/agent/stop','POST',{});
console.log('PASS synthetic batch preparation; no external submission');

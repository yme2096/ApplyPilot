// Run only against a newly created, loopback-only scratch PostgreSQL cluster.
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve, dirname, basename} from 'node:path';
import {createServer} from 'node:net';

const bin=process.env.PG_BIN || join(process.env.ProgramFiles || '', 'PostgreSQL','19','bin');
const root=mkdtempSync(join(tmpdir(),'applypilot-qa-migrations-'));
const data=join(root,'data');
function run(tool,args,quiet=false) {
  const result=spawnSync(join(bin,tool+(process.platform==='win32'?'.exe':'')),args,{
    windowsHide:true,timeout:120000,encoding:'utf8',stdio:quiet?'ignore':'pipe'});
  if(result.status!==0) throw new Error(`${tool} failed: ${result.error?.code || (result.stderr||'').slice(-1000) || result.status}`);
  return result.stdout || '';
}
const server=createServer();
await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
const port=String(server.address().port);
await new Promise(ok=>server.close(ok));
let started=false,completed=false;
try {
  run('initdb',['-D',data,'-U','qa','-A','trust','-E','UTF8','--no-locale'],true);
  run('pg_ctl',['start','-w','-D',data,'-l',join(root,'server.log'),'-o',`-h 127.0.0.1 -p ${port}`],true);
  started=true;
  const args=['-h','127.0.0.1','-p',port,'-U','qa','-d','postgres','-v','ON_ERROR_STOP=1'];
  const folders=['migration','realcloud'].map(x=>resolve('backend/src/main/resources/db',x));
  const files=folders.flatMap(folder=>readdirSync(folder).filter(x=>/^V\d+__.*\.sql$/.test(x))
    .map(name=>({name,path:join(folder,name)}))).sort((a,b)=>Number(a.name.match(/^V(\d+)/)[1])-Number(b.name.match(/^V(\d+)/)[1]));
  for(const file of files) run('psql',[...args,'-f',file.path]);
  const column=run('psql',[...args,'-At','-c',"SELECT data_type FROM information_schema.columns WHERE table_name='personal_job_recommendations' AND column_name='source_diagnostics'"]).trim();
  if(column!=='jsonb') throw new Error('Missing source diagnostics column');
  console.log(`PASS: ${files.length} migrations; source_diagnostics=${column}`);
  completed=true;
} finally {
  if(started) run('pg_ctl',['stop','-w','-D',data,'-m','fast'],true);
  // Only remove the scratch directory created above after a successful stop.
  if(completed && dirname(resolve(root))===resolve(tmpdir()) && basename(root).startsWith('applypilot-qa-migrations-'))
    rmSync(root,{recursive:true,force:true});
  else console.error('Scratch directory retained:',root);
}

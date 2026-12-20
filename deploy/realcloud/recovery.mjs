// Encrypted cloud snapshot. Verification can only create an isolated loopback cluster.
import {spawnSync} from 'node:child_process'
import {randomBytes,createHash,hkdfSync,createCipheriv,createDecipheriv} from 'node:crypto'
import {readFile,writeFile,mkdir,mkdtemp,rm,unlink} from 'node:fs/promises'
import {join,resolve,dirname} from 'node:path'
import {createServer} from 'node:net'
import {rootCertificates} from 'node:tls'

const home=join(process.env.LOCALAPPDATA,'ApplyPilot','realcloud-shy-cake-17042783')
const folder=join(home,'backups')
const bin=join(process.env.ProgramFiles,'PostgreSQL','19','bin')
const options=process.argv.slice(2)
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^PG/i.test(key)))
let step='locate private configuration'
function run(tool,args,extra={},input) {
  step=tool
  console.log('Running', tool, tool==='pg_ctl'?args[0]:'')
  const r=spawnSync(join(bin,tool+'.exe'),args,{input,windowsHide:true,timeout:180000,
    stdio:tool==='pg_ctl'?['ignore','ignore','ignore']:'pipe',
    maxBuffer:650*1024*1024,env:{...env,...extra}})
  if (r.status!==0) {
    const message=r.stderr?.toString()??''
    const reason=r.error?.code??(/certificate/i.test(message)?'certificate check failed':
      /permission denied/i.test(message)?'permission denied':/password authentication/i.test(message)?'authentication failed':'check PostgreSQL 19 and local permissions')
    throw new Error(tool+' failed ('+reason+')')
  }
  return r.stdout??Buffer.alloc(0)
}
const digest=x=>createHash('sha256').update(x).digest('hex')
function listing(data) {
  const list=run('pg_restore',['--list'],{},data).toString()
  for (const table of ['users','resume_versions','private_documents','application_tracking','flyway_schema_history','registration_invites']) {
    if(!list.includes('TABLE DATA public '+table+' ')) throw new Error('Missing table data')
  }
  return list
}
async function restore(bytes) {
  const list=listing(bytes)
  const root=await mkdtemp(join(folder,'verify-'))
  const data=join(root,'pgdata'),passfile=join(root,'password')
  const password=randomBytes(36).toString('base64url')
  await writeFile(passfile,password+'\n',{flag:'wx',mode:0o600})
  const server=createServer()
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok))
  const port=String(server.address().port)
  await new Promise(ok=>server.close(ok))
  const auth={PGHOST:'127.0.0.1',PGPORT:port,PGUSER:'ap_restore',PGPASSWORD:password,PGDATABASE:'postgres',PGSSLMODE:'disable'}
  let started=false,finished=false
  try {
    run('initdb',['-D',data,'-U','ap_restore','--pwfile='+passfile,'-A','scram-sha-256','--encoding=UTF8','--locale=C'])
    await unlink(passfile)
    run('pg_ctl',['start','-w','-D',data,'-l',join(root,'server.log'),'-o','-h 127.0.0.1 -p '+port])
    started=true
    // The new local cluster already has a public schema. Keep all table, index and data entries.
    const toc=join(root,'contents.list')
    await writeFile(toc,list.split(/\r?\n/).filter(s=>!/^\d+; \d+ \d+ SCHEMA - public /.test(s)).join('\n'),{flag:'wx'})
    run('pg_restore',['--exit-on-error','--no-owner','--no-privileges','-L',toc,'-d','postgres'],auth,bytes)
    const result=run('psql',['-XAt','-v','ON_ERROR_STOP=1','-c',
      "SELECT (select version from flyway_schema_history where success order by installed_rank desc limit 1), (select count(*) from users), (select count(*) from saved_jobs), (select count(*) from resume_versions), (select count(*) from private_documents), (select count(*) from application_tracking)"],auth).toString().trim()
    if(!/^\d+(\|\d+){5}$/.test(result)) throw new Error('Invalid restored data')
    console.log('Restored version|users|jobs|versions|documents|applications:',result)
    finished=true
  } finally {
    const lastStep=step
    if(started) run('pg_ctl',['stop','-w','-D',data,'-m','fast'])
    step=lastStep
    // Only the new scratch cluster, never a supplied database or backup path.
    if(finished && dirname(root)===folder) await rm(root,{recursive:true,maxRetries:3})
    else console.log('Retained incomplete private verification folder:',root)
  }
}
try {
  const cfg=JSON.parse((await readFile(join(home,'runtime.json'),'utf8')).replace(/^\uFEFF/,''))
  const secret=Buffer.from(cfg.CARDLESS_DOCUMENT_KEY,'base64')
  if(secret.length!==32) throw Error('Invalid key')
  const key=hkdfSync('sha256',secret,Buffer.from('applypilot-real'),'database-backup-v1',32)
  await mkdir(folder,{recursive:true})
  let file
  if(options[0]==='backup') {
    const url=new URL((await readFile(join(home,'db.txt'),'utf8')).trim())
    if(!['postgresql:','postgres:'].includes(url.protocol)||!url.hostname.endsWith('.neon.tech')||
       url.pathname!=='/applypilot_real'||decodeURIComponent(url.username)!=='pilot_real'||
       url.hostname!==cfg.CARDLESS_DB_HOST) throw Error('Wrong database')
    const roots=join(folder,'roots-'+randomBytes(8).toString('hex')+'.pem')
    await writeFile(roots,rootCertificates.join('\n'),{flag:'wx'})
    let dump
    try { dump=run('pg_dump',['-w','-Fc','--no-owner','--no-privileges','--schema=public','--lock-wait-timeout=10s','applypilot_real'],
      {PGHOST:url.hostname,PGPORT:'5432',PGUSER:'pilot_real',PGPASSWORD:decodeURIComponent(url.password),
        PGSSLMODE:'verify-full',PGSSLROOTCERT:roots,PGCONNECT_TIMEOUT:'15'}) } finally { await unlink(roots) }
    listing(dump)
    const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',key,iv)
    const body=Buffer.concat([cipher.update(dump),cipher.final()])
    const sealed=Buffer.concat([iv,cipher.getAuthTag(),body])
    file=join(folder,'real-'+new Date().toISOString().replace(/[:.]/g,'-')+'.apbackup')
    await writeFile(file,sealed,{flag:'wx',mode:0o600})
    if(digest(await readFile(file))!==digest(sealed))throw Error('Backup write mismatch')
    console.log('Encrypted backup:',file)
    console.log('SHA-256:',digest(sealed))
  } else if(options[0]==='verify' && options[1]) file=resolve(options[1])
  else throw Error('Use backup or verify with an existing archive.')
  step='authenticate archive and verify key'
  const data=await readFile(file)
  const decipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12))
  decipher.setAuthTag(data.subarray(12,28))
  const plain=Buffer.concat([decipher.update(data.subarray(28)),decipher.final()])
  listing(plain)
  console.log('Archive integrity and required tables PASS')
  if(options[0]==='verify'||options.includes('--drill')) await restore(plain)
} catch(error) {
  console.error('Could not '+step+'.',/^(pg_dump|pg_restore|psql|pg_ctl|initdb) failed/.test(error.message)?error.message:'Check the private files and backup guide.')
  process.exitCode=1
}

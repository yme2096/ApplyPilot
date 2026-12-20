import { createHash } from 'node:crypto'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { open,readFile,unlink } from 'node:fs/promises'

export async function lockState(home) {
  let stored
  try { stored=await readFile(join(home,'bridge.lock'),'utf8') }
  catch (error) { if (error.code==='ENOENT') return 'idle'; throw error }
  const pid=Number(stored)
  if (!Number.isSafeInteger(pid) || pid<1 || pid>2147483647) return 'unknown'
  try { process.kill(pid,0); return 'running' }
  catch (error) { return error.code==='ESRCH' ? 'interrupted' : 'unknown' }
}

export async function acquireLock(home) {
  const path=join(home,'bridge.lock')
  // Windows closes the pipe even on a crash. Serialize stale PID checks and lock creation.
  const pipe='\\\\.\\pipe\\applypilot-review-'+createHash('sha256').update(home.toLowerCase()).digest('hex')
  const server=createServer(socket=>socket.destroy())
  await new Promise((resolve,reject)=>{
    server.once('error',()=>reject(new Error('Another bridge may be running. Stop it with Ctrl+C before restarting.')))
    server.listen(pipe,resolve)
  })
  try {
    const state=await lockState(home)
    if (state==='interrupted') await unlink(path)
    else if (state!=='idle') throw new Error('A bridge may still be running. Check status and close its window before restarting.')
    const lock=await open(path,'wx',0o600)
    try { await lock.writeFile(String(process.pid)) } finally { await lock.close() }
    return async () => {
      try { await unlink(path) } finally { server.close() }
    }
  } catch (error) { server.close(); throw error }
}

export function recoverQueue(items) {
  // A previous window might have been submitted manually. Never reopen it on recovery.
  if (!Array.isArray(items) || items.some(item=>!item?.id || !['QUEUED','OPEN','ATTENTION','CONFIRMED'].includes(item.state)))
    throw new Error('The saved queue is invalid. Preserve queue.json and inspect it before proceeding.')
  return items.map(item=>{
    if (item.state !== 'OPEN') return item
    const recovered={...item,state:'ATTENTION',authorized:false}
    delete recovered.approval
    return recovered
  })
}

export function pendingBundles(rows,history) {
  const blocked=new Set(rows.filter(row=>row.status==='SUBMITTED_BY_CANDIDATE').map(row=>row.jobId))
  for(const row of history) {
    if(row.applied_at || ['APPLIED','SHORTLISTED','INTERVIEW','REJECTED','OFFER','WITHDRAWN'].includes(row.status))
      blocked.add(row.job_id)
  }
  return rows.filter(row=>{
    if (!row.jobId || !['READY','IN_REVIEW'].includes(row.status) || blocked.has(row.jobId)) return false
    blocked.add(row.jobId)
    return true
  })
}

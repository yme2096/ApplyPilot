import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { acquireLock,lockState,pendingBundles,recoverQueue } from './control.mjs'

test('restart keeps pending and completed items but never reopens interrupted reviews',()=>{
  const queue=[{id:'1',state:'OPEN',approval:'secret',authorized:true},{id:'2',state:'QUEUED'},{id:'3',state:'CONFIRMED'}]
  const recovered=recoverQueue(queue)
  assert.deepEqual(recovered,[{id:'1',state:'ATTENTION',authorized:false},queue[1],queue[2]])
  assert.deepEqual(recoverQueue(recovered),recovered)
  assert.throws(()=>recoverQueue([{id:'1',state:'INDETERMINATE'}]),/invalid/)
})
test('Windows bridge excludes a concurrent runner, recovers a crashed one and retains unknown locks',
  {skip:process.platform!=='win32'},async()=>{
    const home=await mkdtemp(join(tmpdir(),'applypilot-lock-'))
    const lock=join(home,'bridge.lock')
    try {
      const child=spawnSync(process.execPath,['-e','process.exit(0)'],{windowsHide:true})
      assert.equal(child.status,0)
      await writeFile(lock,String(child.pid),{flag:'wx'})
      assert.equal(await lockState(home),'interrupted')
      const release=await acquireLock(home)
      try {
        assert.equal(await lockState(home),'running')
        await assert.rejects(acquireLock(home),/running/)
      } finally { await release() }
      assert.equal(await lockState(home),'idle')
      await writeFile(lock,'corrupt',{flag:'wx'})
      await assert.rejects(acquireLock(home),/running/)
      assert.equal(await lockState(home),'unknown')
    } finally {
      await unlink(lock).catch(()=>{})
      await rmdir(home)
    }
  })
test('history and submitted bundles block duplicate reviews even after a tracking status change',()=>{
  const rows=['open','submitted','old','rejected','open','draft'].map((jobId,i)=>({id:String(i),jobId,status:i===5?'DRAFT':'READY'}))
  rows.push({jobId:'submitted',status:'SUBMITTED_BY_CANDIDATE'})
  const history=[{job_id:'old',status:'PREPARING',applied_at:'2026-01-01'},{job_id:'rejected',status:'REJECTED'}]
  assert.deepEqual(pendingBundles(rows,history),[rows[0]])
})

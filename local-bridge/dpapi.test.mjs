import test from 'node:test'
import assert from 'node:assert/strict'
import { dpapi } from './dpapi.mjs'

test('Windows session protection survives an incompatible inherited module path',
  {skip:process.platform !== 'win32'}, () => {
    const previous=process.env.PSModulePath
    try {
      process.env.PSModulePath='C:\\nonexistent-powershell-modules'
      const value='fictional-session-for-test'
      const encrypted=dpapi(value)
      assert.notEqual(encrypted,value)
      assert.equal(dpapi(encrypted,true),value)
    } finally {
      if (previous===undefined) delete process.env.PSModulePath
      else process.env.PSModulePath=previous
    }
  })

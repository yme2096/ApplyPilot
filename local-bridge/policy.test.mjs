import test from 'node:test'
import assert from 'node:assert/strict'
import { createPortalPolicy } from './policy.mjs'

test('robots restrictions and unavailable policies fail closed', async () => {
  const deny=createPortalPolicy(async()=>new Response('User-agent: *\nDisallow: /acme', {status:200}))
  await assert.rejects(deny('https://jobs.lever.co/acme/id'), /disallows/)
  const unavailable=createPortalPolicy(async()=>new Response('', {status:403}))
  await assert.rejects(unavailable('https://jobs.lever.co/acme/id'), /unavailable/)
  const absent=createPortalPolicy(async()=>new Response('', {status:404}))
  await absent('https://jobs.lever.co/acme/id')
  await assert.rejects(absent('https://evil.test/acme/id'), /Unsupported/)
})

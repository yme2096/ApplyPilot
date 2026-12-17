import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { fillAndAttach, hasConfirmation } from './fill.mjs'
import { pdfHash } from './safety.mjs'
import { needsIntervention } from './policy.mjs'

const server = createServer((req,res)=>{
  res.writeHead(200,{'content-type':'text/html'})
  res.end(`<!doctype html><form id="application_form">
    <label for="first_name">First name</label><input id="first_name" required>
    <label for="email">Email</label><input id="email" type="email" required>
    <label for="why">Why are you interested in this role?</label><textarea id="why"></textarea>
    <label for="resume">Resume</label><input id="resume" type="file" accept=".pdf" required>
    <label for="legal">Are you legally authorized to work?</label><input id="legal">
    <button type="submit">Submit</button></form>`)
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const browser = await chromium.launch({channel:'chrome',headless:true})
try {
  const page = await browser.newPage()
  const origin = 'http://127.0.0.1:' + server.address().port
  let submissions = 0
  page.on('request',r=>{ if (r.method() !== 'GET') submissions++ })
  const mapper = await readFile(new URL('./form-mapper.js',import.meta.url),'utf8')
  const bytes = Buffer.from('%PDF-1.7\nFictional fixture document\n%%EOF')
  const profile = {fullName:'Alex Example',email:'alex@example.test'}
  const bundle = {applicationAnswers:[{question:'Why are you interested in this role?',answer:'Backend projects.'}]}
  await page.goto(origin)
  const first = await fillAndAttach(page,mapper,profile,bundle,bytes,3)
  assert.equal(await hasConfirmation(page),false)
  assert.ok(first.detected && first.attached)
  assert.equal(first.sha256,pdfHash(bytes))
  assert.equal(await page.locator('#first_name').inputValue(),'Alex')
  assert.equal(await page.locator('#why').inputValue(),'Backend projects.')
  assert.equal(await page.locator('#legal').inputValue(),'')
  const second = await fillAndAttach(page,mapper,profile,bundle,bytes,3)
  assert.equal(second.attached,false) // Preserve the existing attachment.
  await page.goto(origin + '/step-two')
  assert.ok((await fillAndAttach(page,mapper,profile,bundle,bytes,3)).attached)
  await page.setContent('<h1>Application received.</h1>')
  assert.equal(await hasConfirmation(page),true)
  await page.setContent('<h1>Application received.</h1><form><input></form>')
  assert.equal(await hasConfirmation(page),false)
  await page.setContent('<input type="password">')
  assert.equal(await needsIntervention(page),true)
  await page.setContent('<input autocomplete="one-time-code">')
  assert.equal(await needsIntervention(page),true)
  assert.equal(submissions,0)
  console.log('Controlled Chrome fixture PASS: mapping, legal hold, exact PDF hash, preservation, second page, no submission.')
} finally {
  await browser.close()
  await new Promise(resolve=>server.close(resolve))
}

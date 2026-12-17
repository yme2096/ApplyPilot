import { chromium } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'

export async function checkCloudExtension({email,password,bundle,resumeHash}) {
  const extension=resolve('extension/cloud')
  const profile=await mkdtemp(join(tmpdir(),'applypilot-cloud-check-'))
  let context
  const check=(value,message)=>{if(!value) throw new Error(message)}
  try {
    context=await chromium.launchPersistentContext(profile,{channel:'chromium',headless:true,
      args:['--disable-extensions-except='+extension,'--load-extension='+extension]})
    const worker=context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker',{timeout:30000})
    const id=new URL(worker.url()).host
    const fixture=await context.newPage()
    await fixture.route('https://boards.greenhouse.io/**',route=>route.fulfill({contentType:'text/html',
      body:'<!doctype html><h1>Controlled fixture</h1><form id="application_form"><label>First Name<input name="first_name" id="first_name"></label><label>Email<input id="email" value="prefilled@example.test"></label><label>Authorized to work?<select id="authorized"><option value="">Choose</option><option value="yes">Yes</option></select></label><label>Resume<input type="file" id="resume_file" name="resume"></label><button type="submit">Submit</button></form><output id="submitted">0</output><script>document.querySelector("form").onsubmit=e=>{e.preventDefault();document.querySelector("#submitted").textContent="1"}</script>'}))
    await fixture.goto('https://boards.greenhouse.io/controlled-fixture/jobs/1')
    const popup=await context.newPage()
    await popup.goto('chrome-extension://'+id+'/popup.html')
    await popup.locator('#login-email').fill(email)
    await popup.locator('#login-pass').fill(password)
    await popup.locator('#login-form button[type=submit]').click()
    await popup.locator('#user-email').waitFor({state:'visible',timeout:30000})
    check(await popup.locator('#user-email').textContent()===email,'Cloud extension login failed')
    const file=await popup.evaluate(id=>chrome.runtime.sendMessage({type:'GET_APPROVED_RESUME',bundleId:id}),bundle.id)
    check(file.success && file.resumeId===bundle.resumeId && file.version===bundle.resumeVersionNumber,'Wrong cloud resume version')
    const tab=await popup.evaluate(async()=> (await chrome.tabs.query({url:'https://boards.greenhouse.io/*'}))[0]?.id)
    const detected=await popup.evaluate(id=>chrome.tabs.sendMessage(id,{type:'DETECT_PAGE'}),tab)
    check(detected.detected && detected.ats==='greenhouse','Fixture detection failed')
    const attached=await popup.evaluate(({tab,file})=>chrome.tabs.sendMessage(tab,{type:'ATTACH_APPROVED_RESUME',...file}),{tab,file})
    check(attached.success,'Fixture attachment failed')
    const actual=await fixture.locator('#resume_file').evaluate(async input=>
      Array.from(new Uint8Array(await input.files[0].arrayBuffer())))
    check(createHash('sha256').update(Buffer.from(actual)).digest('hex')===resumeHash,'Attached PDF hash mismatch')
    const profileResult=await popup.evaluate(()=>chrome.runtime.sendMessage({type:'FETCH_PROFILE'}))
    check(profileResult.success,'Cloud extension profile retrieval failed')
    const fill=await popup.evaluate(({tab,profile,bundle})=>chrome.tabs.sendMessage(tab,{type:'TRIGGER_AUTOFILL',profile,bundle,confirmLegalAnswers:false}),{tab,profile:profileResult.profile,bundle})
    check(fill.success && await fixture.locator('#first_name').inputValue()==='Fictional','Verified field fill failed')
    check(await fixture.locator('#email').inputValue()==='prefilled@example.test' &&
      await fixture.locator('#authorized').inputValue()==='' && await fixture.locator('#submitted').textContent()==='0',
      'Existing field, legal question or submission guard failed')
  } finally {
    if(context) await context.close()
    await rm(profile,{recursive:true,force:true})
  }
}

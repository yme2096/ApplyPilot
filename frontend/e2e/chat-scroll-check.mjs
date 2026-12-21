import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'

const browser=await chromium.launch({channel:'chrome',headless:true})
try {
  for (const viewport of [{width:1440,height:900},{width:390,height:780}]) {
    const page=await browser.newPage({viewport})
    await page.addInitScript(()=>{
      sessionStorage.setItem('accessToken','synthetic-test-token')
      sessionStorage.setItem('refreshToken','synthetic-test-refresh')
      sessionStorage.setItem('email','fixture@example.test')
    })
    let saved=false
    await page.route('**/api/**',async route=>{
      const request=route.request(), path=new URL(request.url()).pathname
      const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,PUT,PATCH,DELETE,OPTIONS',
        'access-control-allow-headers':'authorization,content-type'}
      if(request.method()==='OPTIONS') return route.fulfill({status:204,headers})
      if(path.endsWith('/profile')&&request.method()==='PUT') saved=true
      const data=path.endsWith('/profile')?{fullName:'Fictional Candidate',location:'Test City',graduationYear:2028,
        preferredRoles:[],preferredLocations:[],jobType:'Internship'}:[]
      return route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify(data)})
    })
    await page.route('https://fonts.googleapis.com/**',r=>r.abort())
    await page.goto('http://127.0.0.1:15973',{waitUntil:'domcontentloaded'})
    assert.equal(await page.getByRole('navigation').count(),0)
    assert.equal(await page.getByRole('button',{name:'Set up profile'}).count(),0)
    assert.equal(await page.getByLabel('Job search keywords').count(),0)
    await page.getByLabel('Message ApplyPilot').fill('Edit my profile')
    await page.getByRole('button',{name:'Send message'}).click()
    const form=page.getByRole('form',{name:'Guided profile setup'})
    await form.waitFor()
    const name=form.getByLabel('Name',{exact:true})
    assert.equal(await name.evaluate(el=>document.activeElement===el),true)
    const area=page.getByRole('region',{name:'Chat messages and tools'})
    assert.equal(await area.evaluate(el=>el.scrollHeight>el.clientHeight),true)
    await form.getByLabel('Salary preference (optional)').fill('Fictional preference')
    const save=form.getByRole('button',{name:'Save profile details'})
    await save.scrollIntoViewIfNeeded()
    assert.equal(await save.evaluate(el=>{
      const r=el.getBoundingClientRect(),p=el.closest('.chat-scroll-area').getBoundingClientRect()
      return r.top>=p.top&&r.bottom<=p.bottom
    }),true)
    await save.click()
    await form.waitFor({state:'hidden'})
    assert.equal(saved,true)
    assert.equal(await page.getByLabel('Message ApplyPilot').isVisible(),true)
    console.log('Chat profile scrolling and save PASS',viewport.width+'x'+viewport.height)
    await page.close()
  }
} finally {await browser.close()}

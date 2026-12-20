// Run after the real-cloud frontend build. Every browser request is intercepted.
import {chromium} from '@playwright/test'
import {readFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'

const job={id:randomUUID(),title:'Synthetic Java Internship',company:'Fictional Labs',location:'Bengaluru',description:'Java, SQL, graduation 2028',status:'saved',savedAt:new Date().toISOString(),jobUrl:'https://example.test/jobs/1'}
const resume={id:randomUUID(),filename:'test.pdf',sha256:'0'.repeat(64)}
const version={version:1,sha256:resume.sha256,createdAt:new Date().toISOString(),extractedText:'Synthetic candidate\nJava',evidence:[],structuredData:{}}
const match={eligibilityStatus:'ELIGIBLE',eligibilityReasons:['Graduation year matches'],matchingRequirements:['Java'],missingRequirements:[],matchScore:100}
const profile={fullName:'Fictional Candidate',preferredRoles:['Backend'],preferredLocations:['Bengaluru'],graduationYear:2028}
const app={id:randomUUID(),job_id:job.id,job_title:job.title,company:job.company,status:'PREPARING'}
const bundle={id:randomUUID(),jobId:job.id,jobTitle:job.title,company:job.company,jobUrl:job.jobUrl,resumeId:resume.id,resumeVersionNumber:1,status:'READY',applicationAnswers:[],requiredDocuments:[],createdAt:job.savedAt,updatedAt:job.savedAt}
const responses={
 '/profile':profile,'/jobs':[job],'/resumes':[resume],['/resumes/'+resume.id+'/versions']:[version],['/jobs/'+job.id+'/match']:match,
 '/applications':[app],'/applications/dashboard':{total:1,byStatus:{PREPARING:1},weeklyActivity:[],monthlyActivity:[]},'/followups':{completed:[],upcoming:[],overdue:[]},
 '/notifications':[], '/notification-preferences':{followupReminders:true,statusChanges:true,preparationReminders:true,certificationReminders:true},
 '/agent/settings':{globalAutopilotEnabled:true,mode:'AUTOPILOT',enabled:false,targetRoles:['Java'],targetLocations:['Bengaluru'],dailyApplicationLimit:1},
 '/agent/activity':[],'/agent/tasks':[],'/agent/master-resume':{resumeId:resume.id,version:1},
 '/bundles':[bundle],'/answer-library':[], '/certifications':[], '/conversations':[], '/conversations/ai-status':{provider:'disabled'}
}
const pages=['Chat','Applications','Job discovery','Application bundles','Answer library','Resume studio','My profile','Profile records','Certification Vault','Autopilot','Settings']
const browser=await chromium.launch({headless:true})
const failed=[]
try {
  for(const width of [1280,768,390]) {
    const page=await browser.newPage({viewport:{width,height:900}})
    page.setDefaultTimeout(6000)
    const errors=[],writes=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',async route=>{
      const req=route.request(), u=new URL(req.url())
      if (u.origin!=='https://applypilot.test') return route.abort()
      const p=u.pathname
      if (p==='/'||/^\/assets\/[a-zA-Z0-9_-]+\.(css|js)$/.test(p)) {
        return route.fulfill({body:await readFile(new URL('../dist'+(p==='/'?'/index.html':p),import.meta.url)),
          contentType:p==='/'?'text/html':p.endsWith('.css')?'text/css':'text/javascript'})
      }
      const endpoint=p.slice(4)
      if(req.method()!=='GET') {
        writes.push(endpoint)
        if(endpoint==='/auth/login')return route.fulfill({json:{email:'fixture@example.test',accessToken:'synthetic',refreshToken:'synthetic'}})
        if(endpoint==='/profile'){assert.deepEqual(req.postDataJSON().preferredRoles,['Java','Backend']);return route.fulfill({json:req.postDataJSON()})}
        if(endpoint==='/agent/start')return route.fulfill({json:{state:'RUNNING'}})
        if(endpoint==='/agent/pause')return route.fulfill({json:{state:'PAUSED'}})
        if(endpoint==='/auth/logout')return route.fulfill({status:204})
      } else if(endpoint in responses || endpoint.startsWith('/profile/records/'))return route.fulfill({json:responses[endpoint]??[]})
      errors.push(req.method()+' '+p);return route.fulfill({status:404})
    })
    await page.goto('https://applypilot.test/')
    await page.getByRole('button',{name:'Create an account'}).click()
    await page.getByLabel('Private invitation').waitFor()
    await page.getByRole('button',{name:'Sign in',exact:true}).click()
    await page.getByLabel('Email address').fill('fixture@example.test')
    await page.getByLabel('Password',{exact:true}).fill('fixture-'+randomUUID())
    await page.getByRole('button',{name:'Sign in',exact:true}).click()
    const nav=async name=>{
      await page.locator('nav').getByRole('button',{name:new RegExp('^'+name)}).click()
      await page.getByRole('heading',{level:1,name,exact:true}).waitFor()
      await page.waitForLoadState('networkidle')
    }
    for (const name of pages) {
      await nav(name)
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
      if (overflow>1)failed.push({width,name,overflow})
      if(name==='Chat'&&width===1280) {
        for(const command of ['Start','Pause']) {
          await page.getByLabel('Message ApplyPilot').fill(command+' Autopilot')
          await page.getByLabel('Send message').click()
          const path='/agent/'+command.toLowerCase()
          assert(!writes.includes(path))
          await page.getByRole('button',{name:'Confirm',exact:true}).click()
          await page.getByText(command==='Start'?'Autopilot started':'Autopilot paused',{exact:false}).first().waitFor()
          assert.equal(writes.filter(x=>x===path).length,1)
        }
      }
      if(name==='My profile'&&width===1280) {
        await page.getByLabel('Preferred roles').fill('Java, Backend')
        await page.getByRole('button',{name:'Save profile'}).click()
        await page.getByText('Profile saved',{exact:false}).first().waitFor()
      }
      if(name==='Job discovery'&&width===1280) {
        for(const action of ['Tailor Resume','Prepare Bundle']) {
          await page.getByTitle('Inspect match & details').click()
          await page.getByRole('button',{name:action,exact:true}).click()
          if(action==='Tailor Resume')await page.getByDisplayValue?.(job.title+' at '+job.company)?.waitFor()
          if(action==='Tailor Resume')await page.locator('input').filter({visible:true}).first().waitFor()
          if(action==='Tailor Resume')assert(await page.evaluate(v=>Array.from(document.querySelectorAll('input')).some(i=>i.value===v),job.title+' at '+job.company))
          else assert.equal(await page.getByLabel(/Target Job Opportunity/).inputValue(),job.id)
          await nav('Job discovery')
        }
      }
      if(name==='Settings')await page.getByRole('button',{name:'Download my account data'}).waitFor()
    }
    await page.locator('main').getByRole('button',{name:'Sign out',exact:true}).click()
    await page.getByLabel('Email address').waitFor()
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('accessToken')),null)
    if(errors.length)failed.push({width,errors})
    console.log('Checked',pages.length,'pages at',width,'px. Fixture writes:',writes.join(', '))
    await page.close()
  }
  assert.deepEqual(failed,[])
} finally {await browser.close()}

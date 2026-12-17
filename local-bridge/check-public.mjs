// Read-only public-form inspection. No profile data, uploads, clicks or submissions.
import { chromium } from 'playwright'
import robotsParser from 'robots-parser'
import { fileURLToPath } from 'node:url'
import { supportedUrl } from './safety.mjs'

const urls = [
  'https://job-boards.greenhouse.io/figma/jobs/6143238004?gh_jid=6143238004',
  'https://jobs.lever.co/Wayground/bceb284f-56bd-48a1-9c46-dec05d28dc18/apply'
]
const browser = await chromium.launch({channel:'chrome',headless:true})
try {
  for (const url of urls) {
    const target = supportedUrl(url)
    const robotsUrl = new URL('/robots.txt', target).href
    let robots
    try {
      const response = await fetch(robotsUrl,{redirect:'error',signal:AbortSignal.timeout(15000)})
      if (response.status !== 200 && response.status !== 404) throw new Error('robots HTTP ' + response.status)
      robots = robotsParser(robotsUrl,response.status === 404 ? '' : await response.text())
      if (!robots.isAllowed(target,'ApplyPilotReadOnlyQA')) throw new Error('robots disallows this URL')
    } catch (error) { console.log(new URL(target).hostname,'BLOCKED',error.message); continue }
    const context = await browser.newContext()
    try {
      const page = await context.newPage()
      await page.route('**/*', route => route.request().method() === 'GET' || route.request().method() === 'HEAD'
        ? route.continue() : route.abort())
      const response = await page.goto(target,{waitUntil:'domcontentloaded',timeout:45000})
      if (!supportedUrl(page.url()) || new URL(page.url()).hostname !== new URL(target).hostname) {
        console.log(new URL(target).hostname,'BLOCKED redirected to another host'); continue
      }
      await page.addScriptTag({path:fileURLToPath(new URL('./form-mapper.js',import.meta.url))})
      const result = await page.evaluate(() => ({
        title:document.title, controls:document.querySelectorAll('input,select,textarea').length,
        fileInputs:document.querySelectorAll('input[type=file]').length,
        uploads:Array.from(document.querySelectorAll('input[type=file]')).map(el=>({
          name:el.name,id:el.id,accept:el.accept,visible:!!el.getClientRects().length,
          labels:Array.from(el.labels ?? []).map(l=>l.textContent.trim().slice(0,80))
        })),
        mapping:window.applyPilotInspect()
      }))
      console.log(new URL(target).hostname,'HTTP',response?.status(),JSON.stringify(result))
    } catch (error) { console.log(new URL(target).hostname,'BLOCKED',error.message.split('\n')[0]) }
    finally { await context.close() }
  }
} finally { await browser.close() }

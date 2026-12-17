import robotsParser from 'robots-parser'
import { supportedUrl } from './safety.mjs'

// Fail closed when a site's robots policy cannot be retrieved.
export function createPortalPolicy(send = fetch) {
  const cache = new Map()
  return async function permitted(value) {
    const safe = supportedUrl(value)
    if (!safe) throw new Error('Unsupported employer portal.')
    const url = new URL(safe), robotsUrl = new URL('/robots.txt', url).href
    let entry = cache.get(robotsUrl)
    if (!entry || entry.expires < Date.now()) {
      const response = await send(robotsUrl, {redirect:'error',signal:AbortSignal.timeout(15000)})
      if (response.status !== 200 && response.status !== 404) throw new Error('Portal policy unavailable.')
      const content = response.status === 404 ? '' : await response.text()
      if (content.length > 512000) throw new Error('Portal policy exceeds the size limit.')
      entry = {rules:robotsParser(robotsUrl,content),expires:Date.now()+600000}
      cache.set(robotsUrl,entry)
    }
    if (!entry.rules.isAllowed(safe,'ApplyPilotReviewBridge') ||
        !entry.rules.isAllowed(safe,'*')) throw new Error('Portal policy disallows this page.')
  }
}

export async function needsIntervention(page) {
  const controls = page.locator('input[type=password]:visible,input[autocomplete=one-time-code]:visible,' +
    'iframe[src*="captcha" i]:visible,iframe[title*="captcha" i]:visible,' +
    '[id*="captcha" i]:visible,[data-sitekey]:visible')
  if (await controls.count()) return true
  return await page.getByText(/verify (that )?you are human|complete the captcha|enter (your|the) (verification|security) code/i)
    .filter({visible:true}).count() > 0
}

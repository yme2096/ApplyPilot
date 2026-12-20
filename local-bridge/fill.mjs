import { pdfHash, samePostingScope } from './safety.mjs'
import { needsIntervention } from './policy.mjs'

export async function hasConfirmation(page) {
  return page.evaluate(() => {
    const visible = el => Boolean(el.getClientRects().length)
    if (Array.from(document.querySelectorAll('form input,form textarea,form select')).some(visible)) return false
    return Array.from(document.querySelectorAll('h1,h2,[role=status],[role=alert]')).filter(visible)
      .some(el => /^(thank you for (applying|your application)|your application (has been|was) (submitted|received)|application (submitted|received))[.!]?$/i.test(el.textContent.trim()))
  })
}

export async function fillAndAttach(page, mapper, candidate, bundle, bytes, version, posting) {
  const url=page.url()
  const localFixture = !posting && /^http:\/\/127\.0\.0\.1:\d+\//.test(url)
  if ((!localFixture && !samePostingScope(posting,url)) || await needsIntervention(page))
    return {detected:false}
  const expectedHash = pdfHash(bytes)
  // Keep candidate data out of page-owned JavaScript. Expose only assigned form values.
  const session=await page.context().newCDPSession(page)
  let result
  try {
    const {frameTree}=await session.send('Page.getFrameTree')
    const {executionContextId}=await session.send('Page.createIsolatedWorld',{frameId:frameTree.frame.id,worldName:'ApplyPilotReview'})
    const response=await session.send('Runtime.callFunctionOn',{
      executionContextId,returnByValue:true,
      functionDeclaration:'function(candidate, bundle, url) { if (location.href !== url) return {detected:false};\n'+
        mapper+'\nreturn window.applyPilotReviewFill(candidate,bundle) }',
      arguments:[{value:candidate},{value:{applicationAnswers:bundle.applicationAnswers,coverLetterText:bundle.coverLetterText}},{value:url}]
    })
    if (response.exceptionDetails) throw new Error('Unsupported portal form. Review the page manually.')
    result=response.result.value
  } finally { await session.detach() }
  if (!result.detected) return {detected:false}
  const files = page.locator('input[type=file]:visible')
  let attached = false
  if (await files.count() === 1) {
    const input = await files.first().elementHandle()
    const info = await input.evaluate(el=>({label:[el.name,el.id,el.getAttribute('aria-label'),
      ...Array.from(el.labels ?? []).map(l=>l.textContent)].join(' '), occupied:el.files?.length > 0,
      accept:el.accept, disabled:el.disabled}))
    if (!info.disabled && !info.occupied && /resume|\bcv\b|curriculum vitae/i.test(info.label.replaceAll('_',' ')) &&
        !/cover[-_ ]?letter|transcript|certificate/i.test(info.label) &&
        (!info.accept || /pdf|\*\/\*/i.test(info.accept)) && page.url()===url && !await needsIntervention(page)) {
      await input.setInputFiles({name:'resume-v'+version+'.pdf',mimeType:'application/pdf',buffer:bytes})
      const actualHash = await input.evaluate(async el => {
        const hash = await crypto.subtle.digest('SHA-256',await el.files[0].arrayBuffer())
        return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
      })
      if (actualHash !== expectedHash) throw new Error('Attachment checksum mismatch.')
      attached = true
    }
  }
  const missing = await page.locator('input:required:visible,select:required:visible,textarea:required:visible')
    .evaluateAll(els=>els.filter(el=>!el.validity.valid).length)
  return {...result,attached,missing,sha256:attached ? expectedHash : null}
}

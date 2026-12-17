import { pdfHash } from './safety.mjs'

export async function hasConfirmation(page) {
  return page.evaluate(() => {
    const visible = el => Boolean(el.getClientRects().length)
    if (Array.from(document.querySelectorAll('form input,form textarea,form select')).some(visible)) return false
    return Array.from(document.querySelectorAll('h1,h2,[role=status],[role=alert]')).filter(visible)
      .some(el => /^(thank you for (applying|your application)|your application (has been|was) (submitted|received)|application (submitted|received))(?:[.!]|$)/i.test(el.textContent.trim()))
  })
}

export async function fillAndAttach(page, mapper, candidate, bundle, bytes, version) {
  const expectedHash = pdfHash(bytes)
  await page.addScriptTag({content:mapper})
  const result = await page.evaluate(({candidate,bundle}) => window.applyPilotReviewFill(candidate,bundle),
    {candidate,bundle:{applicationAnswers:bundle.applicationAnswers,coverLetterText:bundle.coverLetterText}})
  if (!result.detected) return {detected:false}
  const files = page.locator('input[type=file]:visible')
  let attached = false
  if (await files.count() === 1) {
    const input = files.first()
    const info = await input.evaluate(el=>({label:[el.name,el.id,el.getAttribute('aria-label'),
      ...Array.from(el.labels ?? []).map(l=>l.textContent)].join(' '), occupied:el.files?.length > 0,
      accept:el.accept}))
    if (!info.occupied && /resume|\bcv\b|curriculum vitae/i.test(info.label) &&
        (!info.accept || /pdf|\*\/\*/i.test(info.accept))) {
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

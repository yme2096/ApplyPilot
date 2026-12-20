import { createHash } from 'node:crypto'

import { supportedUrl, samePostingScope } from './posting.mjs'
export { supportedUrl, samePostingScope }

export function exactResumePath(bundle) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(bundle?.resumeId ?? '') ||
      !Number.isInteger(bundle.resumeVersionNumber) || bundle.resumeVersionNumber < 1) return null
  const path = '/api/resumes/' + bundle.resumeId + '/versions/' + bundle.resumeVersionNumber + '/download'
  return bundle.resumeDownloadUrl === path ? path : null
}

export function pdfHash(bytes) {
  if (bytes.length < 8 || bytes.length > 8 * 1024 * 1024 || bytes.subarray(0, 5).toString() !== '%PDF-')
    throw new Error('The approved version must be a PDF under 8 MB.')
  return createHash('sha256').update(bytes).digest('hex')
}

export function reviewFingerprint(bundle) {
  const canonical = value => Array.isArray(value) ? value.map(canonical) :
    value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])) : value
  return createHash('sha256').update(JSON.stringify(canonical({
    answers:bundle.applicationAnswers ?? [], cover:bundle.coverLetterText ?? null,
    certifications:bundle.certificationsSnapshot ?? [], jobId:bundle.jobId
  }))).digest('hex')
}

export function reviewable(bundle) {
  return ['READY','IN_REVIEW'].includes(bundle?.status) && Boolean(supportedUrl(bundle.jobUrl)) && Boolean(exactResumePath(bundle))
}

import { createHash } from 'node:crypto'

const hosts = ['boards.greenhouse.io', 'job-boards.greenhouse.io', 'jobs.lever.co',
  'jobs.ashbyhq.com', 'jobs.smartrecruiters.com']

export function supportedUrl(value) {
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase()
    const allowed = hosts.includes(host) || /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.myworkdayjobs\.com$/.test(host)
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !allowed) return null
    const parts = url.pathname.split('/').filter(Boolean)
    const isPosting = host.endsWith('greenhouse.io')
      ? /\/jobs\/\d+(?:\/|$)/i.test(url.pathname)
      : host.endsWith('myworkdayjobs.com') ? /\/job\/[^/]+/i.test(url.pathname)
      : parts.length >= 2 && !['jobs','search','careers'].includes(parts[1].toLowerCase())
    if (!isPosting) return null
    url.hash = ''
    // Tracking parameters can contain personal data. Keep only Greenhouse's posting ID.
    const posting = url.searchParams.get('gh_jid')
    url.search = ''
    if (posting && /^\d{1,20}$/.test(posting)) url.searchParams.set('gh_jid', posting)
    return url.toString()
  } catch { return null }
}

export function exactResumePath(bundle) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(bundle?.resumeId ?? '') ||
      !Number.isInteger(bundle.resumeVersionNumber) || bundle.resumeVersionNumber < 1) return null
  const path = '/api/resumes/' + bundle.resumeId + '/versions/' + bundle.resumeVersionNumber + '/download'
  return bundle.resumeDownloadUrl === path ? path : null
}

export function samePostingScope(original, current) {
  const a = supportedUrl(original), b = supportedUrl(current)
  if (!a || !b) return false
  const first = new URL(a), next = new URL(b)
  const postingPath = url => url.pathname.replace(/\/(apply|application)\/?$/i,'').replace(/\/$/,'')
  const base = postingPath(first), path = postingPath(next)
  const id = first.searchParams.get('gh_jid')
  return Boolean(base) && first.origin === next.origin &&
    (!id || next.searchParams.get('gh_jid') === id || path.includes('/jobs/' + id)) &&
    (path === base || path.startsWith(base + '/'))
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
  return bundle?.status === 'READY' && Boolean(supportedUrl(bundle.jobUrl)) && Boolean(exactResumePath(bundle))
}

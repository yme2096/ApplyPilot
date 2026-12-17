import test from 'node:test'
import assert from 'node:assert/strict'
import { supportedUrl, exactResumePath, pdfHash, reviewable, samePostingScope, reviewFingerprint } from './safety.mjs'

test('only exact supported HTTPS hosts are accepted', () => {
  assert.equal(supportedUrl('https://jobs.lever.co/company/id?tracking=secret#x'), 'https://jobs.lever.co/company/id')
  for (const url of ['http://jobs.lever.co/a', 'https://jobs.lever.co.evil.test/a',
    'https://user@jobs.lever.co/a', 'https://127.0.0.1/a', 'https://myworkdayjobs.com/a'])
    assert.equal(supportedUrl(url), null)
  assert.ok(supportedUrl('https://company.wd5.myworkdayjobs.com/en-US/job/id'))
  assert.equal(supportedUrl('https://boards.greenhouse.io/figma'), null)
  assert.equal(supportedUrl('https://jobs.lever.co/company'), null)
  assert.ok(samePostingScope('https://jobs.lever.co/acme/id','https://jobs.lever.co/acme/id/apply'))
  assert.equal(samePostingScope('https://jobs.lever.co/acme/id','https://jobs.lever.co/other/id/apply'),false)
})

test('authorization fingerprint changes when answers or certification evidence change', () => {
  const bundle = {jobId:'job', applicationAnswers:[{question:'Why?',answer:'One'}], certificationsSnapshot:[]}
  assert.equal(reviewFingerprint(bundle),reviewFingerprint({...bundle,applicationAnswers:[{answer:'One',question:'Why?'}]}))
  assert.notEqual(reviewFingerprint(bundle),reviewFingerprint({...bundle,applicationAnswers:[{question:'Why?',answer:'Two'}]}))
  assert.notEqual(reviewFingerprint(bundle),reviewFingerprint({...bundle,certificationsSnapshot:[{name:'Changed'}]}))
})
test('requires exact approved version path and PDF bytes', () => {
  const id = '00000000-0000-0000-0000-000000000001'
  const bundle = { status:'READY', jobUrl:'https://jobs.lever.co/a/b', resumeId:id, resumeVersionNumber:2,
    resumeDownloadUrl:'/api/resumes/' + id + '/versions/2/download' }
  assert.ok(reviewable(bundle))
  assert.equal(exactResumePath({...bundle, resumeVersionNumber:3}), null)
  assert.equal(reviewable({...bundle, status:'DRAFT'}), false)
  assert.equal(pdfHash(Buffer.from('%PDF-1.7')).length, 64)
  assert.throws(() => pdfHash(Buffer.from('not a pdf')))
})

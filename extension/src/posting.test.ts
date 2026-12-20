import { expect, test } from 'vitest';
import { samePostingScope, supportedUrl } from './posting';

test('Greenhouse aliases preserve the exact company and job ID',()=>{
  const original='https://boards.greenhouse.io/example/jobs/123?gh_src=private#application';
  expect(supportedUrl(original)).toBe('https://boards.greenhouse.io/example/jobs/123');
  expect(samePostingScope(original,'https://job-boards.greenhouse.io/example/jobs/123/application')).toBe(true);
  for(const other of ['other/jobs/123','example/jobs/1234','example/jobs/123?gh_jid=9','example/jobs/123%2f456'])
    expect(samePostingScope(original,'https://boards.greenhouse.io/'+other)).toBe(false);
});
test('Lever and Ashby application pages stay within a single posting',()=>{
  for(const host of ['jobs.lever.co','jobs.ashbyhq.com']){
    const job='https://'+host+'/docs/abc';
    expect(samePostingScope(job,job+'/apply')).toBe(true);
    expect(samePostingScope(job,job+'/application/step/2')).toBe(true);
    expect(samePostingScope(job,job+'d/apply')).toBe(false);
    expect(samePostingScope(job,'https://'+host+'/other/abc')).toBe(false);
  }
});
test('untrusted hosts, job searches, and embedded credentials fail closed',()=>{
  for(const url of ['http://jobs.lever.co/docs/a','https://jobs.lever.co.evil.test/docs/a',
    'https://user@jobs.lever.co/docs/a','https://jobs.lever.co/docs/search',
    'https://jobs.lever.co/docs','https://job-boards.greenhouse.io/example',
    'https://badmyworkdayjobs.com/job/anything','https://company.wd1.myworkdayjobs.com/en-US/careers'])
    expect(supportedUrl(url)).toBeNull();
});

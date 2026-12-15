// Exercise the client and its refusal paths in memory. This is not a live API test.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { runSmoke } from './smoke.mjs';

async function simulate(fault) {
  const id = randomUUID();
  const seen = [];
  let pdf, hash;
  async function send(url, opts) {
    assert.equal(opts.redirect, 'error');
    const { origin, pathname } = new URL(url);
    assert.equal(origin, 'http://127.0.0.1:15174');
    const route = opts.method + ' ' + pathname;
    seen.push(route);
    if (route === 'GET /api/health') {
      if (fault === 'redirect') return Response.redirect('https://example.test/');
      const headers = fault === 'missing' ? {} : {
        'X-ApplyPilot-Environment': fault === 'wrong' ? 'primary' : 'cloud-synthetic'
      };
      return Response.json({status: 'UP'}, {headers});
    }
    if (route === 'GET /') return new Response('<div id="root"></div>');
    if (route === 'POST /api/auth/register') {
      const {email} = JSON.parse(opts.body);
      assert.match(email, /^cloud-smoke-[a-f0-9-]+@example\.test$/);
      return Response.json({email, accessToken: 'test-access', refreshToken: 'test-refresh'}, {status: 201});
    }
    if (!opts.headers.Authorization) return new Response(null, {status: 401});
    assert.equal(opts.headers.Authorization, 'Bearer test-access');
    if (route === 'GET /api/agent/settings') return Response.json({
      globalAutopilotEnabled: true, enabled: false, discoveryEnabled: false, mode: 'MANUAL',
      autoSubmissionEnabled: false, realSubmissionEnabled: fault === 'unsafe'
    });
    if (route === 'PUT /api/agent/settings') return new Response(null, {status: 409});
    if (route === 'POST /api/resumes') {
      pdf = Buffer.from(await opts.body.get('file').arrayBuffer());
      hash = createHash('sha256').update(pdf).digest('hex');
      assert.equal(hash, 'a3fd130fd7b48b75335baadf8effd423a0c58b5d31bf1f3f85933b8e4aefcd08');
      return Response.json({id, sha256: hash, size: pdf.length}, {status: 201});
    }
    if (route === 'GET /api/resumes') return Response.json([{id, sha256: hash}]);
    if (route === 'GET /api/resumes/' + id + '/versions') return Response.json([{
      version: 1, sha256: hash, extractedText: fault === 'parse' ? '' : 'Synthetic Test Candidate'
    }]);
    if (route === 'GET /api/resumes/' + id + '/download') return new Response(fault === 'hash' ? 'bad' : pdf);
    if (route === 'POST /api/auth/logout') return new Response(null, {status: 204});
    throw new Error('Unexpected request');
  }
  const result = runSmoke(send, () => {});
  if (!fault) {
    await result;
    assert.equal(seen.at(-1), 'POST /api/auth/logout');
    return;
  }
  const expected = {
    missing: /environment marker/, wrong: /environment marker/, redirect: /HTTP 302/,
    unsafe: /automation and submissions off/, parse: /extracted/, hash: /SHA-256/
  };
  await assert.rejects(result, expected[fault]);
  if (['missing', 'wrong', 'redirect'].includes(fault)) assert.deepEqual(seen, ['GET /api/health']);
}

test('synthetic client checks every step through logout against simulated responses', () => simulate());
for (const fault of ['missing', 'wrong', 'redirect', 'unsafe', 'parse', 'hash']) {
  test('synthetic client rejects simulated fault: ' + fault, () => simulate(fault));
}

import { randomBytes, randomUUID } from 'node:crypto';

const api = (process.env.APPLYPILOT_E2E_API ?? 'http://localhost:18081/api').replace(/\/$/, '');
const results = [];

function pdf() {
  const text = 'BT /F1 12 Tf 50 750 Td (Synthetic traversal fixture Java) Tj ET';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`];
  let output = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(output)); output += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(output); output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach(offset => { output += `${String(offset).padStart(10, '0')} 00000 n \n`; });
  output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output, 'ascii');
}

async function send(path, { method = 'GET', token, body, timeout = 8_000 } = {}) {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const text = await response.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data, text };
}

async function account() {
  const email = `qa-security-${randomUUID()}@example.test`;
  const response = await send('/auth/register', { method: 'POST', body: { email, password: randomBytes(32).toString('base64url') } });
  if (response.status !== 201) throw new Error(`Synthetic account registration failed: HTTP ${response.status}`);
  return response.data.accessToken;
}

const ownerToken = await account();
const otherToken = await account();
const unauthenticated = await send('/profile');
results.push({ scenario: 'unauthenticated profile', http: unauthenticated.status, pass: unauthenticated.status === 401 });
const invalidToken = await send('/profile', { token: 'not-a-jwt' });
results.push({ scenario: 'invalid bearer token', http: invalidToken.status, pass: invalidToken.status === 401 });

const file = new FormData();
file.append('file', new File([pdf()], '../../synthetic-traversal.pdf', { type: 'application/pdf' }));
const upload = await fetch(`${api}/resumes`, { method: 'POST', headers: { Authorization: `Bearer ${ownerToken}` }, body: file, signal: AbortSignal.timeout(30_000) });
const uploaded = await upload.json();
const safeName = String(uploaded.filename ?? '');
results.push({ scenario: 'multipart path traversal filename', http: upload.status, returnedBasenameOnly: safeName === 'synthetic-traversal.pdf', pass: upload.status === 201 && safeName === 'synthetic-traversal.pdf' });
for (const path of [`/resumes/${uploaded.id}/versions`, `/resumes/${uploaded.id}/download`]) {
  const response = await send(path, { token: otherToken });
  results.push({ scenario: `cross-user access ${path.endsWith('/versions') ? 'metadata' : 'document'}`, http: response.status, pass: response.status === 404 });
}
const malformedId = await send('/resumes/not-a-uuid/download', { token: ownerToken });
results.push({ scenario: 'malformed UUID path', http: malformedId.status, controlledError: malformedId.status === 400, pass: malformedId.status === 400 });
const absentId = await send('/resumes/00000000-0000-0000-0000-000000000000/download', { token: ownerToken });
results.push({ scenario: 'nonexistent UUID path', http: absentId.status, ownerScoped: absentId.status === 404, pass: absentId.status === 404 });

for (const url of ['http://127.0.0.1:8080/actuator/env', 'http://169.254.169.254/latest/meta-data', 'file:///etc/passwd']) {
  const response = await send('/jobs/import/url', { method: 'POST', token: ownerToken, body: { urlOrToken: url } });
  results.push({ scenario: `SSRF-like URL ${new URL(url).protocol}`, http: response.status, pass: response.status >= 400 && response.status < 500 });
}
const malformedJson = await fetch(`${api}/jobs/import/url`, { method: 'POST', headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' }, body: '{"urlOrToken":' });
results.push({ scenario: 'malformed JSON', http: malformedJson.status, pass: malformedJson.status >= 400 && malformedJson.status < 500 });
const sqlShape = await send('/jobs?status=%27%20OR%201%3D1--', { token: ownerToken });
results.push({ scenario: 'SQL-injection-shaped status filter', http: sqlShape.status, controlled: sqlShape.status === 200 && Array.isArray(sqlShape.data), pass: sqlShape.status === 200 && Array.isArray(sqlShape.data) });

const result = { status: results.every(row => row.pass) ? 'PASS' : 'FAIL', isolated: true, syntheticOnly: true, results };
console.log(JSON.stringify(result));
if (result.status !== 'PASS') process.exitCode = 1;

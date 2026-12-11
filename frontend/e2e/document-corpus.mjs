import { randomBytes, randomUUID } from 'node:crypto';

const origin = process.env.APPLYPILOT_E2E_API ?? 'http://localhost:18081/api';
const email = `qa-document-corpus-${randomUUID()}@example.test`;
const password = randomBytes(32).toString('base64url');
const results = [];

function validPdf(label) {
  const stream = `BT /F1 12 Tf 50 750 Td (Synthetic document corpus ${label}) Tj ET`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`];
  let pdf = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf); pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach(offset => { pdf += `${String(offset).padStart(10, '0')} 00000 n \n`; });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'ascii');
}

async function upload(token, filename, bytes, mimeType) {
  const form = new FormData();
  form.append('file', new File([bytes], filename, { type: mimeType }));
  const response = await fetch(`${origin}/resumes`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form, signal: AbortSignal.timeout(60_000) });
  const text = await response.text(); let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { status: response.status, body };
}

const registration = await fetch(`${origin}/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
if (registration.status !== 201) throw new Error(`Isolated synthetic registration failed: HTTP ${registration.status}`);
const { accessToken } = await registration.json();

const brokenSignature = await upload(accessToken, 'invalid-signature.pdf', Buffer.from('not a PDF file'), 'application/pdf');
results.push({ scenario: 'PDF extension with non-PDF content', http: brokenSignature.status, status: brokenSignature.status === 400 ? 'PASS' : 'FAIL' });

const malformedPdf = await upload(accessToken, 'corrupt-but-signed.pdf', Buffer.from('%PDF-1.4\nthis is intentionally truncated'), 'application/pdf');
let malformedParse = null;
if (malformedPdf.status === 201) {
  const versions = await fetch(`${origin}/resumes/${malformedPdf.body.id}/versions`, { headers: { Authorization: `Bearer ${accessToken}` } });
  const rows = versions.status === 200 ? await versions.json() : null;
  malformedParse = { metadataAccessible: versions.status === 200, extractedTextEmpty: Array.isArray(rows) && !String(rows[0]?.extractedText ?? '').trim() };
}
results.push({ scenario: 'truncated PDF with valid signature', http: malformedPdf.status, parse: malformedParse, status: malformedPdf.status === 201 && malformedParse?.metadataAccessible ? 'PASS' : 'FAIL', note: 'Original malformed bytes remain stored only in the isolated E2E resume volume; parser failure is tolerated without a server crash.' });

const executable = await upload(accessToken, 'not-a-resume.exe', Buffer.from('synthetic'), 'application/octet-stream');
results.push({ scenario: 'unsupported executable document', http: executable.status, status: executable.status === 400 ? 'PASS' : 'FAIL' });

const oversized = await upload(accessToken, 'oversized-synthetic.pdf', Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(8 * 1024 * 1024)]), 'application/pdf');
results.push({ scenario: 'file beyond configured 8 MB upload limit', http: oversized.status, status: oversized.status === 413 ? 'PASS' : 'FAIL' });

const status = results.every(item => item.status === 'PASS') ? 'PASS' : 'FAIL';
console.log(JSON.stringify({ status, isolatedDatabase: 'applypilot_e2e', syntheticOnly: true, results }));
if (status !== 'PASS') process.exitCode = 1;

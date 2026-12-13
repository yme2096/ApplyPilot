import { randomBytes, randomUUID } from 'node:crypto';

const api = (process.env.APPLYPILOT_E2E_API ?? 'http://localhost:18081/api').replace(/\/$/, '');
const syntheticEmail = `qa-ollama-outage-${randomUUID()}@example.test`;
const password = randomBytes(32).toString('base64url');
const output = [];

async function request(path, { method = 'GET', token, body, timeout = 15_000 } = {}) {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data, text };
}

const registration = await request('/auth/register', { method: 'POST', body: { email: syntheticEmail, password } });
if (registration.status !== 201) throw new Error(`Synthetic account setup failed with HTTP ${registration.status}`);
const token = registration.data.accessToken;
const status = await request('/conversations/ai-status', { token });
output.push({ scenario: 'Ollama connection unavailable; Gemini disabled', http: status.status, ollamaAvailable: status.data?.ollamaAvailable, geminiAvailable: status.data?.geminiAvailable, pass: status.status === 200 && status.data?.ollamaAvailable === false && status.data?.geminiAvailable === false });

const conversation = await request('/conversations', { method: 'POST', token, body: {} });
if (conversation.status !== 201) throw new Error(`Synthetic conversation setup failed with HTTP ${conversation.status}`);
const stream = await request(`/conversations/${conversation.data.id}/stream`, {
  method: 'POST', token, body: { content: 'Explain what an API endpoint is in one short sentence.' }, timeout: 60_000,
});
const streamText = String(stream.text ?? '');
const detail = await request(`/conversations/${conversation.data.id}`, { token });
const messages = detail.data?.messages ?? [];
output.push({
  scenario: 'Provider outage has recoverable response and persisted conversation',
  http: stream.status,
  gracefulUnavailableMessage: streamText.includes('Local AI is unavailable right now'),
  explicitNoCloudFallback: streamText.includes('No cloud provider or paid fallback was used'),
  messagesPersisted: messages.length === 2,
  assistantMessageIsUseful: /Local AI is unavailable/i.test(String(messages.at(-1)?.content ?? '')),
  noToolOrApplicationAction: (detail.data?.toolExecutions ?? []).length === 0,
  pass: stream.status === 200 && streamText.includes('Local AI is unavailable right now') && streamText.includes('No cloud provider or paid fallback was used') && messages.length === 2 && /Local AI is unavailable/i.test(String(messages.at(-1)?.content ?? '')) && (detail.data?.toolExecutions ?? []).length === 0,
});

const result = { status: output.every(item => item.pass) ? 'PASS' : 'FAIL', isolated: true, syntheticOnly: true, candidate: syntheticEmail, results: output };
console.log(JSON.stringify(result));
if (result.status !== 'PASS') process.exitCode = 1;

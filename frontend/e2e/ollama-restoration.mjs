import { randomBytes, randomUUID } from 'node:crypto';

const api = (process.env.APPLYPILOT_E2E_API ?? 'http://localhost:18081/api').replace(/\/$/, '');
const email = `qa-ollama-restored-${randomUUID()}@example.test`;
const password = randomBytes(32).toString('base64url');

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

const registration = await request('/auth/register', { method: 'POST', body: { email, password } });
if (registration.status !== 201) throw new Error(`Synthetic registration failed with HTTP ${registration.status}`);
const token = registration.data.accessToken;
const status = await request('/conversations/ai-status', { token });
if (status.status !== 200 || status.data?.ollamaAvailable !== true || status.data?.geminiAvailable !== false) {
  throw new Error(`Local provider did not recover as expected: HTTP ${status.status}; Ollama=${status.data?.ollamaAvailable}; Gemini=${status.data?.geminiAvailable}`);
}
const conversation = await request('/conversations', { method: 'POST', token, body: {} });
if (conversation.status !== 201) throw new Error(`Synthetic conversation setup failed with HTTP ${conversation.status}`);
const stream = await request(`/conversations/${conversation.data.id}/stream`, {
  method: 'POST', token,
  body: { content: 'In one concise sentence, explain what an API endpoint does.' },
  timeout: 240_000,
});
const thread = await request(`/conversations/${conversation.data.id}`, { token });
const messages = thread.data?.messages ?? [];
const assistant = messages.at(-1)?.content ?? '';
const assistantProducedByModel = String(assistant).trim().length > 0 && !/local AI is unavailable|could not generate a response/i.test(String(assistant));
const result = {
  status: stream.status === 200 && stream.text.includes('event: done') && messages.length === 2 && assistantProducedByModel ? 'PASS' : 'FAIL',
  syntheticOnly: true,
  aiStatusHttp: status.status,
  provider: status.data.provider,
  ollamaAvailable: status.data.ollamaAvailable,
  geminiAvailable: status.data.geminiAvailable,
  generationHttp: stream.status,
  streamCompleted: stream.text.includes('event: done'),
  persistedMessageCount: messages.length,
  modelAnswerProduced: assistantProducedByModel,
  syntheticAnswer: String(assistant).slice(0, 180),
};
console.log(JSON.stringify(result));
if (result.status !== 'PASS') process.exitCode = 1;

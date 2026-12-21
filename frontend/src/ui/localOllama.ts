const base = 'http://127.0.0.1:11434';

async function request(path: string, body?: unknown): Promise<any> {
  const response = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(body ? 120000 : 5000)
  });
  if (!response.ok) throw new Error('Local Ollama returned HTTP ' + response.status);
  return response.json();
}

export async function localModels(): Promise<string[]> {
  const data = await request('/api/tags');
  if (!Array.isArray(data.models)) return [];
  const local = data.models.filter((m: any) => !m.remote_model && !m.remote_host);
  if (!local.some((m: any) => m.name === 'qwen2.5:3b')) return [];
  const details = await request('/api/show', { name: 'qwen2.5:3b' });
  if (details.remote_model || details.remote_host || !details.model_info) return [];
  return ['qwen2.5:3b'];
}

export async function localAnswer(model: string, content: string): Promise<string> {
  const data = await request('/api/chat', {
    model, stream: false,
    messages: [
      { role: 'system', content: 'You are a local career application assistant. Do not invent candidate qualifications or claim to change records or submit applications. Ask for missing evidence.' },
      { role: 'user', content }
    ]
  });
  if (typeof data.message?.content !== 'string' || !data.message.content.trim()) throw new Error('Ollama returned an empty response.');
  return data.message.content;
}

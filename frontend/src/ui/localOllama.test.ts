import { afterEach, describe, expect, it, vi } from 'vitest';
import { localAnswer, localModels } from './localOllama';

afterEach(() => vi.unstubAllGlobals());
describe('local Ollama connection', () => {
  it('rejects remote models', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ok:true,json:async()=>({
      models:[{name:'qwen2.5:3b',remote_host:'https://example.com'}]
    })}));
    expect(await localModels()).toEqual([]);
  });
  it('sends an answer request only to loopback without credentials', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ok:true,json:async()=>({message:{content:'Draft'}})});
    vi.stubGlobal('fetch', fetchMock);
    expect(await localAnswer('qwen2.5:3b','Hello')).toBe('Draft');
    expect(fetchMock.mock.calls[0][0]).toBe('http://127.0.0.1:11434/api/chat');
    expect(fetchMock.mock.calls[0][1].credentials).toBe('omit');
  });
});

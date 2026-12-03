// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ChatWorkspace from './ChatWorkspace';
import { api } from '../api';

vi.mock('../api', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));

const get = vi.mocked(api.get);
const post = vi.mocked(api.post);

describe('chat workspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    get.mockResolvedValue({ data: [] } as any);
  });
  afterEach(() => cleanup());

  it('persists a conversation message and displays the executed account tool result', async () => {
    const conversation = { id: 'conv-1', title: 'New chat', createdAt: '2026-12-03T00:00:00Z', updatedAt: '2026-12-03T00:00:00Z' };
    const userMessage = { id: 'msg-u', role: 'USER', content: 'List my resumes', createdAt: '2026-12-03T00:00:00Z' };
    const assistantMessage = { id: 'msg-a', role: 'ASSISTANT', content: 'There are no resumes in your Resume Vault yet.', createdAt: '2026-12-03T00:00:01Z' };
    const tool = { id: 'tool-1', messageId: 'msg-a', toolName: 'list_resumes', status: 'SUCCEEDED', result: [], createdAt: '2026-12-03T00:00:01Z' };
    get.mockImplementation(async (path: string) => path === '/conversations/conv-1'
      ? { data: { conversation, messages: [userMessage, assistantMessage], toolExecutions: [tool] } } as any
      : { data: [] } as any);
    post.mockImplementation(async (path: string) => path === '/conversations'
      ? { data: conversation } as any
      : { data: { userMessage, assistantMessage, toolExecutions: [tool] } } as any);
    const user = userEvent.setup();
    render(<ChatWorkspace/>);
    await user.click(await screen.findByRole('button', { name: 'List my resumes' }));
    expect(post).toHaveBeenCalledWith('/conversations', {});
    expect(post).toHaveBeenCalledWith('/conversations/conv-1/messages', { content: 'List my resumes' });
    expect(await screen.findByText('There are no resumes in your Resume Vault yet.')).toBeTruthy();
    expect(screen.getByText('You')).toBeTruthy();
    expect(screen.getByText('ApplyPilot')).toBeTruthy();
    expect(screen.getByText('Used list resumes')).toBeTruthy();
  });

  it('shows a recoverable message when chat history cannot load', async () => {
    get.mockRejectedValueOnce(new Error('offline'));
    render(<ChatWorkspace/>);
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});

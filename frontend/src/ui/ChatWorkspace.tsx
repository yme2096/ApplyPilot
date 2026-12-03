import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { Copy, MessageSquarePlus, Pencil, Search, Send, Trash2 } from 'lucide-react';
import './chat.css';

type Conversation = { id: string; title: string; createdAt: string; updatedAt: string };
type Message = { id: string; role: 'USER' | 'ASSISTANT'; content: string; createdAt: string };
type ToolExecution = { id: string; messageId: string; toolName: string; status: string; result: unknown; createdAt: string };

const suggestions = ['Show my profile', 'List my resumes', 'Show saved jobs', 'Show my applications'];

export default function ChatWorkspace() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationId, setConversationId] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [executions, setExecutions] = useState<ToolExecution[]>([]);
  const [draft, setDraft] = useState('');
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  const loadConversations = async (selectLatest = false) => {
    try {
      const response = await api.get('/conversations');
      const rows = response.data as Conversation[];
      setConversations(rows);
      if (selectLatest && rows.length) setConversationId(rows[0].id);
    } catch {
      setError('Chat history could not be loaded. Retry in a moment.');
    }
  };

  useEffect(() => { void loadConversations(true); }, []);
  useEffect(() => {
    if (!conversationId) { setMessages([]); setExecutions([]); return; }
    let active = true;
    setBusy(true); setError('');
    api.get(`/conversations/${conversationId}`).then(({ data }) => {
      if (active) { setMessages(data.messages ?? []); setExecutions(data.toolExecutions ?? []); }
    }).catch(() => { if (active) setError('This conversation is unavailable. It may have been removed.'); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [conversationId]);
  useEffect(() => { if (endRef.current && typeof endRef.current.scrollIntoView === 'function') endRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, busy]);

  const visibleConversations = useMemo(() => conversations.filter(c => c.title.toLowerCase().includes(filter.toLowerCase())), [conversations, filter]);
  const newChat = async () => {
    try {
      const { data } = await api.post('/conversations', {});
      setConversations(current => [data, ...current]); setConversationId(data.id); setMessages([]); setExecutions([]); setError('');
    } catch { setError('Could not start a new conversation.'); }
  };

  const send = async (text = draft) => {
    const content = text.trim();
    if (!content || busy) return;
    setDraft(''); setError(''); setBusy(true);
    try {
      let id = conversationId;
      if (!id) {
        const created = await api.post('/conversations', {});
        id = created.data.id;
      }
      const { data } = await api.post(`/conversations/${id}/messages`, { content });
      setConversationId(id);
      setMessages(current => [...current, data.userMessage, data.assistantMessage]);
      setExecutions(current => [...current, ...(data.toolExecutions ?? [])]);
      await loadConversations();
    } catch (e: any) {
      setDraft(content);
      setError(e.response?.data?.message ?? 'The message was not saved. You can retry safely.');
    } finally { setBusy(false); }
  };

  const rename = async (conversation: Conversation) => {
    const title = window.prompt('Rename conversation', conversation.title);
    if (!title?.trim() || title.trim() === conversation.title) return;
    try { const { data } = await api.patch(`/conversations/${conversation.id}`, { title: title.trim() }); setConversations(rows => rows.map(row => row.id === data.id ? data : row)); }
    catch { setError('Conversation could not be renamed.'); }
  };

  const remove = async (conversation: Conversation) => {
    if (!window.confirm(`Delete chat “${conversation.title}”? This removes only conversation messages. Application and resume records are retained.`)) return;
    try { await api.delete(`/conversations/${conversation.id}`); setConversations(rows => rows.filter(row => row.id !== conversation.id)); if (conversationId === conversation.id) { setConversationId(''); setMessages([]); setExecutions([]); } }
    catch { setError('Conversation could not be deleted.'); }
  };

  const executionFor = (message: Message) => executions.filter(x => x.messageId === message.id && x.status === 'SUCCEEDED');
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); } catch { setError('Clipboard access is unavailable in this browser.'); } };

  return <div className="chat-workspace">
    <aside className="chat-history" aria-label="Chat history">
      <button className="button dark full" onClick={() => void newChat()}><MessageSquarePlus size={16}/> New chat</button>
      <label className="chat-search"><Search size={15}/><span className="sr-only">Search conversations</span><input value={filter} onChange={e => setFilter(e.target.value)} placeholder="Search chats" /></label>
      <div className="chat-history-list" role="list" aria-label="Conversations">
        {visibleConversations.length ? visibleConversations.map(c => <div className={`chat-history-row ${c.id === conversationId ? 'selected' : ''}`} key={c.id} role="listitem">
          <button className="chat-history-select" onClick={() => setConversationId(c.id)} aria-current={c.id === conversationId ? 'page' : undefined}>{c.title}</button>
          <button className="chat-mini-action" aria-label={`Rename ${c.title}`} onClick={() => void rename(c)}><Pencil size={13}/></button>
          <button className="chat-mini-action" aria-label={`Delete ${c.title}`} onClick={() => void remove(c)}><Trash2 size={13}/></button>
        </div>) : <p className="chat-history-empty">{filter ? 'No matching chats.' : 'Your conversations will appear here.'}</p>}
      </div>
      <p className="chat-privacy-note">Private to your account. Deleting a chat does not delete applications or resumes.</p>
    </aside>
    <section className="chat-main" aria-labelledby="chat-title">
      <header className="chat-heading"><div><div className="eyebrow">YOUR JOB SEARCH ASSISTANT</div><h2 id="chat-title">ApplyPilot chat</h2></div><span className="chat-mode"><i/> Connected · account tools</span></header>
      {error && <div role="alert" className="chat-error">{error}<button onClick={() => setError('')} aria-label="Dismiss error">×</button></div>}
      <div className="chat-transcript" aria-live="polite" aria-relevant="additions text">
        {!messages.length && <div className="chat-welcome"><span className="chat-welcome-mark">✦</span><h3>What would you like to work on?</h3><p>Ask about saved information. Chat currently runs account-scoped read tools; AI drafting and write actions are not enabled here yet.</p><div className="chat-suggestions">{suggestions.map(item => <button key={item} className="chat-suggestion" onClick={() => void send(item)} disabled={busy}>{item}</button>)}</div></div>}
        {messages.map(message => <article className={`chat-message ${message.role.toLowerCase()}`} key={message.id}>
          <div className="chat-message-label">{message.role === 'USER' ? 'You' : 'ApplyPilot'}</div>
          <p>{message.content}</p>
          {message.role === 'ASSISTANT' && <div className="chat-message-actions"><button onClick={() => void copy(message.content)} aria-label="Copy response"><Copy size={13}/> Copy</button></div>}
          {message.role === 'ASSISTANT' && executionFor(message).map(tool => <details className="chat-tool-result" key={tool.id}><summary>Used {tool.toolName.replaceAll('_', ' ')}</summary><pre>{JSON.stringify(tool.result, null, 2)}</pre></details>)}
        </article>)}
        {busy && <div className="chat-thinking" role="status"><span/> Checking your account data…</div>}
        <div ref={endRef}/>
      </div>
      {!messages.length && <div className="chat-safety">Resume and profile information is not sent to an external AI provider. Final applications are always submitted by you.</div>}
      <form className="chat-composer" onSubmit={e => { e.preventDefault(); void send(); }}>
        <label className="sr-only" htmlFor="chat-message">Message ApplyPilot</label>
        <textarea id="chat-message" value={draft} maxLength={4000} rows={2} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }} placeholder="Ask about your saved profile, resumes, jobs, or applications…" />
        <button className="button dark chat-send" type="submit" disabled={!draft.trim() || busy} aria-label="Send message"><Send size={16}/></button>
        <small>Enter to send · Shift+Enter for a new line</small>
      </form>
    </section>
  </div>;
}

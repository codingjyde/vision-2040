import { useCallback, useEffect, useState } from 'react';
import { ApiError, type ApiClient, type Conversation } from '../api/client';
import { AppShell } from '../components/chrome';
import { navigate } from '../router';

export function ConversationsList({ api, tasksUpdated }: { api: ApiClient; tasksUpdated?: boolean }) {
  const [conversations, setConversations] = useState<Conversation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      setConversations((await api.listConversations()).conversations);
    } catch (e) {
      if (e instanceof ApiError && e.category === 'unauthenticated') return; // client redirects
      setError(e instanceof Error ? e.message : 'Could not load conversations.');
    }
  }, [api]);

  useEffect(() => { void load(); }, [load]);

  async function create() {
    setCreating(true);
    try {
      const conversation = await api.createConversation('');
      navigate(`/conversations/${conversation.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create a conversation.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <AppShell current="conversations" tasksUpdated={tasksUpdated}>
      <div className="panel">
        <h1>Conversations</h1>
        <p className="note">Your private conversations with Erwin.</p>
        <p style={{ marginTop: '1rem' }}>
          <button className="button" type="button" onClick={() => void create()} disabled={creating}>
            New conversation
          </button>
        </p>
        {error ? <p role="alert" style={{ marginTop: '1rem' }}>{error}</p> : null}
        {conversations === null && !error ? <p className="note" style={{ marginTop: '1rem' }}>Loading…</p> : null}
        {conversations !== null && conversations.length === 0 ? (
          <p className="note" style={{ marginTop: '1rem' }}>No conversations yet. Start a new conversation to ask Erwin.</p>
        ) : null}
        {conversations !== null && conversations.length > 0 ? (
          <ul style={{ listStyle: 'none', padding: 0, marginTop: '1rem' }}>
            {conversations.map((c) => (
              <li key={c.id}>
                <a
                  className="conversation-link"
                  href={`/conversations/${encodeURIComponent(c.id)}`}
                  onClick={(event) => { event.preventDefault(); navigate(`/conversations/${encodeURIComponent(c.id)}`); }}
                >
                  {c.title || 'Untitled conversation'}
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </AppShell>
  );
}

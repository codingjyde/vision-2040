import { useEffect, useMemo, useRef, useState } from 'react';
import { createApiClient, type ApiClient } from './api/client';
import { useRoute } from './router';
import { SignIn } from './pages/SignIn';
import { ConversationsList } from './pages/Conversations';
import { ChatView } from './pages/Chat';

// Auth state is probed with the owner-only /api/conversations call. The
// server has no /me endpoint, so a successful probe means "signed in" and
// no account details are displayed. A 401 is handled by the client, which
// redirects to the sign-in screen.
export function App({ api: apiProp }: { api?: ApiClient }) {
  const { route } = useRoute();
  const defaultApi = useMemo(() => createApiClient(), []);
  const apiRef = useRef(apiProp ?? defaultApi);
  const api = apiRef.current;
  const [authed, setAuthed] = useState<boolean | null>(null);

  useEffect(() => {
    if (route.name === 'sign-in') { setAuthed(null); return; }
    let cancelled = false;
    void api.listConversations().then(
      () => { if (!cancelled) setAuthed(true); },
      () => { if (!cancelled) setAuthed(false); },
    );
    return () => { cancelled = true; };
  }, [api, route.name]);

  if (route.name === 'sign-in' || authed === false) return <SignIn />;
  if (authed === null) return <p className="note" style={{ padding: '2rem' }}>Checking your sign-in…</p>;
  if (route.name === 'conversations') return <ConversationsList api={api} />;
  return <ChatView api={api} conversationId={route.id as string} />;
}

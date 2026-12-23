import { useEffect, useMemo, useRef, useState } from 'react';
import { createApiClient, type ApiClient } from './api/client';
import { useRoute } from './router';
import { SignIn } from './pages/SignIn';
import { ConversationsList } from './pages/Conversations';
import { ChatView } from './pages/Chat';
import { DashboardPage } from './pages/Dashboard';
import { TasksPage } from './pages/Tasks';
import { APP_EVENTS_URL, connectEvents, isModelStatusValue, type ModelStatusValue } from './realtime/events';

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
  const [modelStatus, setModelStatus] = useState<ModelStatusValue | null>(null);
  const [tasksReloadKey, setTasksReloadKey] = useState(0);
  const [tasksUpdated, setTasksUpdated] = useState(false);

  useEffect(() => { if (route.name === 'tasks') setTasksUpdated(false); }, [route.name]);

  // App-wide SSE, connected once when authenticated. model.status updates
  // the Dashboard card; task.* events reload the Tasks iframe and set the
  // Tasks tab badge. The connection closes on unmount / sign-out
  // (ShellHeader also calls closeAllConnections).
  useEffect(() => {
    if (authed !== true) return undefined;
    const connection = connectEvents(APP_EVENTS_URL, {
      onEvent: (event) => {
        if (event.type === 'model.status') {
          // Gateway emits only {status}; validate against the allowlist.
          const status = event.data?.status;
          if (isModelStatusValue(status)) setModelStatus(status === 'unavailable' ? 'down' : status);
        } else if (event.type === 'task.created' || event.type === 'task.updated') {
          setTasksReloadKey((key) => key + 1);
          setTasksUpdated(true);
        }
      },
    });
    return () => connection.close();
  }, [authed]);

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
  if (route.name === 'dashboard') return <DashboardPage modelStatus={modelStatus} tasksUpdated={tasksUpdated} />;
  if (route.name === 'tasks') return <TasksPage reloadKey={tasksReloadKey} tasksUpdated={tasksUpdated} />;
  if (route.name === 'conversations') return <ConversationsList api={api} tasksUpdated={tasksUpdated} />;
  return <ChatView api={api} conversationId={route.id as string} tasksUpdated={tasksUpdated} />;
}

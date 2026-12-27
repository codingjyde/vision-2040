import { useEffect, useRef, useState } from 'react';
import { ApiError, type ApiClient, type Conversation, type ConversationGroup, type ResponseRecord } from '../api/client';
import { AppShell } from '../components/chrome';
import { Avatar } from '../components/Avatar';
import { CitationChip } from '../components/CitationChip';
import { navigate } from '../router';
import { connectEvents, conversationEventsUrl, type ErwinEvent } from '../realtime/events';
import { reconcilePendingOperations } from '../realtime/reconcile';

export type PendingPhase = 'queued' | 'thinking' | 'streaming';

interface PendingRequest {
  id: string;
  text: string;
  operationId: string | null;
  serverRequestId?: string;
  phase: PendingPhase;
  failed?: boolean;
  failureMessage?: string;
}

function failureMessageFor(category: string | undefined): string {
  if (category === 'provider_unavailable' || category === 'unavailable') {
    return 'Erwin could not answer this request. Please try again.';
  }
  return 'This request failed. Please try again.';
}

const POLL_DELAYS = [500, 1000, 2000, 3000];
const MAX_POLL_ATTEMPTS = 30;
const TRANSIENT_CATEGORIES = new Set(['provider_unavailable', 'unavailable', 'rate_limited']);
const TERMINAL_CATEGORIES = new Set(['unauthenticated', 'forbidden', 'not_found', 'validation', 'conflict', 'stale_revision']);

export function chatErrorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 401 || e.category === 'unauthenticated') return 'Please sign in to continue.';
    if (e.status === 403 || e.category === 'forbidden') return 'You do not have access to this. If you think this is a mistake, ask a host administrator.';
    if (e.status === 404 || e.category === 'not_found') return 'This conversation could not be found.';
    if (e.category === 'rate_limited') return 'You have sent too many requests. Please wait a moment and try again.';
    if (e.category === 'provider_unavailable' || e.category === 'unavailable') return 'Erwin is unavailable right now. Please try again shortly.';
    return e.message;
  }
  return 'Something went wrong. Please try again.';
}
const errorMessage = chatErrorMessage;

export function ResponseBubble({ response }: { response: ResponseRecord }) {
  return (
    <div className="response">
      <Avatar state="idle" />
      <div className="reply">
        <p className="byline">Erwin</p>
        <p>{response.text}</p>
        <p className="note" style={{ marginTop: '0.5rem' }}>
          Serving model: {response.servingModel}
          {response.degraded ? ' · Degraded response' : ''}
        </p>
        {response.citations.length > 0 ? (
          <p>
            {response.citations.map((citation) => (
              <CitationChip key={`${citation.documentId}-${citation.version ?? ''}`} citation={citation} />
            ))}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function ChatView({ api, conversationId, tasksUpdated }: { api: ApiClient; conversationId: string; tasksUpdated?: boolean }) {
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [groups, setGroups] = useState<ConversationGroup[]>([]);
  const [updatingGroup, setUpdatingGroup] = useState(false);
  const [responses, setResponses] = useState<ResponseRecord[]>([]);
  const [pending, setPending] = useState<PendingRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [outage, setOutage] = useState(false);
  const wasClosedRef = useRef(false);
  const wasOpenRef = useRef(false);
  const reconcileRef = useRef(reconcileAfterReconnect);
  useEffect(() => { reconcileRef.current = reconcileAfterReconnect; });
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [sseAvailable, setSseAvailable] = useState(false);
  const [features, setFeatures] = useState<Record<string, boolean> | null>(null); // null = not yet loaded: fail-closed
  const [featuresError, setFeaturesError] = useState(false);
  const maintenance = features?.maintenance_mode === true; // composer stays disabled while features === null
  const conversationsEnabled = features?.conversations_enabled === true;
  const sseEnabled = features?.sse_realtime === true;
  const composerDisabled = maintenance || !conversationsEnabled || sending;
  const sseAvailableRef = useRef(false);
  const connectionStateRef = useRef<'connecting' | 'open' | 'closed'>('connecting');
  const pollingRef = useRef(new Set<string>());
  const pendingRef = useRef<PendingRequest[]>([]);
  useEffect(() => { pendingRef.current = pending; }, [pending]);
  const handleEventRef = useRef(handleEvent);
  useEffect(() => { handleEventRef.current = handleEvent; });
  const pollRef = useRef(poll);
  useEffect(() => { pollRef.current = poll; });
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    void (async () => {
      try {
        const data = await api.getConversation(conversationId);
        if (!cancelled && mounted.current) { setConversation(data.conversation); setResponses(data.responses); }
      } catch (e) {
        if (!cancelled && mounted.current && !(e instanceof ApiError && e.category === 'unauthenticated')) setError(errorMessage(e));
      }
    })();
    void api.getFeatures?.().then((d) => { if (mounted.current) setFeatures(Object.fromEntries(d.features.map((f) => [f.key, f.enabled]))); }).catch(() => { if (mounted.current) setFeaturesError(true); }); // keep features null (fail-closed) on error
    void api.listConversationGroups?.().then((d) => { if (!cancelled && mounted.current) setGroups(d.groups); }).catch(() => undefined);
    const pendingTimers = timers.current;
    return () => { cancelled = true; mounted.current = false; pendingTimers.forEach(clearTimeout); timers.current = []; };
  }, [api, conversationId]);

  // Confirmation retry: the server now persists the terminal state before
  // publishing, but a 'running' read or transient error can still race the
  // event. Retry with bounded backoff regardless of SSE availability; on
  // exhaustion mark the pending failed.
  async function confirmFromOperation(requestId: string, operationId: string, expectFailure: boolean): Promise<void> {
    const delays = [400, 800, 1600, 3200, 6400];
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      if (!mounted.current) return;
      try {
        const operation = await api.getOperation(operationId);
        if (!mounted.current) return;
        if (operation.status === 'completed' && operation.response) {
          if (expectFailure) { pollingRef.current.delete(requestId); markFailed(requestId, failureMessageFor(operation.errorCategory)); return; }
          pollingRef.current.delete(requestId);
          setPending((current) => current.filter((p) => p.id !== requestId));
          setResponses((current) => (current.some((r) => r.id === operation.response?.id) ? current : [...current, operation.response as ResponseRecord]));
          return;
        }
        if (operation.status === 'failed') {
          pollingRef.current.delete(requestId);
          markFailed(requestId, failureMessageFor(operation.errorCategory));
          return;
        }
        // 'running' (or other non-terminal): fall through to retry.
      } catch (e) {
        if (!mounted.current) return;
        if (e instanceof ApiError && TERMINAL_CATEGORIES.has(e.category)) {
          pollingRef.current.delete(requestId);
          markFailed(requestId, errorMessage(e));
          return;
        }
      }
      if (attempt < delays.length) await new Promise((resolve) => { timers.current.push(setTimeout(resolve, delays[attempt])); });
    }
    if (mounted.current) {
      pollingRef.current.delete(requestId);
      markFailed(requestId, 'This request failed. Please try again.');
    }
  }

  async function completeFromOperation(requestId: string, operationId: string): Promise<void> {
    void confirmFromOperation(requestId, operationId, false);
  }

  async function failFromOperation(requestId: string, operationId: string | null): Promise<void> {
    if (!mounted.current) return;
    pollingRef.current.delete(requestId);
    if (!operationId) {
      markFailed(requestId, 'This request failed. Please try again.');
      return;
    }
    void confirmFromOperation(requestId, operationId, true);
  }

  // A failed request keeps its text in the composer so it can be retried
  // without retyping. The server assigns a new idempotency key per submit
  // unless one is supplied, so retrying sends the same draft afresh.
  function restoreDraft(text: string): void {
    setDraft((current) => current || text);
  }

  function markFailed(requestId: string, message: string): void {
    const failed = pendingRef.current.find((p) => p.id === requestId);
    if (failed) restoreDraft(failed.text);
    setPending((current) => current.map((p) => p.id === requestId ? { ...p, failed: true, failureMessage: message } : p));
  }

  async function reconcileAfterReconnect(): Promise<void> {
    const snapshot = pendingRef.current.filter((p) => !p.failed && p.operationId);
    if (!snapshot.length) return;
    const { conversation: fresh, outcomes } = await reconcilePendingOperations(api, conversationId, snapshot);
    if (!mounted.current) return;
    if (fresh) { setConversation(fresh.conversation); setResponses(fresh.responses); }
    for (const outcome of outcomes) {
      if (outcome.kind === 'completed') {
        setPending((current) => current.filter((p) => p.id !== outcome.pendingId));
        setResponses((current) => (current.some((r) => r.id === outcome.response.id) ? current : [...current, outcome.response]));
      } else if (outcome.kind === 'failed') {
        markFailed(outcome.pendingId, failureMessageFor(outcome.operation.errorCategory));
      }
    }
  }

  function handleEvent(event: ErwinEvent): void {
    if (!mounted.current || event.conversationId !== conversationId) return;
    // SSE events carry server ids: match by operationId, then server requestId.
    const found = pendingRef.current.find((p) => (event.operationId && p.operationId === event.operationId)
      || (event.requestId && p.serverRequestId === event.requestId));
    if (!found) return;
    const target = found.id;
    if (event.type === 'request.queued') {
      setPending((current) => current.map((p) => p.id === target ? { ...p, phase: 'queued' as PendingPhase } : p));
    } else if (event.type === 'request.thinking') {
      setPending((current) => current.map((p) => p.id === target ? { ...p, phase: 'thinking' as PendingPhase } : p));
    } else if (event.type === 'response.delta') {
      // Metadata only ({sequence, chars}): signal streaming, never render text.
      setPending((current) => current.map((p) => p.id === target ? { ...p, phase: 'streaming' as PendingPhase } : p));
    } else if (event.type === 'response.completed') {
      const opId = event.operationId ?? found.operationId;
      if (opId) void completeFromOperation(target, opId);
    } else if (event.type === 'response.failed') {
      void failFromOperation(target, event.operationId ?? found.operationId ?? null);
    }
  }

  // SSE-first: connect the thread stream. When it drops, fall back to the
  // chunk-1 polling for in-flight requests only.
  useEffect(() => {
    if (!sseEnabled) { connectionStateRef.current = 'closed'; setSseAvailable(false); return; }
    const connection = connectEvents(conversationEventsUrl(conversationId), {
      onEvent: (event) => handleEventRef.current(event),
      onConnectionState: (state) => {
        const previous = connectionStateRef.current;
        connectionStateRef.current = state;
        if (state === 'open') {
          wasOpenRef.current = true;
          setOutage(false);
          // Reconcile after ANY reconnect transition, including connecting -> open.
          if (wasClosedRef.current || previous === 'connecting') { wasClosedRef.current = false; void reconcileRef.current(); }
        }
        if (state === 'closed') {
          wasClosedRef.current = true;
          // Only a drop after a successful connection is an outage; an
          // initially-disabled stream must not raise the banner.
          if (wasOpenRef.current) { wasOpenRef.current = false; setOutage(true); }
          // Definitively down: poll pending requests with an operation.
          for (const p of [...pendingRef.current]) {
            if (!p.failed && p.operationId && !pollingRef.current.has(p.id)) {
              pollingRef.current.add(p.id);
              void pollRef.current(p.operationId, p.id, 0);
            }
          }
        }
      },
      onAvailableChange: (available) => {
        sseAvailableRef.current = available;
        setSseAvailable(available);
      },
    });
    return () => connection.close();
  }, [conversationId, sseEnabled]);

  function schedulePoll(operationId: string, requestId: string, attempt: number): void {
    // Bounded fallback poll stays active while SSE appears open: an open
    // stream can silently miss events. Stops on terminal status or deadline.
    if (!mounted.current || attempt >= MAX_POLL_ATTEMPTS) { pollingRef.current.delete(requestId); return; }
    const delay = POLL_DELAYS[Math.min(attempt, POLL_DELAYS.length - 1)];
    timers.current.push(setTimeout(() => { if (mounted.current) void poll(operationId, requestId, attempt + 1); }, delay));
  }

  async function poll(operationId: string, requestId: string, attempt: number): Promise<void> {
    if (!mounted.current) return;
    try {
      const operation = await api.getOperation(operationId);
      if (!mounted.current) return;
      if (operation.status === 'completed' && operation.response) {
        pollingRef.current.delete(requestId);
        setPending((current) => current.filter((p) => p.id !== requestId));
        setResponses((current) => (current.some((r) => r.id === operation.response?.id) ? current : [...current, operation.response as ResponseRecord]));
        return;
      }
      if (operation.status === 'failed') {
        pollingRef.current.delete(requestId);
        markFailed(requestId, failureMessageFor(operation.errorCategory));
        return;
      }
      schedulePoll(operationId, requestId, attempt + 1);
    } catch (e) {
      if (!mounted.current) return;
      if (e instanceof ApiError && TERMINAL_CATEGORIES.has(e.category)) {
        pollingRef.current.delete(requestId);
        markFailed(requestId, errorMessage(e));
        return;
      }
      if (e instanceof ApiError && !TRANSIENT_CATEGORIES.has(e.category)) {
        // Non-transient, non-terminal (e.g. internal): do not spin forever.
        pollingRef.current.delete(requestId);
        markFailed(requestId, errorMessage(e));
        return;
      }
      schedulePoll(operationId, requestId, attempt + 1);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || composerDisabled) return;
    setSending(true);
    setError(null);
    const requestId = crypto.randomUUID();
    setPending((current) => [...current, { id: requestId, text, operationId: null, phase: 'queued' }]);
    setDraft('');
    try {
      const accepted = await api.sendRequest(conversationId, text);
      if (!mounted.current) return;
      if (accepted.operationId) {
        setPending((current) => current.map((p) => p.id === requestId ? { ...p, operationId: accepted.operationId, serverRequestId: accepted.requestId } : p));
        // Bounded status poll runs regardless of SSE state; stops on terminal.
        if (!pollingRef.current.has(requestId)) {
          pollingRef.current.add(requestId);
          void poll(accepted.operationId, requestId, 0);
        }
      } else {
        markFailed(requestId, 'Erwin accepted the request but returned no operation to track.');
      }
    } catch (e) {
      setPending((current) => current.filter((p) => p.id !== requestId));
      // Never accept then drop the text: restore the draft on any failure
      // (including a rejected submit) so the user can retry.
      restoreDraft(text);
      if (e instanceof ApiError && TRANSIENT_CATEGORIES.has(e.category)) setOutage(true);
      setError(errorMessage(e));
    } finally {
      setSending(false);
    }
  }

  async function exportConversation() {
    try {
      const data = await api.exportConversation(conversationId);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `conversation-${conversationId}.json`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function moveToGroup(nextGroupId: string) {
    if (updatingGroup) return;
    setUpdatingGroup(true);
    setError(null);
    try {
      const updated = await api.updateConversation(conversationId, { groupId: nextGroupId || null });
      if (mounted.current) setConversation(updated);
    } catch (e) {
      if (mounted.current && !(e instanceof ApiError && e.category === 'unauthenticated')) setError(errorMessage(e));
    } finally {
      if (mounted.current) setUpdatingGroup(false);
    }
  }

  async function deleteConversation() {
    try {
      await api.deleteConversation(conversationId);
      navigate('/conversations');
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <AppShell current="conversations" tasksUpdated={tasksUpdated}>
      <div className="panel advisor-panel">
        <h1>{conversation?.title || 'Conversation'}</h1>
        <p style={{ marginTop: '1rem', display: 'flex', gap: '0.65rem', flexWrap: 'wrap', alignItems: 'center' }}>
          {groups.length > 0 ? (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontWeight: 500 }}>
              <span>Group</span>
              <select
                className="conv-move-select"
                aria-label="Conversation group"
                value={conversation?.groupId ?? ''}
                disabled={updatingGroup}
                onChange={(e) => void moveToGroup(e.target.value)}
              >
                <option value="">Ungrouped Conversations</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>{g.name}</option>
                ))}
              </select>
            </label>
          ) : null}
          <button className="button secondary" type="button" onClick={() => void exportConversation()}>Export as JSON</button>
          {confirmingDelete ? (
            <>
              <button className="button" type="button" onClick={() => void deleteConversation()}>Confirm delete</button>
              <button className="button secondary" type="button" onClick={() => setConfirmingDelete(false)}>Cancel</button>
            </>
          ) : (
            <button className="button secondary" type="button" onClick={() => setConfirmingDelete(true)}>Delete conversation</button>
          )}
        </p>
        {error ? <p role="alert" style={{ marginTop: '1rem' }}>{error}</p> : null}
        {outage ? <p role="alert" style={{ marginTop: '1rem' }}>Connection lost. Retrying; your draft is kept. If this persists, please try again shortly.</p> : null}
        {featuresError ? <p role="alert" style={{ marginTop: '1rem' }}>Could not load feature status. Features are disabled until this loads.</p> : null}
        {maintenance && !featuresError ? <p role="alert" style={{ marginTop: '1rem' }}>Maintenance mode: the app is read-only. Mutations are blocked.</p> : null}
        {!conversationsEnabled ? <p role="alert" style={{ marginTop: '1rem' }}>New requests are disabled.</p> : null}
        <div className="thread" style={{ marginTop: '1.5rem' }} aria-live="polite">
          {pending.map((p) => (
            <div key={p.id} className="pending-request">
              <p className="request">{p.text}</p>
              {p.failed ? (
                <p className="note pending-status" role="alert">{p.failureMessage ?? 'This request failed. Please try again.'}</p>
              ) : (
              <p className="note pending-status">
                <Avatar state={p.phase === 'thinking' ? 'thinking' : p.phase === 'streaming' ? 'streaming' : 'idle'} size={20} />
                {p.phase === 'queued' ? 'Queued — waiting for Erwin…'
                  : p.phase === 'thinking' ? 'Erwin is thinking…'
                  : 'Erwin is writing a response…'}
              </p>
              )}
            </div>
          ))}
          {responses.map((r) => <ResponseBubble key={r.id} response={r} />)}
          {pending.filter((p) => !p.failed && p.phase === 'queued').length > 0 && sseAvailable
            ? <p className="note">Connected — updates arrive live.</p> : null}
          {responses.length === 0 && pending.length === 0 ? (
            <p className="note">No messages yet. Ask Erwin a question below.</p>
          ) : null}
        </div>
        <form className="compose" style={{ marginTop: '1.5rem' }} onSubmit={(e) => void submit(e)}>
          <label htmlFor="composer">Ask Erwin</label>
          <div className="fields">
            <textarea
              id="composer"
              rows={3}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              disabled={composerDisabled}
              placeholder="Ask about Vision 2040…"
            />
            <button className="button" type="submit" disabled={composerDisabled || !draft.trim()}>Send</button>
          </div>
          <p className="note">Enter sends. Shift + Enter adds a new line.</p>
        </form>
      </div>
    </AppShell>
  );
}

import { useEffect, useRef, useState } from 'react';
import { ApiError, formatModelLabel, type ApiClient, type Citation, type ContextUsage, type Conversation, type ConversationAttachmentMeta, type ConversationCompaction, type ConversationGroup, type RequestRecord, type ResponseRecord } from '../api/client';
import { AppShell } from '../components/chrome';
import { Avatar } from '../components/Avatar';
import { UserAvatar } from '../components/UserAvatar';
import { CitationChip } from '../components/CitationChip';
import { Markdown } from '../components/Markdown';
import { SlashMenu, type SlashCommand } from '../components/SlashMenu';
import { SourcePreviewDrawer } from '../components/SourcePreviewDrawer';
import { DraftActionDialog } from '../components/DraftActionDialog';
import { navigate } from '../router';
import { connectEvents, conversationEventsUrl, type ErwinEvent } from '../realtime/events';
import { reconcilePendingOperations } from '../realtime/reconcile';
import { captureReadState, loadReadState, restoreReadState, saveReadState } from './read-state';

export type PendingPhase = 'queued' | 'thinking' | 'streaming';

type PendingBranchHandoff = { text: string; autoSend: boolean };
const pendingBranchPrompts = new Map<string, PendingBranchHandoff>();

interface PendingRequest {
  id: string;
  text: string;
  operationId: string | null;
  serverRequestId?: string;
  phase: PendingPhase;
  streamText?: string;
  lastDeltaSeq?: number;
  failed?: boolean;
  failureMessage?: string;
}

function failureMessageFor(category: string | undefined): string {
  if (category === 'cancelled') return 'Generation stopped.';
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

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);
  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API unavailable (non-secure context or denied).
    }
  }
  return (
    <button
      type="button"
      className={`chat-copy-btn${copied ? ' is-copied' : ''}`}
      aria-label={copied ? 'Copied' : label}
      title={copied ? 'Copied' : label}
      onClick={() => void handleCopy()}
    >
      {copied ? (
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </svg>
      )}
    </button>
  );
}

function safeHttpUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function ResponseBubble({
  response,
  onRegenerate,
  onSelectCitation,
  onCreateDraft,
  draftsEnabled,
  disabled,
  isLatest = true,
}: {
  response: ResponseRecord;
  onRegenerate?: () => void;
  onSelectCitation?: (citation: Citation) => void;
  onCreateDraft?: (response: ResponseRecord) => void;
  draftsEnabled?: boolean;
  disabled?: boolean;
  isLatest?: boolean;
}) {
  const withheldText = response.servingModel === 'none'
    ? 'No authorised source evidence was found for this question.'
    : 'This response is withheld because you no longer have access to its cited sources.';
  const displayText = response.withheld || response.text === null ? withheldText : response.text;
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const sourcesRef = useRef<HTMLDivElement | null>(null);
  const uniqueCitations = (() => {
    const seen = new Set<string>();
    const out: { citation: Citation; index: number }[] = [];
    for (let i = 0; i < response.citations.length; i++) {
      const c = response.citations[i]!;
      const key = `${c.documentId}\0${c.version ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ citation: c, index: i + 1 });
    }
    return out;
  })();
  const safeWebSources = (response.webSources ?? [])
    .map((s) => ({ title: s.title, url: safeHttpUrl(s.url) }))
    .filter((s): s is { title: string; url: string } => Boolean(s.url));
  const totalSources = uniqueCitations.length + safeWebSources.length;

  useEffect(() => {
    if (!sourcesOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSourcesOpen(false);
    };
    const onPointer = (e: MouseEvent) => {
      if (sourcesRef.current && !sourcesRef.current.contains(e.target as Node)) {
        setSourcesOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
    };
  }, [sourcesOpen]);

  return (
    <div
      className={`response chat-response${isLatest ? ' is-latest' : ''}${sourcesOpen ? ' has-sources-open' : ''}`}
      data-response-id={response.id}
    >
      <Avatar state="idle" size={32} />
      <div className="reply chat-reply">
        <p className="byline chat-byline">
          <span>Erwin</span>
        </p>
        {response.withheld || response.text === null ? (
          <p className="chat-reply-text note">{displayText}</p>
        ) : (
          <div className="chat-reply-text">
            <Markdown text={response.text} citations={response.citations} onSelectCitation={onSelectCitation ? (c) => onSelectCitation(c) : undefined} />
          </div>
        )}
        <div className="chat-response-foot">
          {response.createdAt ? <span className="chat-time">{formatClock(response.createdAt)}</span> : null}
          {!response.withheld ? (
            <div className="chat-sources-wrap" ref={sourcesRef}>
              <button
                type="button"
                className="chat-copy-btn chat-sources-toggle"
                title={totalSources > 0 ? `Sources (${totalSources}) & model` : 'Model details'}
                aria-label="Sources and model details"
                aria-expanded={sourcesOpen}
                aria-haspopup="dialog"
                onClick={() => setSourcesOpen((v) => !v)}
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="8" cy="8" r="6" />
                  <path d="M8 7.25V11" />
                  <circle cx="8" cy="5" r="0.6" fill="currentColor" stroke="none" />
                </svg>
              </button>
              {sourcesOpen ? (
                <div className="chat-sources-popover" role="dialog" aria-label="Sources and model details">
                  <div className="chat-sources-popover-section">
                    <p className="note chat-sources-popover-heading">Model</p>
                    <p className="note chat-model-note">Serving model: {response.servingModel}</p>
                  </div>
                  {uniqueCitations.length > 0 ? (
                    <div className="chat-sources-popover-section">
                      <p className="note chat-sources-popover-heading">Repository sources</p>
                      <div className="chat-sources-popover-list">
                        {uniqueCitations.map(({ citation, index }) => (
                          <CitationChip
                            key={`${citation.documentId}-${citation.version ?? ''}`}
                            citation={citation}
                            index={index}
                            onOpen={onSelectCitation ? (c) => {
                              setSourcesOpen(false);
                              onSelectCitation(c);
                            } : undefined}
                          />
                        ))}
                      </div>
                    </div>
                  ) : null}
                  {safeWebSources.length > 0 ? (
                    <div className="chat-sources-popover-section">
                      <p className="note chat-sources-popover-heading">External web sources</p>
                      <div className="chat-sources-popover-list">
                        {safeWebSources.map((source) => (
                          <span key={source.url} className="citation-chip web-source-chip">
                            <a href={source.url} target="_blank" rel="noreferrer noopener">
                              {source.title || source.url}
                            </a>
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
          {response.text && !response.withheld ? <CopyButton text={response.text} label="Copy response" /> : null}
          {onRegenerate ? (
            <button
              type="button"
              className="chat-copy-btn"
              title="Regenerate response"
              aria-label="Regenerate response"
              onClick={onRegenerate}
              disabled={disabled}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M13 8a5 5 0 1 1-1.46-3.54" />
                <path d="M13 2.5v3h-3" />
              </svg>
            </button>
          ) : null}
          {onCreateDraft && response.text && !response.withheld && response.servingModel !== 'none' ? (
            <button
              type="button"
              className="chat-action-btn"
              disabled={!draftsEnabled || disabled}
              title={draftsEnabled ? 'Create a Decision Draft from this reply' : 'Decision drafts are currently disabled'}
              onClick={() => onCreateDraft(response)}
            >
              Create Decision Draft
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function formatClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

export function ChatView({ api, conversationId, tasksUpdated }: { api: ApiClient; conversationId: string; tasksUpdated?: boolean }) {
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [allConversations, setAllConversations] = useState<Conversation[]>([]);
  const [groups, setGroups] = useState<ConversationGroup[]>([]);
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [updatingGroup, setUpdatingGroup] = useState(false);
  const [renamingTitle, setRenamingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [savingTitle, setSavingTitle] = useState(false);
  const [editingRequestId, setEditingRequestId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [cancellingOpId, setCancellingOpId] = useState<string | null>(null);
  const [compaction, setCompaction] = useState<ConversationCompaction | null>(null);
  const [contextUsage, setContextUsage] = useState<ContextUsage | null>(null);
  const [attachments, setAttachments] = useState<ConversationAttachmentMeta[]>([]);
  const [attachClass, setAttachClass] = useState<'team' | 'workstream'>('team');
  const [dragOver, setDragOver] = useState(false);
  const [compacting, setCompacting] = useState(false);
  const [helpText, setHelpText] = useState<string | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [previewCitation, setPreviewCitation] = useState<Citation | null>(null);
  const [draftTarget, setDraftTarget] = useState<{ requestId: string; title: string; content: string } | null>(null);
  const overlayOpenRef = useRef(false);
  useEffect(() => { overlayOpenRef.current = Boolean(previewCitation || draftTarget); }, [previewCitation, draftTarget]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const activeConvIdRef = useRef(conversationId);
  useEffect(() => { activeConvIdRef.current = conversationId; }, [conversationId]);
  const slashOpenRef = useRef(false);
  const [responses, setResponses] = useState<ResponseRecord[]>([]);
  const [savedRequests, setSavedRequests] = useState<RequestRecord[]>([]);
  const [pending, setPending] = useState<PendingRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [outage, setOutage] = useState(false);
  const wasClosedRef = useRef(false);
  const wasOpenRef = useRef(false);
  const reconcileRef = useRef(reconcileAfterReconnect);
  useEffect(() => { reconcileRef.current = reconcileAfterReconnect; });
  const [draft, setDraft] = useState('');
  const [webSearchOptIn, setWebSearchOptIn] = useState(false);
  const [sending, setSending] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [sseAvailable, setSseAvailable] = useState(false);
  const [features, setFeatures] = useState<Record<string, boolean> | null>(null); // null = not yet loaded: fail-closed
  const [featuresError, setFeaturesError] = useState(false);
  const [configuredModel, setConfiguredModel] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<{ displayName: string; avatarUrl: string | null } | null>(null);
  const [queuedBranchPrompt, setQueuedBranchPrompt] = useState<string | null>(null);
  const maintenance = features?.maintenance_mode === true; // composer stays disabled while features === null
  const conversationsEnabled = features?.conversations_enabled === true;
  const sseEnabled = features?.sse_realtime === true;
  const webSearchFlagEnabled = features?.web_search === true;
  const decisionDraftsEnabled = features?.decision_drafts === true;
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const isArchived = Boolean(conversation?.archivedAt);
  const composerDisabled = maintenance || !conversationsEnabled || sending || isArchived;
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
  const chatBodyRef = useRef<HTMLDivElement | null>(null);
  const restoredForConvRef = useRef<string | null>(null);
  const branchScrollOverrideRef = useRef(false);
  const saveScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [scrollToBottomSeq, setScrollToBottomSeq] = useState(0);
  const [scrollToResponse, setScrollToResponse] = useState<{ id: string; seq: number } | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (scrollToBottomSeq === 0) return;
    const frame = requestAnimationFrame(() => {
      const el = chatBodyRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [scrollToBottomSeq]);
  useEffect(() => {
    if (!scrollToResponse) return;
    const frame = requestAnimationFrame(() => {
      const container = chatBodyRef.current;
      if (!container) return;
      const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(scrollToResponse.id) : scrollToResponse.id.replace(/"/g, '\\"');
      const el = container.querySelector<HTMLElement>(`[data-response-id="${escaped}"]`);
      if (!el) return;
      const containerRect = container.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const elTopInScroll = container.scrollTop + (elRect.top - containerRect.top);
      const padding = 24;
      if (elRect.height >= container.clientHeight - padding) {
        container.scrollTop = Math.max(0, elTopInScroll - padding);
      } else if (elRect.bottom > containerRect.bottom) {
        container.scrollTop = Math.max(0, elTopInScroll + elRect.height - container.clientHeight + padding);
      } else if (elRect.top < containerRect.top) {
        container.scrollTop = Math.max(0, elTopInScroll - padding);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [scrollToResponse]);

  useEffect(() => {
    mounted.current = true;
    setCompacting(false);
    let cancelled = false;
    void (async () => {
      try {
        const data = await api.getConversation(conversationId);
        if (!cancelled && mounted.current) {
          setConversation(data.conversation);
          setResponses(data.responses);
          setSavedRequests(data.requests ?? []);
          setCompaction(data.compaction ?? null);
          setContextUsage(data.contextUsage ?? null);
          setAttachments(data.attachments ?? []);
          let handoff: PendingBranchHandoff | null = pendingBranchPrompts.get(conversationId) ?? null;
          try {
            const stored = sessionStorage.getItem(`erwin:pendingPrompt:${conversationId}`);
            if (!handoff && stored) {
              try {
                const parsed = JSON.parse(stored) as Partial<PendingBranchHandoff>;
                if (typeof parsed.text === 'string') {
                  handoff = { text: parsed.text, autoSend: parsed.autoSend === true };
                }
              } catch {
                handoff = { text: stored, autoSend: true };
              }
            }
          } catch { /* ignore storage errors */ }
          if (handoff && !handoff.autoSend) {
            pendingBranchPrompts.delete(conversationId);
            try { sessionStorage.removeItem(`erwin:pendingPrompt:${conversationId}`); } catch { /* ignore storage errors */ }
            if (handoff.text.trim()) setDraft(handoff.text);
            branchScrollOverrideRef.current = true;
            setScrollToBottomSeq((n) => n + 1);
            requestAnimationFrame(() => document.getElementById('composer')?.focus());
            setQueuedBranchPrompt(null);
          } else {
            setQueuedBranchPrompt(handoff && handoff.text.trim() ? handoff.text.trim() : null);
          }
        }
      } catch (e) {
        if (!cancelled && mounted.current && !(e instanceof ApiError && e.category === 'unauthenticated')) setError(errorMessage(e));
      }
    })();
    void api.getFeatures?.().then((d) => { if (mounted.current) setFeatures(Object.fromEntries(d.features.map((f) => [f.key, f.enabled]))); }).catch(() => { if (mounted.current) setFeaturesError(true); }); // keep features null (fail-closed) on error
    void api.listConversationGroups?.().then((d) => { if (!cancelled && mounted.current) setGroups(d.groups); }).catch(() => undefined);
    void api.listConversations?.().then((d) => { if (!cancelled && mounted.current) setAllConversations(d.conversations); }).catch(() => undefined);
    void api.getMe?.().then((me) => {
      if (cancelled || !mounted.current) return;
      if (me.chatModel) setConfiguredModel(me.chatModel);
      const name = me.displayName || me.email;
      if (name) setCurrentUser({ displayName: name, avatarUrl: me.avatarUrl ?? null });
    }).catch(() => undefined);
    const pendingTimers = timers.current;
    return () => { cancelled = true; mounted.current = false; pendingTimers.forEach(clearTimeout); timers.current = []; };
  }, [api, conversationId]);

  // Restore last viewing position once per loaded conversation (branch handoff wins).
  useEffect(() => {
    restoredForConvRef.current = null;
    branchScrollOverrideRef.current = false;
    setArchiving(false);
  }, [conversationId]);

  useEffect(() => {
    if (!conversation || conversation.id !== conversationId) return;
    if (restoredForConvRef.current === conversationId) return;
    const frame = requestAnimationFrame(() => {
      const container = chatBodyRef.current;
      if (!container) return;
      restoredForConvRef.current = conversationId;
      if (branchScrollOverrideRef.current) {
        container.scrollTop = container.scrollHeight;
        return;
      }
      const saved = loadReadState(conversationId);
      if (saved) restoreReadState(container, saved);
    });
    return () => cancelAnimationFrame(frame);
  }, [conversation, conversationId, savedRequests.length, responses.length]);

  useEffect(() => {
    const container = chatBodyRef.current;
    if (!container) return;
    const flush = () => {
      if (restoredForConvRef.current !== conversationId) return;
      saveReadState(conversationId, captureReadState(container));
    };
    const onScroll = () => {
      if (restoredForConvRef.current !== conversationId) return;
      if (saveScrollTimerRef.current) clearTimeout(saveScrollTimerRef.current);
      saveScrollTimerRef.current = setTimeout(flush, 350);
    };
    container.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', flush);
    return () => {
      container.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', flush);
      if (saveScrollTimerRef.current) {
        clearTimeout(saveScrollTimerRef.current);
        saveScrollTimerRef.current = null;
      }
      flush();
    };
  }, [conversationId]);

  useEffect(() => {
    if (!queuedBranchPrompt || composerDisabled || !conversation || conversation.id !== conversationId) return;
    const text = queuedBranchPrompt;
    setQueuedBranchPrompt(null);
    pendingBranchPrompts.delete(conversationId);
    try { sessionStorage.removeItem(`erwin:pendingPrompt:${conversationId}`); } catch { /* ignore storage errors */ }
    void sendPromptText(text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedBranchPrompt, composerDisabled, conversation, conversationId]);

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
          promoteCompletedRequest(requestId, operation.response as ResponseRecord);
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
  async function refreshContextUsage(targetConvId: string): Promise<void> {
    try {
      const data = await api.getConversation(targetConvId);
      if (mounted.current && activeConvIdRef.current === targetConvId && data.contextUsage !== undefined) {
        setContextUsage(data.contextUsage ?? null);
      }
    } catch { /* non-fatal */ }
  }

  function promoteCompletedRequest(pendingId: string, response: ResponseRecord): void {
    const completed = pendingRef.current.find((p) => p.id === pendingId);
    if (completed) {
      setSavedRequests((current) => (
        current.some((r) => r.id === response.requestId)
          ? current
          : [...current, { id: response.requestId, conversationId, text: completed.text, idempotencyKey: completed.id, createdAt: response.createdAt }]
      ));
    }
    setPending((current) => current.filter((p) => p.id !== pendingId));
    setResponses((current) => (current.some((r) => r.id === response.id) ? current : [...current, response]));
    setScrollToResponse((prev) => ({ id: response.id, seq: (prev?.seq ?? 0) + 1 }));
    void refreshContextUsage(conversationId);
  }

  function restoreDraft(text: string): void {
    setDraft((current) => current || text);
  }

  function markFailed(requestId: string, message: string): void {
    const failed = pendingRef.current.find((p) => p.id === requestId);
    if (failed) restoreDraft(failed.text);
    setPending((current) => current.map((p) => p.id === requestId ? { ...p, failed: true, failureMessage: message, streamText: undefined, lastDeltaSeq: undefined } : p));
  }

  async function reconcileAfterReconnect(): Promise<void> {
    const snapshot = pendingRef.current.filter((p) => !p.failed && p.operationId);
    if (!snapshot.length) return;
    const { conversation: fresh, outcomes } = await reconcilePendingOperations(api, conversationId, snapshot);
    if (!mounted.current) return;
    if (fresh) { setConversation(fresh.conversation); setResponses(fresh.responses); }
    for (const outcome of outcomes) {
      if (outcome.kind === 'completed') {
        promoteCompletedRequest(outcome.pendingId, outcome.response);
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
    if (!found || found.failed) return;
    const target = found.id;
    if (event.type === 'request.queued') {
      setPending((current) => current.map((p) => p.id === target ? { ...p, phase: 'queued' as PendingPhase } : p));
    } else if (event.type === 'request.thinking') {
      setPending((current) => current.map((p) => p.id === target ? { ...p, phase: 'thinking' as PendingPhase } : p));
    } else if (event.type === 'response.delta') {
      const deltaText = typeof event.data?.text === 'string' ? event.data.text : '';
      const deltaSeq = typeof event.data?.sequence === 'number' ? event.data.sequence : undefined;
      setPending((current) => current.map((p) => {
        if (p.id !== target) return p;
        if (deltaSeq !== undefined && p.lastDeltaSeq !== undefined && deltaSeq <= p.lastDeltaSeq) {
          return { ...p, phase: 'streaming' as PendingPhase };
        }
        return {
          ...p,
          phase: 'streaming' as PendingPhase,
          ...(deltaText ? { streamText: (p.streamText ?? '') + deltaText } : {}),
          ...(deltaSeq !== undefined ? { lastDeltaSeq: deltaSeq } : {}),
        };
      }));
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
      if (!mounted.current || !pollingRef.current.has(requestId)) return;
      if (operation.status === 'completed' && operation.response) {
        pollingRef.current.delete(requestId);
        promoteCompletedRequest(requestId, operation.response as ResponseRecord);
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

  async function sendPromptText(rawText: string, replacePendingId?: string): Promise<void> {
    const text = rawText.trim();
    if (!text || composerDisabled) return;
    setSending(true);
    setError(null);
    const requestId = crypto.randomUUID();
    setPending((current) => {
      const base = replacePendingId ? current.filter((p) => p.id !== replacePendingId) : current;
      return [...base, { id: requestId, text, operationId: null, phase: 'queued' }];
    });
    setScrollToBottomSeq((n) => n + 1);
    try {
      const accepted = await api.sendRequest(
        conversationId,
        text,
        undefined,
        webSearchFlagEnabled && webSearchOptIn ? { webSearch: true } : undefined,
      );
      if (!mounted.current) return;
      if (accepted.operationId) {
        setPending((current) => current.map((p) => p.id === requestId ? { ...p, operationId: accepted.operationId, serverRequestId: accepted.requestId } : p));
        if (!pollingRef.current.has(requestId)) {
          pollingRef.current.add(requestId);
          void poll(accepted.operationId, requestId, 0);
        }
      } else {
        markFailed(requestId, 'Erwin accepted the request but returned no operation to track.');
      }
    } catch (e) {
      setPending((current) => current.filter((p) => p.id !== requestId));
      restoreDraft(text);
      if (e instanceof ApiError && TRANSIENT_CATEGORIES.has(e.category)) setOutage(true);
      setError(errorMessage(e));
    } finally {
      setSending(false);
    }
  }

  async function stopActiveGeneration(): Promise<void> {
    if (!api.cancelOperation) return;
    const active = [...pendingRef.current].reverse().find((p) => !p.failed && p.operationId);
    if (!active?.operationId || cancellingOpId === active.operationId) return;
    const opId = active.operationId;
    setCancellingOpId(opId);
    try {
      await api.cancelOperation(opId);
      pollingRef.current.delete(active.id);
      if (mounted.current) {
        markFailed(active.id, 'Generation stopped.');
      }
    } catch (e) {
      if (mounted.current && !(e instanceof ApiError && e.status === 409)) {
        setError(errorMessage(e));
      }
    } finally {
      if (mounted.current) setCancellingOpId(null);
    }
  }

  async function saveConversationTitle(event?: React.FormEvent): Promise<void> {
    event?.preventDefault();
    const next = titleDraft.trim();
    if (!next || !api.updateConversation) return;
    if (next.length > 120) { setError('Title must be at most 120 characters.'); return; }
    setSavingTitle(true);
    setError(null);
    try {
      const updated = await api.updateConversation(conversationId, { title: next });
      if (!mounted.current) return;
      setConversation(updated);
      setAllConversations((current) => current.map((c) => (c.id === updated.id ? updated : c)));
      setRenamingTitle(false);
    } catch (e) {
      if (mounted.current && !(e instanceof ApiError && e.category === 'unauthenticated')) setError(errorMessage(e));
    } finally {
      if (mounted.current) setSavingTitle(false);
    }
  }

  async function branchFromRequest(
    fromRequestId: string,
    mode: 'inclusive' | 'before',
    handoff?: PendingBranchHandoff,
  ): Promise<boolean> {
    if (typeof api.branchConversation !== 'function') return false;
    setError(null);
    try {
      const { conversation: forked } = await api.branchConversation(conversationId, { fromRequestId, mode });
      if (handoff) {
        pendingBranchPrompts.set(forked.id, handoff);
        try { sessionStorage.setItem(`erwin:pendingPrompt:${forked.id}`, JSON.stringify(handoff)); } catch { /* in-memory handoff remains intact */ }
      }
      navigate(`/conversations/${forked.id}`);
      return true;
    } catch (e) {
      if (mounted.current) setError(errorMessage(e));
      return false;
    }
  }

  async function submitEditAndResend(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    const text = editDraft.trim();
    const targetRequestId = editingRequestId;
    if (!text || composerDisabled) return;
    if (targetRequestId && typeof api.branchConversation === 'function') {
      const ok = await branchFromRequest(targetRequestId, 'before', { text, autoSend: true });
      if (ok && mounted.current) {
        setEditingRequestId(null);
        setEditDraft('');
      }
      return;
    }
    setEditingRequestId(null);
    setEditDraft('');
    await sendPromptText(text);
  }

  async function regenerateLatestResponse(requestId: string, promptText: string): Promise<void> {
    if (composerDisabled) return;
    if (typeof api.regenerateRequest !== 'function') {
      await sendPromptText(promptText);
      return;
    }
    setSending(true);
    setError(null);
    const localPendingId = crypto.randomUUID();
    const prevResponses = responses;
    setResponses((current) => current.filter((r) => r.requestId !== requestId));
    setPending((current) => [...current, { id: localPendingId, text: promptText, operationId: null, serverRequestId: requestId, phase: 'queued' }]);
    setScrollToBottomSeq((n) => n + 1);
    try {
      const accepted = await api.regenerateRequest(conversationId, requestId);
      if (!mounted.current) return;
      if (accepted.operationId) {
        setPending((current) => current.map((p) => p.id === localPendingId ? { ...p, operationId: accepted.operationId, serverRequestId: accepted.requestId } : p));
        if (!pollingRef.current.has(localPendingId)) {
          pollingRef.current.add(localPendingId);
          void poll(accepted.operationId, localPendingId, 0);
        }
      }
    } catch (e) {
      if (mounted.current) {
        setPending((current) => current.filter((p) => p.id !== localPendingId));
        setResponses(prevResponses);
        setError(errorMessage(e));
      }
    } finally {
      if (mounted.current) setSending(false);
    }
  }

  async function runCompact(): Promise<void> {
    if (!api.compactConversation || compacting) return;
    const targetConvId = conversationId;
    setCompacting(true);
    setError(null);
    setHelpText(null);
    try {
      const result = await api.compactConversation(targetConvId);
      if (!mounted.current || activeConvIdRef.current !== targetConvId) return;
      setCompaction(result.compaction);
      setContextUsage(result.contextUsage);
      setHelpText('Context compacted. Earlier turns remain visible above.');
    } catch (e) {
      if (mounted.current && activeConvIdRef.current === targetConvId && !(e instanceof ApiError && e.category === 'unauthenticated')) setError(errorMessage(e));
    } finally {
      if (mounted.current && activeConvIdRef.current === targetConvId) setCompacting(false);
    }
  }

  function isAllowedTextFile(file: File): boolean {
    if (file.type && (file.type.startsWith('text/') || file.type === 'application/json' || file.type === 'application/xml' || file.type === 'application/javascript')) {
      return true;
    }
    return /\.(txt|md|markdown|csv|tsv|json|xml|ya?ml|ts|tsx|js|jsx|mjs|cjs|py|sql|sh|css|html|log)$/i.test(file.name);
  }

  async function attachFile(file: File): Promise<void> {
    if (!api.uploadAttachment) return;
    if (!isAllowedTextFile(file)) { setError('Only UTF-8 text files (txt, md, csv, json, code) are supported.'); return; }
    if (file.size > 256 * 1024) { setError('Attachment exceeds 256 KiB limit.'); return; }
    const targetConvId = conversationId;
    setError(null);
    try {
      const content = await file.text();
      const created = await api.uploadAttachment(targetConvId, {
        filename: file.name || 'pasted.txt',
        mimeType: file.type || 'text/plain',
        content,
        classification: attachClass,
      });
      if (mounted.current && activeConvIdRef.current === targetConvId) {
        setAttachments((cur) => [...cur, created]);
        void refreshContextUsage(targetConvId);
      }
    } catch (e) {
      if (mounted.current && activeConvIdRef.current === targetConvId && !(e instanceof ApiError && e.category === 'unauthenticated')) setError(errorMessage(e));
    }
  }

  async function removeAttachment(attachmentId: string): Promise<void> {
    if (!api.deleteAttachment) return;
    const targetConvId = conversationId;
    setError(null);
    try {
      await api.deleteAttachment(targetConvId, attachmentId);
      if (mounted.current && activeConvIdRef.current === targetConvId) {
        setAttachments((cur) => cur.filter((a) => a.id !== attachmentId));
        void refreshContextUsage(targetConvId);
      }
    } catch (e) {
      if (mounted.current && activeConvIdRef.current === targetConvId && !(e instanceof ApiError && e.category === 'unauthenticated')) setError(errorMessage(e));
    }
  }

  const allSlashCommands: SlashCommand[] = [
    { id: 'compact', trigger: '/compact', description: 'Summarise earlier turns into a checkpoint', disabled: compacting || maintenance },
    { id: 'web', trigger: '/web', description: webSearchFlagEnabled ? `Toggle web search (${webSearchOptIn ? 'on' : 'off'})` : 'Web search is disabled by host admin', disabled: !webSearchFlagEnabled },
    { id: 'new', trigger: '/new', description: 'Start a new conversation' },
    { id: 'export', trigger: '/export', description: 'Export conversation as JSON' },
    { id: 'help', trigger: '/help', description: 'Show commands and keyboard shortcuts' },
  ];
  const slashQuery = draft.startsWith('/') && !draft.includes('\n') && !draft.includes(' ') ? draft.toLowerCase() : null;
  const visibleSlashCommands = slashQuery ? allSlashCommands.filter((c) => c.trigger.startsWith(slashQuery)) : [];
  useEffect(() => { slashOpenRef.current = visibleSlashCommands.length > 0; }, [visibleSlashCommands.length]);

  function executeSlashCommand(cmd: SlashCommand): void {
    setDraft('');
    setSlashIndex(0);
    if (cmd.id === 'compact') { void runCompact(); return; }
    if (cmd.id === 'web') {
      if (webSearchFlagEnabled) {
        setWebSearchOptIn((v) => !v);
        setHelpText(`Web search turned ${!webSearchOptIn ? 'on' : 'off'} for the next message.`);
      }
      return;
    }
    if (cmd.id === 'new') { navigate('/'); return; }
    if (cmd.id === 'export') { void exportConversation(); return; }
    if (cmd.id === 'help') {
      setHelpText('Commands: /compact, /web, /new, /export, /help · Shortcuts: Ctrl/Cmd+K search, Ctrl/Cmd+Shift+O new chat, Esc stop generation.');
    }
  }

  const stopRef = useRef(stopActiveGeneration);
  useEffect(() => { stopRef.current = stopActiveGeneration; });
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        navigate('/');
      } else if (e.key === 'Escape') {
        if (e.defaultPrevented || slashOpenRef.current || overlayOpenRef.current) return;
        if (pendingRef.current.some((p) => !p.failed && p.operationId)) {
          void stopRef.current();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const exactCmd = allSlashCommands.find((c) => c.trigger === text.toLowerCase());
    if (exactCmd) {
      if (exactCmd.disabled) {
        setHelpText(`${exactCmd.trigger} is currently unavailable: ${exactCmd.description}.`);
        return;
      }
      executeSlashCommand(exactCmd);
      return;
    }
    if (composerDisabled) return;
    setDraft('');
    setHelpText(null);
    await sendPromptText(text);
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

  async function toggleArchive() {
    if (!conversation || archiving) return;
    const targetConvId = conversationId;
    setArchiving(true);
    setError(null);
    try {
      const updated = await api.updateConversation(targetConvId, { archived: !isArchived });
      if (!mounted.current) return;
      if (activeConvIdRef.current === updated.id) setConversation(updated);
      setAllConversations((cur) => cur.map((c) => (c.id === updated.id ? updated : c)));
    } catch (e) {
      if (mounted.current && activeConvIdRef.current === targetConvId) setError(errorMessage(e));
    } finally {
      if (mounted.current && activeConvIdRef.current === targetConvId) setArchiving(false);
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

  const currentGroup = conversation?.groupId ? groups.find((g) => g.id === conversation.groupId) ?? null : null;
  const searchQuery = sidebarSearch.trim().toLowerCase();
  const startedConversations = allConversations.filter((c) => c.title.trim().length > 0 && !c.archivedAt);
  const archivedConversations = allConversations.filter((c) => c.title.trim().length > 0 && Boolean(c.archivedAt));
  const visibleSidebar = searchQuery
    ? startedConversations.filter((c) => c.title.toLowerCase().includes(searchQuery))
    : startedConversations;
  const visibleArchived = searchQuery
    ? archivedConversations.filter((c) => c.title.toLowerCase().includes(searchQuery))
    : archivedConversations;
  const groupIds = new Set(groups.map((g) => g.id));
  const ungroupedSidebar = visibleSidebar.filter((c) => !c.groupId || !groupIds.has(c.groupId));

  function toggleGroup(groupId: string) {
    setCollapsedGroups((cur) => ({ ...cur, [groupId]: !cur[groupId] }));
  }

  return (
    <AppShell current="conversations" tasksUpdated={tasksUpdated}>
      <div className="conv-shell">
        <aside className="conv-sidebar" aria-label="Conversations sidebar">
          <div className="conv-search-wrap">
            <svg className="conv-search-icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              ref={searchInputRef}
              type="search"
              className="conv-search"
              aria-label="Search conversations"
              placeholder="Search conversations"
              value={sidebarSearch}
              onChange={(e) => setSidebarSearch(e.target.value)}
            />
          </div>

          {groups.length > 0 ? (
            <section className="conv-side-group" aria-labelledby="chat-groups-heading">
              <div className="conv-side-head">
                <h2 id="chat-groups-heading">Conversation Groups</h2>
              </div>
              <div className="conv-groups-list">
                {groups.map((g) => {
                  const items = visibleSidebar.filter((c) => c.groupId === g.id);
                  const isCollapsed = collapsedGroups[g.id] === true;
                  return (
                    <div key={g.id} className="conv-group-card">
                      <button
                        type="button"
                        className="conv-group-toggle"
                        aria-expanded={!isCollapsed}
                        onClick={() => toggleGroup(g.id)}
                      >
                        <span aria-hidden="true">{isCollapsed ? '▸' : '▾'}</span>
                        <span className="conv-group-name">{g.name}</span>
                        <span className="conv-group-count">{items.length}</span>
                      </button>
                      {!isCollapsed && items.length > 0 ? (
                        <ul className="conv-list">
                          {items.map((c) => (
                            <li key={c.id}>
                              <a
                                className={`conv-list-link${c.id === conversationId ? ' is-active' : ''}`}
                                href={`/conversations/${encodeURIComponent(c.id)}`}
                                aria-current={c.id === conversationId ? 'page' : undefined}
                                onClick={(e) => { e.preventDefault(); navigate(`/conversations/${encodeURIComponent(c.id)}`); }}
                              >
                                {c.title}
                              </a>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          <section className="conv-side-group" aria-labelledby="chat-ungrouped-heading">
            <div className="conv-side-head">
              <h2 id="chat-ungrouped-heading">Ungrouped Conversations</h2>
              <button
                type="button"
                className="conv-side-plus"
                aria-label="Start new conversation"
                onClick={() => navigate('/conversations')}
              >
                +
              </button>
            </div>
            {ungroupedSidebar.length > 0 ? (
              <ul className="conv-list">
                {ungroupedSidebar.map((c) => (
                  <li key={c.id}>
                    <a
                      className={`conv-list-link${c.id === conversationId ? ' is-active' : ''}`}
                      href={`/conversations/${encodeURIComponent(c.id)}`}
                      aria-current={c.id === conversationId ? 'page' : undefined}
                      onClick={(e) => { e.preventDefault(); navigate(`/conversations/${encodeURIComponent(c.id)}`); }}
                    >
                      {c.title}
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="conv-empty-box">
                <p className="conv-empty-title">No conversations yet</p>
                <p className="note">Your recent conversations will appear here.</p>
              </div>
            )}
          </section>

          {visibleArchived.length > 0 ? (
            <section className="conv-side-group conv-archived-section" aria-labelledby="chat-archived-heading">
              <button
                type="button"
                className="conv-group-toggle"
                aria-expanded={archivedOpen}
                onClick={() => setArchivedOpen((v) => !v)}
              >
                <span aria-hidden="true">{archivedOpen ? '▾' : '▸'}</span>
                <h2 id="chat-archived-heading" className="conv-archived-heading">Archived</h2>
                <span className="conv-group-count">{visibleArchived.length}</span>
              </button>
              {archivedOpen ? (
                <ul className="conv-list">
                  {visibleArchived.map((c) => (
                    <li key={c.id}>
                      <a
                        className={`conv-list-link${c.id === conversationId ? ' is-active' : ''}`}
                        href={`/conversations/${encodeURIComponent(c.id)}`}
                        aria-current={c.id === conversationId ? 'page' : undefined}
                        onClick={(e) => { e.preventDefault(); navigate(`/conversations/${encodeURIComponent(c.id)}`); }}
                      >
                        {c.title}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}
        </aside>

        <section className="conv-main chat-main">
          <div className="chat-head">
            <div className="chat-breadcrumb">
              {currentGroup ? (
                <>
                  <span className="chat-group-pill">{currentGroup.name}</span>
                  <span className="chat-sep" aria-hidden="true">/</span>
                </>
              ) : null}
              {renamingTitle ? (
                <form className="chat-rename-form" onSubmit={(e) => void saveConversationTitle(e)}>
                  <label htmlFor="chat-rename-input" className="sr-only">Conversation title</label>
                  <input
                    id="chat-rename-input"
                    type="text"
                    className="chat-rename-input"
                    maxLength={120}
                    value={titleDraft}
                    disabled={savingTitle}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Escape') { setRenamingTitle(false); setTitleDraft(conversation?.title ?? ''); } }}
                    autoFocus
                  />
                  <button className="button secondary chat-head-btn" type="submit" disabled={savingTitle || !titleDraft.trim()}>Save</button>
                  <button className="button secondary chat-head-btn" type="button" disabled={savingTitle} onClick={() => setRenamingTitle(false)}>Cancel</button>
                </form>
              ) : (
                <>
                  <h1>{conversation?.title || 'Conversation'}</h1>
                  {conversation?.parentConversationId ? (
                    <a
                      href={`/conversations/${conversation.parentConversationId}`}
                      className="chat-branch-origin"
                      onClick={(e) => { e.preventDefault(); navigate(`/conversations/${conversation.parentConversationId}`); }}
                    >
                      Branched from: {allConversations.find((c) => c.id === conversation.parentConversationId)?.title || 'Parent conversation'}
                    </a>
                  ) : null}
                  <button
                    type="button"
                    className="chat-action-btn"
                    aria-label="Rename conversation"
                    onClick={() => { setTitleDraft(conversation?.title ?? ''); setRenamingTitle(true); }}
                  >
                    Rename
                  </button>
                </>
              )}
            </div>
            <div className="chat-head-actions">
              {groups.length > 0 ? (
                <select
                  className="chat-move-btn"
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
              ) : null}
              <button
                className="button secondary chat-head-btn chat-icon-btn"
                type="button"
                aria-label="Export as JSON"
                title="Export as JSON"
                onClick={() => void exportConversation()}
              >
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M8 2.5v7.5" />
                  <path d="M5.25 7.25 8 10l2.75-2.75" />
                  <path d="M2.5 11.5v1.25a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V11.5" />
                </svg>
              </button>
              <button
                className="button secondary chat-head-btn chat-icon-btn"
                type="button"
                aria-label={isArchived ? 'Unarchive' : 'Archive'}
                title={isArchived ? 'Unarchive conversation' : 'Archive conversation'}
                disabled={archiving || maintenance}
                onClick={() => void toggleArchive()}
              >
                {isArchived ? (
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="2" y="2.5" width="12" height="3" rx="0.75" />
                    <path d="M3 5.5v7a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-7" />
                    <path d="M8 11V7.5" />
                    <path d="M6.25 9.25 8 7.5l1.75 1.75" />
                  </svg>
                ) : (
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="2" y="2.5" width="12" height="3" rx="0.75" />
                    <path d="M3 5.5v7a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-7" />
                    <path d="M8 7.5V11" />
                    <path d="M6.25 9.25 8 11l1.75-1.75" />
                  </svg>
                )}
              </button>
              {isArchived ? (
                confirmingDelete ? (
                  <>
                    <button className="button chat-head-btn" type="button" onClick={() => void deleteConversation()}>Confirm delete</button>
                    <button className="button secondary chat-head-btn" type="button" onClick={() => setConfirmingDelete(false)}>Cancel</button>
                  </>
                ) : (
                  <button
                    className="button secondary chat-head-btn chat-icon-btn"
                    type="button"
                    aria-label="Delete conversation"
                    title="Delete conversation"
                    onClick={() => setConfirmingDelete(true)}
                  >
                    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M2.5 4h11" />
                      <path d="M6 2.5h4" />
                      <path d="M3.5 4l.75 9a1 1 0 0 0 1 1h5.5a1 1 0 0 0 1-1l.75-9" />
                      <path d="M6.5 7v4" />
                      <path d="M9.5 7v4" />
                    </svg>
                  </button>
                )
              ) : null}
            </div>
          </div>

          <div className="chat-body" ref={chatBodyRef}>
            {error ? <p role="alert" className="chat-notice">{error}</p> : null}
            {outage ? <p role="alert" className="chat-notice">Connection lost. Retrying; your draft is kept. If this persists, please try again shortly.</p> : null}
            {featuresError ? <p role="alert" className="chat-notice">Could not load feature status. Features are disabled until this loads.</p> : null}
            {maintenance && !featuresError ? <p role="alert" className="chat-notice">Maintenance mode: the app is read-only. Mutations are blocked.</p> : null}
            {!conversationsEnabled ? <p role="alert" className="chat-notice">New requests are disabled.</p> : null}
            {isArchived ? (
              <div role="status" className="chat-notice chat-archived-banner">
                <span>This conversation is archived and read-only.</span>
                <button
                  type="button"
                  className="chat-action-btn"
                  disabled={archiving || maintenance}
                  onClick={() => void toggleArchive()}
                >
                  Unarchive
                </button>
              </div>
            ) : null}

            <div className="thread chat-thread" aria-live="polite">
              {(() => {
                const responseByReq = new Map(responses.map((r) => [r.requestId, r]));
                const pendingReqIds = new Set(pending.map((p) => p.serverRequestId).filter((v): v is string => !!v));
                const visibleSaved = savedRequests.filter((req) => !pendingReqIds.has(req.id));
                const historical = visibleSaved.map((req, idx) => {
                    const isLastRequest = idx === visibleSaved.length - 1 && pending.length === 0;
                    const resp = responseByReq.get(req.id);
                    return (
                      <div key={req.id} className="chat-turn" data-request-id={req.id}>
                        <div className="pending-request">
                          {editingRequestId === req.id ? (
                            <form className="chat-edit-form" onSubmit={(e) => void submitEditAndResend(e)}>
                              <textarea
                                rows={2}
                                aria-label="Edit prompt"
                                value={editDraft}
                                onChange={(e) => setEditDraft(e.target.value)}
                                disabled={composerDisabled}
                                autoFocus
                              />
                              <div className="chat-edit-actions">
                                <button type="submit" className="button chat-head-btn" disabled={composerDisabled || !editDraft.trim()}>Send edited</button>
                                <button type="button" className="button secondary chat-head-btn" onClick={() => setEditingRequestId(null)}>Cancel</button>
                              </div>
                            </form>
                          ) : (
                            <div className="chat-user-row">
                              <div className="chat-user-col">
                                <p className="byline chat-byline chat-user-byline">
                                  <span>{currentUser?.displayName ?? 'You'}</span>
                                </p>
                                <p className="request chat-user-msg">{req.text}</p>
                                <div className="chat-user-meta">
                                  {req.createdAt ? <span className="chat-time">{formatClock(req.createdAt)}</span> : null}
                                  <div className="chat-user-actions">
                                    {isLastRequest ? (
                                      <button
                                        type="button"
                                        className="chat-copy-btn"
                                        title="Edit prompt"
                                        aria-label="Edit prompt"
                                        onClick={() => { setEditingRequestId(req.id); setEditDraft(req.text); }}
                                      >
                                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                          <path d="M11.5 2.5a1.5 1.5 0 0 1 2 2L5.5 12.5 2.5 13.5l1-3 8-8Z" />
                                        </svg>
                                      </button>
                                    ) : null}
                                    {typeof api.branchConversation === 'function' && !isLastRequest ? (
                                      <button
                                        type="button"
                                        className="chat-copy-btn"
                                        title="Branch from here"
                                        aria-label="Branch from here"
                                        onClick={() => void branchFromRequest(req.id, 'inclusive', { text: req.text, autoSend: false })}
                                      >
                                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                          <circle cx="4.5" cy="3.5" r="1.5" />
                                          <circle cx="4.5" cy="12.5" r="1.5" />
                                          <circle cx="11.5" cy="5.5" r="1.5" />
                                          <path d="M4.5 5v6" />
                                          <path d="M11.5 7c0 2.5-2.5 3.5-7 3.5" />
                                        </svg>
                                      </button>
                                    ) : null}
                                    <CopyButton text={req.text} label="Copy request" />
                                  </div>
                                </div>
                              </div>
                              <UserAvatar label={currentUser?.displayName ?? 'You'} avatarUrl={currentUser?.avatarUrl} size={32} />
                            </div>
                          )}
                          {req.status === 'failed' && !resp ? (
                            <div className="chat-failed-row">
                              <p className="note pending-status" role="alert">{failureMessageFor(req.errorCategory ?? undefined)}</p>
                              <button type="button" className="chat-action-btn" disabled={composerDisabled} onClick={() => void sendPromptText(req.text)}>Retry</button>
                            </div>
                          ) : (req.status === 'queued' || req.status === 'running') && !resp ? (
                            <p className="note pending-status">
                              <Avatar state={req.status === 'running' ? 'thinking' : 'idle'} size={20} />
                              {req.status === 'queued' ? 'Queued — waiting for Erwin…' : 'Erwin is thinking…'}
                            </p>
                          ) : null}
                        </div>
                        {resp ? (
                          <ResponseBubble
                            response={resp}
                            isLatest={isLastRequest}
                            onRegenerate={isLastRequest ? () => void regenerateLatestResponse(req.id, req.text) : undefined}
                            onSelectCitation={(c) => setPreviewCitation(c)}
                            onCreateDraft={(r) => setDraftTarget({
                              requestId: r.requestId,
                              title: (req.text.trim().slice(0, 80) || 'Decision Draft'),
                              content: r.text ?? '',
                            })}
                            draftsEnabled={decisionDraftsEnabled}
                            disabled={composerDisabled}
                          />
                        ) : null}
                        {compaction && compaction.throughRequestId === req.id ? (
                          <div className="chat-compaction-divider" role="status">
                            <span>Context compacted · {formatClock(compaction.createdAt)}</span>
                          </div>
                        ) : null}
                      </div>
                    );
                  });
                const savedReqIds = new Set(savedRequests.map((r) => r.id));
                const orphanResponses = responses.filter((r) => !savedReqIds.has(r.requestId));
                return (
                  <>
                    {historical}
                    {orphanResponses.map((r) => (
                      <ResponseBubble
                        key={r.id}
                        response={r}
                        onSelectCitation={(c) => setPreviewCitation(c)}
                        onCreateDraft={(resp) => setDraftTarget({ requestId: resp.requestId, title: 'Decision Draft', content: resp.text ?? '' })}
                        draftsEnabled={decisionDraftsEnabled}
                      />
                    ))}
                  </>
                );
              })()}
              {pending.map((p) => (
                <div key={p.id} className="pending-request">
                  <div className="chat-user-row">
                    <div className="chat-user-col">
                      <p className="byline chat-byline chat-user-byline">
                        <span>{currentUser?.displayName ?? 'You'}</span>
                      </p>
                      <p className="request chat-user-msg">{p.text}</p>
                      <div className="chat-user-meta">
                        <div className="chat-user-actions">
                          <CopyButton text={p.text} label="Copy request" />
                        </div>
                      </div>
                    </div>
                    <UserAvatar label={currentUser?.displayName ?? 'You'} avatarUrl={currentUser?.avatarUrl} size={32} />
                  </div>
                  {p.failed ? (
                    <div className="chat-failed-row">
                      <p className="note pending-status" role="alert">{p.failureMessage ?? 'This request failed. Please try again.'}</p>
                      <button type="button" className="chat-action-btn" disabled={composerDisabled} onClick={() => void sendPromptText(p.text, p.id)}>Retry</button>
                    </div>
                  ) : p.streamText ? (
                    <div className="response chat-response" aria-live="polite">
                      <Avatar state="streaming" size={32} />
                      <div className="reply chat-reply">
                        <p className="byline chat-byline"><span>Erwin</span></p>
                        <div className="chat-reply-text chat-streaming-text">
                          <Markdown text={p.streamText} />
                          <span className="chat-stream-cursor" aria-hidden="true" />
                        </div>
                      </div>
                    </div>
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
              {pending.filter((p) => !p.failed && p.phase === 'queued').length > 0 && sseAvailable
                ? <p className="note">Connected — updates arrive live.</p> : null}
              {savedRequests.length === 0 && responses.length === 0 && pending.length === 0 ? (
                <p className="note chat-empty">No messages yet. Ask Erwin a question below.</p>
              ) : null}
            </div>
          </div>

          <form
            className={`conv-composer${dragOver ? ' is-drag-over' : ''}`}
            onSubmit={(e) => void submit(e)}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void attachFile(file);
            }}
          >
            {visibleSlashCommands.length > 0 ? (
              <SlashMenu
                commands={visibleSlashCommands}
                activeIndex={Math.min(slashIndex, visibleSlashCommands.length - 1)}
                onHover={setSlashIndex}
                onSelect={executeSlashCommand}
              />
            ) : null}
            {helpText ? <p className="chat-help-notice" role="status">{helpText}</p> : null}
            {attachments.length > 0 ? (
              <div className="conv-attachments" aria-label="Conversation attachments">
                {attachments.map((att) => (
                  <span key={att.id} className="conv-attachment-chip">
                    <span>{att.filename}</span>
                    <span className="conv-attach-class">{att.classification}</span>
                    <button
                      type="button"
                      className="conv-attach-remove"
                      aria-label={`Remove ${att.filename}`}
                      onClick={() => void removeAttachment(att.id)}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
            <label htmlFor="composer" className="sr-only">Ask Erwin</label>
            <textarea
              id="composer"
              rows={2}
              value={draft}
              onChange={(e) => { setDraft(e.target.value); setSlashIndex(0); }}
              onPaste={(e) => {
                const file = e.clipboardData.files?.[0];
                if (file) { e.preventDefault(); void attachFile(file); }
              }}
              onKeyDown={(e) => {
                if (visibleSlashCommands.length > 0) {
                  if (e.key === 'ArrowDown') { e.preventDefault(); setSlashIndex((i) => (i + 1) % visibleSlashCommands.length); return; }
                  if (e.key === 'ArrowUp') { e.preventDefault(); setSlashIndex((i) => (i - 1 + visibleSlashCommands.length) % visibleSlashCommands.length); return; }
                  if (e.key === 'Escape') { e.preventDefault(); setDraft(''); return; }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    const chosen = visibleSlashCommands[Math.min(slashIndex, visibleSlashCommands.length - 1)];
                    if (chosen) {
                      e.preventDefault();
                      if (chosen.disabled) {
                        setHelpText(`${chosen.trigger} is currently unavailable: ${chosen.description}.`);
                      } else {
                        executeSlashCommand(chosen);
                      }
                      return;
                    }
                  }
                }
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              disabled={composerDisabled}
              placeholder="Ask about Vision 2040… (type / for commands)"
            />
            <div className="conv-composer-foot">
              <div className="conv-attach-controls">
                {(() => {
                  const latestServedModel = [...responses].reverse().find((r) => r.servingModel && r.servingModel !== 'none')?.servingModel ?? null;
                  const rawModel = latestServedModel ?? configuredModel;
                  const modelLabel = formatModelLabel(rawModel);
                  return modelLabel ? (
                    <span className="conv-model-pill" title={rawModel ?? modelLabel} aria-label={`Model: ${modelLabel}`}>
                      <span className="conv-model-dot" aria-hidden="true" />
                      {modelLabel}
                    </span>
                  ) : (
                    <span className="note conv-grounding">Enter sends. Shift + Enter adds a new line.</span>
                  );
                })()}
                {contextUsage ? (
                  <span
                    className="conv-context-meter"
                    title={`Context used: ${contextUsage.usedChars.toLocaleString()} / ${contextUsage.maxChars.toLocaleString()} chars (${contextUsage.turnCount} turns)`}
                  >
                    <span className="conv-context-bar" aria-hidden="true">
                      <span
                        className={`conv-context-fill${contextUsage.ratio >= 0.8 ? ' is-high' : ''}`}
                        style={{ width: `${Math.min(100, Math.round(contextUsage.ratio * 100))}%` }}
                      />
                    </span>
                    <span>{Math.round(contextUsage.ratio * 100)}%</span>
                  </span>
                ) : null}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.md,.markdown,.csv,.json,.ts,.tsx,.js,.py,text/*"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void attachFile(f);
                    e.target.value = '';
                  }}
                />
                <select
                  className="conv-class-select"
                  aria-label="Attachment classification"
                  value={attachClass}
                  onChange={(e) => setAttachClass(e.target.value === 'workstream' ? 'workstream' : 'team')}
                >
                  <option value="team">Team</option>
                  <option value="workstream">Workstream</option>
                </select>
                <button type="button" className="chat-action-btn" onClick={() => fileInputRef.current?.click()} disabled={maintenance}>
                  Attach
                </button>
              </div>
              <div className="conv-composer-right">
                {webSearchFlagEnabled ? (
                  <label className="conv-web-toggle">
                    <input
                      type="checkbox"
                      checked={webSearchOptIn}
                      onChange={(e) => setWebSearchOptIn(e.target.checked)}
                      disabled={composerDisabled}
                    />
                    <span>Web search</span>
                  </label>
                ) : null}
                {(() => {
                  const latestServedModel = [...responses].reverse().find((r) => r.servingModel && r.servingModel !== 'none')?.servingModel ?? null;
                  return formatModelLabel(latestServedModel ?? configuredModel) ? (
                    <span className="note conv-grounding">Enter sends · Shift + Enter for new line</span>
                  ) : null;
                })()}
                {pending.some((p) => !p.failed && Boolean(p.operationId)) ? (
                  <button
                    className="conv-send-btn conv-stop-btn"
                    type="button"
                    aria-label="Stop generating"
                    title="Stop generating"
                    disabled={cancellingOpId !== null}
                    onClick={() => void stopActiveGeneration()}
                  >
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true">
                      <rect x="4" y="4" width="16" height="16" rx="2" />
                    </svg>
                  </button>
                ) : (
                  <button
                    className="conv-send-btn"
                    type="submit"
                    aria-label="Send"
                    disabled={composerDisabled || !draft.trim()}
                  >
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m5 12 7-7 7 7" />
                      <path d="M12 19V5" />
                    </svg>
                  </button>
                )}
              </div>
            </div>
          </form>
        </section>
      </div>
      <SourcePreviewDrawer citation={previewCitation} api={api} onClose={() => setPreviewCitation(null)} />
      {draftTarget ? (
        <DraftActionDialog
          open
          conversationId={conversationId}
          requestId={draftTarget.requestId}
          initialTitle={draftTarget.title}
          initialContent={draftTarget.content}
          api={api}
          onClose={() => setDraftTarget(null)}
          onCreated={(info) => {
            setHelpText(info.taskId ? `Decision draft created (${info.status}). Task ${info.taskId} added to Tasks.` : `Decision draft created (${info.status}).`);
          }}
        />
      ) : null}
    </AppShell>
  );
}

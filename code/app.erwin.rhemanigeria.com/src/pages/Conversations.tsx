import { useCallback, useEffect, useState } from 'react';
import { ApiError, formatModelLabel, type ApiClient, type Conversation, type ConversationGroup } from '../api/client';
import { AppShell } from '../components/chrome';
import { Avatar } from '../components/Avatar';
import { navigate } from '../router';

export function ConversationsList({ api, tasksUpdated }: { api: ApiClient; tasksUpdated?: boolean }) {
  const [conversations, setConversations] = useState<Conversation[] | null>(null);
  const [groups, setGroups] = useState<ConversationGroup[]>([]);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [configuredModel, setConfiguredModel] = useState<string | null>(null);

  const [creatingGroupOpen, setCreatingGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [groupBusy, setGroupBusy] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);

  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteGroupId, setConfirmDeleteGroupId] = useState<string | null>(null);
  const [movingConvIds, setMovingConvIds] = useState<Set<string>>(() => new Set());

  const load = useCallback(async () => {
    setError(null);
    setGroupError(null);
    const [convResult, groupResult] = await Promise.allSettled([
      api.listConversations(),
      api.listConversationGroups ? api.listConversationGroups() : Promise.resolve({ groups: [] }),
    ]);
    if (convResult.status === 'fulfilled') {
      setConversations(convResult.value.conversations);
    } else if (!(convResult.reason instanceof ApiError && convResult.reason.category === 'unauthenticated')) {
      setError(convResult.reason instanceof Error ? convResult.reason.message : 'Could not load conversations.');
    }
    if (groupResult.status === 'fulfilled') {
      setGroups(groupResult.value.groups);
    } else if (!(groupResult.reason instanceof ApiError && groupResult.reason.category === 'unauthenticated')) {
      setGroupError(groupResult.reason instanceof Error ? groupResult.reason.message : 'Could not load conversation groups.');
    }
  }, [api]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    let cancelled = false;
    void api.getMe?.().then((me) => { if (!cancelled && me.chatModel) setConfiguredModel(me.chatModel); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [api]);

  async function startNew() {
    setSearch('');
    setDraft('');
    setError(null);
    document.getElementById('conv-starter-input')?.focus();
  }

  async function startWithPrompt(text: string) {
    const trimmed = text.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    setError(null);
    try {
      const title = trimmed.length > 60 ? `${trimmed.slice(0, 57).trimEnd()}…` : trimmed;
      const conversation = await api.createConversation(title);
      await api.sendRequest(conversation.id, trimmed);
      navigate(`/conversations/${conversation.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.category === 'unauthenticated') return;
      setError(e instanceof Error ? e.message : 'Could not start conversation.');
    } finally {
      setCreating(false);
    }
  }

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newGroupName.trim();
    if (!trimmed || groupBusy) return;
    setGroupBusy(true);
    setGroupError(null);
    try {
      const created = await api.createConversationGroup(trimmed);
      setGroups((current) => [...current, created].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase())));
      setNewGroupName('');
      setCreatingGroupOpen(false);
    } catch (err) {
      if (err instanceof ApiError && err.category === 'unauthenticated') return;
      setGroupError(err instanceof Error ? err.message : 'Could not create conversation group.');
    } finally {
      setGroupBusy(false);
    }
  }

  async function handleRenameGroup(e: React.FormEvent, groupId: string) {
    e.preventDefault();
    const trimmed = renameDraft.trim();
    if (!trimmed || groupBusy) return;
    setGroupBusy(true);
    setGroupError(null);
    try {
      const updated = await api.renameConversationGroup(groupId, trimmed);
      setGroups((current) => current
        .map((g) => (g.id === groupId ? updated : g))
        .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase())));
      setRenamingGroupId(null);
      setRenameDraft('');
    } catch (err) {
      if (err instanceof ApiError && err.category === 'unauthenticated') return;
      setGroupError(err instanceof Error ? err.message : 'Could not rename conversation group.');
    } finally {
      setGroupBusy(false);
    }
  }

  async function handleDeleteGroup(groupId: string) {
    if (groupBusy) return;
    setGroupBusy(true);
    setGroupError(null);
    try {
      await api.deleteConversationGroup(groupId);
      setGroups((current) => current.filter((g) => g.id !== groupId));
      setConversations((current) => (current
        ? current.map((c) => (c.groupId === groupId ? { ...c, groupId: null } : c))
        : current));
      setConfirmDeleteGroupId(null);
    } catch (err) {
      if (err instanceof ApiError && err.category === 'unauthenticated') return;
      setGroupError(err instanceof Error ? err.message : 'Could not delete conversation group.');
    } finally {
      setGroupBusy(false);
    }
  }

  async function handleMoveConversation(convId: string, nextGroupId: string) {
    if (movingConvIds.has(convId)) return;
    setMovingConvIds((current) => new Set(current).add(convId));
    setGroupError(null);
    try {
      const updated = await api.updateConversation(convId, { groupId: nextGroupId || null });
      setConversations((current) => (current
        ? current.map((c) => (c.id === convId ? { ...c, groupId: updated.groupId ?? null } : c))
        : current));
    } catch (err) {
      if (err instanceof ApiError && err.category === 'unauthenticated') return;
      setGroupError(err instanceof Error ? err.message : 'Could not move conversation.');
    } finally {
      setMovingConvIds((current) => {
        const next = new Set(current);
        next.delete(convId);
        return next;
      });
    }
  }

  function toggleGroup(groupId: string) {
    setCollapsedGroups((current) => ({ ...current, [groupId]: !current[groupId] }));
  }

  const query = search.trim().toLowerCase();
  const startedConversations = conversations ? conversations.filter((c) => c.title.trim().length > 0 && !c.archivedAt) : [];
  const archivedConversations = conversations ? conversations.filter((c) => c.title.trim().length > 0 && Boolean(c.archivedAt)) : [];
  const visibleConversations = query
    ? startedConversations.filter((c) => c.title.toLowerCase().includes(query))
    : startedConversations;
  const visibleArchived = query
    ? archivedConversations.filter((c) => c.title.toLowerCase().includes(query))
    : archivedConversations;

  const groupIds = new Set(groups.map((g) => g.id));
  const ungroupedConversations = visibleConversations.filter((c) => !c.groupId || !groupIds.has(c.groupId));

  function renderConversationItem(c: Conversation) {
    const label = c.title || 'Untitled conversation';
    const currentGroup = c.groupId && groupIds.has(c.groupId) ? c.groupId : '';
    return (
      <li key={c.id} className="conv-list-item">
        <a
          className="conv-list-link"
          href={`/conversations/${encodeURIComponent(c.id)}`}
          onClick={(event) => { event.preventDefault(); navigate(`/conversations/${encodeURIComponent(c.id)}`); }}
        >
          {label}
        </a>
        {groups.length > 0 ? (
          <select
            className="conv-move-select"
            aria-label={`Move ${label} to group`}
            value={currentGroup}
            disabled={movingConvIds.has(c.id)}
            onChange={(e) => void handleMoveConversation(c.id, e.target.value)}
          >
            <option value="">Ungrouped</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>{g.name}</option>
            ))}
          </select>
        ) : null}
      </li>
    );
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
              type="search"
              className="conv-search"
              aria-label="Search conversations"
              placeholder="Search conversations"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <section className="conv-side-group" aria-labelledby="conv-groups-heading">
            <div className="conv-side-head">
              <h2 id="conv-groups-heading">Conversation Groups</h2>
              <button
                type="button"
                className="conv-side-plus"
                aria-label="New conversation group"
                title="New conversation group"
                onClick={() => { setCreatingGroupOpen((v) => !v); setGroupError(null); }}
              >
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 10v6" />
                  <path d="M9 13h6" />
                  <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
                </svg>
              </button>
            </div>

            {creatingGroupOpen ? (
              <form className="conv-group-form" onSubmit={(e) => void handleCreateGroup(e)}>
                <label htmlFor="new-group-name" className="skip-link">Group name</label>
                <input
                  id="new-group-name"
                  type="text"
                  className="conv-group-input"
                  aria-label="Group name"
                  placeholder="Group name"
                  maxLength={80}
                  value={newGroupName}
                  disabled={groupBusy}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  autoFocus
                />
                <div className="conv-group-form-actions">
                  <button type="submit" className="conv-mini-btn conv-mini-btn--primary" disabled={groupBusy || !newGroupName.trim()}>
                    Create
                  </button>
                  <button
                    type="button"
                    className="conv-mini-btn"
                    disabled={groupBusy}
                    onClick={() => { setCreatingGroupOpen(false); setNewGroupName(''); setGroupError(null); }}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : null}

            {groupError ? <p role="alert" className="conv-group-error">{groupError}</p> : null}

            {groups.length === 0 ? (
              <div className="conv-empty-box">
                <p className="conv-empty-title">No groups yet</p>
                <p className="note">Create a group to organise related conversations.</p>
              </div>
            ) : (
              <div className="conv-groups-list">
                {groups.map((g) => {
                  const groupItems = visibleConversations.filter((c) => c.groupId === g.id);
                  const isCollapsed = collapsedGroups[g.id] === true;
                  const isRenaming = renamingGroupId === g.id;
                  const isConfirmingDelete = confirmDeleteGroupId === g.id;
                  return (
                    <div key={g.id} className="conv-group-card">
                      {isRenaming ? (
                        <form className="conv-group-form" onSubmit={(e) => void handleRenameGroup(e, g.id)}>
                          <input
                            type="text"
                            className="conv-group-input"
                            aria-label={`Rename ${g.name}`}
                            maxLength={80}
                            value={renameDraft}
                            disabled={groupBusy}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            autoFocus
                          />
                          <div className="conv-group-form-actions">
                            <button type="submit" className="conv-mini-btn conv-mini-btn--primary" disabled={groupBusy || !renameDraft.trim()}>
                              Save
                            </button>
                            <button
                              type="button"
                              className="conv-mini-btn"
                              disabled={groupBusy}
                              onClick={() => { setRenamingGroupId(null); setRenameDraft(''); setGroupError(null); }}
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="conv-group-head">
                          <button
                            type="button"
                            className="conv-group-toggle"
                            aria-expanded={!isCollapsed}
                            onClick={() => toggleGroup(g.id)}
                          >
                            <span aria-hidden="true">{isCollapsed ? '▸' : '▾'}</span>
                            <span className="conv-group-name">{g.name}</span>
                            <span className="conv-group-count">{groupItems.length}</span>
                          </button>
                          <div className="conv-group-actions">
                            <button
                              type="button"
                              className="conv-mini-btn"
                              aria-label={`Rename group ${g.name}`}
                              onClick={() => { setRenamingGroupId(g.id); setRenameDraft(g.name); setConfirmDeleteGroupId(null); setGroupError(null); }}
                            >
                              Rename
                            </button>
                            {isConfirmingDelete ? (
                              <>
                                <button
                                  type="button"
                                  className="conv-mini-btn conv-mini-btn--danger"
                                  aria-label={`Confirm delete group ${g.name}`}
                                  disabled={groupBusy}
                                  onClick={() => void handleDeleteGroup(g.id)}
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  className="conv-mini-btn"
                                  disabled={groupBusy}
                                  onClick={() => setConfirmDeleteGroupId(null)}
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="conv-mini-btn"
                                aria-label={`Delete group ${g.name}`}
                                onClick={() => setConfirmDeleteGroupId(g.id)}
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                      {!isCollapsed && groupItems.length > 0 ? (
                        <ul className="conv-list conv-list--nested">
                          {groupItems.map(renderConversationItem)}
                        </ul>
                      ) : null}
                      {!isCollapsed && groupItems.length === 0 ? (
                        <p className="note conv-group-empty">No conversations in this group.</p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="conv-side-group" aria-labelledby="recent-conv-heading">
            <div className="conv-side-head">
              <h2 id="recent-conv-heading">Ungrouped Conversations</h2>
              <button
                type="button"
                className="conv-side-plus"
                aria-label="Start new conversation"
                onClick={() => void startNew()}
                disabled={creating}
              >
                +
              </button>
            </div>
            {conversations === null && !error ? (
              <p className="note conv-side-empty-text">Loading…</p>
            ) : null}
            {conversations !== null && startedConversations.length === 0 ? (
              <div className="conv-empty-box">
                <p className="conv-empty-title">No conversations yet</p>
                <p className="note">Your recent conversations will appear here.</p>
              </div>
            ) : null}
            {conversations !== null && startedConversations.length > 0 && visibleConversations.length === 0 ? (
              <div className="conv-empty-box">
                <p className="conv-empty-title">No matches</p>
                <p className="note">Try a different search term.</p>
              </div>
            ) : null}
            {ungroupedConversations.length > 0 ? (
              <ul className="conv-list">
                {ungroupedConversations.map(renderConversationItem)}
              </ul>
            ) : null}
          </section>

          {visibleArchived.length > 0 ? (
            <section className="conv-side-group conv-archived-section" aria-labelledby="conv-archived-heading">
              <button
                type="button"
                className="conv-group-toggle"
                aria-expanded={archivedOpen}
                onClick={() => setArchivedOpen((v) => !v)}
              >
                <span aria-hidden="true">{archivedOpen ? '▾' : '▸'}</span>
                <h2 id="conv-archived-heading" className="conv-archived-heading">Archived</h2>
                <span className="conv-group-count">{visibleArchived.length}</span>
              </button>
              {archivedOpen ? (
                <ul className="conv-list">
                  {visibleArchived.map(renderConversationItem)}
                </ul>
              ) : null}
            </section>
          ) : null}
        </aside>

        <section className="conv-main">
          <div className="conv-main-body">
            {error ? <p role="alert" className="conv-alert">{error}</p> : null}

            <div className="conv-hero">
              <Avatar state="idle" size={120} />
              <h2>Start your first conversation</h2>
              <p className="note conv-hero-sub">
                Ask Erwin about Vision 2040 milestones, open decisions, workstreams, or approved knowledge sources.
              </p>
            </div>
          </div>

          <form
            className="conv-composer"
            onSubmit={(e) => {
              e.preventDefault();
              void startWithPrompt(draft);
            }}
          >
            <label htmlFor="conv-starter-input" className="sr-only">Ask Erwin</label>
            <textarea
              id="conv-starter-input"
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              disabled={creating}
              placeholder="Ask Erwin anything about Vision 2040…"
            />
            <div className="conv-composer-foot">
              {(() => {
                const modelLabel = formatModelLabel(configuredModel);
                return modelLabel ? (
                  <span className="conv-model-pill" title={configuredModel ?? modelLabel} aria-label={`Model: ${modelLabel}`}>
                    <span className="conv-model-dot" aria-hidden="true" />
                    {modelLabel}
                  </span>
                ) : (
                  <span className="note conv-grounding">Grounded in approved Vision 2040 sources</span>
                );
              })()}
              <button
                className="conv-send-btn"
                type="submit"
                aria-label="Send message"
                disabled={creating || !draft.trim()}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m5 12 7-7 7 7" />
                  <path d="M12 19V5" />
                </svg>
              </button>
            </div>
          </form>
        </section>
      </div>
    </AppShell>
  );
}

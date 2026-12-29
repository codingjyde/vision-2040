export interface ConversationReadState {
  atBottom: boolean;
  anchorKind?: 'request' | 'response';
  anchorId?: string;
  offsetPx?: number;
  updatedAt: number;
}

const KEY_PREFIX = 'erwin:readState:';
const BOTTOM_THRESHOLD_PX = 48;

export function readStateKey(conversationId: string): string {
  return `${KEY_PREFIX}${conversationId}`;
}

export function loadReadState(conversationId: string): ConversationReadState | null {
  try {
    const raw = localStorage.getItem(readStateKey(conversationId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ConversationReadState>;
    if (typeof parsed.atBottom !== 'boolean') return null;
    return {
      atBottom: parsed.atBottom,
      ...(parsed.anchorKind === 'request' || parsed.anchorKind === 'response' ? { anchorKind: parsed.anchorKind } : {}),
      ...(typeof parsed.anchorId === 'string' && parsed.anchorId ? { anchorId: parsed.anchorId } : {}),
      ...(typeof parsed.offsetPx === 'number' && Number.isFinite(parsed.offsetPx) ? { offsetPx: Math.round(parsed.offsetPx) } : {}),
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveReadState(conversationId: string, state: ConversationReadState): void {
  try {
    localStorage.setItem(readStateKey(conversationId), JSON.stringify(state));
  } catch {
    // Ignore storage quota or private-browsing errors.
  }
}

export function captureReadState(container: HTMLElement): ConversationReadState {
  const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
  if (distanceFromBottom <= BOTTOM_THRESHOLD_PX) {
    return { atBottom: true, updatedAt: Date.now() };
  }
  const containerRect = container.getBoundingClientRect();
  const candidates = container.querySelectorAll<HTMLElement>('[data-request-id], [data-response-id]');
  for (const el of candidates) {
    const rect = el.getBoundingClientRect();
    if (rect.bottom > containerRect.top + 1) {
      const responseId = el.getAttribute('data-response-id');
      const requestId = el.getAttribute('data-request-id');
      const offsetPx = Math.round(rect.top - containerRect.top);
      if (responseId) {
        return { atBottom: false, anchorKind: 'response', anchorId: responseId, offsetPx, updatedAt: Date.now() };
      }
      if (requestId) {
        return { atBottom: false, anchorKind: 'request', anchorId: requestId, offsetPx, updatedAt: Date.now() };
      }
    }
  }
  return { atBottom: true, updatedAt: Date.now() };
}

export function restoreReadState(container: HTMLElement, state: ConversationReadState | null): boolean {
  if (!state || state.atBottom) {
    container.scrollTop = container.scrollHeight;
    return true;
  }
  if (state.anchorKind && state.anchorId) {
    const attr = state.anchorKind === 'response' ? 'data-response-id' : 'data-request-id';
    const escaped = typeof CSS !== 'undefined' && CSS.escape
      ? CSS.escape(state.anchorId)
      : state.anchorId.replace(/"/g, '\\"');
    const target = container.querySelector<HTMLElement>(`[${attr}="${escaped}"]`);
    if (target) {
      const containerRect = container.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const desiredOffset = state.offsetPx ?? 0;
      const nextTop = container.scrollTop + (targetRect.top - containerRect.top) - desiredOffset;
      container.scrollTop = Math.max(0, nextTop);
      return true;
    }
  }
  // Anchor no longer exists (deleted/regenerated): fall back to bottom.
  container.scrollTop = container.scrollHeight;
  return false;
}

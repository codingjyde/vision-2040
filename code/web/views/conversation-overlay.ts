import { page, esc } from './tabs.js';
export function renderConversationOverlay(conversationId: string, html: string): string {
  return page('conversations', 'Conversation', `<div id="conversation-overlay" data-conversation-id="${esc(conversationId)}">${html}</div><script src="/assets/conversation-overlay.js" defer></script>`);
}
export function renderConversationOverlayPage(conversationId: string, html: string): string { return renderConversationOverlay(conversationId, html); }

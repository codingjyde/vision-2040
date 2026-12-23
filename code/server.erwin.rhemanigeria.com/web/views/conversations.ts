export interface ResponseView { text: string | null; servingModel: string; citations: { title: string; status: string | null; version: string | null; locator: string }[]; degraded: boolean; withheld?: boolean }
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export function renderConversation(title: string, responses: ResponseView[]): string {
  const items = responses.map((r) => `<article class="response"><p>${r.withheld ? 'Response withheld: a cited source is no longer readable.' : esc(r.text ?? '')}</p>
    <p class="meta">Model: ${esc(r.servingModel)}${r.degraded ? ' (degraded, lexical only)' : ''}</p>
    <ul>${r.citations.map((c) => `<li>${esc(c.title)} · ${esc(String(c.status))} · ${esc(String(c.version))} · ${esc(c.locator)}</li>`).join('')}</ul></article>`).join('');
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>${esc(title)}</title><link rel="stylesheet" href="/assets/erwin.css"></head>
<body><main class="page"><h1>${esc(title)}</h1>${items || '<p>No responses yet.</p>'}</main></body></html>`;
}

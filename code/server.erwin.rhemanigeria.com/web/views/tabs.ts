export function esc(s: string): string { return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!)); }
export function tabNav(active: 'dashboard' | 'conversations' | 'tasks'): string {
  const links: [string, string][] = [['dashboard', '/dashboard'], ['conversations', '/conversations'], ['tasks', '/tasks']];
  return `<nav aria-label="Primary">${links.map(([name, href]) => `<a href="${href}"${name === active ? ' aria-current="page"' : ''}>${name[0]!.toUpperCase()}${name.slice(1)}</a>`).join(' ')}</nav>`;
}
export function page(active: 'dashboard' | 'conversations' | 'tasks', title: string, body: string): string {
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><link rel="stylesheet" href="/assets/erwin.css"></head><body><main class="page">${tabNav(active)}<h1>${esc(title)}</h1>${body}</main></body></html>`;
}

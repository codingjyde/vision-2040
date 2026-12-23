// Dependency-free history router. React Router was not taken: the app
// has three client routes plus two server-rendered links, and a small
// history/popstate router covers that without a dependency.

import { useCallback, useSyncExternalStore } from 'react';

export function parseRoute(pathname: string): { name: 'sign-in' | 'conversations' | 'conversation' | 'dashboard' | 'tasks'; id?: string } {
  if (pathname === '/' || pathname === '/login') return { name: 'sign-in' };
  if (pathname === '/app/dashboard' || pathname === '/app/dashboard/') return { name: 'dashboard' };
  if (pathname === '/app/tasks' || pathname === '/app/tasks/') return { name: 'tasks' };
  const match = pathname.match(/^\/conversations(?:\/([^/]+))?\/?$/);
  if (match) return match[1] ? { name: 'conversation', id: decodeURIComponent(match[1]) } : { name: 'conversations' };
  return { name: 'sign-in' };
}

export function navigate(path: string): void {
  if (window.location.pathname !== path) {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('popstate', onChange);
  return () => window.removeEventListener('popstate', onChange);
}

export function useRoute() {
  const pathname = useSyncExternalStore(subscribe, () => window.location.pathname, () => '/');
  return { pathname, route: parseRoute(pathname), navigate: useCallback((path: string) => navigate(path), []) };
}

export function queryParam(name: string): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(name);
}

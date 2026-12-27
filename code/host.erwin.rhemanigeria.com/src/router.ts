// Dependency-free history router, following the main app pattern.
import { useCallback, useSyncExternalStore } from 'react';

export type Route =
  | { name: 'sign-in' }
  | { name: 'users' }
  | { name: 'user-detail'; id: string }
  | { name: 'user-preview'; id: string }
  | { name: 'errors' }
  | { name: 'features' }
  | { name: 'audit' };

export function parseRoute(pathname: string): Route {
  if (pathname === '/' || pathname === '/login' || pathname === '/login/') return { name: 'sign-in' };
  if (pathname === '/users' || pathname === '/users/') return { name: 'users' };
  const previewMatch = pathname.match(/^\/users\/([^/]+)\/preview\/?$/);
  if (previewMatch) return { name: 'user-preview', id: decodeURIComponent(previewMatch[1]) };
  const userMatch = pathname.match(/^\/users\/([^/]+)\/?$/);
  if (userMatch) return { name: 'user-detail', id: decodeURIComponent(userMatch[1]) };
  if (pathname === '/errors' || pathname === '/errors/') return { name: 'errors' };
  if (pathname === '/features' || pathname === '/features/') return { name: 'features' };
  if (pathname === '/audit' || pathname === '/audit/') return { name: 'audit' };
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

export function safeReturnTo(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return '/audit';
  const pathname = raw.split(/[?#]/, 1)[0] ?? raw;
  if (pathname === '/' || pathname === '/login' || pathname === '/login/') return '/audit';
  return raw;
}

export function redirectToLogin(): void {
  const current = window.location.pathname + window.location.search;
  window.location.assign(`/login?returnTo=${encodeURIComponent(safeReturnTo(current))}`);
}

export function useRoute() {
  const pathname = useSyncExternalStore(subscribe, () => window.location.pathname, () => '/');
  return { pathname, route: parseRoute(pathname), navigate: useCallback((path: string) => navigate(path), []) };
}

export function queryParam(name: string): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(name);
}

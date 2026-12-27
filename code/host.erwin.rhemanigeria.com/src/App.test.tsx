import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AccessGate } from './App';
import { ApiError, type ApiClient } from './api/client';

function stubApi(listError?: unknown): ApiClient {
  return {
    listUsers: vi.fn(async () => { if (listError) throw listError; return { items: [] }; }),
    getMe: vi.fn(async () => ({ id: 'a', email: 'a@example.org', displayName: null, roles: [], workstreams: [], active: true })),
    getUser: vi.fn(), inviteUser: vi.fn(), suspendUser: vi.fn(), reinstateUser: vi.fn(), logout: vi.fn(),
  } as unknown as ApiClient;
}

describe('access gate', () => {
  it('401 shows the sign-in screen', async () => {
    window.history.replaceState({}, '', '/login');
    render(<AccessGate api={stubApi(new ApiError('unauthenticated', 'Authentication required', 401))}><p>shell</p></AccessGate>);
    const link = await screen.findByRole('link', { name: 'Continue with Google' });
    expect(link).toHaveAttribute('href', '/auth/google?returnTo=%2Faudit');
    expect(screen.getByText(/Erwin DevOps/)).toBeInTheDocument();
  });

  it('401 on a deep route preserves the current page in the sign-in link', async () => {
    window.history.replaceState({}, '', '/users?status=invited');
    render(<AccessGate api={stubApi(new ApiError('unauthenticated', 'Authentication required', 401))}><p>shell</p></AccessGate>);
    const link = await screen.findByRole('link', { name: 'Continue with Google' });
    expect(link).toHaveAttribute('href', '/auth/google?returnTo=%2Fusers%3Fstatus%3Dinvited');
  });

  it('403 shows access denied and does not show sign-in', async () => {
    render(<AccessGate api={stubApi(new ApiError('forbidden', 'Host admin required', 403))}><p>shell</p></AccessGate>);
    expect(await screen.findByText('Host admin required')).toBeInTheDocument();
    expect(screen.queryByText('Sign in with Google')).not.toBeInTheDocument();
  });

  it('404 shows the disabled panel', async () => {
    render(<AccessGate api={stubApi(new ApiError('not_found', 'Not found', 404))}><p>shell</p></AccessGate>);
    expect(await screen.findByText('Host Admin is disabled')).toBeInTheDocument();
  });

  it('success renders children', async () => {
    render(<AccessGate api={stubApi()}><p>shell content</p></AccessGate>);
    expect(await screen.findByText('shell content')).toBeInTheDocument();
  });
});

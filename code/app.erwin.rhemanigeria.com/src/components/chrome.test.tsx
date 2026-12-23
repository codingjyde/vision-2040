import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { AppShell } from './chrome';
import { ApiError } from '../api/client';

const me = { id: 'a1', email: 'jide@example.org', displayName: null, roles: [], workstreams: [], active: true };

describe('AppShell header /api/me', () => {
  it('displays email when displayName is null', async () => {
    const api = { getMe: vi.fn(async () => me), logout: vi.fn() };
    render(<AppShell current="conversations" api={api as never}><p>body</p></AppShell>);
    expect(screen.getByText('Signed in')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('jide@example.org')).toBeInTheDocument());
  });
  it('displays displayName when present', async () => {
    const api = { getMe: vi.fn(async () => ({ ...me, displayName: 'Jide Test' })), logout: vi.fn() };
    render(<AppShell current="conversations" api={api as never}><p>body</p></AppShell>);
    await waitFor(() => expect(screen.getByText('Jide Test')).toBeInTheDocument());
  });
  it('keeps fallback on non-401 error', async () => {
    const api = { getMe: vi.fn(async () => { throw new ApiError('unavailable', 'down', 503); }), logout: vi.fn() };
    render(<AppShell current="conversations" api={api as never}><p>body</p></AppShell>);
    await waitFor(() => expect(api.getMe).toHaveBeenCalled());
    expect(screen.getByText('Signed in')).toBeInTheDocument();
  });
  it('401 from getMe keeps shell rendering (client handles redirect)', async () => {
    const onUnauthenticated = vi.fn();
    const api = { getMe: vi.fn(async () => { onUnauthenticated(); throw new ApiError('unauthenticated', 'Authentication required', 401); }), logout: vi.fn() };
    render(<AppShell current="conversations" api={api as never}><p>body</p></AppShell>);
    await waitFor(() => expect(onUnauthenticated).toHaveBeenCalledOnce());
    expect(screen.getByText('body')).toBeInTheDocument();
  });
  it('Phase 1: failed logout stays on screen and shows an error', async () => {
    const assign = vi.fn();
    Object.defineProperty(window, 'location', { value: { assign }, configurable: true });
    const api = { getMe: vi.fn(async () => me), logout: vi.fn(async () => { throw new ApiError('unavailable', 'Logout failed', 503); }) };
    render(<AppShell current="conversations" api={api as never}><p>body</p></AppShell>);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Logout failed');
    expect(assign).not.toHaveBeenCalled();
    expect(screen.getByText('body')).toBeInTheDocument();
  });
});

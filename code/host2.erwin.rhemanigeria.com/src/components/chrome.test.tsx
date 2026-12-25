import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { HostShell } from './chrome';
import { ApiError } from '../api/client';

const me = { id: 'a1', email: 'jide@example.org', displayName: null, roles: [], workstreams: [], active: true };

describe('HostShell sign out', () => {
  it('Phase 1: failed logout stays on screen and shows an error', async () => {
    const assign = vi.fn();
    Object.defineProperty(window, 'location', { value: { assign }, configurable: true });
    const api = { getMe: vi.fn(async () => me), logout: vi.fn(async () => { throw new ApiError('unavailable', 'Logout failed', 503); }) };
    render(<HostShell current="Users" api={api as never}><p>body</p></HostShell>);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Logout failed');
    expect(assign).not.toHaveBeenCalled();
    expect(screen.getByText('body')).toBeInTheDocument();
  });
});

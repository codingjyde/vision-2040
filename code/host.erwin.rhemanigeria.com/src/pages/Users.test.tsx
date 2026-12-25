import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { UsersPage } from './Users';
import { ApiError, type ApiClient, type HostUser } from '../api/client';

const user: HostUser = {
  id: 'u1', googleEmail: 'ada@example.org', active: true, createdAt: '2026-01-02T10:00:00Z',
  lastLoginAt: '2026-01-03T10:00:00Z', lastActiveAt: '2026-01-04T10:00:00Z', suspendedAt: null, suspensionReason: null,
  roles: [{ id: 'g1', role: 'editor', workstream: null, documentType: null, active: true }],
};
const invited: HostUser = { ...user, id: 'u3', googleEmail: 'pending@example.org', lastLoginAt: null, lastActiveAt: null, roles: [] };
const suspended: HostUser = { ...user, id: 'u2', googleEmail: 'bob@example.org', active: false, suspendedAt: '2026-02-01T10:00:00Z', lastLoginAt: '2026-01-05T10:00:00Z', roles: [] };

function stubApi(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    listUsers: vi.fn(async () => ({ items: [user, invited, suspended] })),
    getMe: vi.fn(), getUser: vi.fn(), inviteUser: vi.fn(), suspendUser: vi.fn(), reinstateUser: vi.fn(), logout: vi.fn(),
    ...overrides,
  } as unknown as ApiClient;
}

describe('UsersPage', () => {
  it('renders rows with derived status, role chips, and screenshot column headers', async () => {
    render(<UsersPage api={stubApi()} />);
    expect(await screen.findByText('ada@example.org')).toBeInTheDocument();
    expect(screen.getAllByText('Invited / Pending').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Suspended').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('editor')).toBeInTheDocument();
    expect(screen.getAllByText('No active grants').length).toBeGreaterThanOrEqual(1);
    const headers = screen.getAllByRole('columnheader');
    expect(headers.map((h) => h.textContent)).toEqual(['User', 'Status', 'Roles & workstreams', 'Last active', 'Actions']);
  });

  it('applies search and status tab filters and shows the Next button', async () => {
    const api = stubApi({ listUsers: vi.fn(async () => ({ items: [user], nextCursor: '2' })) });
    render(<UsersPage api={api} />);
    await screen.findByText('ada@example.org');
    await userEvent.type(screen.getByLabelText('Search users'), 'ada');
    await userEvent.click(screen.getByRole('tab', { name: 'Active' }));
    expect(api.listUsers).toHaveBeenLastCalledWith({ search: 'ada', status: 'active', cursor: undefined });
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
  });

  it('typing does not fetch; Next uses nextCursor; tab click returns to page 1', async () => {
    const api = stubApi({ listUsers: vi.fn(async () => ({ items: [user], nextCursor: '2' })) });
    render(<UsersPage api={api} />);
    await screen.findByText('ada@example.org');
    expect(api.listUsers).toHaveBeenCalledTimes(1);
    await userEvent.type(screen.getByLabelText('Search users'), 'ada');
    expect(api.listUsers).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('tab', { name: 'Active' }));
    expect(api.listUsers).toHaveBeenLastCalledWith({ search: 'ada', status: 'active', cursor: undefined });
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(api.listUsers).toHaveBeenLastCalledWith({ search: 'ada', status: 'active', cursor: '2' });
  });

  it('shows an empty state', async () => {
    render(<UsersPage api={stubApi({ listUsers: vi.fn(async () => ({ items: [] })) })} />);
    expect(await screen.findByText('No users match these filters.')).toBeInTheDocument();
  });

  it('invite form validates and submits the expected payload', async () => {
    const api = stubApi({ inviteUser: vi.fn(async () => ({ id: 'n1', googleEmail: 'new@example.org', displayName: null, active: true, subject: null, emailVerified: false, roles: [], workstreams: [] })) });
    render(<UsersPage api={api} />);
    await screen.findByText('ada@example.org');
    await userEvent.click(screen.getByRole('button', { name: '+ Invite user' }));
    await userEvent.click(screen.getByRole('button', { name: 'Invite user' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Email'), 'new@example.org');
    await userEvent.type(screen.getByLabelText(/Workstreams/), 'Training, Governance');
    await userEvent.type(screen.getByLabelText('Role name'), 'editor');
    await userEvent.type(screen.getByLabelText(/Reason/), 'New team member');
    await userEvent.click(screen.getByRole('button', { name: 'Invite user' }));
    expect(api.inviteUser).toHaveBeenCalledWith({
      googleEmail: 'new@example.org', displayName: null, workstreams: ['Training', 'Governance'],
      roles: [{ role: 'editor', workstream: null, documentType: null }], reason: 'New team member',
    });
    expect(await screen.findByText('Invited new@example.org.')).toBeInTheDocument();
  });

  it('suspend requires confirmation and reason, and surfaces the self-lockout error', async () => {
    const api = stubApi({
      suspendUser: vi.fn(async () => { throw new ApiError('forbidden', 'Cannot suspend your own account', 403); }),
    });
    render(<UsersPage api={api} />);
    await screen.findByText('ada@example.org');
    await userEvent.click(screen.getAllByRole('button', { name: 'Suspend' })[0]!);
    expect(await screen.findByText(/Suspend ada@example.org/)).toBeInTheDocument();
    expect(api.suspendUser).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText(/Reason \(required\)/), 'Testing');
    await userEvent.click(screen.getAllByRole('button', { name: 'Suspend' }).at(-1)!);
    expect(await screen.findByText('Cannot suspend your own account')).toBeInTheDocument();
  });
});

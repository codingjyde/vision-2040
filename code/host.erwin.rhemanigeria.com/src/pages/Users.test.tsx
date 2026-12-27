import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { UsersPage } from './Users';
import { type ApiClient, type HostUser } from '../api/client';

const user: HostUser = {
  id: 'u1', googleEmail: 'ada@example.org', displayName: 'Ada Okafor', active: true, createdAt: '2026-01-02T10:00:00Z',
  lastLoginAt: '2026-01-03T10:00:00Z', lastActiveAt: '2026-01-04T10:00:00Z', suspendedAt: null, suspensionReason: null,
  roles: [{ id: 'g1', role: 'editor', workstream: null, documentType: null, active: true }],
};
const invited: HostUser = { ...user, id: 'u3', googleEmail: 'pending@example.org', displayName: null, lastLoginAt: null, lastActiveAt: null, roles: [] };
const suspended: HostUser = { ...user, id: 'u2', googleEmail: 'bob@example.org', displayName: 'Bob Adeyemi', active: false, suspendedAt: '2026-02-01T10:00:00Z', lastLoginAt: '2026-01-05T10:00:00Z', roles: [] };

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
    expect(screen.getByText('Ada Okafor')).toBeInTheDocument();
    expect(screen.getAllByText('Invited / Pending').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Suspended').length).toBeGreaterThanOrEqual(2);
    const headers = screen.getAllByRole('columnheader');
    expect(headers.map((h) => h.textContent)).toEqual(['Name', 'Email', 'Status', 'Last active', 'Actions']);
  });

  it('applies search and status tab filters and shows the Next button', async () => {
    const api = stubApi({ listUsers: vi.fn(async () => ({ items: [user], nextCursor: '2' })) });
    render(<UsersPage api={api} />);
    await screen.findByText('ada@example.org');
    await userEvent.type(screen.getByLabelText('Search users'), 'ada');
    await userEvent.click(screen.getByRole('tab', { name: 'Active' }));
    expect(api.listUsers).toHaveBeenLastCalledWith({ search: 'ada', status: 'active', limit: 10, cursor: undefined });
    expect(screen.getByRole('button', { name: /Next/ })).toBeInTheDocument();
  });

  it('typing does not fetch; Next uses nextCursor; tab click returns to page 1', async () => {
    const api = stubApi({ listUsers: vi.fn(async () => ({ items: [user], nextCursor: '2' })) });
    render(<UsersPage api={api} />);
    await screen.findByText('ada@example.org');
    expect(api.listUsers).toHaveBeenCalledTimes(1);
    await userEvent.type(screen.getByLabelText('Search users'), 'ada');
    expect(api.listUsers).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('tab', { name: 'Active' }));
    expect(api.listUsers).toHaveBeenLastCalledWith({ search: 'ada', status: 'active', limit: 10, cursor: undefined });
    await userEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(api.listUsers).toHaveBeenLastCalledWith({ search: 'ada', status: 'active', limit: 10, cursor: '2' });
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

  it('shows a Details link per row without inline Suspend or Reinstate buttons', async () => {
    render(<UsersPage api={stubApi()} />);
    await screen.findByText('ada@example.org');
    expect(screen.getAllByRole('button', { name: 'Details' })).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Suspend' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reinstate' })).not.toBeInTheDocument();
  });
});

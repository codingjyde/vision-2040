import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fireEvent } from '@testing-library/react';
import { UserDetailPage } from './UserDetail';
import { ApiError, type ApiClient, type HostUserDetail } from '../api/client';

const user: HostUserDetail = {
  id: 'u1', googleEmail: 'ada@example.org', active: true, createdAt: '2026-01-02T10:00:00Z',
  lastLoginAt: '2026-01-03T10:00:00Z', lastActiveAt: null, suspendedAt: null, suspensionReason: null,
  roles: [{ id: 'g1', role: 'editor', workstream: 'Training', documentType: null, active: true }],
  memberships: [{ workstream: 'Training', active: true }],
  documentReadGrants: [{ id: 'd1', documentPath: 'docs/a.md', active: true }], sessionCount: 2,
};
const history = [{
  id: 'h1', accountId: 'u1', grantId: 'g1', role: 'editor', workstream: 'Training', documentType: null,
  action: 'granted' as const, effectiveAt: '2026-01-02T10:00:00Z', changedByAccountId: 'admin1', reason: 'Onboarding',
}];

function stub(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    getUser: vi.fn(async () => user), getRoleHistory: vi.fn(async () => ({ items: history })),
    grantRole: vi.fn(async () => history[0]), revokeRole: vi.fn(async () => ({ ...history[0], action: 'revoked' as const })),
    getPermissionsAt: vi.fn(async () => ({ roles: [{ id: 'g1', role: 'editor', workstream: 'Training', documentType: null, active: true }], workstreamGrants: ['Training'], documentReadGrants: [] })),
    ...overrides,
  } as unknown as ApiClient;
}

describe('UserDetailPage', () => {
  it('renders user, active grants, memberships, document grants, sessions and history', async () => {
    render(<UserDetailPage api={stub()} id="u1" />);
    expect(await screen.findByRole('heading', { name: 'ada@example.org' })).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(await screen.findByText('admin1')).toBeInTheDocument();
    expect(screen.getByText('granted')).toBeInTheDocument();
    expect(screen.getAllByText('docs/a.md').length).toBeGreaterThan(0);
    expect(screen.queryByText('Suspended at')).not.toBeInTheDocument();
    expect(screen.queryByText('Suspension reason')).not.toBeInTheDocument();
  });

  it('grant form requires role, workstream and reason and submits payload', async () => {
    const api = stub();
    render(<UserDetailPage api={stub(api as unknown as Partial<ApiClient>)} id="u1" />);
    await screen.findByRole('heading', { name: 'ada@example.org' });
    await userEvent.selectOptions(screen.getByLabelText('Role'), 'team_member');
    await userEvent.click(screen.getByRole('button', { name: 'Grant Role' }));
    expect(await screen.findByText('Role, workstream, and a reason are required.')).toBeInTheDocument();
    expect(api.grantRole).not.toHaveBeenCalled();
    await userEvent.selectOptions(screen.getByLabelText('Workstream'), 'WS02');
    await userEvent.type(screen.getByLabelText('Reason'), 'Review access');
    await userEvent.click(screen.getByRole('button', { name: 'Grant Role' }));
    expect(api.grantRole).not.toHaveBeenCalled();
    expect(await screen.findByRole('heading', { name: 'Confirm grant' })).toBeInTheDocument();
    expect(screen.getAllByText('Review access').length).toBeGreaterThanOrEqual(2);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm grant' }));
    expect(api.grantRole).toHaveBeenCalledWith('u1', { role: 'team_member', workstream: 'WS02', documentType: null, reason: 'Review access' });
  });

  it('revoke requires confirmation and reason, surfaces self-revoke lockout error', async () => {
    const api = stub({ revokeRole: vi.fn(async () => { throw new ApiError('conflict', 'Cannot revoke your own host_admin grant', 409); }) });
    render(<UserDetailPage api={api} id="u1" />);
    await screen.findByRole('heading', { name: 'ada@example.org' });
    await userEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    expect(api.revokeRole).not.toHaveBeenCalled();
    await userEvent.type(screen.getAllByLabelText(/Reason \(required\)/)[0]!, 'Removing');
    await userEvent.click(screen.getByRole('button', { name: 'Revoke role' }));
    expect(api.revokeRole).toHaveBeenCalledWith('u1', 'g1', 'Removing');
    expect(await screen.findByText('Cannot revoke your own host_admin grant')).toBeInTheDocument();
  });

  it('point-in-time lookup sends ISO timestamp and renders reconstruction', async () => {
    const api = stub();
    render(<UserDetailPage api={api} id="u1" />);
    await screen.findByRole('heading', { name: 'ada@example.org' });
    fireEvent.change(screen.getByLabelText('Timestamp'), { target: { value: '2026-06-01T12:00' } });
    await userEvent.click(screen.getByRole('button', { name: 'Look up' }));
    expect(api.getPermissionsAt).toHaveBeenCalledWith('u1', expect.stringContaining('2026-06-01T'));
    expect(await screen.findByText('Reconstruction')).toBeInTheDocument();
    expect(screen.getByText('Workstream grants')).toBeInTheDocument();
    expect(screen.getByText('Document read grants')).toBeInTheDocument();
    expect(screen.getByText('Document Read Grants')).toBeInTheDocument();
    expect(screen.getAllByText('Training').length).toBeGreaterThanOrEqual(1);
  });

  it('renders workstreamGrants and documentReadGrants from point-in-time reconstruction', async () => {
    const api = stub({
      getPermissionsAt: vi.fn(async () => ({ roles: [], workstreamGrants: ['Training', 'Governance'], documentReadGrants: ['docs/guide.md'] })),
    });
    render(<UserDetailPage api={api} id="u1" />);
    await screen.findByRole('heading', { name: 'ada@example.org' });
    fireEvent.change(screen.getByLabelText('Timestamp'), { target: { value: '2026-06-01T12:00' } });
    await userEvent.click(screen.getByRole('button', { name: 'Look up' }));
    expect(await screen.findByText('Reconstruction')).toBeInTheDocument();
    expect(screen.getByText('Governance')).toBeInTheDocument();
    expect(screen.getByText('docs/guide.md')).toBeInTheDocument();
    expect(screen.getByText('Workstream grants')).toBeInTheDocument();
    expect(screen.getByText('Document read grants')).toBeInTheDocument();
    expect(screen.getByText('Document Read Grants')).toBeInTheDocument();
  });

  it('surfaces server 422 for invalid timestamp', async () => {
    const api = stub({ getPermissionsAt: vi.fn(async () => { throw new ApiError('validation', 'timestamp query param (ISO-8601) is required', 422); }) });
    render(<UserDetailPage api={api} id="u1" />);
    await screen.findByRole('heading', { name: 'ada@example.org' });
    fireEvent.change(screen.getByLabelText('Timestamp'), { target: { value: '2026-06-01T12:00' } });
    await userEvent.click(screen.getByRole('button', { name: 'Look up' }));
    expect(await screen.findByText('timestamp query param (ISO-8601) is required')).toBeInTheDocument();
  });
});

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuditLogPage } from './AuditLog';
import type { ApiClient } from '../api/client';

const event = { id: 'au1', actorAccountId: 'admin1', actorKind: 'host_admin', action: 'role.granted', subjectType: 'user', subjectId: 'u1', workstream: null, correlationId: 'corr-9', createdAt: '2026-01-01T00:00:00Z', detailHash: null };

describe('AuditLogPage', () => {
  it('filters with fixed host_admin actor kind, paginates and shows correlation id, with no mutation controls', async () => {
    const api = { listAudit: vi.fn(async () => ({ items: [event], nextCursor: '1', total: 42 })) } as unknown as ApiClient;
    render(<AuditLogPage api={api} />);
    expect(await screen.findByText('corr-9')).toBeInTheDocument();
    expect(screen.getAllByText('host_admin').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(api.listAudit).toHaveBeenCalledTimes(1);
    await userEvent.selectOptions(screen.getByLabelText('Action'), 'role.granted');
    expect(api.listAudit).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'role.granted', limit: 10 }));
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(api.listAudit).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: '1', limit: 10 }));
    const buttons = screen.getAllByRole('button');
    expect(buttons.every((b) => !/delete|revoke|grant|suspend|enable|disable|edit/i.test(b.textContent ?? ''))).toBe(true);
  });
});

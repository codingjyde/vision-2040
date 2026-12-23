import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fireEvent } from '@testing-library/react';
import { AuditLogPage } from './AuditLog';
import type { ApiClient } from '../api/client';

const event = { id: 'au1', actorAccountId: 'admin1', actorKind: 'host_admin', action: 'role.granted', subjectType: 'user', subjectId: 'u1', workstream: null, correlationId: 'corr-9', createdAt: '2026-01-01T00:00:00Z', detailHash: null };

describe('AuditLogPage', () => {
  it('filters with fixed host_admin actor kind, paginates and shows correlation id, with no mutation controls', async () => {
    const api = { listAudit: vi.fn(async () => ({ events: [event], nextCursor: '1' })) } as unknown as ApiClient;
    render(<AuditLogPage api={api} />);
    expect(await screen.findByText('corr-9')).toBeInTheDocument();
    expect(screen.getAllByText('host_admin').length).toBeGreaterThanOrEqual(1);
    expect(api.listAudit).toHaveBeenCalledTimes(1);
    await userEvent.type(screen.getByLabelText('Action'), 'role.granted');
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-01-01T00:00' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-01-02T00:00' } });
    await userEvent.selectOptions(screen.getByLabelText('Limit'), '200');
    expect(api.listAudit).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(api.listAudit).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'role.granted', from: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:00:00\.000Z$/), to: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:00:00\.000Z$/), limit: 200 }));
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(api.listAudit).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: '1' }));
    const buttons = screen.getAllByRole('button');
    expect(buttons.every((b) => !/delete|revoke|grant|suspend|enable|disable|edit/i.test(b.textContent ?? ''))).toBe(true);
  });
});

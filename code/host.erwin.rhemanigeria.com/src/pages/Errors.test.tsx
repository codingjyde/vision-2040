import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ErrorsPage } from './Errors';
import type { ApiClient } from '../api/client';

const event = { id: 'e1', accountId: 'a1', correlationId: 'corr-1', source: 'server' as const, route: '/api/x', category: 'validation', message: 'Redacted message', statusCode: 422, occurredAt: '2026-01-01T00:00:00Z' };

function stub(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    listErrors: vi.fn(async () => ({ items: [event], nextCursor: '1', total: 12, counts: { all: 12, critical: 2, warning: 10, affectedUsers: 3 } })),
    getError: vi.fn(async () => ({ ...event, accountEmail: 'ada@example.org' })),
    ...overrides,
  } as unknown as ApiClient;
}

describe('ErrorsPage', () => {
  it('applies filters, paginates and shows detail as returned', async () => {
    const api = stub();
    render(<ErrorsPage api={api} />);
    expect(await screen.findByText('corr-1')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Source'), 'server');
    expect(api.listErrors).toHaveBeenLastCalledWith(expect.objectContaining({ source: 'server', limit: 10 }));
    await userEvent.click(screen.getByRole('button', { name: /Warnings \(10\)/ }));
    expect(api.listErrors).toHaveBeenLastCalledWith(expect.objectContaining({ severity: '4xx', limit: 10 }));
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(api.listErrors).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: '1', limit: 10 }));
    await userEvent.click(screen.getByText('corr-1'));
    expect(await screen.findByText('ada@example.org')).toBeInTheDocument();
    expect(screen.getAllByText(/Redacted message/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/422/).length).toBeGreaterThanOrEqual(1);
  });

  it('does not render unknown fields from the detail response', async () => {
    const api = stub({
      getError: vi.fn(async () => ({ ...event, accountEmail: 'ada@example.org', context: { apiKey: 'secret-value' }, internalNote: 'leaked' }) as never),
    });
    render(<ErrorsPage api={api} />);
    await userEvent.click(await screen.findByText('corr-1'));
    expect(await screen.findByText('ada@example.org')).toBeInTheDocument();
    expect(screen.queryByText('secret-value')).not.toBeInTheDocument();
    expect(screen.queryByText(/apiKey/)).not.toBeInTheDocument();
    expect(screen.queryByText(/internalNote/)).not.toBeInTheDocument();
    expect(screen.queryByText('leaked')).not.toBeInTheDocument();
  });
});

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fireEvent } from '@testing-library/react';
import { ErrorsPage } from './Errors';
import type { ApiClient } from '../api/client';

const event = { id: 'e1', accountId: 'a1', correlationId: 'corr-1', source: 'server' as const, route: '/api/x', category: 'validation', message: 'Redacted message', statusCode: 422, occurredAt: '2026-01-01T00:00:00Z' };

function stub(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    listErrors: vi.fn(async () => ({ events: [event], nextCursor: '1' })),
    getError: vi.fn(async () => ({ ...event, accountEmail: 'ada@example.org' })),
    ...overrides,
  } as unknown as ApiClient;
}

describe('ErrorsPage', () => {
  it('applies filters, paginates and shows detail as returned', async () => {
    const api = stub();
    render(<ErrorsPage api={api} />);
    expect(await screen.findByText('corr-1')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Account ID'), 'a1');
    await userEvent.type(screen.getByLabelText('Category'), 'validation');
    await userEvent.selectOptions(screen.getByLabelText('Source'), 'server');
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-01-01T00:00' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-01-02T00:00' } });
    await userEvent.selectOptions(screen.getByLabelText('Limit'), '100');
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(api.listErrors).toHaveBeenLastCalledWith(expect.objectContaining({ accountId: 'a1', category: 'validation', source: 'server', from: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:00:00\.000Z$/), to: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:00:00\.000Z$/), limit: 100 }));
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(api.listErrors).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: '1' }));
    await userEvent.click(screen.getByRole('button', { name: 'View details' }));
    expect(await screen.findByText('ada@example.org')).toBeInTheDocument();
    expect(screen.getByText('Redacted message')).toBeInTheDocument();
    expect(screen.getAllByText('422').length).toBeGreaterThanOrEqual(1);
  });

  it('does not render unknown fields from the detail response', async () => {
    const api = stub({
      getError: vi.fn(async () => ({ ...event, accountEmail: 'ada@example.org', context: { apiKey: 'secret-value' }, internalNote: 'leaked' }) as never),
    });
    render(<ErrorsPage api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'View details' }));
    expect(await screen.findByText('ada@example.org')).toBeInTheDocument();
    expect(screen.queryByText('secret-value')).not.toBeInTheDocument();
    expect(screen.queryByText(/apiKey/)).not.toBeInTheDocument();
    expect(screen.queryByText(/internalNote/)).not.toBeInTheDocument();
    expect(screen.queryByText('leaked')).not.toBeInTheDocument();
  });
});

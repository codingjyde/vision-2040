import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FeaturesPage } from './Features';
import type { ApiClient } from '../api/client';

const flag = { key: 'conversations_enabled', enabled: true, description: 'Allow requests', updatedAt: '2026-01-01T00:00:00Z', updatedByAccountId: 'admin1' };

describe('FeaturesPage', () => {
  it('requires reason and confirmation, then updates only from server response', async () => {
    const api = {
      listFeatures: vi.fn(async () => [flag]),
      setFeature: vi.fn(async () => ({ ...flag, enabled: false, updatedAt: '2026-02-01T00:00:00Z', updatedByAccountId: 'admin2' })),
    } as unknown as ApiClient;
    render(<FeaturesPage api={api} />);
    expect((await screen.findAllByText('conversations_enabled')).length).toBeGreaterThanOrEqual(1);
    await userEvent.click(screen.getByRole('switch', { name: 'Disable conversations_enabled' }));
    expect(api.setFeature).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Disable flag' }));
    expect(api.setFeature).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText(/Reason \(required\)/), 'Maintenance');
    await userEvent.click(screen.getByRole('button', { name: 'Disable flag' }));
    expect(api.setFeature).toHaveBeenCalledWith('conversations_enabled', false, 'Maintenance');
    expect(await screen.findByText('admin2')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Enable conversations_enabled' })).toBeInTheDocument();
  });
});

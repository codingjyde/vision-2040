import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PreviewPage } from './Preview';
import type { ApiClient } from '../api/client';

function stub(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    getUser: vi.fn(async () => ({ googleEmail: 'ada@example.org' })),
    previewDashboard: vi.fn(async () => ({ userId: 'u1', roles: [{ id: 'g1', role: 'editor', workstream: null, documentType: null, active: true }], workstreams: [], openTaskCount: 3, tasks: [], conversations: [] })),
    previewTasks: vi.fn(async () => ({ userId: 'u1', roles: [], workstreams: [], tasks: [{ id: 't1', status: 'open' }] })),
    previewConversations: vi.fn(async () => ({ userId: 'u1', roles: [], workstreams: [], conversations: [{ id: 'c1', title: 'Welcome', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z' }] })),
    ...overrides,
  } as unknown as ApiClient;
}

describe('PreviewPage', () => {
  it('shows banner, renders dashboard projection and has zero mutation buttons', async () => {
    // Stub omits every mutation method: any attempt to call one throws.
    const api = stub();
    const mutationNames = ['inviteUser', 'suspendUser', 'reinstateUser', 'grantRole', 'revokeRole', 'setFeature', 'logout'] as const;
    for (const name of mutationNames) {
      expect((api as unknown as Record<string, unknown>)[name]).toBeUndefined();
    }
    render(<PreviewPage api={api} id="u1" />);
    expect(await screen.findByText(/Read-only preview as ada@example.org — no actions can be taken\./)).toBeInTheDocument();
    expect(await screen.findByText('3')).toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    const buttons = screen.getAllByRole('button');
    expect(buttons.every((b) => !/submit|save|send|create|delete|revoke|grant|suspend|invite|confirm|enable|disable|toggle/i.test(b.textContent ?? ''))).toBe(true);
    for (const name of mutationNames) {
      expect((api as unknown as Record<string, unknown>)[name]).toBeUndefined();
    }
  });

  it('banner uses role note and tabs support aria-controls and arrow-key navigation', async () => {
    render(<PreviewPage api={stub()} id="u1" />);
    await screen.findByText(/Read-only preview as/);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('note', { name: 'Read-only preview notice' })).toBeInTheDocument();
    const dashboardTab = screen.getByRole('tab', { name: 'Dashboard' });
    expect(dashboardTab).toHaveAttribute('aria-controls', 'preview-panel');
    dashboardTab.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Tasks' })).toHaveFocus();
    expect(await screen.findByText('open')).toBeInTheDocument();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Dashboard' })).toHaveFocus();
  });

  it('switches tabs and fetches the corresponding projection', async () => {
    const api = stub();
    render(<PreviewPage api={api} id="u1" />);
    await screen.findByText(/Read-only preview as/);
    await userEvent.click(screen.getByRole('tab', { name: 'Tasks' }));
    expect(await screen.findByText('open')).toBeInTheDocument();
    expect(api.previewTasks).toHaveBeenCalledWith('u1');
    await userEvent.click(screen.getByRole('tab', { name: 'Conversations' }));
    expect(await screen.findByText('Welcome')).toBeInTheDocument();
    expect(api.previewConversations).toHaveBeenCalledWith('u1');
  });
});

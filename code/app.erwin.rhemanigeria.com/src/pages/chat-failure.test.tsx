import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ChatView, chatErrorMessage } from './Chat';
import { ApiError, type ApiClient } from '../api/client';

function fakeApi(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    listConversations: vi.fn(async () => ({ conversations: [] })),
    getConversation: vi.fn(async () => ({ conversation: { id: 'c1', ownerId: 'a', title: 'T', createdAt: 'now' }, responses: [] })),
    createConversation: vi.fn(async () => ({ id: 'c2', ownerId: 'a', title: '', createdAt: 'now' })),
    sendRequest: vi.fn(async () => { throw new ApiError('forbidden', 'denied', 403); }),
    getOperation: vi.fn(async () => ({ id: 'op1', status: 'running' as const })),
    exportConversation: vi.fn(async () => ({ conversation: { id: 'c1', ownerId: 'a', title: 'T', createdAt: 'now' }, responses: [] })),
    getFeatures: vi.fn(async () => ({ features: [{ key: 'conversations_enabled', enabled: true }, { key: 'sse_realtime', enabled: false }, { key: 'maintenance_mode', enabled: false }] })),
    deleteConversation: vi.fn(async () => undefined),
    logout: vi.fn(async () => undefined),
    ...overrides,
  } as ApiClient;
}

describe('chatErrorMessage', () => {
  it('distinguishes 401, 403, 404 and outage', () => {
    expect(chatErrorMessage(new ApiError('unauthenticated', 'x', 401))).toMatch(/sign in/i);
    expect(chatErrorMessage(new ApiError('forbidden', 'x', 403))).toMatch(/do not have access/i);
    expect(chatErrorMessage(new ApiError('not_found', 'x', 404))).toMatch(/could not be found/i);
    expect(chatErrorMessage(new ApiError('unavailable', 'x', 503))).toMatch(/unavailable right now/i);
  });
});

describe('Chat draft preservation', () => {
  it('keeps composer text when the submit fails', async () => {
    const user = userEvent.setup();
    render(<ChatView api={fakeApi()} conversationId="c1" />);
    const composer = await screen.findByLabelText('Ask Erwin');
    await user.type(composer, 'keep this draft');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByLabelText('Ask Erwin')).toHaveValue('keep this draft');
  });

  it('restores composer draft when a poll reports failure', async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      sendRequest: vi.fn(async () => ({ status: 'accepted', operationId: 'op1', requestId: 'r1' })),
      getOperation: vi.fn(async () => ({ id: 'op1', status: 'failed' as const, errorCategory: 'internal' as const })),
    });
    render(<ChatView api={api} conversationId="c1" />);
    const composer = await screen.findByLabelText('Ask Erwin');
    await user.type(composer, 'poll failed draft');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByLabelText('Ask Erwin')).toHaveValue('poll failed draft');
  });
});

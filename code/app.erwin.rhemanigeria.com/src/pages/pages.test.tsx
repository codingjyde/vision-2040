import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SignIn } from './SignIn';
import { ConversationsList } from './Conversations';
import { ChatView, ResponseBubble } from './Chat';
import { Tabs } from '../components/chrome';
import { ApiError, type ApiClient, type ResponseRecord } from '../api/client';

const sampleResponse: ResponseRecord = {
  id: 'resp1', requestId: 'req1', conversationId: 'c1', text: 'The answer is in the plan.',
  servingModel: 'model-x', degraded: true, createdAt: 'now',
  citations: [{ documentId: 'doc-1', title: 'Vision 2040 plan', status: 'Approved', version: '1.0.0', locator: '§2' }],
};

function fakeApi(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    listConversations: vi.fn(async () => ({ conversations: [{ id: 'c1', ownerId: 'a', title: 'First chat', createdAt: 'now' }] })),
    getConversation: vi.fn(async () => ({ conversation: { id: 'c1', ownerId: 'a', title: 'First chat', createdAt: 'now' }, responses: [sampleResponse] })),
    createConversation: vi.fn(async () => ({ id: 'c2', ownerId: 'a', title: '', createdAt: 'now' })),
    sendRequest: vi.fn(async () => ({ status: 'queued', operationId: 'op1', requestId: 'req2' })),
    getOperation: vi.fn(async () => ({ id: 'op1', status: 'completed', response: { ...sampleResponse, id: 'resp2', text: 'Second answer.' } })),
    exportConversation: vi.fn(async () => ({ conversation: { id: 'c1', ownerId: 'a', title: 'First chat', createdAt: 'now' }, responses: [sampleResponse] })),
    getFeatures: vi.fn(async () => ({ features: [{ key: 'conversations_enabled', enabled: true }, { key: 'sse_realtime', enabled: true }, { key: 'maintenance_mode', enabled: false }] })),
    deleteConversation: vi.fn(async () => undefined),
    logout: vi.fn(async () => undefined),
    ...overrides,
  } as ApiClient;
}

describe('Sign-in', () => {
  it('shows the descriptor, tagline and Google link', () => {
    render(<SignIn />);
    expect(screen.getByText('Your Vision 2040 project assistant')).toBeInTheDocument();
    expect(screen.getByText('Find the information. Move the work forward.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Sign in with Google/ })).toHaveAttribute('href', '/auth/google?returnTo=%2Fconversations');
  });

  it('shows plain copy for unprovisioned and auth_failed errors', () => {
    window.history.replaceState({}, '', '/?error=unprovisioned');
    const { unmount } = render(<SignIn />);
    expect(screen.getByRole('alert')).toHaveTextContent(/not been provisioned/i);
    unmount();
    window.history.replaceState({}, '', '/?error=auth_failed');
    render(<SignIn />);
    expect(screen.getByRole('alert')).toHaveTextContent(/did not complete/i);
  });
});

describe('Tabs', () => {
  it('marks the current tab with aria-current', () => {
    render(<Tabs current="conversations" />);
    expect(screen.getByRole('link', { name: 'Conversations' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Tasks' })).not.toHaveAttribute('aria-current');
  });
});

describe('Conversations list', () => {
  it('renders owner conversations and an empty state', async () => {
    const { unmount } = render(<ConversationsList api={fakeApi()} />);
    expect(await screen.findByRole('link', { name: 'First chat' })).toBeInTheDocument();
    unmount();
    render(<ConversationsList api={fakeApi({ listConversations: vi.fn(async () => ({ conversations: [] })) })} />);
    expect(await screen.findByText(/No conversations yet/i)).toBeInTheDocument();
  });
});

describe('Response bubble and citation chip', () => {
  it('renders citation status badge, version and protected source link, plus degraded badge', () => {
    render(<ResponseBubble response={sampleResponse} />);
    expect(screen.getByText('Approved')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Vision 2040 plan/ })).toHaveAttribute(
      'href', '/api/sources/doc-1?version=1.0.0&locator=%C2%A72',
    );
    expect(screen.getByText(/Degraded response/)).toBeInTheDocument();
    expect(screen.getByText(/Serving model: model-x/)).toBeInTheDocument();
  });
});

describe('Chat view', () => {
  it('submits via Enter, polls the operation and shows the completed response', async () => {
    const user = userEvent.setup();
    render(<ChatView api={fakeApi()} conversationId="c1" />);
    const composer = await screen.findByLabelText('Ask Erwin');
    await user.type(composer, 'What next?{Enter}');
    expect(await screen.findByText('Second answer.')).toBeInTheDocument();
  });

  it('polls queued then running then completed', async () => {
    const user = userEvent.setup();
    const statuses = [{ id: 'op1', status: 'queued' as const }, { id: 'op1', status: 'running' as const },
      { id: 'op1', status: 'completed' as const, response: { ...sampleResponse, id: 'resp2', text: 'Second answer.' } }];
    let i = 0;
    const api = fakeApi({ getOperation: vi.fn(async () => statuses[Math.min(i++, statuses.length - 1)]) });
    render(<ChatView api={api} conversationId="c1" />);
    await user.type(await screen.findByLabelText('Ask Erwin'), 'What next?{Enter}');
    expect(await screen.findByText('Second answer.', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(api.getOperation).toHaveBeenCalledTimes(3);
  });

  it('renders an error for a failed operation', async () => {
    const user = userEvent.setup();
    const api = fakeApi({ getOperation: vi.fn(async () => ({ id: 'op1', status: 'failed' as const, errorCategory: 'provider_unavailable' as const })) });
    render(<ChatView api={api} conversationId="c1" />);
    await user.type(await screen.findByLabelText('Ask Erwin'), 'Hi{Enter}');
    expect(await screen.findByRole('alert', {}, { timeout: 3000 })).toHaveTextContent(/could not answer/i);
  });

  it('does not poll after unmount during an in-flight poll', async () => {
    const user = userEvent.setup();
    let resolveOp: ((v: unknown) => void) | undefined;
    const api = fakeApi({ getOperation: vi.fn(() => new Promise((r) => { resolveOp = r; })) as never });
    const { unmount } = render(<ChatView api={api} conversationId="c1" />);
    await user.type(await screen.findByLabelText('Ask Erwin'), 'Hi{Enter}');
    expect(api.getOperation).toHaveBeenCalledTimes(1);
    unmount();
    resolveOp?.({ id: 'op1', status: 'queued' });
    await new Promise((r) => setTimeout(r, 700));
    expect(api.getOperation).toHaveBeenCalledTimes(1);
  });

  it('stops polling on 401', async () => {
    const user = userEvent.setup();
    const api = fakeApi({ getOperation: vi.fn(async () => { throw new ApiError('unauthenticated', 'Authentication required', 401); }) });
    render(<ChatView api={api} conversationId="c1" />);
    await user.type(await screen.findByLabelText('Ask Erwin'), 'Hi{Enter}');
    expect(await screen.findByRole('alert', {}, { timeout: 3000 })).toHaveTextContent(/Please sign in to continue/i);
    await new Promise((r) => setTimeout(r, 700));
    expect(api.getOperation).toHaveBeenCalledTimes(1);
  });

  it('fails closed when /api/features rejects: composer disabled and error shown', async () => {
    const api = fakeApi({ getFeatures: vi.fn(async () => { throw new Error('features down'); }) });
    render(<ChatView api={api} conversationId="c1" />);
    expect(await screen.findByText(/Could not load feature status/)).toBeInTheDocument();
    expect(screen.getByLabelText('Ask Erwin')).toBeDisabled();
  });

  it('exports JSON and deletes after confirmation', async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    render(<ChatView api={api} conversationId="c1" />);
    expect((await screen.findAllByText('The answer is in the plan.')).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Export as JSON' }));
    expect(api.exportConversation).toHaveBeenCalledWith('c1');
    await user.click(screen.getByRole('button', { name: 'Delete conversation' }));
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(api.deleteConversation).toHaveBeenCalledWith('c1');
  });
});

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
    listConversations: vi.fn(async () => ({ conversations: [{ id: 'c1', ownerId: 'a', title: 'First chat', groupId: null, createdAt: 'now' }] })),
    listConversationGroups: vi.fn(async () => ({ groups: [] })),
    createConversationGroup: vi.fn(async (name: string) => ({ id: 'g1', ownerId: 'a', name, createdAt: 'now', updatedAt: 'now' })),
    renameConversationGroup: vi.fn(async (id: string, name: string) => ({ id, ownerId: 'a', name, createdAt: 'now', updatedAt: 'now' })),
    deleteConversationGroup: vi.fn(async () => undefined),
    getConversation: vi.fn(async () => ({ conversation: { id: 'c1', ownerId: 'a', title: 'First chat', groupId: null, createdAt: 'now' }, responses: [sampleResponse] })),
    createConversation: vi.fn(async () => ({ id: 'c2', ownerId: 'a', title: '', groupId: null, createdAt: 'now' })),
    updateConversation: vi.fn(async (id: string, patch: { groupId?: string | null; title?: string }) => ({ id, ownerId: 'a', title: patch.title ?? 'First chat', groupId: patch.groupId ?? null, createdAt: 'now' })),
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

  it('creates a conversation group via the inline form', async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    render(<ConversationsList api={api} />);
    await screen.findByRole('link', { name: 'First chat' });
    await user.click(screen.getByRole('button', { name: 'New conversation group' }));
    await user.type(screen.getByLabelText('Group name'), 'Governance');
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(api.createConversationGroup).toHaveBeenCalledWith('Governance');
    expect(await screen.findByRole('button', { name: /^Governance\s+\d+$/ })).toBeInTheDocument();
  });

  it('renders grouped vs ungrouped conversations, hides blank conversations, collapses groups, and moves conversations', async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      listConversationGroups: vi.fn(async () => ({
        groups: [{ id: 'g1', ownerId: 'a', name: 'Governance', createdAt: 'now', updatedAt: 'now' }],
      })),
      listConversations: vi.fn(async () => ({
        conversations: [
          { id: 'c1', ownerId: 'a', title: 'Charter review', groupId: 'g1', createdAt: 'now' },
          { id: 'c2', ownerId: 'a', title: 'Campus plan', groupId: null, createdAt: 'now' },
          { id: 'c3', ownerId: 'a', title: '   ', groupId: 'g1', createdAt: 'now' },
        ],
      })),
    });
    render(<ConversationsList api={api} />);
    expect(await screen.findByRole('link', { name: 'Charter review' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Campus plan' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Untitled conversation' })).not.toBeInTheDocument();

    // Collapse group hides its conversation link
    const toggle = screen.getByRole('button', { name: /^Governance\s+\d+$/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'Charter review' })).not.toBeInTheDocument();
    await user.click(toggle);
    expect(await screen.findByRole('link', { name: 'Charter review' })).toBeInTheDocument();

    // Move ungrouped conversation into Governance
    await user.selectOptions(screen.getByLabelText('Move Campus plan to group'), 'g1');
    expect(api.updateConversation).toHaveBeenCalledWith('c2', { groupId: 'g1' });
  });

  it('renames a conversation group and displays inline 409 duplicate error', async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      listConversationGroups: vi.fn(async () => ({
        groups: [
          { id: 'g1', ownerId: 'a', name: 'Governance', createdAt: 'now', updatedAt: 'now' },
          { id: 'g2', ownerId: 'a', name: 'Campuses', createdAt: 'now', updatedAt: 'now' },
        ],
      })),
      renameConversationGroup: vi.fn(async (id: string, name: string) => {
        if (name.toLowerCase() === 'campuses') {
          throw new ApiError('conflict', 'A conversation group with that name already exists', 409);
        }
        return { id, ownerId: 'a', name, createdAt: 'now', updatedAt: 'now' };
      }),
    });
    render(<ConversationsList api={api} />);
    await screen.findByRole('button', { name: 'Rename group Governance' });
    await user.click(screen.getByRole('button', { name: 'Rename group Governance' }));
    const input = screen.getByLabelText('Rename Governance');
    await user.clear(input);
    await user.type(input, 'Campuses');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/already exists/i);

    await user.clear(input);
    await user.type(input, 'Leadership');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(api.renameConversationGroup).toHaveBeenLastCalledWith('g1', 'Leadership');
    expect(await screen.findByRole('button', { name: /^Leadership\s+\d+$/ })).toBeInTheDocument();
  });

  it('deletes a conversation group after confirmation and returns conversations to ungrouped', async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      listConversationGroups: vi.fn(async () => ({
        groups: [{ id: 'g1', ownerId: 'a', name: 'Governance', createdAt: 'now', updatedAt: 'now' }],
      })),
      listConversations: vi.fn(async () => ({
        conversations: [{ id: 'c1', ownerId: 'a', title: 'Charter review', groupId: 'g1', createdAt: 'now' }],
      })),
    });
    render(<ConversationsList api={api} />);
    await screen.findByRole('button', { name: 'Delete group Governance' });
    await user.click(screen.getByRole('button', { name: 'Delete group Governance' }));
    await user.click(screen.getByRole('button', { name: 'Confirm delete group Governance' }));
    expect(api.deleteConversationGroup).toHaveBeenCalledWith('g1');
    expect(await screen.findByText('No groups yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Charter review' })).toBeInTheDocument();
  });

  it('shows "No groups yet" and search "No matches" empty states', async () => {
    const user = userEvent.setup();
    render(<ConversationsList api={fakeApi()} />);
    expect(await screen.findByText('No groups yet')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Search conversations'), 'zzzz-no-hit');
    expect(await screen.findByText('No matches')).toBeInTheDocument();
  });

  it('still renders conversations when loading conversation groups fails', async () => {
    const api = fakeApi({
      listConversationGroups: vi.fn(async () => { throw new ApiError('unavailable', 'Groups unavailable', 503); }),
    });
    render(<ConversationsList api={api} />);
    expect(await screen.findByRole('link', { name: 'First chat' })).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(/Groups unavailable/i);
  });

  it('suppresses raw error alerts on 401 when loading or starting a conversation', async () => {
    const user = userEvent.setup();
    const unauth = () => Promise.reject(new ApiError('unauthenticated', 'Authentication required', 401));
    const { unmount } = render(<ConversationsList api={fakeApi({ listConversations: vi.fn(unauth) })} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    unmount();

    render(<ConversationsList api={fakeApi({ createConversation: vi.fn(unauth) })} />);
    await screen.findByRole('link', { name: 'First chat' });
    await user.type(screen.getByLabelText('Ask Erwin'), 'Hello Erwin');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('Response bubble and citation chip', () => {
  it('renders citation status badge, version, protected source link and serving model inside the info/sources popup', async () => {
    const user = userEvent.setup();
    render(<ResponseBubble response={sampleResponse} />);
    expect(screen.queryByText(/Degraded response/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sources and model details' }));
    expect(screen.getByText('Approved')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Vision 2040 plan/ })).toHaveAttribute(
      'href', '/api/sources/doc-1?version=1.0.0&locator=%C2%A72',
    );
    expect(screen.getByText(/Serving model: model-x/)).toBeInTheDocument();
  });

  it('renders external web sources separately with safe link attributes inside the info/sources popup', async () => {
    const user = userEvent.setup();
    render(
      <ResponseBubble
        response={{
          ...sampleResponse,
          webSources: [
            { title: 'Rhema Global', url: 'https://example.org/rhema' },
            { title: 'Unsafe JS', url: 'javascript:alert(1)' },
          ],
        }}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Sources and model details' }));
    expect(screen.getByText('External web sources')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Rhema Global' });
    expect(link).toHaveAttribute('href', 'https://example.org/rhema');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer noopener');
    expect(screen.queryByRole('link', { name: 'Unsafe JS' })).not.toBeInTheDocument();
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

  it('exports JSON and deletes an archived conversation after confirmation', async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      updateConversation: vi.fn(async (_id, patch) => ({
        id: 'c1',
        ownerId: 'a',
        title: 'First chat',
        createdAt: 'now',
        archivedAt: patch.archived ? '2026-12-28T00:00:00Z' : null,
      })),
    });
    render(<ChatView api={api} conversationId="c1" />);
    expect((await screen.findAllByText('The answer is in the plan.')).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Export as JSON' }));
    expect(api.exportConversation).toHaveBeenCalledWith('c1');
    expect(screen.queryByRole('button', { name: 'Delete conversation' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Archive' }));
    await user.click(await screen.findByRole('button', { name: 'Delete conversation' }));
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(api.deleteConversation).toHaveBeenCalledWith('c1');
  });

  it('moves the current conversation between groups via the group select', async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      listConversationGroups: vi.fn(async () => ({
        groups: [{ id: 'g1', ownerId: 'a', name: 'Governance', createdAt: 'now', updatedAt: 'now' }],
      })),
    });
    render(<ChatView api={api} conversationId="c1" />);
    const select = await screen.findByLabelText('Conversation group');
    await user.selectOptions(select, 'g1');
    expect(api.updateConversation).toHaveBeenCalledWith('c1', { groupId: 'g1' });
  });

  it('shows web search toggle only when enabled by feature flag and defaults to off', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<ChatView api={fakeApi()} conversationId="c1" />);
    await screen.findByLabelText('Ask Erwin');
    expect(screen.queryByRole('checkbox', { name: 'Web search' })).not.toBeInTheDocument();
    unmount();

    const api = fakeApi({
      getFeatures: vi.fn(async () => ({
        features: [
          { key: 'conversations_enabled', enabled: true },
          { key: 'sse_realtime', enabled: true },
          { key: 'maintenance_mode', enabled: false },
          { key: 'web_search', enabled: true },
        ],
      })),
    });
    render(<ChatView api={api} conversationId="c1" />);
    const toggle = await screen.findByRole('checkbox', { name: 'Web search' });
    expect(toggle).not.toBeChecked();
    await user.click(toggle);
    await user.type(screen.getByLabelText('Ask Erwin'), 'Search latest{Enter}');
    expect(api.sendRequest).toHaveBeenCalledWith('c1', 'Search latest', undefined, { webSearch: true });
  });
});

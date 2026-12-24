import { render, screen } from '@testing-library/react';
import { Tabs } from '../components/chrome';
import { parseRoute } from '../router';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatView } from './Chat';
import { DashboardPage, ModelStatusCard } from './Dashboard';
import { TasksPage } from './Tasks';
import { closeAllConnections } from '../realtime/events';
import type { ApiClient, ResponseRecord } from '../api/client';

class MockEventSource {
  static instances: MockEventSource[] = [];
  static CONNECTING = 0; static OPEN = 1; static CLOSED = 2;
  url: string; readyState = 1; onopen: (() => void) | null = null;
  onerror: (() => void) | null = null; onmessage: ((m: MessageEvent) => void) | null = null;
  listeners = new Map<string, ((m: MessageEvent) => void)[]>();
  constructor(url: string) { this.url = url; MockEventSource.instances.push(this); }
  addEventListener(type: string, fn: (m: MessageEvent) => void) {
    const list = this.listeners.get(type) ?? []; list.push(fn); this.listeners.set(type, list);
  }
  close() { this.readyState = 2; }
  emit(type: string, payload: unknown) {
    const data = typeof payload === 'string' ? payload : JSON.stringify(payload);
    for (const fn of this.listeners.get(type) ?? []) fn({ data } as MessageEvent);
  }
  fireOpen() { this.onopen?.(); }
  fireError(state = 2) { this.readyState = state; this.onerror?.(); }
}

const sampleResponse: ResponseRecord = {
  id: 'resp1', requestId: 'req1', conversationId: 'c1', text: 'The answer is in the plan.',
  servingModel: 'model-x', degraded: false, createdAt: 'now', citations: [],
};

function fakeApi(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    listConversations: vi.fn(async () => ({ conversations: [] })),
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

afterEach(() => { closeAllConnections(); MockEventSource.instances = []; vi.unstubAllGlobals(); });

describe('Chat SSE avatar states', () => {
  it('maps thinking and delta to avatar states, then renders on response.completed', async () => {
    vi.stubGlobal('EventSource', MockEventSource);
    let pollCalls = 0;
    const api = fakeApi({ getOperation: vi.fn(async () => (pollCalls++ === 0 ? { id: 'op1', status: 'running' as const } : { id: 'op1', status: 'completed' as const, response: { ...sampleResponse, id: 'resp2', text: 'Second answer.' } })) });
    render(<ChatView api={api} conversationId="c1" />);
    const source = await vi.waitFor(() => {
      const found = MockEventSource.instances.find((s) => s.url.includes('/conversations/c1/events'));
      if (!found) throw new Error('no thread stream');
      return found;
    });
    source.fireOpen();
    await userEvent.setup().type(await screen.findByLabelText('Ask Erwin'), 'What next?{Enter}');
    // Bounded status poll runs even while SSE appears open (V8); the
    // fake getOperation returns completed, so the SSE path still renders.
    expect(api.getOperation).toHaveBeenCalledWith('op1');
    source.emit('request.thinking', { type: 'request.thinking', conversationId: 'c1', requestId: 'req2', operationId: 'op1' });
    expect(await screen.findByText('Erwin is thinking…')).toBeInTheDocument();
    source.emit('response.delta', { type: 'response.delta', conversationId: 'c1', requestId: 'req2', operationId: 'op1', data: { sequence: 1, chars: 12 } });
    expect(await screen.findByText('Erwin is writing a response…')).toBeInTheDocument();
    source.emit('response.completed', { type: 'response.completed', conversationId: 'c1', requestId: 'req2', operationId: 'op1' });
    expect(await screen.findByText('Second answer.')).toBeInTheDocument();
    expect(api.getOperation).toHaveBeenCalledWith('op1');
  });

  it('shows the failure category on response.failed', async () => {
    vi.stubGlobal('EventSource', MockEventSource);
    const api = fakeApi({ getOperation: vi.fn(async () => ({ id: 'op1', status: 'failed' as const, errorCategory: 'provider_unavailable' as const })) });
    render(<ChatView api={api} conversationId="c1" />);
    const source = await vi.waitFor(() => {
      const found = MockEventSource.instances.find((s) => s.url.includes('/conversations/c1/events'));
      if (!found) throw new Error('no thread stream');
      return found;
    });
    source.fireOpen();
    await userEvent.setup().type(await screen.findByLabelText('Ask Erwin'), 'Hi{Enter}');
    await vi.waitFor(() => expect(api.sendRequest).toHaveBeenCalled()); await new Promise((r) => setTimeout(r, 0));
    source.emit('response.failed', { type: 'response.failed', conversationId: 'c1', requestId: 'req2', operationId: 'op1' });
    expect(await screen.findByRole('alert', {}, { timeout: 3000 })).toHaveTextContent(/could not answer/i);
  });

  it('falls back to polling when SSE is unavailable', async () => {
    vi.stubGlobal('EventSource', MockEventSource);
    const api = fakeApi();
    render(<ChatView api={api} conversationId="c1" />);
    await vi.waitFor(() => expect(MockEventSource.instances.length).toBeGreaterThan(0));
    MockEventSource.instances[0]?.fireError(2);
    // SSE closed: submit polls the operation.
    await userEvent.setup().type(await screen.findByLabelText('Ask Erwin'), 'Hi{Enter}');
    expect(await screen.findByText('Second answer.')).toBeInTheDocument();
    expect(api.getOperation).toHaveBeenCalled();
  });
});

describe('Dashboard', () => {
  it('shows unknown model status, then updates from SSE-driven state', () => {
    const { rerender } = render(<DashboardPage modelStatus={null} fetchFn={vi.fn(async () => new Response('<html/>', { status: 200 }))} />);
    expect(screen.getByText('Model status unknown')).toBeInTheDocument();
    rerender(<DashboardPage modelStatus="degraded" fetchFn={vi.fn(async () => new Response('<html/>', { status: 200 }))} />);
    expect(screen.getByText('degraded')).toBeInTheDocument();
  });

  it('renders the iframe after a successful probe and a fallback link', async () => {
    render(<DashboardPage modelStatus={null} fetchFn={vi.fn(async () => new Response('<html/>', { status: 200 }))} />);
    expect(await screen.findByTitle('Dashboard')).toHaveAttribute('src', '/dashboard');
    expect(screen.getByRole('link', { name: 'Open Dashboard in full page' })).toBeInTheDocument();
  });

  it('shows an error state when the probe fails', async () => {
    render(<DashboardPage modelStatus={null} fetchFn={vi.fn(async () => new Response('no', { status: 401 }))} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not load Dashboard/i);
  });

  it('ModelStatusCard never invents a status', () => {
    render(<ModelStatusCard status={null} />);
    expect(screen.getByText('Model status unknown')).toBeInTheDocument();
  });
});

describe('Tasks', () => {
  it('renders the server iframe with Draft/Approved guidance', async () => {
    render(<TasksPage fetchFn={vi.fn(async () => new Response('<html/>', { status: 200 }))} />);
    expect(await screen.findByTitle('Tasks')).toHaveAttribute('src', '/tasks');
    expect(screen.getByText(/Draft records are working copies/i)).toBeInTheDocument();
  });

  it('reloads the iframe when reloadKey changes', async () => {
    const { rerender } = render(<TasksPage reloadKey={0} fetchFn={vi.fn(async () => new Response('<html/>', { status: 200 }))} />);
    const first = await screen.findByTitle('Tasks');
    rerender(<TasksPage reloadKey={1} fetchFn={vi.fn(async () => new Response('<html/>', { status: 200 }))} />);
    const second = await screen.findByTitle('Tasks');
    expect(second).not.toBe(first);
  });
});

describe('routing and Tasks badge', () => {
  it('routes shell pages under /app/* and tab hrefs match', () => {
    expect(parseRoute('/app/dashboard').name).toBe('dashboard');
    expect(parseRoute('/app/tasks').name).toBe('tasks');
    expect(parseRoute('/dashboard').name).toBe('sign-in');
    render(<Tabs current="conversations" />);
    expect(screen.getByRole('link', { name: /Dashboard/ })).toHaveAttribute('href', '/app/dashboard');
    expect(screen.getByRole('link', { name: /Tasks/ })).toHaveAttribute('href', '/app/tasks');
  });
  it('renders the Tasks badge when tasksUpdated is set', () => {
    const { unmount } = render(<Tabs current="conversations" tasksUpdated />);
    expect(screen.getByText(/Updated/)).toBeInTheDocument();
    unmount();
    render(<Tabs current="tasks" tasksUpdated={false} />);
    expect(screen.queryByText(/Updated/)).not.toBeInTheDocument();
  });
});

describe('completion confirmation retry', () => {
  it('renders after first getOperation returns running then completed', async () => {
    vi.stubGlobal('EventSource', MockEventSource);
    const getOperation = vi.fn()
      .mockResolvedValueOnce({ id: 'op1', status: 'running' })
      .mockResolvedValue({ id: 'op1', status: 'completed', response: { ...sampleResponse, id: 'resp2', text: 'Second answer.' } });
    const api = fakeApi({ getOperation });
    render(<ChatView api={api} conversationId="c1" />);
    const source = await vi.waitFor(() => { const f = MockEventSource.instances.find((s) => s.url.includes('/conversations/c1/events')); if (!f) throw new Error('no stream'); return f; });
    source.fireOpen();
    await userEvent.setup().type(await screen.findByLabelText('Ask Erwin'), 'Hi{Enter}');
    await vi.waitFor(() => expect(api.sendRequest).toHaveBeenCalled()); await new Promise((r) => setTimeout(r, 0));
    source.emit('response.completed', { type: 'response.completed', conversationId: 'c1', requestId: 'req2', operationId: 'op1' });
    expect(await screen.findByText('Second answer.', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(getOperation).toHaveBeenCalledTimes(2);
  });

  it('fails after running then failed on response.failed', async () => {
    vi.stubGlobal('EventSource', MockEventSource);
    const getOperation = vi.fn()
      .mockResolvedValueOnce({ id: 'op1', status: 'running' })
      .mockResolvedValue({ id: 'op1', status: 'failed' as const, errorCategory: 'provider_unavailable' as const });
    const api = fakeApi({ getOperation });
    render(<ChatView api={api} conversationId="c1" />);
    const source = await vi.waitFor(() => { const f = MockEventSource.instances.find((s) => s.url.includes('/conversations/c1/events')); if (!f) throw new Error('no stream'); return f; });
    source.fireOpen();
    await userEvent.setup().type(await screen.findByLabelText('Ask Erwin'), 'Hi{Enter}');
    await vi.waitFor(() => expect(api.sendRequest).toHaveBeenCalled()); await new Promise((r) => setTimeout(r, 0));
    source.emit('response.failed', { type: 'response.failed', conversationId: 'c1', requestId: 'req2', operationId: 'op1' });
    expect(await screen.findByRole('alert', {}, { timeout: 3000 })).toHaveTextContent(/could not answer/i);
    expect(screen.queryByText('Erwin is writing a response…')).not.toBeInTheDocument();
  });

  it('matches an event by requestId only', async () => {
    vi.stubGlobal('EventSource', MockEventSource);
    const api = fakeApi();
    render(<ChatView api={api} conversationId="c1" />);
    const source = await vi.waitFor(() => { const f = MockEventSource.instances.find((s) => s.url.includes('/conversations/c1/events')); if (!f) throw new Error('no stream'); return f; });
    source.fireOpen();
    await userEvent.setup().type(await screen.findByLabelText('Ask Erwin'), 'Hi{Enter}');
    await vi.waitFor(() => expect(api.sendRequest).toHaveBeenCalled()); await new Promise((r) => setTimeout(r, 0));
    source.emit('response.completed', { type: 'response.completed', conversationId: 'c1', requestId: 'req2' });
    expect(await screen.findByText('Second answer.')).toBeInTheDocument();
  });

  it('loads the new conversation when conversationId changes', async () => {
    vi.stubGlobal('EventSource', MockEventSource);
    const api = fakeApi({ getConversation: vi.fn(async (id: string) => ({ conversation: { id, ownerId: 'a', title: id === 'c2' ? 'Second chat' : 'First chat', createdAt: 'now' }, responses: [] })) });
    const { rerender } = render(<ChatView api={api} conversationId="c1" />);
    expect(await screen.findByText('First chat')).toBeInTheDocument();
    rerender(<ChatView api={api} conversationId="c2" />);
    expect(await screen.findByText('Second chat')).toBeInTheDocument();
  });
});

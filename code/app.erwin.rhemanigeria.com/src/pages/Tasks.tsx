import { AppShell } from '../components/chrome';
import { ServerFrame } from '../components/ServerFrame';

// Tasks are server-rendered HTML (queue, detail, comments and decision
// forms). There is no JSON API for them, so the iframe is the honest
// approach: approve/reject decisions go through the server forms with
// their CSRF and assignee checks, and Draft vs Approved records render
// exactly as the server distinguishes them. The front end does not
// reimplement decision logic. On task.created/task.updated SSE events
// the caller bumps `reloadKey`, reloading the iframe.
export function TasksPage({ reloadKey, fetchFn, tasksUpdated }: { reloadKey?: number; fetchFn?: typeof fetch; tasksUpdated?: boolean }) {
  return (
    <AppShell current="tasks" tasksUpdated={tasksUpdated}>
      <div className="panel">
        <h1>Tasks</h1>
        <p className="note" style={{ marginTop: '0.5rem', marginBottom: '1rem' }}>
          Draft records are working copies; only Approved records are authoritative.
          Approve or reject from the task form below — decisions are submitted to the server.
        </p>
        <ServerFrame src="/tasks" title="Tasks" reloadKey={reloadKey} fetchFn={fetchFn} />
      </div>
    </AppShell>
  );
}

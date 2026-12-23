import { AppShell } from '../components/chrome';
import { ServerFrame } from '../components/ServerFrame';
import type { ModelStatusValue } from '../realtime/events';

// Dashboard content (pending decisions, blockers, 15 goals as targets only,
// workstream health) is server-rendered HTML and stays the single source of
// truth in the iframe. The only native addition is this live Model Status
// card, fed by app-wide SSE `model.status` events. Until the first event
// arrives the status is honestly "unknown"; nothing is invented.
export function ModelStatusCard({ status }: { status: ModelStatusValue | null }) {
  return (
    <section className="model-status-card" aria-label="Model status">
      <h2>Model status</h2>
      <p>{status ? status : 'Model status unknown'}</p>
    </section>
  );
}

export function DashboardPage({ modelStatus, tasksUpdated, fetchFn }: {
  modelStatus: ModelStatusValue | null; tasksUpdated?: boolean; fetchFn?: typeof fetch;
}) {
  return (
    <AppShell current="dashboard" tasksUpdated={tasksUpdated}>
      <div className="panel">
        <h1>Dashboard</h1>
        <ModelStatusCard status={modelStatus} />
        <ServerFrame src="/dashboard" title="Dashboard" fetchFn={fetchFn} />
      </div>
    </AppShell>
  );
}

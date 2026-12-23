import { StatusBadge, type RecordStatus } from "./status-badge";

export type ModelState = "active" | "fallback" | "degraded";

interface ModelStatusProps {
  model: string;
  state: ModelState;
  updated: string;
  fallbackNote?: string;
}

const stateMap: Record<ModelState, { status: RecordStatus; label: string }> = {
  active: { status: "approved", label: "Active" },
  fallback: { status: "draft", label: "Fallback in use" },
  degraded: { status: "blocked", label: "Degraded" },
};

// Model status card. It says which model is answering and whether answers may be slower or less complete.
export function ModelStatus({ model, state, updated, fallbackNote }: ModelStatusProps) {
  const mapped = stateMap[state];
  return (
    <section className="erwin-model-status" aria-labelledby="model-status-heading">
      <h3 id="model-status-heading" style={{ fontSize: "var(--text-base)", margin: 0 }}>
        Model status
      </h3>
      <StatusBadge status={mapped.status} label={mapped.label} />
      <dl>
        <dt>Model</dt>
        <dd>{model}</dd>
        <dt>Last checked</dt>
        <dd>{updated}</dd>
      </dl>
      {fallbackNote && <p className="erwin-helper">{fallbackNote}</p>}
    </section>
  );
}

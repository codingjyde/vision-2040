import { useMemo } from "react";
import {
  BarChart,
  Card,
  DataTable,
  KpiCard,
  KpiGrid,
  Legend,
  LineChart,
  ProgressBar,
  StatusBreakdown,
  type Column,
} from "../../components/erwin";

interface ExampleRecord {
  id: string;
  name: string;
  phase: string;
  owner: string;
  progress: number;
  status: "approved" | "draft" | "blocked";
}

const records: ExampleRecord[] = [
  { id: "r1", name: "Example: readiness note", phase: "Phase 2", owner: "Finance", progress: 72, status: "draft" },
  { id: "r2", name: "Example: gate summary", phase: "Phase 2", owner: "Delivery", progress: 100, status: "approved" },
  { id: "r3", name: "Example: assurance review", phase: "Phase 3", owner: "Assurance", progress: 18, status: "blocked" },
  { id: "r4", name: "Example: stakeholder pack", phase: "Phase 1", owner: "Programme office", progress: 91, status: "approved" },
  { id: "r5", name: "Example: budget forecast", phase: "Phase 3", owner: "Finance", progress: 40, status: "draft" },
];

const columns: Column<ExampleRecord>[] = [
  { key: "name", header: "Record", cell: (r) => r.name, sortValue: (r) => r.name },
  { key: "phase", header: "Phase", cell: (r) => r.phase, sortValue: (r) => r.phase },
  { key: "owner", header: "Owner", cell: (r) => r.owner, sortValue: (r) => r.owner },
  { key: "progress", header: "Progress", cell: (r) => `${r.progress}%`, sortValue: (r) => r.progress, numeric: true },
  { key: "status", header: "Status", cell: (r) => r.status.charAt(0).toUpperCase() + r.status.slice(1), sortValue: (r) => r.status },
];

const monthly = [
  { label: "Sep", value: 42 },
  { label: "Oct", value: 58 },
  { label: "Nov", value: null },
  { label: "Dec", value: 74 },
];

const barItems = [
  { label: "Phase 1", value: 12 },
  { label: "Phase 2", value: 9, tone: "earth" as const },
  { label: "Phase 3", value: 5 },
];

// Data and reporting: tables, KPIs, progress, charts and their text alternatives. All figures are examples.
export function DataSection() {
  const counts = useMemo(
    () => ({
      approved: records.filter((r) => r.status === "approved").length,
      draft: records.filter((r) => r.status === "draft").length,
      blocked: records.filter((r) => r.status === "blocked").length,
    }),
    [],
  );

  return (
    <section id="data" className="erwin-section" aria-labelledby="data-heading">
      <h2 id="data-heading">Data and reporting</h2>
      <span className="erwin-example-label">Example figures, not real programme data</span>

      <KpiGrid>
        <KpiCard label="Example: milestones met" value={18} unit="of 24" target={20} maxForBar={24} note="Example figure." />
        <KpiCard label="Example: spend to date" value={null} note="Not measured yet. Shown as a gap, never as zero." />
        <KpiCard label="Example: open decisions" value={3} note="Example figure." />
      </KpiGrid>

      <Card title="Progress" eyebrow="With a target marker">
        <ProgressBar label="Example: phase 2 completion" value={62} max={100} target={75} unitLabel="%" />
        <ProgressBar label="Example: data quality checks" value={null} max={100} />
      </Card>

      <Card title="Records" eyebrow="Sortable and searchable">
        <DataTable
          caption="Example records"
          columns={columns}
          rows={records}
          rowKey={(r) => r.id}
          searchText={(r) => r.name}
          searchLabel="Search example records"
          emptyMessage="No example records match your search."
        />
      </Card>

      <BarChart caption="Example: items closed by phase" items={barItems} max={12} />

      <Card title="Trend" eyebrow="Example">
        <LineChart caption="Example: percentage complete by month" points={monthly} max={100} unit="%" />
        <Legend items={[{ label: "Example series", color: "var(--erwin-ink)" }]} />
      </Card>

      <StatusBreakdown
        caption="Example: records by status"
        segments={[
          { label: "Approved", count: counts.approved, tone: "approved" },
          { label: "Draft", count: counts.draft, tone: "draft" },
          { label: "Blocked", count: counts.blocked, tone: "blocked" },
        ]}
      />
    </section>
  );
}

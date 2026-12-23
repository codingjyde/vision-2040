import type pg from 'pg';
import type { Task } from './approval.js';
export interface GoalTarget { id: string; label: string; target: string; workstream: string; sourcePath: string; sourceVersion: string; measured?: string | null; }
export interface GoalsSource { loadGoals(): Promise<GoalTarget[]>; }
export class FixtureGoalsSource implements GoalsSource {
  async loadGoals(): Promise<GoalTarget[]> {
    return Array.from({ length: 15 }, (_, i) => ({ id: `goal-${i + 1}`, label: `Vision 2040 goal ${i + 1}`, target: `Target ${i + 1} (target only)`, workstream: `WS0${(i % 9) + 1}`, sourcePath: 'corpus/governance/goals.md', sourceVersion: '1.0.0', measured: null }));
  }
}
export interface ProgrammeState { workstream: string; ownerId: string | null; blockers: string[]; deliverables: string[]; sourcePath: string; sourceVersion: string; }
export interface DashboardStore { listProgramme(): Promise<ProgrammeState[]>; }
export class InMemoryDashboardStore implements DashboardStore { rows: ProgrammeState[] = []; async listProgramme() { return [...this.rows]; } }
type Row = Record<string, unknown>;
export class PgDashboardStore implements DashboardStore {
  constructor(private readonly pool: pg.Pool) {}
  async listProgramme() { const { rows } = await this.pool.query<Row>('SELECT * FROM programme_state ORDER BY workstream'); return rows.map((r) => ({ workstream: r.workstream as string, ownerId: (r.owner_id as string | null) ?? null, blockers: Array.isArray(r.blockers) ? r.blockers as string[] : (typeof r.blockers === 'string' ? JSON.parse(r.blockers) : []), deliverables: Array.isArray(r.deliverables) ? r.deliverables as string[] : (typeof r.deliverables === 'string' ? JSON.parse(r.deliverables) : []), sourcePath: r.source_path as string, sourceVersion: r.source_version as string })); }
}
export interface DashboardModelStatus { status: 'available' | 'degraded' | 'unavailable'; endpoint: string | null; model: string | null; }
export interface DashboardData { pendingDecisions: Task[]; blockers: { workstream: string; blocker: string; sourcePath: string; sourceVersion: string }[]; goals: GoalTarget[]; modelStatus: DashboardModelStatus; }
export async function buildDashboard(deps: { tasks: Task[]; store: DashboardStore; goals: GoalsSource; modelStatus: DashboardModelStatus; readableWorkstreams?: string[] }): Promise<DashboardData> {
  const programme = await deps.store.listProgramme();
  const visible = deps.readableWorkstreams ? programme.filter((p) => deps.readableWorkstreams!.includes(p.workstream)) : programme;
  const blockers = visible.flatMap((p) => p.blockers.map((b) => ({ workstream: p.workstream, blocker: b, sourcePath: p.sourcePath, sourceVersion: p.sourceVersion })));
  const goals = await deps.goals.loadGoals();
  return { pendingDecisions: deps.tasks, blockers, goals, modelStatus: deps.modelStatus };
}

import { parseFrontmatter } from './document-metadata.js';
import type { GitReadService } from './git-read.js';
export function parseVisionGoals(text: string): GoalTarget[] {
  let version = '';
  try { const v = parseFrontmatter(text).record.version; if (typeof v === 'string') version = v; } catch { /* fall through to body parsing */ }
  if (!version) { const m = text.match(/^Version:\s*(\S+)$/m); if (m) version = m[1]!; }
  const goalsSection = text.split(/^## Goals\s*$/m)[1] ?? '';
  const items = [...goalsSection.matchAll(/^(\d+)\.\s+(.+)$/gm)].map((m) => ({ n: Number(m[1]), text: m[2]!.trim() }));
  if (items.length !== 15 || items.some((g, i) => g.n !== i + 1) || !version) return [];
  return items.map((g) => ({ id: `goal-${g.n}`, label: `Vision 2040 goal ${g.n}`, target: g.text, workstream: '', sourcePath: 'corpus/sources/vision-2040-goals.md', sourceVersion: version, measured: null }));
}
export class GitGoalsSource implements GoalsSource {
  constructor(private readonly git: GitReadService, private readonly ref: string, private readonly path = 'corpus/sources/vision-2040-goals.md') {}
  async loadGoals(): Promise<GoalTarget[]> {
    try {
      const commit = await this.git.resolveAuthoritativeCommit(this.ref);
      const text = await this.git.readBlob(commit, this.path, null, 'dashboard-goals');
      return parseVisionGoals(text); // [] when unparseable/missing -> unmeasured, never invented
    } catch { return []; }
  }
}

import { page, esc } from './tabs.js';
import type { DashboardData } from '../../repository-service/dashboard.js';
export function renderDashboard(d: DashboardData): string {
  return page('dashboard', 'Dashboard',
    `<h2>Pending decisions</h2>${d.pendingDecisions.length ? `<ul>${d.pendingDecisions.map((t) => `<li><a href="/tasks/${esc(t.id)}">${esc(t.step)} · ${esc(t.status)}</a></li>`).join('')}</ul>` : '<p>None.</p>'}
    <h2>Blockers</h2>${d.blockers.length ? `<ul>${d.blockers.map((b) => `<li>${esc(b.workstream)}: ${esc(b.blocker)} <small>(${esc(b.sourcePath)} ${esc(b.sourceVersion)})</small></li>`).join('')}</ul>` : '<p>None recorded.</p>'}
    <h2>Goals (targets)</h2><ul>${d.goals.map((g) => `<li>${esc(g.label)}: ${esc(g.target)} — ${g.measured ? esc(g.measured) : 'Unmeasured'} <small>(${esc(g.sourcePath)} ${esc(g.sourceVersion)})</small></li>`).join('')}</ul>
    <h2>Model status</h2><p>${esc(d.modelStatus.status)}${d.modelStatus.model ? ` · ${esc(d.modelStatus.model)}` : ''}</p>`);
}

import { unavailable } from '../common/errors.js';
import type { FeatureFlagService } from './feature-flags.js';
/** Fail-closed maintenance check for mutations. Store error / missing flag /
 *  missing service in production -> 503. Reads are unaffected. */
export async function assertNotMaintenance(deps: { featureFlags?: FeatureFlagService | undefined; production?: boolean }): Promise<void> {
  if (!deps.featureFlags) { if (deps.production) throw unavailable('Feature flags unavailable; failing closed'); return; }
  let on: boolean;
  try { on = await deps.featureFlags.isEnabledStrict('maintenance_mode'); } catch (e) { if (e instanceof Error && 'category' in e) throw e; throw unavailable('Maintenance mode lookup failed; failing closed'); }
  if (on) throw unavailable('Maintenance mode: mutations are blocked');
}
export async function requireDecisionDraftsEnabled(deps: { enabled: boolean; featureFlags?: FeatureFlagService | undefined }): Promise<void> {
  if (!deps.enabled) throw unavailable('Decision drafts are disabled');
  if (!deps.featureFlags) throw unavailable('Decision drafts feature flag unavailable; failing closed');
  let on: boolean;
  try { on = await deps.featureFlags.isEnabledStrict('decision_drafts'); } catch (e) { if (e instanceof Error && 'category' in e) throw e; throw unavailable('Decision drafts feature flag lookup failed; failing closed'); }
  if (!on) throw unavailable('Decision drafts are disabled');
}

// H9: server-side feature-flag evaluation, fail-closed.
// Reads feature_flags through a HostAdminStore (PgHostAdminStore in
// production), caches briefly, and on any store error or missing key
// returns disabled. Security controls never consult this service.
import { DEFAULT_FEATURE_FLAGS, type FeatureFlag, type HostAdminStore } from './host-admin.js';
import { unavailable } from '../common/errors.js';

export const FAIL_CLOSED_FEATURE_FLAGS: FeatureFlag[] = DEFAULT_FEATURE_FLAGS.map((f) => ({ ...f, enabled: false }));

export interface FeatureFlagReader { getFeatureFlag(key: string): Promise<FeatureFlag | null>; listFeatureFlags(): Promise<FeatureFlag[]>; }

export class FeatureFlagService {
  private cache = new Map<string, { enabled: boolean; expiresAt: number }>();
  constructor(private readonly store: FeatureFlagReader, private readonly ttlMs = 5000) {}
  async isEnabled(key: string): Promise<boolean> {
    const hit = this.cache.get(key);
    if (hit && hit.expiresAt > Date.now()) return hit.enabled;
    try {
      const flag = await this.store.getFeatureFlag(key);
      if (!flag) { this.cache.set(key, { enabled: false, expiresAt: Date.now() + this.ttlMs }); return false; }
      this.cache.set(key, { enabled: flag.enabled, expiresAt: Date.now() + this.ttlMs });
      return flag.enabled;
    } catch { return false; }
  }
  invalidate(key?: string): void { if (key) this.cache.delete(key); else this.cache.clear(); }
  // Synchronous cache read for hot paths (gateway): unknown keys are disabled.
  isEnabledCached(key: string): boolean { const hit = this.cache.get(key); return !!(hit && hit.expiresAt > Date.now() && hit.enabled); }
  async refresh(key: string): Promise<boolean> { this.cache.delete(key); return this.isEnabled(key); }
  /** Fail-closed read: throws (503) on store error or missing flag. Never uses the lenient cache. */
  async isEnabledStrict(key: string): Promise<boolean> {
    const flag = await this.store.getFeatureFlag(key);
    if (!flag) throw unavailable(`Feature flag ${key} is missing; failing closed`);
    return flag.enabled;
  }
}
export function featureFlagsFromStore(store: HostAdminStore): FeatureFlagService { return new FeatureFlagService(store); }
/** Fail-closed stub when no flag service is available: every feature OFF,
 *  and maintenance_mode treated as ON so gated mutations return 503. */
export class FailClosedFeatureFlagService extends FeatureFlagService {
  constructor() { super({ getFeatureFlag: async () => null, listFeatureFlags: async () => FAIL_CLOSED_FEATURE_FLAGS }); }
  override async isEnabled(key: string): Promise<boolean> { return key === 'maintenance_mode' ? true : false; }
  override async isEnabledStrict(key: string): Promise<boolean> { if (key === 'maintenance_mode') return true; throw unavailable(`Feature flag ${key} is unavailable; failing closed`); }
  override isEnabledCached(_key: string): boolean { return false; }
}
export function failClosedFeatureFlags(): FailClosedFeatureFlagService { return new FailClosedFeatureFlagService(); }

/**
 * FeatureSwitchStore in memory, as cloud/sql/institutions/039_feature_switches.sql: the generated row rules (policyOf:
 * every member reads the switches, a manager sets one in their own name), one switch per tenant and feature. Its table
 * lives in the memory tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes it.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import { FEATURES, type FeatureSwitch } from '../../contracts/features.ts';
import type { FeatureSwitchStore } from '../../ports/features.ts';

export interface FeatureTables {
  /** key: tenant \u0000 feature */
  featureSwitches: Map<string, FeatureSwitch>;
  /** the operator's platform-level settings (inst.platform_settings of 039): key → value */
  platformSettings: Map<string, unknown>;
}

export const featureKey = (tenantId: string, feature: string): string => `${tenantId}\u0000${feature}`;

export function featuresFor(db: { t: FeatureTables }, f: RowFacts): FeatureSwitchStore {
  const p = policyOf('feature_switches');
  const row = (s: FeatureSwitch) => ({ tenant_id: s.tenantId, feature: s.feature, set_by: s.setBy });
  const readable = (s: FeatureSwitch | undefined): s is FeatureSwitch => !!s && rowAllowed(p.select, row(s), f);
  return {
    switchOf(tenantId, feature) {
      const s = db.t.featureSwitches.get(featureKey(tenantId, feature));
      return Promise.resolve(readable(s) ? s : null);
    },
    switches(tenantId) {
      return Promise.resolve([...db.t.featureSwitches.values()].filter(s => s.tenantId === tenantId && readable(s)));
    },
    platformSwitchOf(feature) {
      const v = db.t.platformSettings.get(`${feature}.enabled`);
      return Promise.resolve(typeof v === 'boolean' ? v : null);
    },
    setSwitch(s) {
      if (!(FEATURES as readonly string[]).includes(s.feature)) return Promise.reject(new Error(`no feature ${s.feature}`));
      const was = db.t.featureSwitches.get(featureKey(s.tenantId, s.feature));
      const allowed = was
        ? !!p.update && rowAllowed(p.update, row(was), f) && rowAllowed(p.updateCheck ?? p.update, row(s), f)
        : rowAllowed(p.insert, row(s), f);
      if (!allowed) return Promise.reject(new Error('row-level security refuses this switch'));
      db.t.featureSwitches.set(featureKey(s.tenantId, s.feature), Object.freeze({ ...s }));
      return Promise.resolve();
    },
  };
}

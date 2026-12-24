/**
 * A tenant's feature switches (docs/adr/016, "Per-tenant feature switches"): one switch per feature of the institutions'
 * area that the plan's rollback asks to switch off per tenant ("feature flag per tenant off: the data stays, the feature
 * is hidden") — teacher development (`tdev`, docs/adr/062), lesson planning with its outcomes and AI drafts (`plan`,
 * docs/adr/060, 061) and the pedagogy policy at run time with the teachers' predictions (`pedagogy`, docs/adr/064).
 * Each is the setting `<feature>.enabled` of the settings registry (levels platform and tenant); a manager sets the
 * tenant's level with org.set_feature, kept in `inst.feature_switches` (FeatureSwitchStore, src/ports/features.ts).
 */
import { SETTINGS } from './settings/catalog.ts';

export const FEATURES = ['tdev', 'plan', 'pedagogy'] as const;
export type FeatureId = (typeof FEATURES)[number];

/** the setting a feature's switch is: `tdev.enabled`, `plan.enabled`, `pedagogy.enabled` */
export const featureSetting = (f: FeatureId): `${FeatureId}.enabled` => `${f}.enabled`;

/** A tenant's switch for one feature: off hides the feature from everyone, its data stays. */
export interface FeatureSwitch {
  readonly tenantId: string;
  readonly feature: FeatureId;
  readonly enabled: boolean;
  readonly setBy: string;
  readonly setAt: number;
}

export interface EffectiveFeature {
  readonly enabled: boolean;
  readonly level: 'platform' | 'tenant';
}

/**
 * Whether a feature is on for a tenant (its setting `<feature>.enabled`): the tenant's switch when a manager set it,
 * else the platform's level, the registry's default for this app version (phase-3 review S1-12).
 */
export function featureEnabled(feature: FeatureId, sw: Pick<FeatureSwitch, 'enabled'> | null): EffectiveFeature {
  if (sw) return { enabled: sw.enabled, level: 'tenant' };
  return { enabled: SETTINGS.find(s => s.key === featureSetting(feature))?.default !== false, level: 'platform' };
}

/**
 * FeatureSwitchStore (docs/adr/016, "Per-tenant feature switches"): a tenant's switch per feature (`tdev`, `plan`,
 * `pedagogy`: src/contracts/features.ts). It runs inside a tenancy unit of work (src/ports/tenancy.ts), as the person
 * named there; row-level security (TABLE_POLICIES in src/contracts/authz.ts, cloud/sql/institutions/039_feature_switches.sql)
 * decides: every member reads the tenant's switches, its managers set them in their own name. A switch is never deleted
 * (but with its tenant); erasure anonymises who set it.
 */
import type { FeatureId, FeatureSwitch } from '../contracts/features.ts';

export interface FeatureSwitchStore {
  /** The tenant's switch of a feature (null: never set, or not readable: the default applies). */
  switchOf(tenantId: string, feature: FeatureId): Promise<FeatureSwitch | null>;
  /** Every switch of the tenant a manager set, by feature. */
  switches(tenantId: string): Promise<readonly FeatureSwitch[]>;
  /** Set one (refused unless the person manages the tenant and sets it in their own name). */
  setSwitch(s: FeatureSwitch): Promise<void>;
  /**
   * The platform's level of a feature's setting `<feature>.enabled`, as the operator assigned it (`inst.platform_settings`,
   * 039; never written through the API): true, false, or null when not assigned (the registry's default applies).
   * Every person reads it; it names no tenant.
   */
  platformSwitchOf(feature: FeatureId): Promise<boolean | null>;
}

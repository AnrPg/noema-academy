/**
 * FeatureSwitchStore over cloud/sql/institutions/039_feature_switches.sql (docs/adr/016), in the tenancy transaction
 * (row-level security names the person: every member reads, a manager sets in their own name). Parameterised.
 */
import type { FeatureId, FeatureSwitch } from '../../contracts/features.ts';
import type { FeatureSwitchStore } from '../../ports/features.ts';
import type { SqlClient } from '../../ports/sql.ts';

interface SwitchRow {
  tenant_id: string;
  feature: string;
  enabled: boolean;
  set_by: string;
  set_at: number | string;
}
const COLUMNS = 'tenant_id, feature, enabled, set_by, set_at';
const switchOf = (r: SwitchRow): FeatureSwitch => ({
  tenantId: r.tenant_id,
  feature: r.feature as FeatureId,
  enabled: r.enabled,
  setBy: r.set_by,
  setAt: Number(r.set_at),
});

export function pgFeatureSwitchStore(tx: SqlClient): FeatureSwitchStore {
  return {
    async switchOf(tenantId, feature) {
      const rows = await tx.query<SwitchRow>(`select ${COLUMNS} from inst.feature_switches where tenant_id = $1 and feature = $2`, [
        tenantId,
        feature,
      ]);
      return rows[0] ? switchOf(rows[0]) : null;
    },
    async switches(tenantId) {
      const rows = await tx.query<SwitchRow>(`select ${COLUMNS} from inst.feature_switches where tenant_id = $1 order by feature`, [
        tenantId,
      ]);
      return rows.map(switchOf);
    },
    async platformSwitchOf(feature) {
      const rows = await tx.query<{ value: unknown }>('select value from inst.platform_settings where key = $1', [`${feature}.enabled`]);
      const v = rows[0]?.value;
      return typeof v === 'boolean' ? v : null;
    },
    async setSwitch(s) {
      await tx.query(
        `insert into inst.feature_switches (${COLUMNS}) values ($1, $2, $3, $4, $5)
         on conflict (tenant_id, feature) do update set enabled = excluded.enabled, set_by = excluded.set_by, set_at = excluded.set_at`,
        [s.tenantId, s.feature, s.enabled, s.setBy, s.setAt],
      );
    },
  };
}

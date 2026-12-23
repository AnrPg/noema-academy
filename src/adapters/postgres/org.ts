/**
 * OrgStore over cloud/sql/institutions/026_org.sql (plan O1-ORG, docs/adr/049), in the tenancy transaction (row-level
 * security names the person: every member reads the settings, the tenant's managers save them; the trigger moves the
 * revision on by one). A save is a compare-and-swap on the revision: the first one inserts (a second first save meets the
 * primary key and inserts nothing), later ones update the row still at the expected revision. Statements are
 * parameterised; the subjects travel as JSON.
 */
import type { OrgLocale, OrgSettings } from '../../contracts/org.ts';
import type { Role } from '../../contracts/tenancy.ts';
import type { OrgStore } from '../../ports/org.ts';
import type { SqlClient } from '../../ports/sql.ts';

interface SettingsRow {
  tenant_id: string;
  time_zone: string;
  locale: OrgLocale;
  currency: string;
  lesson_minutes: number | string;
  free_cancel_hours: number | string;
  week_start: number | string;
  subjects: unknown;
  updated_at: number | string;
  revision: number | string;
}
const COLUMNS = 'tenant_id, time_zone, locale, currency, lesson_minutes, free_cancel_hours, week_start, subjects, updated_at, revision';
const settingsOf = (r: SettingsRow): OrgSettings => {
  const subjects: unknown = typeof r.subjects === 'string' ? JSON.parse(r.subjects) : r.subjects;
  return Object.freeze({
    tenantId: r.tenant_id,
    timeZone: r.time_zone,
    locale: r.locale,
    currency: r.currency,
    lessonMinutes: Number(r.lesson_minutes),
    freeCancelHours: Number(r.free_cancel_hours),
    weekStart: Number(r.week_start) === 7 ? 7 : 1,
    subjects: Object.freeze(Array.isArray(subjects) ? subjects.map(String) : []),
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });
};

export function pgOrgStore(tx: SqlClient): OrgStore {
  return {
    async settings(tenantId) {
      const rows = await tx.query<SettingsRow>(`select ${COLUMNS} from inst.org_settings where tenant_id = $1`, [tenantId]);
      return rows[0] ? settingsOf(rows[0]) : null;
    },
    async saveSettings(s, expected) {
      const values = [
        s.tenantId,
        s.timeZone,
        s.locale,
        s.currency,
        s.lessonMinutes,
        s.freeCancelHours,
        s.weekStart,
        JSON.stringify(s.subjects),
        s.updatedAt,
        s.revision,
      ];
      if (expected === 0) {
        const rows = await tx.query<{ tenant_id: string }>(
          `insert into inst.org_settings (${COLUMNS}) values ($1, $2, $3, $4, $5, $6, $7, ($8::text)::jsonb, $9, $10)
           on conflict (tenant_id) do nothing returning tenant_id`,
          values,
        );
        return rows.length === 1;
      }
      const rows = await tx.query<{ tenant_id: string }>(
        `update inst.org_settings set time_zone = $2, locale = $3, currency = $4, lesson_minutes = $5, free_cancel_hours = $6,
                week_start = $7, subjects = ($8::text)::jsonb, updated_at = $9, revision = $10
          where tenant_id = $1 and revision = $11 returning tenant_id`,
        [...values, expected],
      );
      return rows.length === 1;
    },
    async roleCounts(tenantId) {
      const rows = await tx.query<{ role: Role; n: number | string }>(
        `select r.role, count(*) as n from inst.memberships m, unnest(m.roles) as r(role)
          where m.tenant_id = $1 and m.status = 'active' group by r.role`,
        [tenantId],
      );
      const out: Partial<Record<Role, number>> = {};
      for (const r of rows) out[r.role] = Number(r.n);
      return Object.freeze(out);
    },
  };
}

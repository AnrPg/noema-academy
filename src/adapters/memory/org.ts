/**
 * OrgStore in memory, as cloud/sql/institutions/026_org.sql (and 040_org_terms.sql): the generated row rules (policyOf:
 * every member reads the settings, the tenant's managers save them), the primary key (one row per tenant) and the trigger
 * (a save moves the revision on by one). Its table lives in the memory tenancy's (src/adapters/memory/tenancy.ts), so a
 * unit of work's rollback undoes it.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import { countryZone, type OrgSettings } from '../../contracts/org.ts';
import type { Membership, Role, Tenant } from '../../contracts/tenancy.ts';
import type { OrgStore } from '../../ports/org.ts';

export interface OrgTables {
  tenants: Map<string, Tenant>;
  /** key: tenant|person */
  members: Map<string, Membership>;
  /** key: tenant */
  orgSettings: Map<string, OrgSettings>;
}

/** The tenant's time zone, as 013_assignments.sql's inst.tenant_zone reads it: its saved settings', else its country's. */
export const tenantZone = (t: Pick<OrgTables, 'tenants' | 'orgSettings'>, tenantId: string): string =>
  t.orgSettings.get(tenantId)?.timeZone ?? countryZone(t.tenants.get(tenantId)?.country ?? 'GR');

const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));

export function orgFor(db: { t: OrgTables }, f: RowFacts): OrgStore {
  const p = policyOf('org_settings');
  const pm = policyOf('memberships');
  const row = (tenantId: string) => ({ tenant_id: tenantId });
  return {
    settings(tenantId) {
      const s = db.t.orgSettings.get(tenantId);
      return Promise.resolve(s && rowAllowed(p.select, row(tenantId), f) ? s : null);
    },
    saveSettings(s, expected) {
      const stored = db.t.orgSettings.get(s.tenantId);
      if (expected === 0) {
        if (!rowAllowed(p.insert, row(s.tenantId), f)) return refused('saving these settings');
        if (!db.t.tenants.has(s.tenantId)) return Promise.reject(new Error('no such tenant'));
        if (s.revision !== 1) return Promise.reject(new Error('settings start at revision 1'));
        if (stored) return Promise.resolve(false);
      } else {
        // an update sees only the rows it may change: another's settings look absent
        if (!stored || !rowAllowed(p.update ?? p.insert, row(s.tenantId), f) || stored.revision !== expected) return Promise.resolve(false);
        if (s.revision !== expected + 1) return Promise.reject(new Error('a save moves the revision on by one'));
      }
      db.t.orgSettings.set(
        s.tenantId,
        Object.freeze({
          ...s,
          subjects: Object.freeze([...s.subjects]),
          terms: Object.freeze(s.terms.map(t => Object.freeze({ term: t.term, locale: t.locale, word: t.word }))),
        }),
      );
      return Promise.resolve(true);
    },
    roleCounts(tenantId) {
      const out: Partial<Record<Role, number>> = {};
      for (const m of db.t.members.values()) {
        if (m.tenantId !== tenantId || m.status !== 'active') continue;
        if (!rowAllowed(pm.select, { tenant_id: m.tenantId, person_id: m.personId, roles: m.roles }, f)) continue;
        for (const r of m.roles) out[r] = (out[r] ?? 0) + 1;
      }
      return Promise.resolve(Object.freeze(out));
    },
  };
}

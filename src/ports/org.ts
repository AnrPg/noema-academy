/**
 * OrgStore (plan O1-ORG, docs/adr/049): a single-level organisation's settings, and what its setup counts. It runs inside a
 * tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level security (TABLE_POLICIES in
 * src/contracts/authz.ts, cloud/sql/institutions/026_org.sql) decides: every member of the tenant reads its settings, its
 * owner and admins save them.
 */
import type { OrgSettings } from '../contracts/org.ts';
import type { Role } from '../contracts/tenancy.ts';

export interface OrgStore {
  /** The tenant's saved settings (null: never saved, or the person is no member of it). */
  settings(tenantId: string): Promise<OrgSettings | null>;
  /**
   * Save the settings if the stored revision is still `expected` (0: none stored yet); false when it moved on. Refused
   * when the person does not manage the tenant.
   */
  saveSettings(s: OrgSettings, expected: number): Promise<boolean>;
  /** Active memberships of the tenant by role, as far as the person may see them (a manager: all). */
  roleCounts(tenantId: string): Promise<Readonly<Partial<Record<Role, number>>>>;
}

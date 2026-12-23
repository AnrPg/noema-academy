/**
 * Who may erase or export a person's data in a tenant, and a retention period's bounds (plan M2-RET, docs/adr/023; GDPR
 * art. 15, 17, 20). Row-level security keeps the same rules (src/contracts/authz.ts, erasure_requests).
 *
 *  · The person themselves, while an active member.
 *  · A guardian of a learner marked under the age of consent (inst.person_marked): the guardian acts for the child.
 *  · A manager of the tenant (owner, admin), for a member: an erasure a person asked for in writing, or a tenant's own
 *    clean-up.
 * An active owner is never erased: they hand the tenant over first. Export is the person's own, or a guardian's for
 * a marked learner (a manager's export of someone else is not offered).
 */
import { underAgeOn, type UnderAge } from '../../../contracts/consent.ts';
import { retentionCategory } from '../../../contracts/retention.ts';
import { holds, MANAGERS, type Membership, type Tenant } from '../../../contracts/tenancy.ts';

export interface ErasureFacts {
  readonly tenant: Tenant | null;
  /** the asker's own membership */
  readonly membership: Membership | null;
  readonly relations: readonly { readonly subjectId: string; readonly relation: string; readonly objectId: string }[];
  /** the subject's under-age mark */
  readonly underAge: UnderAge | null;
  /** YYYY-MM-DD */
  readonly today: string;
}

export type ErasureRefusal = 'not_member' | 'not_allowed';
export type ErasureAnswer =
  { readonly ok: true; readonly as: 'self' | 'guardian' | 'manager' } | { readonly ok: false; readonly reason: ErasureRefusal };

const active = (asker: string, f: ErasureFacts): boolean =>
  !!f.tenant && f.membership?.personId === asker && f.membership.status === 'active' && f.membership.tenantId === f.tenant.id;
const guardianOfMarked = (asker: string, subject: string, f: ErasureFacts): boolean =>
  f.relations.some(r => r.subjectId === asker && r.relation === 'guardian_of' && r.objectId === subject) && underAgeOn(f.underAge, f.today);

export function mayErase(asker: string, subject: string, f: ErasureFacts): ErasureAnswer {
  if (!active(asker, f)) return { ok: false, reason: 'not_member' };
  if (asker === subject) return { ok: true, as: 'self' };
  if (guardianOfMarked(asker, subject, f)) return { ok: true, as: 'guardian' };
  if (holds(f.membership, MANAGERS)) return { ok: true, as: 'manager' };
  return { ok: false, reason: 'not_allowed' };
}

export function mayExport(asker: string, subject: string, f: ErasureFacts): ErasureAnswer {
  if (!active(asker, f)) return { ok: false, reason: 'not_member' };
  if (asker === subject) return { ok: true, as: 'self' };
  return guardianOfMarked(asker, subject, f) ? { ok: true, as: 'guardian' } : { ok: false, reason: 'not_allowed' };
}

/** Null when `days` is a period the tenant may set for `category`; else why not. */
export function periodProblem(category: string, days: number): 'unknown_category' | 'below_minimum' | 'above_maximum' | null {
  const c = retentionCategory(category);
  if (!c) return 'unknown_category';
  if (days < c.minDays) return 'below_minimum';
  if (days > c.maxDays) return 'above_maximum';
  return null;
}

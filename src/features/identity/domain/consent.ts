/**
 * Who gives, withdraws and reads a learner's consents (plan I1-CONS, docs/adr/023; GDPR art. 7–8). Pure: the caller
 * loads the facts (the asker's membership, the relations they see, the learner's under-age mark) under row-level
 * security, which keeps the same rules (src/contracts/authz.ts, tables consents and under_age).
 *
 *  · The learner gives their own consent, unless they are marked under the age of consent; then a guardian does
 *    (a person in a guardian_of relation to them), and only then.
 *  · The learner and their guardians withdraw it, always (also in a suspended tenant: withdrawing is never blocked).
 *  · The learner, their guardians and the tenant's managers read them.
 */
import { underAgeOn, type UnderAge } from '../../../contracts/consent.ts';
import { holds, MANAGERS, type Membership, type Tenant } from '../../../contracts/tenancy.ts';
import type { RelationFact } from './authorize.ts';

export interface ConsentFacts {
  readonly tenant: Tenant | null;
  readonly membership: Membership | null;
  readonly relations: readonly RelationFact[];
  readonly underAge: UnderAge | null;
  /** YYYY-MM-DD */
  readonly today: string;
}

export type ConsentRefusal = 'not_member' | 'tenant_suspended' | 'under_age' | 'of_age' | 'not_guardian';
export type ConsentAnswer =
  { readonly ok: true; readonly basis: 'self' | 'guardian' } | { readonly ok: false; readonly reason: ConsentRefusal };

const no = (reason: ConsentRefusal): ConsentAnswer => ({ ok: false, reason });
const active = (asker: string, f: ConsentFacts): boolean =>
  !!f.tenant && f.membership?.personId === asker && f.membership.status === 'active' && f.membership.tenantId === f.tenant.id;
const guardianOf = (asker: string, learner: string, f: ConsentFacts): boolean =>
  f.relations.some(r => r.subjectId === asker && r.relation === 'guardian_of' && r.objectId === learner);

/** May `asker` give a consent for `learner`, and on what basis? */
export function mayGive(asker: string, learner: string, f: ConsentFacts): ConsentAnswer {
  if (!active(asker, f)) return no('not_member');
  if (f.tenant?.status === 'suspended') return no('tenant_suspended');
  const under = underAgeOn(f.underAge, f.today);
  if (asker === learner) return under ? no('under_age') : { ok: true, basis: 'self' };
  if (!guardianOf(asker, learner, f)) return no('not_guardian');
  // a guardian consents only while the learner is under the age of consent: an adult consents for themselves
  return under ? { ok: true, basis: 'guardian' } : no('of_age');
}

/** May `asker` withdraw `learner`'s consents? (The learner, also while under age, and their guardians.) */
export function mayWithdraw(asker: string, learner: string, f: ConsentFacts): ConsentAnswer {
  if (!active(asker, f)) return no('not_member');
  if (asker === learner) return { ok: true, basis: 'self' };
  return guardianOf(asker, learner, f) ? { ok: true, basis: 'guardian' } : no('not_guardian');
}

/** May `asker` read `learner`'s consents? (The learner, their guardians, the tenant's managers.) */
export function mayRead(asker: string, learner: string, f: ConsentFacts): boolean {
  if (!active(asker, f)) return false;
  return asker === learner || guardianOf(asker, learner, f) || holds(f.membership, MANAGERS);
}

/** May `asker` ask a guardian to consent for `learner`? (A manager, or the learner themselves.) */
export function mayRequest(asker: string, learner: string, f: ConsentFacts): ConsentAnswer {
  if (!active(asker, f)) return no('not_member');
  if (f.tenant?.status === 'suspended') return no('tenant_suspended');
  return asker === learner || holds(f.membership, MANAGERS) ? { ok: true, basis: 'self' } : no('not_guardian');
}

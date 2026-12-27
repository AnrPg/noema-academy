/**
 * What the LTI operations (./lti.ts), its wire (./endpoints.ts) and the class lists (./roster.ts) share (docs/adr/092).
 */
import { NoemaError } from '../../../../kernel/errors.ts';
import { recordContext, ROSTER_END_REASON } from '../../../../contracts/enrolment.ts';
import type { LtiRule } from '../../../../contracts/lti.ts';
import { holds, type Role } from '../../../../contracts/tenancy.ts';
import type { FieldCipher } from '../../../../ports/field-cipher.ts';
import type { TenancyTx } from '../../../../ports/tenancy.ts';

export const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
export const ltiRule = (r: LtiRule, extra: Record<string, string | number> = {}): NoemaError =>
  new NoemaError('input.constraint', `refused: ${r}`, { params: { rule: r, ...extra } });
/**
 * The person's membership in the tenant carries `role` (made, brought back or widened; a manager's roles are never
 * narrowed), as the manager the platform acts for (S1-SSO's roster does the same).
 */
export async function ensureMember(tx: TenancyTx, tenantId: string, personId: string, role: Role, now: number): Promise<void> {
  const m = await tx.tenancy.member(tenantId, personId);
  if (!m) await tx.tenancy.addMembership({ tenantId, personId, roles: [role], status: 'active', createdAt: now, updatedAt: now });
  else if (m.status === 'ended') await tx.roster.activateMembership(tenantId, personId, [role], now);
  else if (!m.roles.includes(role)) await tx.tenancy.setRoles(tenantId, personId, [...m.roles, role], now);
}

/**
 * Is the platform's registrar still an owner of the tenant? (the launches act for them; only an owner registers a
 * platform, phase-5 review S1-13)
 */
export async function registrarHolds(tx: TenancyTx, tenantId: string): Promise<boolean> {
  return holds(await tx.tenancy.myMembership(tenantId), REGISTRARS);
}

/** who registers a learning platform: its launches sign people in, so only an owner (phase-5 review S1-13) */
export const REGISTRARS: readonly Role[] = Object.freeze(['owner']);

/**
 * End an enrolment the platform no longer gives (a person gone, or listed with another role: phase-5 review S1-02 and
 * review 2 S1-R2-09), with its line of history: the reason roster_sync, sealed with the records' key, by the manager the
 * platform acts for.
 */
export async function endForPlatform(
  tx: TenancyTx,
  cipher: FieldCipher,
  newId: () => string,
  e: { readonly tenantId: string; readonly enrolmentId: string; readonly by: string; readonly now: number },
): Promise<void> {
  const changeId = safeId('ec_', newId());
  const reasonSealed = await cipher.seal(JSON.stringify(ROSTER_END_REASON), recordContext(e.tenantId, changeId, 'reason'));
  await tx.roster.endEnrolment(e.tenantId, e.enrolmentId, e.now, { changeId, reasonSealed, changedBy: e.by });
}

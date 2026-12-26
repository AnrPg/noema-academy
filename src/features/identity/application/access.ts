/**
 * Authorisation on the operation bus (plan I1-AUTHZ, docs/adr/015): the facts authorize() needs, loaded in the caller's
 * unit of work, and the operations iam.list_roles, iam.create_service_principal, iam.issue_grant, iam.revoke_grant and
 * iam.disable_service_principal. Every tenant-scoped operation asks authorize() for its action (OPERATION_ACTIONS); a
 * refusal for someone outside the tenant answers state.not_found, never auth.forbidden, which would tell it exists.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { Grant, ServicePrincipal } from '../../../ports/access.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { UNIT_ACTIONS, UNIT_BUILTIN_ROLES, type UnitAction } from '../../../contracts/authz.ts';
import { featureEnabled } from '../../../contracts/features.ts';
import type { CustomRole } from '../../../contracts/school.ts';
import {
  ACTIONS,
  authorize,
  BUILTIN_ROLES,
  type AccessContext,
  type AccessFacts,
  type Action,
  type Decision,
  type Resource,
} from '../domain/authorize.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';

/** What authorize() needs about a person in a tenant, read under their own row-level security. */
export async function personFacts(tx: TenancyTx, tenantId: string): Promise<AccessFacts> {
  const [tenant, membership] = await Promise.all([tx.tenancy.getTenant(tenantId), tx.tenancy.myMembership(tenantId)]);
  const relations = tenant ? await tx.access.relations(tenantId) : [];
  return { tenant, membership, relations };
}

/** The unit actions a role given in a unit allows: a built-in unit role's, or a custom role's (unknown: none). */
export const unitRoleActions = (role: string, custom: ReadonlyMap<string, CustomRole>): readonly UnitAction[] =>
  (UNIT_BUILTIN_ROLES as Readonly<Record<string, readonly UnitAction[]>>)[role] ??
  (custom.get(role)?.actions ?? []).filter((a): a is UnitAction => (UNIT_ACTIONS as readonly string[]).includes(a));

/**
 * What authorize() needs about roles given in units (S1-HIER, docs/adr/075), for `subjectId` acting in `unitId`: the roles
 * given in that unit and every unit above it (they hold there), those given elsewhere (they do not reach), and whether
 * `personId` is a learner of the unit's subtree. Undefined while the tenant's school feature is off or the unit is not
 * found: then no unit role counts.
 */
export async function unitFacts(
  tx: TenancyTx,
  tenantId: string,
  unitId: string,
  subjectId: string,
  personId?: string,
): Promise<AccessFacts['unit']> {
  const [sw, platform] = await Promise.all([tx.features.switchOf(tenantId, 'school'), tx.features.platformSwitchOf('school')]);
  if (!featureEnabled('school', sw, platform).enabled) return undefined;
  const above = await tx.school.ancestors(tenantId, unitId);
  if (!above.length) return undefined;
  const depth = new Map(above.map(x => [x.unitId, x.depth]));
  const [given, roles] = await Promise.all([tx.school.unitRoles(tenantId, { personId: subjectId }), tx.school.roles(tenantId)]);
  const custom = new Map(roles.map(r => [r.id, r]));
  const learnerInUnit = personId !== undefined ? await tx.school.learnerInUnit(tenantId, unitId, personId) : false;
  return {
    unitId,
    grants: given
      .filter(g => depth.has(g.unitId))
      .map(g => ({ unitId: g.unitId, depth: depth.get(g.unitId) ?? 0, role: g.role, actions: unitRoleActions(g.role, custom) })),
    elsewhere: given
      .filter(g => !depth.has(g.unitId))
      .map(g => ({ unitId: g.unitId, role: g.role, actions: unitRoleActions(g.role, custom) })),
    learnerInUnit,
  };
}

/** The error a refusal answers with: someone outside the tenant must not learn it exists. */
export function refusal(d: Decision, what: string): NoemaError {
  return d.reasons.some(r => r.code === 'not_member')
    ? new NoemaError('state.not_found', `no ${what}`, { params: { entity: what } })
    : new NoemaError('auth.forbidden', `${d.action} refused (${d.reasons.map(r => r.code).join(', ')})`, {
        params: { action: d.action },
      });
}

/** authorize() for the signed-in person, in their unit of work. */
export async function check(
  tx: TenancyTx,
  person: string,
  action: Action,
  resource: Resource,
  ctx: AccessContext,
  what = 'tenant',
  correlationId?: string,
): Promise<Result<AccessFacts>> {
  const own = await personFacts(tx, resource.tenantId);
  // in a unit of a school, the roles given there and above count too (S1-HIER)
  const unit =
    resource.unitId !== undefined && own.tenant
      ? await unitFacts(tx, resource.tenantId, resource.unitId, person, resource.personId)
      : undefined;
  const facts: AccessFacts = unit ? { ...own, unit } : own;
  const d = authorize({ id: person, kind: 'person' }, action, resource, facts, ctx);
  if (d.allow) return ok(facts);
  // every refusal goes to the tenant's audit log (an outsider's too: attempts show; nothing for a tenant that does not exist)
  await tx.audit.append(
    {
      tenantId: resource.tenantId,
      action,
      target: resource.personId ?? null,
      outcome: 'denied',
      reasons: d.reasons.map(r => r.code),
      correlationId: correlationId ?? null,
    },
    ctx.now,
  );
  return err(refusal(d, what));
}

/** An entry for a change that succeeded, in the same unit of work (it commits with the change). */
export const audited = (
  tx: TenancyTx,
  ctx: CallContext,
  at: number,
  tenantId: string,
  action: string,
  target: string | null,
  reasons: readonly string[] = [],
): Promise<unknown> => tx.audit.append({ tenantId, action, target, outcome: 'ok', reasons, correlationId: ctx.correlationId ?? null }, at);

export interface AccessDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
const spView = (p: ServicePrincipal): Record<string, unknown> => ({
  id: p.id,
  tenantId: p.tenantId,
  name: p.name,
  sponsorId: p.sponsorId,
  status: p.status,
  createdAt: iso(p.createdAt),
  ...(p.expiresAt !== null ? { expiresAt: iso(p.expiresAt) } : {}),
  revision: p.revision,
});
const grantView = (g: Grant): Record<string, unknown> => ({
  id: g.id,
  servicePrincipalId: g.principalId,
  actions: g.actions,
  createdAt: iso(g.createdAt),
  ...(g.expiresAt !== null ? { expiresAt: iso(g.expiresAt) } : {}),
});
const spNotFound = (id: string): NoemaError =>
  new NoemaError('state.not_found', `no service principal ${id}`, { params: { entity: 'service_principal', id } });
/** An optional expiry: a real time that lies in the future (a time like 2027-13-01 matches the pattern but is no date). */
const expiresAtOf = (raw: string | undefined, now: number): Result<number | null> => {
  if (raw === undefined) return ok(null);
  const t = Date.parse(raw);
  if (!Number.isFinite(t))
    return err(new NoemaError('input.invalid', `expiresAt is not a date: ${raw}`, { params: { path: '/expiresAt' } }));
  if (t <= now) return err(new NoemaError('input.invalid', 'expiresAt must lie in the future', { params: { path: '/expiresAt' } }));
  return ok(t);
};
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;

export function handleAccessOperations(bus: OperationBus, d: AccessDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/iam',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });

  const builtinRoles = () =>
    BUILTIN_ROLES.map(r => ({
      role: r.role,
      summary: r.summary,
      permissions: r.permissions.map(p => ({ action: p.action, ...(p.via ? { via: p.via } : {}) })),
    }));
  const builtinUnitRoles = () =>
    Object.entries(UNIT_BUILTIN_ROLES).map(([role, actions]) => ({ role, name: role, builtin: true, actions: [...actions] }));
  bus.handle('iam.list_roles', async (input: { tenantId?: string }, ctx) => {
    if (input.tenantId === undefined) return ok({ data: { roles: builtinRoles() } });
    const tenantId = input.tenantId;
    // with a tenant: the roles that may be given in its units, its own among them (S1-HIER); any member reads them
    return d.transact(ctx.principal.id, async tx => {
      const allowed = await check(tx, ctx.principal.id, 'role.list', { tenantId }, { now: d.now() });
      if (!allowed.ok) return allowed;
      const own = await tx.school.roles(tenantId);
      return ok({
        data: {
          roles: builtinRoles(),
          unitRoles: [
            ...builtinUnitRoles(),
            ...own.map(r => ({
              role: r.id,
              name: r.name,
              builtin: false,
              actions: unitRoleActions(r.id, new Map([[r.id, r]])),
              revision: r.revision,
            })),
          ],
        },
      });
    });
  });

  bus.handle('iam.create_service_principal', async (input: { tenantId: string; name: string; expiresAt?: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    const expiry = expiresAtOf(input.expiresAt, now);
    if (!expiry.ok) return expiry;
    const expiresAt = expiry.value;
    return d.transact(person, async tx => {
      const allowed = await check(tx, person, 'service_principal.manage', { tenantId: input.tenantId }, { now });
      if (!allowed.ok) return allowed;
      const sp: ServicePrincipal = {
        id: safeId('sp_', d.newId()),
        tenantId: input.tenantId,
        name: input.name.trim(),
        sponsorId: person,
        status: 'active',
        createdAt: now,
        expiresAt,
        updatedAt: now,
        revision: 1,
      };
      await tx.access.createServicePrincipal(sp);
      await audited(tx, ctx, now, sp.tenantId, 'iam.create_service_principal', sp.id);
      // only ids in the event, no names (the catalogue's privacy class)
      const e = event(ctx, 'noema.iam.ServicePrincipalCreated.v1', sp.id, sp.tenantId, {
        servicePrincipalId: sp.id,
        tenantId: sp.tenantId,
      });
      await tx.outbox.append([e]);
      return ok({ data: spView(sp), events: [e.id] });
    });
  });

  bus.handle('iam.issue_grant', async (input: { servicePrincipalId: string; actions: Action[]; expiresAt?: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    const expiry = expiresAtOf(input.expiresAt, now);
    if (!expiry.ok) return expiry;
    const expiresAt = expiry.value;
    const actions = [...new Set(input.actions)].sort((a, b) => ACTIONS.indexOf(a) - ACTIONS.indexOf(b));
    return d.transact(person, async tx => {
      const sp = await tx.access.getServicePrincipal(input.servicePrincipalId);
      if (!sp) return err(spNotFound(input.servicePrincipalId));
      const allowed = await check(tx, person, 'grant.issue', { tenantId: sp.tenantId }, { now }, 'service_principal');
      if (!allowed.ok) return allowed;
      if (sp.status !== 'active')
        return err(new NoemaError('input.invalid', `service principal ${sp.id} is disabled`, { params: { path: '/servicePrincipalId' } }));
      // no escalation: the issuer may grant only what they may do themselves (tenant-wide: an action that needs a
      // relation to a person is never granted through a role that has it only via a relation)
      for (const a of actions) {
        const own = authorize({ id: person, kind: 'person' }, a, { tenantId: sp.tenantId }, allowed.value, { now, purpose: 'support' });
        if (!own.allow) return err(new NoemaError('auth.forbidden', `the issuer may not ${a} themselves`, { params: { action: a } }));
      }
      const g: Grant = {
        id: safeId('gr_', d.newId()),
        tenantId: sp.tenantId,
        principalId: sp.id,
        actions,
        issuedBy: person,
        createdAt: now,
        expiresAt,
        revokedAt: null,
      };
      await tx.access.issueGrant(g);
      await audited(tx, ctx, now, sp.tenantId, 'iam.issue_grant', sp.id, actions);
      const e = event(ctx, 'noema.iam.GrantIssued.v1', sp.id, sp.tenantId, { grantId: g.id, servicePrincipalId: sp.id, actions });
      await tx.outbox.append([e]);
      return ok({ data: grantView(g), events: [e.id] });
    });
  });

  // the round-1 review's list (S1-04): a grant is taken back at once, by a manager of its tenant
  bus.handle('iam.revoke_grant', async (input: { servicePrincipalId: string; grantId: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const sp = await tx.access.getServicePrincipal(input.servicePrincipalId);
      if (!sp) return err(spNotFound(input.servicePrincipalId));
      const allowed = await check(tx, person, 'grant.issue', { tenantId: sp.tenantId }, { now }, 'service_principal', ctx.correlationId);
      if (!allowed.ok) return allowed;
      const g = (await tx.access.grantsOf(sp.id)).find(x => x.id === input.grantId);
      if (!g)
        return err(new NoemaError('state.not_found', `no grant ${input.grantId}`, { params: { entity: 'grant', id: input.grantId } }));
      const view = (x: Grant): Record<string, unknown> => ({ ...grantView(x), revokedAt: iso(x.revokedAt ?? now) });
      // revoked already: nothing changes, nothing is recorded or told
      if (g.revokedAt !== null) return ok({ data: view(g), noop: true });
      const revoked = await tx.access.revokeGrant(g.id, now);
      if (!revoked) return ok({ data: view(g), noop: true });
      await audited(tx, ctx, now, sp.tenantId, 'iam.revoke_grant', sp.id, revoked.actions);
      const e = event(ctx, 'noema.iam.GrantRevoked.v1', sp.id, sp.tenantId, { grantId: g.id, servicePrincipalId: sp.id });
      await tx.outbox.append([e]);
      return ok({ data: view(revoked), events: [e.id] });
    });
  });

  bus.handle('iam.disable_service_principal', async (input: { servicePrincipalId: string; revision: number }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const sp = await tx.access.getServicePrincipal(input.servicePrincipalId);
      if (!sp) return err(spNotFound(input.servicePrincipalId));
      const allowed = await check(tx, person, 'service_principal.manage', { tenantId: sp.tenantId }, { now }, 'service_principal');
      if (!allowed.ok) return allowed;
      if (sp.revision !== input.revision)
        return err(
          new NoemaError('state.stale_revision', `service principal ${sp.id} is at revision ${String(sp.revision)}`, {
            params: { revision: sp.revision },
          }),
        );
      // disabling twice changes nothing more, but still records who asked (idempotent: the same answer)
      const next: ServicePrincipal =
        sp.status === 'disabled' ? sp : { ...sp, status: 'disabled', updatedAt: now, revision: sp.revision + 1 };
      if (next !== sp && !(await tx.access.saveServicePrincipal(next, sp.revision)))
        return err(
          new NoemaError('state.stale_revision', `service principal ${sp.id} changed meanwhile`, { params: { revision: sp.revision } }),
        );
      await audited(tx, ctx, now, sp.tenantId, 'iam.disable_service_principal', sp.id);
      const e = event(ctx, 'noema.iam.ServicePrincipalDisabled.v1', sp.id, sp.tenantId, {
        servicePrincipalId: sp.id,
        tenantId: sp.tenantId,
      });
      await tx.outbox.append([e]);
      return ok({ data: spView(next), events: [e.id] });
    });
  });
}

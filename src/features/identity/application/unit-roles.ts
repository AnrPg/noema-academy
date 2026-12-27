/**
 * Roles per unit of a school on the operation bus (plan S1-HIER, docs/adr/075): iam.define_role (a role of the tenant: a
 * name and the unit actions it allows), iam.assign_role (give a member a role in a unit: it holds there and below, never
 * above or beside) and iam.revoke_role. They extend the tenant's authorisation (docs/adr/015) — authorize() reads the
 * roles given in a unit and above it — and are no second system.
 *
 *  · Defining a role is a manager's (role.assign tenant-wide: owner or admin).
 *  · Giving or ending a role in a unit: whoever may give roles there (role.assign there: a manager, or a role given there
 *    or above it), and nobody gives more than they may do there themselves (rule role_actions).
 *  · Behind the tenant's switch `school`; nobody writes while their data in the tenant is being erased.
 *  · The two wellbeing roles (counsellor, wellbeing alert reviewer; docs/adr/097) are never given to oneself (rule
 *    wellbeing_self, also a trigger of 060), and giving or ending one tells the school's other counsellors, or its owners
 *    when it has none (notification wellbeing.role), besides the audit (phase-4 review S1-01).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import { isWellbeingAction, UNIT_ACTIONS, UNIT_BUILTIN_ROLE_NAMES, type UnitAction } from '../../../contracts/authz.ts';
import { MANAGERS } from '../../../contracts/tenancy.ts';
import type { CustomRole, SchoolRule, UnitRole } from '../../../contracts/school.ts';
import type { Notification, WellbeingRoleEvent } from '../../../contracts/notify.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import type { AccessFacts } from '../domain/authorize.ts';
import { audited, check, unitRoleActions } from './access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';

export interface UnitRoleDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
const rule = (r: SchoolRule, extra: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', `refused: ${r}`, { params: { rule: r, ...extra } });
const notFound = (entity: string, id: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity} ${id}`, { params: { entity, id } });

const roleView = (r: CustomRole): Record<string, unknown> => ({
  id: r.id,
  tenantId: r.tenantId,
  name: r.name,
  actions: [...r.actions],
  updatedAt: iso(r.updatedAt),
  revision: r.revision,
});
const givenView = (r: UnitRole, custom: ReadonlyMap<string, CustomRole>): Record<string, unknown> => ({
  id: r.id,
  tenantId: r.tenantId,
  unitId: r.unitId,
  personId: r.personId,
  role: r.role,
  roleName: custom.get(r.role)?.name ?? r.role,
  actions: [...unitRoleActions(r.role, custom)],
  grantedBy: r.grantedBy,
  grantedAt: iso(r.grantedAt),
  ...(r.revokedAt !== null ? { revokedAt: iso(r.revokedAt) } : {}),
});

/**
 * The unit actions someone may do in a unit: for a manager of the tenant all of them but the wellbeing actions (held only by
 * the counsellor and the wellbeing alert reviewer, docs/adr/097), else those of the roles holding there.
 */
export function heldUnitActions(facts: AccessFacts): ReadonlySet<UnitAction> {
  if (isManagerOf(facts)) return new Set(UNIT_ACTIONS.filter(a => !isWellbeingAction(a)));
  return new Set((facts.unit?.grants ?? []).flatMap(g => g.actions));
}

const WELLBEING_ROLES: readonly string[] = ['counsellor', 'wellbeing_reviewer'];
const isWellbeingRole = (role: string): boolean => WELLBEING_ROLES.includes(role);

const isManagerOf = (facts: AccessFacts): boolean =>
  facts.membership?.status === 'active' && facts.membership.roles.some(r => MANAGERS.includes(r));

/** The unit actions someone may give in a unit: what they hold there; a manager also gives the two wellbeing roles. */
function givableUnitActions(facts: AccessFacts): ReadonlySet<UnitAction> {
  return isManagerOf(facts) ? new Set(UNIT_ACTIONS) : heldUnitActions(facts);
}

export function handleUnitRoleOperations(bus: OperationBus, d: UnitRoleDeps): void {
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
  const denied = (tx: TenancyTx, ctx: CallContext, tenantId: string, op: string, target: string | null, reason: string) =>
    tx.audit.append(
      { tenantId, action: op, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null },
      d.now(),
    );
  /**
   * a wellbeing role given or ended: the school's other counsellors (else its owners and admins) are told, never the one
   * who acted. When nobody but the actor would be (a sole owner giving the role to an account of their own), the person
   * the role is about is told as well, so that the grant is never silent (phase-4 review S1-R2-07).
   */
  const tellWatchers = async (tx: TenancyTx, ctx: CallContext, r: UnitRole, what: WellbeingRoleEvent, watchers: readonly string[]) => {
    const person = ctx.principal.id;
    const now = d.now();
    const others = watchers.filter(w => w !== person);
    const to = others.length || r.personId === person ? others : [r.personId];
    // the screen each reader opens: a manager the unit's roles, a counsellor the wellbeing alerts, the holder their alerts
    // when given (nothing when ended); a membership the actor cannot read is no manager's
    const opens = async (who: string): Promise<'roles' | 'alerts' | 'none'> => {
      if (who === r.personId) return what === 'given' ? 'alerts' : 'none';
      const m = await tx.tenancy.member(r.tenantId, who);
      return m && m.status === 'active' && (m.roles.includes('owner') || m.roles.includes('admin')) ? 'roles' : 'alerts';
    };
    const tell: Notification[] = [];
    for (const who of to)
      tell.push({
        id: safeId('nt_', d.newId()),
        personId: who,
        tenantId: r.tenantId,
        kind: 'wellbeing.role',
        params: { event: what, role: r.role, personId: r.personId, unitId: r.unitId, by: person, opens: await opens(who) },
        source: `wellbeing:role:${r.id}:${what}`,
        createdBy: person,
        createdAt: now,
        readAt: null,
      });
    if (tell.length) await tx.notify.tell(tell);
    return tell.length;
  };
  /** a member of the tenant (else not found), with the school feature on (else switched_off) and free to write */
  const opened = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string) => {
    const member = await check(tx, ctx.principal.id, 'tenant.read', { tenantId }, { now: d.now() }, 'tenant', ctx.correlationId);
    if (!member.ok) return member;
    if (!(await featureOn(tx, tenantId, 'school'))) {
      await denied(tx, ctx, tenantId, op, null, 'switched_off');
      return err(switchedOff(op));
    }
    if (!(await tx.classroom.writable(tenantId))) {
      await denied(tx, ctx, tenantId, op, null, 'erasing');
      return err(rule('erasing'));
    }
    return member;
  };

  bus.handle(
    'iam.define_role',
    async (input: { tenantId: string; roleId?: string; revision?: number; name: string; actions: UnitAction[] }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const op = 'iam.define_role';
        const g = await opened(tx, ctx, op, input.tenantId);
        if (!g.ok) return g;
        const may = await check(tx, person, 'role.assign', { tenantId: input.tenantId }, { now }, 'tenant', ctx.correlationId);
        if (!may.ok) return may;
        const name = input.name.trim().replace(/\s+/g, ' ');
        const actions = UNIT_ACTIONS.filter(a => input.actions.includes(a));
        if (!actions.length) return err(rule('role_actions'));
        // wellbeing alerts are read only through the two built-in roles (docs/adr/097): a tenant's own role never allows them
        if (actions.some(isWellbeingAction)) {
          await denied(tx, ctx, input.tenantId, op, input.roleId ?? null, 'wellbeing_roles');
          return err(rule('wellbeing_roles'));
        }
        const all = await tx.school.roles(input.tenantId);
        const clash = all.find(r => r.name.toLowerCase() === name.toLowerCase() && r.id !== input.roleId);
        if (clash || (UNIT_BUILTIN_ROLE_NAMES as readonly string[]).includes(name.toLowerCase())) {
          await denied(tx, ctx, input.tenantId, op, clash?.id ?? null, 'role_name_taken');
          return err(rule('role_name_taken'));
        }
        let next: CustomRole;
        let expected = 0;
        if (input.roleId !== undefined) {
          const was = all.find(r => r.id === input.roleId);
          if (!was) return err(notFound('role', input.roleId));
          if (input.revision !== was.revision)
            return err(
              new NoemaError('state.stale_revision', `it is at revision ${String(was.revision)}`, { params: { revision: was.revision } }),
            );
          if (was.name === name && was.actions.join() === actions.join()) return ok({ data: roleView(was), noop: true });
          expected = was.revision;
          next = { ...was, name, actions, updatedAt: now, revision: was.revision + 1 };
        } else {
          next = {
            id: safeId('rl_', d.newId()),
            tenantId: input.tenantId,
            name,
            actions,
            createdBy: person,
            createdAt: now,
            updatedAt: now,
            revision: 1,
          };
        }
        if (!(await tx.school.saveRole(next, expected)))
          return err(new NoemaError('state.stale_revision', 'the role moved on', { params: { revision: expected } }));
        await audited(tx, ctx, now, input.tenantId, op, next.id, actions);
        const e = event(ctx, 'noema.iam.RoleDefined.v1', next.id, input.tenantId, {
          tenantId: input.tenantId,
          roleId: next.id,
          revision: next.revision,
        });
        await tx.outbox.append([e]);
        return ok({ data: roleView(next), events: [e.id] });
      });
    },
  );

  bus.handle('iam.assign_role', async (input: { tenantId: string; unitId: string; personId: string; role: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const op = 'iam.assign_role';
      const g = await opened(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      const unit = await tx.school.unit(input.tenantId, input.unitId);
      if (!unit) return err(notFound('unit', input.unitId));
      const may = await check(tx, person, 'role.assign', { tenantId: input.tenantId, unitId: unit.id }, { now }, 'unit', ctx.correlationId);
      if (!may.ok) return may;
      if (unit.status !== 'active') {
        await denied(tx, ctx, input.tenantId, op, unit.id, 'unit_archived');
        return err(rule('unit_archived'));
      }
      const custom = new Map((await tx.school.roles(input.tenantId)).map(r => [r.id, r]));
      if (!(UNIT_BUILTIN_ROLE_NAMES as readonly string[]).includes(input.role) && !custom.has(input.role)) {
        await denied(tx, ctx, input.tenantId, op, unit.id, 'role_unknown');
        return err(rule('role_unknown'));
      }
      // nobody gives more than they may do there themselves
      const held = givableUnitActions(may.value);
      const beyond = unitRoleActions(input.role, custom).filter(a => !held.has(a));
      if (beyond.length) {
        await denied(tx, ctx, input.tenantId, op, unit.id, 'role_actions');
        return err(rule('role_actions', { actions: beyond }));
      }
      // nobody gives themselves a wellbeing role (docs/adr/097): a manager who could would read every alert of the school
      if (isWellbeingRole(input.role) && input.personId === person) {
        await denied(tx, ctx, input.tenantId, op, unit.id, 'wellbeing_self');
        return err(rule('wellbeing_self'));
      }
      // who is told, read before the role is given (the new holder is not one of them)
      const watchers = isWellbeingRole(input.role) ? await tx.wellbeing.roleWatchers(input.tenantId, unit.id, input.personId) : [];
      // whether the person is an active member the store answers (role_not_member): the giver may not see every membership
      const kept = await tx.school.assignRole({
        id: safeId('ur_', d.newId()),
        tenantId: input.tenantId,
        unitId: unit.id,
        personId: input.personId,
        role: input.role,
        grantedBy: person,
        grantedAt: now,
        revokedBy: null,
        revokedAt: null,
      });
      if (!kept.added) return ok({ data: givenView(kept.role, custom), noop: true });
      const told = isWellbeingRole(input.role) ? await tellWatchers(tx, ctx, kept.role, 'given', watchers) : 0;
      await audited(
        tx,
        ctx,
        now,
        input.tenantId,
        op,
        input.personId,
        isWellbeingRole(input.role) ? [input.role, `told:${String(told)}`] : [input.role],
      );
      const e = event(ctx, 'noema.iam.RoleAssigned.v1', kept.role.id, input.tenantId, {
        tenantId: input.tenantId,
        unitRoleId: kept.role.id,
        unitId: unit.id,
        personId: input.personId,
      });
      await tx.outbox.append([e]);
      return ok({ data: givenView(kept.role, custom), events: [e.id] });
    });
  });

  bus.handle('iam.revoke_role', async (input: { tenantId: string; unitRoleId: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const op = 'iam.revoke_role';
      const g = await opened(tx, ctx, op, input.tenantId);
      if (!g.ok) return g;
      const given = await tx.school.unitRole(input.tenantId, input.unitRoleId);
      if (!given) return err(notFound('unit_role', input.unitRoleId));
      const may = await check(
        tx,
        person,
        'role.assign',
        { tenantId: input.tenantId, unitId: given.unitId },
        { now },
        'unit',
        ctx.correlationId,
      );
      if (!may.ok) return may;
      const custom = new Map((await tx.school.roles(input.tenantId)).map(r => [r.id, r]));
      if (given.revokedAt !== null) return ok({ data: givenView(given, custom), noop: true });
      const watchers = isWellbeingRole(given.role) ? await tx.wellbeing.roleWatchers(input.tenantId, given.unitId, given.personId) : [];
      const ended = await tx.school.revokeRole(input.tenantId, given.id, person, now);
      if (!ended) return err(notFound('unit_role', given.id));
      const told = isWellbeingRole(given.role) ? await tellWatchers(tx, ctx, ended, 'ended', watchers) : 0;
      await audited(
        tx,
        ctx,
        now,
        input.tenantId,
        op,
        given.personId,
        isWellbeingRole(given.role) ? [given.role, `told:${String(told)}`] : [given.role],
      );
      const e = event(ctx, 'noema.iam.RoleRevoked.v1', given.id, input.tenantId, {
        tenantId: input.tenantId,
        unitRoleId: given.id,
        unitId: given.unitId,
        personId: given.personId,
      });
      await tx.outbox.append([e]);
      return ok({ data: givenView(ended, custom), events: [e.id] });
    });
  });
}

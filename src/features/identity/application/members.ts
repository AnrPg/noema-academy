/**
 * Members, their roles, the relations between them and their names (phase-2 review S1-04 and S3-02; plan I1-AUTHZ,
 * docs/adr/015): iam.list_members, iam.get_people, iam.set_display_name, iam.set_member_role, iam.remove_member,
 * iam.add_relation, iam.remove_relation, iam.list_relations and iam.explain_access.
 *
 *  · Names are the members' own (set when they join or with iam.set_display_name); a person reads only the names of
 *    people they may already see in the tenant (TenancyStore.people), never an id they could not reach.
 *  · Roles and relations: a manager (member.manage, relation.manage). Only an owner gives or takes the role owner, and the
 *    last active owner keeps it (they hand the tenant over first, docs/adr/023); the database's guard says the same.
 *  · Every change is audited and told as an event with ids only.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { Relation } from '../../../contracts/authz.ts';
import type { Role } from '../../../contracts/tenancy.ts';
import type { RelationTuple } from '../../../ports/access.ts';
import type { MemberEntry, TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { explainAccess, type Action, type Purpose } from '../domain/authorize.ts';
import { audited, check, personFacts } from './access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';

export interface MemberDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
const notFound = (entity: string): NoemaError => new NoemaError('state.not_found', `no ${entity}`, { params: { entity } });
const constraint = (rule: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule } });

/** The roles each side of a relation must hold (an owner or admin may stand on the teaching side too). */
const RELATION_ROLES: Readonly<Record<Relation, { readonly from: readonly Role[]; readonly to: readonly Role[] }>> = Object.freeze({
  guardian_of: { from: ['guardian'], to: ['learner'] },
  teacher_of: { from: ['teacher', 'owner', 'admin'], to: ['learner'] },
  co_teacher: { from: ['teacher', 'owner', 'admin'], to: ['teacher', 'owner', 'admin'] },
});

/** A cursor of iam.list_members: the last row's time and id, opaque to the caller. */
export const memberCursor = (m: Pick<MemberEntry, 'createdAt' | 'personId'>): string => `${String(m.createdAt)}:${m.personId}`;
const readCursor = (c: string): { at: number; personId: string } | null => {
  const m = /^(\d{1,15}):(.+)$/.exec(c);
  return m?.[1] && m[2] ? { at: Number(m[1]), personId: m[2] } : null;
};

const memberView = (m: MemberEntry): Record<string, unknown> => ({
  personId: m.personId,
  ...(m.displayName ? { displayName: m.displayName } : {}),
  roles: m.roles,
  status: m.status,
  since: iso(m.createdAt),
});
const relationView = (r: RelationTuple): Record<string, unknown> => ({
  kind: r.relation,
  from: r.subjectId,
  to: r.objectId,
  since: iso(r.createdAt),
});

/** The tenant's active owners, read by a manager (every membership is visible to them). */
async function activeOwners(tx: TenancyTx, tenantId: string): Promise<string[]> {
  const owners: string[] = [];
  let after: { at: number; personId: string } | undefined;
  for (;;) {
    const page = await tx.tenancy.members(tenantId, { role: 'owner', limit: 200, ...(after ? { after } : {}) });
    owners.push(...page.filter(m => m.status === 'active').map(m => m.personId));
    const last = page.at(-1);
    if (page.length < 200 || !last) return owners;
    after = { at: last.createdAt, personId: last.personId };
  }
}

/** A member of the tenant, as a manager reads it (null: none). */
async function memberOf(tx: TenancyTx, tenantId: string, personId: string): Promise<MemberEntry | null> {
  // members() lists in (createdAt, personId) order; the person is found by scanning pages (managers only)
  let after: { at: number; personId: string } | undefined;
  for (;;) {
    const page = await tx.tenancy.members(tenantId, { limit: 200, ...(after ? { after } : {}) });
    const hit = page.find(m => m.personId === personId);
    if (hit) return hit;
    const last = page.at(-1);
    if (page.length < 200 || !last) return null;
    after = { at: last.createdAt, personId: last.personId };
  }
}

export function handleMemberOperations(bus: OperationBus, d: MemberDeps): void {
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
  const membershipChanged = (ctx: CallContext, tenantId: string, personId: string, change: string): CloudEvent =>
    event(ctx, 'noema.iam.MembershipChanged.v1', personId, tenantId, { tenantId, personId, change });

  bus.handle('iam.list_members', async (input: { tenantId: string; role?: Role; cursor?: string; limit?: number }, ctx) => {
    const now = d.now();
    const after = input.cursor !== undefined ? readCursor(input.cursor) : undefined;
    if (after === null) return err(new NoemaError('input.invalid', 'not a cursor of iam.list_members', { params: { path: '/cursor' } }));
    const limit = input.limit ?? 50;
    return d.transact(ctx.principal.id, async tx => {
      const allowed = await check(tx, ctx.principal.id, 'tenant.read', { tenantId: input.tenantId }, { now }, 'tenant', ctx.correlationId);
      if (!allowed.ok) return allowed;
      const rows = await tx.tenancy.members(input.tenantId, {
        limit: limit + 1,
        ...(input.role ? { role: input.role } : {}),
        ...(after ? { after } : {}),
      });
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return ok({ data: { items: page.map(memberView), ...(rows.length > limit && last ? { next: memberCursor(last) } : {}) } });
    });
  });

  bus.handle('iam.get_people', async (input: { tenantId: string; personIds: string[] }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const allowed = await check(
        tx,
        ctx.principal.id,
        'tenant.read',
        { tenantId: input.tenantId },
        { now: d.now() },
        'tenant',
        ctx.correlationId,
      );
      if (!allowed.ok) return allowed;
      return ok({ data: { items: await tx.tenancy.people(input.tenantId, input.personIds) } });
    }),
  );

  bus.handle('iam.set_display_name', async (input: { tenantId: string; displayName: string }, ctx) => {
    const name = input.displayName.trim().replace(/\s+/g, ' ');
    if (!name) return err(constraint('blank', 'a name has letters'));
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const allowed = await check(tx, ctx.principal.id, 'tenant.read', { tenantId: input.tenantId }, { now }, 'tenant', ctx.correlationId);
      if (!allowed.ok) return allowed;
      if (!(await tx.tenancy.setDisplayName(input.tenantId, name, now))) return err(notFound('tenant'));
      // the name itself stays out of the audit log and the event (they are kept longer than the membership)
      await audited(tx, ctx, now, input.tenantId, 'iam.set_display_name', ctx.principal.id);
      const e = membershipChanged(ctx, input.tenantId, ctx.principal.id, 'display_name');
      await tx.outbox.append([e]);
      return ok({ data: { tenantId: input.tenantId, displayName: name }, events: [e.id] });
    });
  });

  bus.handle('iam.set_member_role', async (input: { tenantId: string; personId: string; roles: Role[] }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    const roles = [...new Set(input.roles)];
    return d.transact(person, async tx => {
      const allowed = await check(tx, person, 'member.manage', { tenantId: input.tenantId }, { now }, 'tenant', ctx.correlationId);
      if (!allowed.ok) return allowed;
      const target = await memberOf(tx, input.tenantId, input.personId);
      if (!target || target.status === 'ended') return err(notFound('member'));
      const iAmOwner = allowed.value.membership?.roles.includes('owner') === true;
      const wasOwner = target.roles.includes('owner');
      const willOwn = roles.includes('owner');
      if ((wasOwner || willOwn) && wasOwner !== willOwn && !iAmOwner)
        return err(
          new NoemaError('auth.forbidden', 'only an owner gives or takes the role owner', {
            params: { action: 'member.manage', reason: 'owner' },
          }),
        );
      if (wasOwner && !willOwn && target.status === 'active') {
        const owners = await activeOwners(tx, input.tenantId);
        if (owners.length <= 1) return err(constraint('last_owner', 'the last owner keeps the role: hand the tenant over first'));
      }
      if (!(await tx.tenancy.setRoles(input.tenantId, input.personId, roles, now))) return err(notFound('member'));
      await audited(tx, ctx, now, input.tenantId, 'iam.set_member_role', input.personId, roles);
      const e = membershipChanged(ctx, input.tenantId, input.personId, 'roles');
      await tx.outbox.append([e]);
      return ok({ data: { tenantId: input.tenantId, personId: input.personId, roles }, events: [e.id] });
    });
  });

  bus.handle('iam.remove_member', async (input: { tenantId: string; personId: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const allowed = await check(tx, person, 'member.manage', { tenantId: input.tenantId }, { now }, 'tenant', ctx.correlationId);
      if (!allowed.ok) return allowed;
      const target = await memberOf(tx, input.tenantId, input.personId);
      if (!target) return err(notFound('member'));
      if (target.status !== 'ended') {
        if (target.roles.includes('owner') && target.status === 'active') {
          if (allowed.value.membership?.roles.includes('owner') !== true)
            return err(
              new NoemaError('auth.forbidden', 'only an owner removes an owner', { params: { action: 'member.manage', reason: 'owner' } }),
            );
          if ((await activeOwners(tx, input.tenantId)).length <= 1)
            return err(constraint('last_owner', 'the last owner stays: hand the tenant over first'));
        }
        if (!(await tx.tenancy.endMembership(input.tenantId, input.personId, now))) return err(notFound('member'));
      }
      await audited(tx, ctx, now, input.tenantId, 'iam.remove_member', input.personId);
      const e = membershipChanged(ctx, input.tenantId, input.personId, 'ended');
      await tx.outbox.append([e]);
      return ok({ data: { tenantId: input.tenantId, personId: input.personId, status: 'ended' }, events: [e.id] });
    });
  });

  bus.handle('iam.add_relation', async (input: { tenantId: string; kind: Relation; from: string; to: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    if (input.from === input.to) return err(constraint('same_person', 'a relation links two people'));
    return d.transact(person, async tx => {
      const allowed = await check(tx, person, 'relation.manage', { tenantId: input.tenantId }, { now }, 'tenant', ctx.correlationId);
      if (!allowed.ok) return allowed;
      const [from, to] = [await memberOf(tx, input.tenantId, input.from), await memberOf(tx, input.tenantId, input.to)];
      if (!from || from.status !== 'active' || !to || to.status !== 'active') return err(notFound('member'));
      const need = RELATION_ROLES[input.kind];
      if (!from.roles.some(r => need.from.includes(r)) || !to.roles.some(r => need.to.includes(r)))
        return err(constraint('relation_roles', `${input.kind} links a ${need.from[0] ?? ''} to a ${need.to[0] ?? ''}`));
      const existing = (await tx.access.relations(input.tenantId)).find(
        r => r.subjectId === input.from && r.relation === input.kind && r.objectId === input.to,
      );
      const r: RelationTuple = existing ?? {
        tenantId: input.tenantId,
        subjectId: input.from,
        relation: input.kind,
        objectId: input.to,
        createdBy: person,
        createdAt: now,
      };
      if (!existing) await tx.access.addRelation(r);
      await audited(tx, ctx, now, input.tenantId, 'iam.add_relation', input.to, [input.kind]);
      const e = event(ctx, 'noema.iam.RelationAdded.v1', input.to, input.tenantId, {
        tenantId: input.tenantId,
        kind: input.kind,
        from: input.from,
        to: input.to,
      });
      await tx.outbox.append([e]);
      return ok({ data: relationView(r), events: [e.id] });
    });
  });

  bus.handle('iam.remove_relation', async (input: { tenantId: string; kind: Relation; from: string; to: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const allowed = await check(tx, person, 'relation.manage', { tenantId: input.tenantId }, { now }, 'tenant', ctx.correlationId);
      if (!allowed.ok) return allowed;
      const removed = await tx.access.removeRelation(input.tenantId, input.from, input.kind, input.to);
      await audited(tx, ctx, now, input.tenantId, 'iam.remove_relation', input.to, [input.kind]);
      const e = event(ctx, 'noema.iam.RelationRemoved.v1', input.to, input.tenantId, {
        tenantId: input.tenantId,
        kind: input.kind,
        from: input.from,
        to: input.to,
      });
      await tx.outbox.append([e]);
      return ok({ data: { tenantId: input.tenantId, kind: input.kind, from: input.from, to: input.to, removed }, events: [e.id] });
    });
  });

  bus.handle('iam.list_relations', async (input: { tenantId: string; personId?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const allowed = await check(
        tx,
        ctx.principal.id,
        'tenant.read',
        { tenantId: input.tenantId },
        { now: d.now() },
        'tenant',
        ctx.correlationId,
      );
      if (!allowed.ok) return allowed;
      // the store answers what the person may see: all of them for a manager, otherwise those they are part of
      const all = await tx.access.relations(input.tenantId);
      const who = input.personId;
      const items = who === undefined ? all : all.filter(r => r.subjectId === who || r.objectId === who);
      return ok({ data: { items: items.map(relationView) } });
    }),
  );

  bus.handle('iam.explain_access', async (input: { tenantId: string; action: Action; personId?: string; purpose?: Purpose }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const facts = await personFacts(tx, input.tenantId);
      if (!facts.tenant) return err(notFound('tenant'));
      const x = explainAccess(
        { id: ctx.principal.id, kind: 'person' },
        input.action,
        { tenantId: input.tenantId, ...(input.personId ? { personId: input.personId } : {}) },
        facts,
        { now: d.now(), ...(input.purpose ? { purpose: input.purpose } : {}) },
      );
      const out: Result<{ data: unknown }> = ok({
        data: {
          allow: x.allow,
          action: x.action,
          reasons: x.reasons.map(r => ({ code: r.code, ...(r.role ? { role: r.role } : {}), ...(r.path ? { path: r.path } : {}) })),
          roles: x.roles,
          relations: x.relations.map(r => ({ kind: r.relation, to: r.objectId })),
        },
      });
      return out;
    }),
  );
}

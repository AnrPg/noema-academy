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
import { RELATIONS, type Relation } from '../../../contracts/authz.ts';
import type { Role } from '../../../contracts/tenancy.ts';
import type { RelationKey, RelationTuple } from '../../../ports/access.ts';
import type { MemberEntry, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { explainAccess, type AccessFacts, type Action, type Purpose } from '../domain/authorize.ts';
import { audited, check, personFacts, unitFacts } from './access.ts';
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

/** A cursor of iam.list_relations: the last relation's three names, opaque to the caller. */
const relationCursor = (r: RelationKey): string => [r.subjectId, r.relation, r.objectId].map(encodeURIComponent).join('|');
const readRelationCursor = (c: string): RelationKey | null => {
  const parts = c.split('|').map(x => {
    try {
      return decodeURIComponent(x);
    } catch {
      return '';
    }
  });
  const [subjectId, relation, objectId] = parts;
  return parts.length === 3 && subjectId && objectId && (RELATIONS as readonly string[]).includes(relation ?? '')
    ? { subjectId, relation: relation as Relation, objectId }
    : null;
};
const forbiddenOwner = (message: string): NoemaError =>
  new NoemaError('auth.forbidden', message, { params: { action: 'member.manage', reason: 'owner' } });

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

  bus.handle('iam.list_members', async (input: { tenantId: string; role?: Role; q?: string; cursor?: string; limit?: number }, ctx) => {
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
        ...(input.q?.trim() ? { q: input.q.trim() } : {}),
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
      const target = await tx.tenancy.member(input.tenantId, input.personId);
      if (!target || target.status === 'ended') return err(notFound('member'));
      const iAmOwner = allowed.value.membership?.roles.includes('owner') === true;
      const wasOwner = target.roles.includes('owner');
      const willOwn = roles.includes('owner');
      // an owner's row, and the role owner, are an owner's to change, as the database's guard says (R2-S1-07)
      if ((wasOwner || willOwn) && !iAmOwner) return err(forbiddenOwner('only an owner changes an owner or gives the role owner'));
      if (wasOwner && !willOwn && target.status === 'active' && (await tx.tenancy.ownerCount(input.tenantId)) <= 1)
        return err(constraint('last_owner', 'the last owner keeps the role: hand the tenant over first'));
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
      const target = await tx.tenancy.member(input.tenantId, input.personId);
      if (!target) return err(notFound('member'));
      const data = { tenantId: input.tenantId, personId: input.personId, status: 'ended' };
      // gone already: nothing changes, so nothing is recorded or told (R2-S1-11)
      if (target.status === 'ended') return ok({ data, noop: true });
      if (target.roles.includes('owner')) {
        if (allowed.value.membership?.roles.includes('owner') !== true) return err(forbiddenOwner('only an owner removes an owner'));
        if (target.status === 'active' && (await tx.tenancy.ownerCount(input.tenantId)) <= 1)
          return err(constraint('last_owner', 'the last owner stays: hand the tenant over first'));
      }
      // the membership, its relations, its enrolments and their share contracts end together (R2-S1-03)
      if (!(await tx.tenancy.endMembership(input.tenantId, input.personId, now))) return err(notFound('member'));
      // no roster source brings them back by itself: the tenant's suppression list holds them (phase-4 reviews S1-06, S1-R2-06)
      await tx.roster.suppress(input.tenantId, input.personId, now);
      await audited(tx, ctx, now, input.tenantId, 'iam.remove_member', input.personId);
      const e = membershipChanged(ctx, input.tenantId, input.personId, 'ended');
      await tx.outbox.append([e]);
      return ok({ data, events: [e.id] });
    });
  });

  bus.handle('iam.add_relation', async (input: { tenantId: string; kind: Relation; from: string; to: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    if (input.from === input.to) return err(constraint('same_person', 'a relation links two people'));
    return d.transact(person, async tx => {
      const allowed = await check(tx, person, 'relation.manage', { tenantId: input.tenantId }, { now }, 'tenant', ctx.correlationId);
      if (!allowed.ok) return allowed;
      const [from, to] = [await tx.tenancy.member(input.tenantId, input.from), await tx.tenancy.member(input.tenantId, input.to)];
      if (!from || from.status !== 'active' || !to || to.status !== 'active') return err(notFound('member'));
      const need = RELATION_ROLES[input.kind];
      if (!from.roles.some(r => need.from.includes(r)) || !to.roles.some(r => need.to.includes(r)))
        return err(constraint('relation_roles', `${input.kind} links a ${need.from[0] ?? ''} to a ${need.to[0] ?? ''}`));
      const r: RelationTuple = {
        tenantId: input.tenantId,
        subjectId: input.from,
        relation: input.kind,
        objectId: input.to,
        createdBy: person,
        createdAt: now,
      };
      // a keyed insert (R2-S1-14); a link that is there already changes nothing, and nothing is recorded or told (R2-S1-11)
      const put = await tx.access.addRelation(r);
      if (!put.added) return ok({ data: relationView(put.relation), noop: true });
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
      const data = { tenantId: input.tenantId, kind: input.kind, from: input.from, to: input.to, removed };
      // nothing was there: nothing is recorded or told (R2-S1-11)
      if (!removed) return ok({ data, noop: true });
      await audited(tx, ctx, now, input.tenantId, 'iam.remove_relation', input.to, [input.kind]);
      const e = event(ctx, 'noema.iam.RelationRemoved.v1', input.to, input.tenantId, {
        tenantId: input.tenantId,
        kind: input.kind,
        from: input.from,
        to: input.to,
      });
      await tx.outbox.append([e]);
      return ok({ data, events: [e.id] });
    });
  });

  bus.handle('iam.list_relations', async (input: { tenantId: string; personId?: string; cursor?: string; limit?: number }, ctx) => {
    const after = input.cursor !== undefined ? readRelationCursor(input.cursor) : undefined;
    if (after === null) return err(new NoemaError('input.invalid', 'not a cursor of iam.list_relations', { params: { path: '/cursor' } }));
    const limit = input.limit ?? 100;
    return d.transact(ctx.principal.id, async tx => {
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
      // the store answers what the person may see: all of them for a manager, otherwise those they are part of; a page
      // at a time (R2-S1-14)
      const rows = await tx.access.relationPage(input.tenantId, {
        limit: limit + 1,
        ...(input.personId !== undefined ? { personId: input.personId } : {}),
        ...(after ? { after } : {}),
      });
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return ok({ data: { items: page.map(relationView), ...(rows.length > limit && last ? { next: relationCursor(last) } : {}) } });
    });
  });

  bus.handle(
    'iam.explain_access',
    async (input: { tenantId: string; action: Action; personId?: string; purpose?: Purpose; subjectId?: string; unitId?: string }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const own = await personFacts(tx, input.tenantId);
        if (!own.tenant) return err(notFound('tenant'));
        // another member's access (phase-2 review S1-04): a manager asks why someone may or may not, read with the
        // manager's own view of the tenant's memberships and relations
        const subject = input.subjectId !== undefined && input.subjectId !== ctx.principal.id ? input.subjectId : null;
        let facts: AccessFacts = own;
        if (subject !== null) {
          const allowed = await check(
            tx,
            ctx.principal.id,
            'member.manage',
            { tenantId: input.tenantId },
            { now: d.now() },
            'tenant',
            ctx.correlationId,
          );
          if (!allowed.ok) return allowed;
          const membership = await tx.tenancy.member(input.tenantId, subject);
          if (!membership) return err(notFound('member'));
          facts = { ...own, membership };
        }
        // in a unit of a school (S1-HIER): the roles given there and above count, those given elsewhere are named as not
        // reaching, and the unit's path from the root comes with the answer
        let path: { id: string; name: string }[] = [];
        if (input.unitId !== undefined) {
          const unit = await tx.school.unit(input.tenantId, input.unitId);
          if (!unit) return err(notFound('unit'));
          const above = await tx.school.ancestors(input.tenantId, unit.id);
          const named = await Promise.all([...above].reverse().map(x => tx.school.unit(input.tenantId, x.unitId)));
          path = named.filter((u): u is NonNullable<typeof u> => u !== null).map(u => ({ id: u.id, name: u.name }));
          const uf = await unitFacts(tx, input.tenantId, unit.id, subject ?? ctx.principal.id, input.personId);
          if (uf) facts = { ...facts, unit: uf };
        }
        const x = explainAccess(
          { id: subject ?? ctx.principal.id, kind: 'person' },
          input.action,
          {
            tenantId: input.tenantId,
            ...(input.personId ? { personId: input.personId } : {}),
            ...(input.unitId ? { unitId: input.unitId } : {}),
          },
          facts,
          { now: d.now(), ...(input.purpose ? { purpose: input.purpose } : {}) },
        );
        // the names a reason needs to be said in plain words: the unit a role was given in, a custom role's name
        const unitNames = new Map(path.map(p => [p.id, p.name]));
        for (const r of x.reasons)
          if (r.fromUnitId && !unitNames.has(r.fromUnitId)) {
            const u = await tx.school.unit(input.tenantId, r.fromUnitId);
            if (u) unitNames.set(u.id, u.name);
          }
        const roleNames = new Map((input.unitId !== undefined ? await tx.school.roles(input.tenantId) : []).map(r => [r.id, r.name]));
        const out: Result<{ data: unknown }> = ok({
          data: {
            allow: x.allow,
            action: x.action,
            reasons: x.reasons.map(r => ({
              code: r.code,
              ...(r.role ? { role: r.role } : {}),
              ...(r.path ? { path: r.path } : {}),
              ...(r.unitRole ? { unitRole: r.unitRole, unitRoleName: roleNames.get(r.unitRole) ?? r.unitRole } : {}),
              ...(r.fromUnitId
                ? { fromUnitId: r.fromUnitId, ...(unitNames.has(r.fromUnitId) ? { fromUnitName: unitNames.get(r.fromUnitId) } : {}) }
                : {}),
              ...(r.depth !== undefined ? { depth: r.depth } : {}),
            })),
            roles: x.roles,
            relations: x.relations.map(r => ({ kind: r.relation, to: r.objectId })),
            ...(input.unitId !== undefined ? { unit: { id: input.unitId, path } } : {}),
          },
        });
        return out;
      }),
  );
}

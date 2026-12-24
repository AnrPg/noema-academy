/**
 * Tenants and memberships on the operation bus (plan I1-TEN, docs/adr/014): org.create_tenant, org.get_tenant,
 * org.update_tenant, iam.list_my_memberships and iam.switch_membership. Every call runs as the signed-in person in one
 * unit of work, so the store's row-level security applies and each change commits with its event (ADR 013).
 *
 *  · A person may create a tutor's practice (self-serve, Δ11); a centre, a school or a university is created by the
 *    platform's service. The creator becomes owner and admin; the service founds a tenant for the person it names
 *    (ownerId) and is never a member itself (phase-2 review R2-S1-01).
 *  · A tenant the caller does not belong to answers as not found — never "forbidden", which would tell it exists.
 *  · Reading and changing a tenant go through authorize() (docs/adr/015): only an owner or admin changes it, never its
 *    status (the platform's); a stale revision is refused (state.stale_revision).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import {
  applyPatch,
  createTenant,
  TENANT_DEFAULTS,
  type Membership,
  type Tenant,
  type TenantKind,
  type TenantPatch,
} from '../domain/tenant.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { audited, check } from '../../identity/application/access.ts';
import { SERVICE_PREFIX } from '../../../contracts/authz.ts';

export interface TenancyDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const view = (t: Tenant): Record<string, unknown> => ({
  id: t.id,
  kind: t.kind,
  name: t.name,
  country: t.country,
  status: t.status,
  enabled: t.enabled,
  maxMembers: t.maxMembers,
  structure: t.structure,
  revision: t.revision,
  createdAt: new Date(t.createdAt).toISOString(),
  updatedAt: new Date(t.updatedAt).toISOString(),
});
const notFound = (id: string): NoemaError => new NoemaError('state.not_found', `no tenant ${id}`, { params: { entity: 'tenant', id } });

export function handleTenancyOperations(bus: OperationBus, d: TenancyDeps): void {
  const event = (ctx: CallContext, source: string, type: string, subject: string, tenant: string | null, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source,
    type,
    subject,
    time: new Date(d.now()).toISOString(),
    datacontenttype: 'application/json',
    ...(tenant ? { tenantid: tenant } : {}),
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });

  bus.handle('org.create_tenant', async (input: { kind: TenantKind; name: string; country: string; ownerId?: string }, ctx) => {
    const person = ctx.principal.id;
    const service = ctx.principal.kind === 'service';
    if (!TENANT_DEFAULTS[input.kind].selfServe && !service)
      return err(new NoemaError('auth.forbidden', `a ${input.kind} is created by the platform`, { params: { kind: input.kind } }));
    // the platform's service founds a tenant for the person it names and is never its member (R2-S1-01); a person founds
    // only their own
    const ownerId = input.ownerId ?? (service ? undefined : person);
    if (ownerId === undefined || ownerId.startsWith(SERVICE_PREFIX))
      return err(
        new NoemaError('input.constraint', 'the platform names the person who owns the tenant', { params: { rule: 'owner_required' } }),
      );
    if (!service && ownerId !== person)
      return err(new NoemaError('input.constraint', 'a person founds a tenant for themselves', { params: { rule: 'owner_self' } }));
    const founded = createTenant({
      id: `tn_${d.newId().replace(/[^A-Za-z0-9_-]/g, '')}`,
      kind: input.kind,
      name: input.name,
      country: input.country,
      createdBy: person,
      now: d.now(),
    });
    const tenant = founded.tenant;
    const owner = { ...founded.owner, personId: ownerId };
    const e = event(ctx, '/noema/org', 'noema.org.TenantCreated.v1', tenant.id, tenant.id, { tenantId: tenant.id, kind: tenant.kind });
    await d.transact(person, async tx => {
      await tx.tenancy.createTenant(tenant, owner);
      await audited(tx, ctx, d.now(), tenant.id, 'org.create_tenant', tenant.id);
      await tx.outbox.append([e]);
    });
    return ok({ data: view(tenant), events: [e.id] });
  });

  bus.handle('org.get_tenant', async (input: { id: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const allowed = await check(tx, ctx.principal.id, 'tenant.read', { tenantId: input.id }, { now: d.now() });
      if (!allowed.ok) return err(allowed.error.code === 'state.not_found' ? notFound(input.id) : allowed.error);
      const t = allowed.value.tenant;
      return t ? ok({ data: view(t as Tenant) }) : err(notFound(input.id));
    }),
  );

  bus.handle('org.update_tenant', async (input: { id: string; revision: number } & TenantPatch, ctx) => {
    const person = ctx.principal.id;
    const r = await d.transact(person, async tx => {
      const allowed = await check(tx, person, 'tenant.update', { tenantId: input.id }, { now: d.now() });
      if (!allowed.ok) return err(allowed.error.code === 'state.not_found' ? notFound(input.id) : allowed.error);
      const t = await tx.tenancy.getTenant(input.id);
      if (!t) return err(notFound(input.id));
      if (t.revision !== input.revision)
        return err(
          new NoemaError('state.stale_revision', `tenant ${input.id} is at revision ${String(t.revision)}`, {
            params: { revision: t.revision },
          }),
        );
      const patch: TenantPatch = {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.country !== undefined ? { country: input.country } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      };
      const next = applyPatch(t, patch, d.now());
      if (!(await tx.tenancy.saveTenant(next, t.revision)))
        return err(new NoemaError('state.stale_revision', `tenant ${input.id} changed meanwhile`, { params: { revision: t.revision } }));
      const e = event(ctx, '/noema/org', 'noema.org.TenantUpdated.v1', t.id, t.id, {
        tenantId: t.id,
        revision: next.revision,
        changed: Object.keys(patch).sort(),
      });
      await audited(tx, ctx, d.now(), t.id, 'org.update_tenant', t.id, Object.keys(patch).sort());
      await tx.outbox.append([e]);
      return ok({ data: view(next), events: [e.id] });
    });
    return r;
  });

  const membershipView = (
    m: Membership & { tenantName?: string; tenantKind?: TenantKind },
    active: string | null,
  ): Record<string, unknown> => ({
    tenantId: m.tenantId,
    ...(m.tenantName !== undefined ? { tenantName: m.tenantName } : {}),
    ...(m.tenantKind !== undefined ? { tenantKind: m.tenantKind } : {}),
    roles: m.roles,
    status: m.status,
    active: m.tenantId === active,
  });

  bus.handle('iam.list_my_memberships', async (_input: Record<string, never>, ctx) => {
    const { list, active } = await d.transact(ctx.principal.id, async tx => ({
      list: await tx.tenancy.myMemberships(),
      active: await tx.tenancy.activeTenant(),
    }));
    return ok({ data: { memberships: list.map(m => membershipView(m, active)), ...(active ? { active } : {}) } });
  });

  bus.handle('iam.switch_membership', async (input: { tenantId: string }, ctx) => {
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const m = await tx.tenancy.myMembership(input.tenantId);
      if (!m || m.status !== 'active') return err(notFound(input.tenantId));
      await tx.tenancy.setActiveTenant(input.tenantId, d.now());
      const e = event(ctx, '/noema/iam', 'noema.iam.MembershipChanged.v1', person, input.tenantId, {
        tenantId: input.tenantId,
        change: 'switched',
      });
      await tx.outbox.append([e]);
      return ok({ data: membershipView(m, input.tenantId), events: [e.id] });
    });
  });
}

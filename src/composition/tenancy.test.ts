/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { memoryOutbox } from '../adapters/memory/dispatch.ts';
import { memoryTenancy } from '../adapters/memory/tenancy.ts';
import { createOperationBus, type Principal } from '../features/platform/application/operation-bus.ts';
import { handleTenancyOperations } from '../features/org/application/tenancy.ts';
import { handleAccessOperations } from '../features/identity/application/access.ts';

const T0 = Date.UTC(2026, 11, 22, 12);
const SCOPES = ['org:read', 'org:write', 'iam:read', 'iam:write'];
const who = (id: string, kind: Principal['kind'] = 'teacher', scopes = SCOPES) => ({ principal: { id, kind, scopes } });

function setup() {
  let n = 0;
  const outbox = memoryOutbox(() => T0);
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: () => T0 }, newId: () => `op${String(++n)}` });
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: () => T0, newId: () => `id${String(++n).padStart(6, '0')}` };
  handleTenancyOperations(bus, deps);
  handleAccessOperations(bus, deps);
  return { bus, outbox, store };
}
const value = (r: { ok: boolean; value?: unknown; error?: unknown }): Out => {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r.error)}`);
  return r.value as Out;
};
const code = (r: { ok: boolean; error?: { code?: string } }): string | undefined => (r.ok ? undefined : r.error?.code);
type Out = { data: Record<string, unknown>; receipt: { events: readonly string[] } };

test('a person creates a tutor practice: owner and admin, one TenantCreated event in the outbox', async () => {
  const { bus, outbox } = setup();
  const r = value(await bus.call('org.create_tenant', { kind: 'tutor', name: 'Maria’s lessons', country: 'GR' }, who('maria')));
  const id = r.data['id'] as string;
  assert.match(id, /^tn_[A-Za-z0-9_-]{6,64}$/);
  assert.equal(r.data['maxMembers'], 30);
  assert.equal(r.data['structure'], 'single');
  assert.equal(r.data['revision'], 1);
  assert.equal(r.data['createdAt'], new Date(T0).toISOString());
  const rows = outbox.rows();
  assert.deepEqual(
    rows.map(x => [x.event.type, x.event.tenantid]),
    [['noema.org.TenantCreated.v1', id]],
  );
  assert.deepEqual(r.receipt.events, [rows[0]?.event.id]);
  const mine = value(await bus.call('iam.list_my_memberships', {}, who('maria')));
  assert.deepEqual(mine.data['memberships'], [
    { tenantId: id, tenantName: 'Maria’s lessons', tenantKind: 'tutor', roles: ['owner', 'admin'], status: 'active', active: false },
  ]);
});

test('a school is created by the platform, not by a person', async () => {
  const { bus, outbox } = setup();
  assert.equal(
    code(await bus.call('org.create_tenant', { kind: 'school', name: 'School', country: 'GR' }, who('maria'))),
    'auth.forbidden',
  );
  assert.equal(outbox.rows().length, 0);
  const svc = who('service:proj', 'service', ['*']);
  // R2-S1-01: the platform names the person who owns it, and is never its member
  assert.equal(code(await bus.call('org.create_tenant', { kind: 'school', name: 'School', country: 'GR' }, svc)), 'input.constraint');
  assert.equal(
    code(await bus.call('org.create_tenant', { kind: 'school', name: 'School', country: 'GR', ownerId: 'service:other' }, svc)),
    'input.constraint',
  );
  const r = await bus.call('org.create_tenant', { kind: 'school', name: 'School', country: 'GR', ownerId: 'head' }, svc);
  assert.equal(value(r).data['structure'], 'units');
  assert.equal(
    code(await bus.call('org.create_tenant', { kind: 'tutor', name: 'Mine', country: 'GR', ownerId: 'someone' }, who('maria'))),
    'input.constraint',
    'a person founds only their own',
  );
});

test('R2-S1-01: a school the platform founds has a person as its only owner, who runs it; the service is audited as a service', async () => {
  const { bus, store } = setup();
  const id = value(
    await bus.call(
      'org.create_tenant',
      { kind: 'school', name: 'School', country: 'GR', ownerId: 'head' },
      who('service:proj', 'service', ['*']),
    ),
  ).data['id'] as string;
  const all = await store.transact('head', tx => tx.tenancy.members(id, { limit: 50 }));
  assert.deepEqual(
    all.map(m => [m.personId, [...m.roles]]),
    [['head', ['owner', 'admin']]],
  );
  assert.equal((await store.transact('head', tx => tx.tenancy.getTenant(id)))?.name, 'School');
  const log = await store.transact('head', tx => tx.audit.search(id, { limit: 10 }));
  assert.deepEqual(
    log.map(e => [e.actorId, e.actorKind, e.action]),
    [['service:proj', 'service', 'org.create_tenant']],
  );
});

test('another person reads a tenant as not found, never as forbidden', async () => {
  const { bus } = setup();
  const id = value(await bus.call('org.create_tenant', { kind: 'tutor', name: 'A', country: 'GR' }, who('a'))).data['id'];
  assert.equal(value(await bus.call('org.get_tenant', { id }, who('a'))).data['name'], 'A');
  assert.equal(code(await bus.call('org.get_tenant', { id }, who('b'))), 'state.not_found');
  assert.equal(code(await bus.call('org.update_tenant', { id, revision: 1, name: 'X' }, who('b'))), 'state.not_found');
  assert.equal(code(await bus.call('iam.switch_membership', { tenantId: id }, who('b'))), 'state.not_found');
});

test('update: the owner renames with the current revision; a stale one is refused', async () => {
  const { bus, outbox } = setup();
  const id = value(await bus.call('org.create_tenant', { kind: 'tutor', name: 'A', country: 'GR' }, who('a'))).data['id'];
  const r = value(await bus.call('org.update_tenant', { id, revision: 1, name: 'A2', enabled: false }, who('a')));
  assert.equal(r.data['name'], 'A2');
  assert.equal(r.data['enabled'], false);
  assert.equal(r.data['revision'], 2);
  assert.equal(code(await bus.call('org.update_tenant', { id, revision: 1, name: 'A3' }, who('a'))), 'state.stale_revision');
  const updated = outbox.rows().filter(x => x.event.type === 'noema.org.TenantUpdated.v1');
  assert.equal(updated.length, 1);
  assert.deepEqual((updated[0]?.event.data as { changed: string[] }).changed, ['enabled', 'name']);
});

test('switch: a member makes the tenant active, with a MembershipChanged event', async () => {
  const { bus, outbox } = setup();
  const id = value(await bus.call('org.create_tenant', { kind: 'tutor', name: 'A', country: 'GR' }, who('a'))).data['id'];
  const r = value(await bus.call('iam.switch_membership', { tenantId: id }, who('a')));
  assert.equal(r.data['active'], true);
  assert.equal(outbox.rows().at(-1)?.event.type, 'noema.iam.MembershipChanged.v1');
  const mine = value(await bus.call('iam.list_my_memberships', {}, who('a')));
  assert.equal(mine.data['active'], id);
});

test('without the scopes, nothing runs', async () => {
  const { bus } = setup();
  assert.equal(
    code(await bus.call('org.create_tenant', { kind: 'tutor', name: 'A', country: 'GR' }, who('a', 'learner', ['learn:*']))),
    'auth.missing_scope',
  );
});

test('a name of white space only is refused as invalid input', async () => {
  const { bus } = setup();
  assert.equal(code(await bus.call('org.create_tenant', { kind: 'tutor', name: '   ', country: 'GR' }, who('a'))), 'input.invalid');
});

const later = new Date(T0 + 86_400_000).toISOString();
async function practiceWithTeacher() {
  const s = setup();
  const id = value(await s.bus.call('org.create_tenant', { kind: 'tutor', name: 'A', country: 'GR' }, who('o'))).data['id'] as string;
  await s.store.transact('o', tx =>
    tx.tenancy.addMembership({ tenantId: id, personId: 't', roles: ['teacher'], status: 'active', createdAt: T0, updatedAt: T0 }),
  );
  return { ...s, id };
}

test('iam.list_roles: the six built-in roles, with the relations a teacher and a guardian act through', async () => {
  const { bus } = setup();
  const roles = value(await bus.call('iam.list_roles', {}, who('anyone'))).data['roles'] as {
    role: string;
    permissions: { action: string; via?: string[] }[];
  }[];
  assert.deepEqual(
    roles.map(r => r.role),
    ['owner', 'admin', 'teacher', 'staff', 'learner', 'guardian'],
  );
  const guardian = roles.find(r => r.role === 'guardian');
  assert.deepEqual(guardian?.permissions.find(p => p.action === 'learner.view')?.via, ['guardian_of']);
});

test('a service principal: created by the owner (its sponsor), granted, disabled; each with its event', async () => {
  const { bus, outbox, id } = await practiceWithTeacher();
  const sp = value(await bus.call('iam.create_service_principal', { tenantId: id, name: 'Nightly report', expiresAt: later }, who('o')));
  const spId = sp.data['id'] as string;
  assert.match(spId, /^sp_/);
  assert.equal(sp.data['sponsorId'], 'o');
  assert.equal(sp.data['expiresAt'], later);
  const g = value(await bus.call('iam.issue_grant', { servicePrincipalId: spId, actions: ['tenant.read', 'tenant.read'] }, who('o')));
  assert.deepEqual(g.data['actions'], ['tenant.read']);
  const off = value(await bus.call('iam.disable_service_principal', { servicePrincipalId: spId, revision: 1 }, who('o')));
  assert.equal(off.data['status'], 'disabled');
  assert.equal(code(await bus.call('iam.issue_grant', { servicePrincipalId: spId, actions: ['tenant.read'] }, who('o'))), 'input.invalid');
  assert.deepEqual(
    outbox
      .rows()
      .map(r => r.event.type)
      .filter(t => t.startsWith('noema.iam.')),
    ['noema.iam.ServicePrincipalCreated.v1', 'noema.iam.GrantIssued.v1', 'noema.iam.ServicePrincipalDisabled.v1'],
  );
  const created = outbox.rows().find(r => r.event.type === 'noema.iam.ServicePrincipalCreated.v1');
  assert.ok(!JSON.stringify(created?.event.data).includes('Nightly'), 'events carry ids, never names');
});

test('a teacher may not create service principals, and a stranger learns nothing', async () => {
  const { bus, id } = await practiceWithTeacher();
  assert.equal(code(await bus.call('iam.create_service_principal', { tenantId: id, name: 'X' }, who('t'))), 'auth.forbidden');
  assert.equal(code(await bus.call('iam.create_service_principal', { tenantId: id, name: 'X' }, who('stranger'))), 'state.not_found');
  const spId = value(await bus.call('iam.create_service_principal', { tenantId: id, name: 'X' }, who('o'))).data['id'];
  assert.equal(
    code(await bus.call('iam.issue_grant', { servicePrincipalId: spId, actions: ['tenant.read'] }, who('t'))),
    'state.not_found',
  );
  assert.equal(
    code(await bus.call('iam.disable_service_principal', { servicePrincipalId: spId, revision: 1 }, who('stranger'))),
    'state.not_found',
  );
});

test('a time in the past is refused; a teacher cannot change the tenant', async () => {
  const { bus, id } = await practiceWithTeacher();
  const past = new Date(T0 - 1000).toISOString();
  assert.equal(
    code(await bus.call('iam.create_service_principal', { tenantId: id, name: 'X', expiresAt: past }, who('o'))),
    'input.invalid',
  );
  assert.equal(code(await bus.call('org.update_tenant', { id, revision: 1, name: 'T' }, who('t'))), 'auth.forbidden');
  assert.equal(value(await bus.call('org.get_tenant', { id }, who('t'))).data['name'], 'A');
});

test('R1 S1-04: a grant is revoked at once by a manager; twice changes nothing; a teacher does not even see it', async () => {
  const { bus, outbox, id } = await practiceWithTeacher();
  const sp = value(await bus.call('iam.create_service_principal', { tenantId: id, name: 'Report', expiresAt: later }, who('o')));
  const spId = sp.data['id'] as string;
  const g = value(await bus.call('iam.issue_grant', { servicePrincipalId: spId, actions: ['tenant.read'] }, who('o')));
  const grantId = g.data['id'] as string;
  assert.equal(code(await bus.call('iam.revoke_grant', { servicePrincipalId: spId, grantId }, who('t'))), 'state.not_found');
  assert.equal(code(await bus.call('iam.revoke_grant', { servicePrincipalId: spId, grantId: 'gr_nothing1' }, who('o'))), 'state.not_found');
  const r = value(await bus.call('iam.revoke_grant', { servicePrincipalId: spId, grantId }, who('o')));
  assert.equal(typeof r.data['revokedAt'], 'string');
  const again = value(await bus.call('iam.revoke_grant', { servicePrincipalId: spId, grantId }, who('o')));
  assert.deepEqual(again.receipt.events, []);
  assert.equal(outbox.rows().filter(x => x.event.type === 'noema.iam.GrantRevoked.v1').length, 1);
});

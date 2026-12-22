/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { memoryOutbox } from '../adapters/memory/dispatch.ts';
import { memoryTenancy } from '../adapters/memory/tenancy.ts';
import { createOperationBus, type Principal } from '../features/platform/application/operation-bus.ts';
import { handleTenancyOperations } from '../features/org/application/tenancy.ts';

const T0 = Date.UTC(2026, 11, 22, 12);
const SCOPES = ['org:read', 'org:write', 'iam:read', 'iam:write'];
const who = (id: string, kind: Principal['kind'] = 'teacher', scopes = SCOPES) => ({ principal: { id, kind, scopes } });

function setup() {
  let n = 0;
  const outbox = memoryOutbox(() => T0);
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: () => T0 }, newId: () => `op${String(++n)}` });
  handleTenancyOperations(bus, {
    transact: memoryTenancy(outbox).transact,
    now: () => T0,
    newId: () => `id${String(++n).padStart(6, '0')}`,
  });
  return { bus, outbox };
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
  const r = await bus.call('org.create_tenant', { kind: 'school', name: 'School', country: 'GR' }, who('svc', 'service', ['*']));
  assert.equal(value(r).data['structure'], 'units');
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

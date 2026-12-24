/// <reference types="node" />
/* The people directory over the operation bus (phase-2 review S1-04, S3-02): iam.list_members, iam.get_people,
   iam.set_display_name, iam.set_member_role, iam.remove_member, iam.add_relation, iam.remove_relation, iam.list_relations
   and iam.explain_access — who may, the owner rules, names only of people the caller may see, audit and events. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { memoryOutbox } from '../adapters/memory/dispatch.ts';
import { memoryTenancy } from '../adapters/memory/tenancy.ts';
import { createOperationBus, type Principal } from '../features/platform/application/operation-bus.ts';
import { handleTenancyOperations } from '../features/org/application/tenancy.ts';
import { handleMemberOperations } from '../features/identity/application/members.ts';
import { oversightGuard } from '../features/compliance/application/audit.ts';

const T0 = Date.UTC(2026, 11, 23, 12);
const SCOPES = ['org:read', 'org:write', 'iam:read', 'iam:write'];
const who = (id: string, kind: Principal['kind'] = 'teacher') => ({ principal: { id, kind, scopes: SCOPES } });
type Out = { data: Record<string, unknown>; receipt: { events: readonly string[] } };
const value = (r: { ok: boolean; value?: unknown; error?: unknown }): Out => {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r.error)}`);
  return r.value as Out;
};
const code = (r: { ok: boolean; error?: { code?: string; params?: Record<string, unknown> } }): string =>
  r.ok ? 'ok' : `${r.error?.code ?? '?'}${typeof r.error?.params?.['rule'] === 'string' ? `:${r.error.params['rule']}` : ''}`;

async function setup() {
  let n = 0;
  const outbox = memoryOutbox(() => T0);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: () => T0, newId: () => `id${String(++n).padStart(6, '0')}` };
  const bus = createOperationBus({
    registry: defaultRegistry(),
    clock: { now: () => T0 },
    newId: () => `op${String(++n)}`,
    guard: oversightGuard(deps),
  });
  handleTenancyOperations(bus, deps);
  handleMemberOperations(bus, deps);
  const t = value(await bus.call('org.create_tenant', { kind: 'tutor', name: 'Practice', country: 'GR' }, who('own')));
  const tenantId = t.data['id'] as string;
  for (const [id, roles] of [
    ['adm', ['admin']],
    ['tch', ['teacher']],
    ['lrn', ['learner']],
    ['grd', ['guardian']],
  ] as const)
    await store.transact('own', tx =>
      tx.tenancy.addMembership({ tenantId, personId: id, roles: [...roles], status: 'active', createdAt: T0 + 1, updatedAt: T0 + 1 }),
    );
  return { bus, outbox, store, tenantId };
}

test('names: each member names themselves; a caller reads only the names of people they may see', async () => {
  const { bus, tenantId } = await setup();
  for (const id of ['own', 'adm', 'tch', 'lrn', 'grd'])
    value(await bus.call('iam.set_display_name', { tenantId, displayName: `  Name   ${id} ` }, who(id)));
  assert.equal(code(await bus.call('iam.set_display_name', { tenantId, displayName: 'X' }, who('stranger'))), 'state.not_found');
  const ids = ['own', 'adm', 'tch', 'lrn', 'grd'];
  const people = async (id: string) =>
    (
      value(await bus.call('iam.get_people', { tenantId, personIds: ids }, who(id))).data['items'] as {
        personId: string;
        displayName: string;
      }[]
    )
      .map(p => `${p.personId}=${p.displayName}`)
      .sort();
  assert.equal((await people('adm')).length, 5);
  assert.ok((await people('adm')).includes('own=Name own'), 'names are trimmed and their spaces folded');
  assert.deepEqual(await people('lrn'), ['lrn=Name lrn']);
  value(await bus.call('iam.add_relation', { tenantId, kind: 'guardian_of', from: 'grd', to: 'lrn' }, who('adm')));
  assert.deepEqual(await people('grd'), ['grd=Name grd', 'lrn=Name lrn'], 'a guardian sees the ward once the relation is made');
  assert.equal(code(await bus.call('iam.get_people', { tenantId, personIds: ids }, who('stranger'))), 'state.not_found');
});

test('list_members: managers list everyone, a page at a time; a learner only themselves', async () => {
  const { bus, tenantId } = await setup();
  const p1 = value(await bus.call('iam.list_members', { tenantId, limit: 2 }, who('own')));
  assert.equal((p1.data['items'] as unknown[]).length, 2);
  const next = p1.data['next'] as string;
  assert.ok(next);
  const p2 = value(await bus.call('iam.list_members', { tenantId, limit: 10, cursor: next }, who('own')));
  assert.equal((p2.data['items'] as unknown[]).length, 3);
  assert.equal(p2.data['next'], undefined);
  const mine = value(await bus.call('iam.list_members', { tenantId }, who('lrn')));
  assert.deepEqual(
    (mine.data['items'] as { personId: string }[]).map(m => m.personId),
    ['lrn'],
  );
  assert.equal(code(await bus.call('iam.list_members', { tenantId, cursor: 'garbage' }, who('own'))), 'input.invalid');
});

test('roles: only an owner gives or takes owner; the last owner keeps it; a learner changes nothing', async () => {
  const { bus, tenantId, outbox } = await setup();
  assert.equal(code(await bus.call('iam.set_member_role', { tenantId, personId: 'tch', roles: ['owner'] }, who('adm'))), 'auth.forbidden');
  assert.equal(code(await bus.call('iam.set_member_role', { tenantId, personId: 'own', roles: ['admin'] }, who('adm'))), 'auth.forbidden');
  assert.equal(
    code(await bus.call('iam.set_member_role', { tenantId, personId: 'tch', roles: ['teacher'] }, who('lrn'))),
    'auth.forbidden',
  );
  assert.equal(
    code(await bus.call('iam.set_member_role', { tenantId, personId: 'own', roles: ['admin'] }, who('own'))),
    'input.constraint:last_owner',
  );
  assert.equal(
    code(await bus.call('iam.set_member_role', { tenantId, personId: 'nobody', roles: ['learner'] }, who('own'))),
    'state.not_found',
  );
  const r = value(await bus.call('iam.set_member_role', { tenantId, personId: 'tch', roles: ['teacher', 'staff'] }, who('adm')));
  assert.deepEqual(r.data['roles'], ['teacher', 'staff']);
  // the hand-over: a second owner, then the first steps down
  value(await bus.call('iam.set_member_role', { tenantId, personId: 'adm', roles: ['owner', 'admin'] }, who('own')));
  value(await bus.call('iam.set_member_role', { tenantId, personId: 'own', roles: ['admin'] }, who('own')));
  assert.ok(outbox.rows().some(x => x.event.type === 'noema.iam.MembershipChanged.v1'));
  // an agent's change of roles waits for a person
  assert.equal(
    code(await bus.call('iam.set_member_role', { tenantId, personId: 'lrn', roles: ['learner', 'staff'] }, who('adm', 'agent'))),
    'human.approval_required',
  );
});

test('remove_member: ends the membership and its relations; never the last owner', async () => {
  const { bus, tenantId, store } = await setup();
  value(await bus.call('iam.add_relation', { tenantId, kind: 'guardian_of', from: 'grd', to: 'lrn' }, who('own')));
  assert.equal(code(await bus.call('iam.remove_member', { tenantId, personId: 'own' }, who('adm'))), 'auth.forbidden');
  assert.equal(code(await bus.call('iam.remove_member', { tenantId, personId: 'own' }, who('own'))), 'input.constraint:last_owner');
  value(await bus.call('iam.remove_member', { tenantId, personId: 'grd' }, who('adm')));
  assert.equal(await store.transact('own', tx => tx.access.relations(tenantId)).then(r => r.length), 0);
  assert.equal(await store.transact('grd', tx => tx.tenancy.getTenant(tenantId)), null);
  value(await bus.call('iam.remove_member', { tenantId, personId: 'grd' }, who('adm')));
});

test('S1-08: an entry written while an agent acts says agent; a person’s says person', async () => {
  let via: 'person' | 'agent' = 'person';
  const store = memoryTenancy(
    memoryOutbox(() => T0),
    { via: () => via },
  );
  const deps = { transact: store.transact, now: () => T0, newId: () => 'id000001' };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: () => T0 }, newId: () => 'op1' });
  handleTenancyOperations(bus, deps);
  const t = value(await bus.call('org.create_tenant', { kind: 'tutor', name: 'P', country: 'GR' }, who('own')));
  const tenantId = t.data['id'] as string;
  via = 'agent';
  await store.transact('own', tx =>
    tx.audit.append({ tenantId, action: 'x.y', target: null, outcome: 'ok', reasons: [], correlationId: null }, T0),
  );
  const kinds = await store.transact('own', tx => tx.audit.search(tenantId, { limit: 10 })).then(r => r.map(e => e.actorKind));
  assert.deepEqual(kinds, ['person', 'agent']);
});

test('relations: the roles must fit; the same relation twice is one; list and remove; explain_access', async () => {
  const { bus, tenantId } = await setup();
  assert.equal(
    code(await bus.call('iam.add_relation', { tenantId, kind: 'guardian_of', from: 'tch', to: 'lrn' }, who('own'))),
    'input.constraint:relation_roles',
  );
  assert.equal(
    code(await bus.call('iam.add_relation', { tenantId, kind: 'teacher_of', from: 'tch', to: 'tch' }, who('own'))),
    'input.constraint:same_person',
  );
  assert.equal(
    code(await bus.call('iam.add_relation', { tenantId, kind: 'teacher_of', from: 'tch', to: 'lrn' }, who('lrn'))),
    'auth.forbidden',
  );
  value(await bus.call('iam.add_relation', { tenantId, kind: 'teacher_of', from: 'tch', to: 'lrn' }, who('own')));
  value(await bus.call('iam.add_relation', { tenantId, kind: 'teacher_of', from: 'tch', to: 'lrn' }, who('own')));
  const all = value(await bus.call('iam.list_relations', { tenantId }, who('own')));
  assert.deepEqual(all.data['items'], [{ kind: 'teacher_of', from: 'tch', to: 'lrn', since: new Date(T0).toISOString() }]);
  const why = value(
    await bus.call('iam.explain_access', { tenantId, action: 'learner.view', personId: 'lrn', purpose: 'teaching' }, who('tch')),
  );
  assert.equal(why.data['allow'], true);
  assert.deepEqual(why.data['relations'], [{ kind: 'teacher_of', to: 'lrn' }]);
  const gone = value(await bus.call('iam.remove_relation', { tenantId, kind: 'teacher_of', from: 'tch', to: 'lrn' }, who('own')));
  assert.equal(gone.data['removed'], true);
  const why2 = value(
    await bus.call('iam.explain_access', { tenantId, action: 'learner.view', personId: 'lrn', purpose: 'teaching' }, who('tch')),
  );
  assert.equal(why2.data['allow'], false);
  assert.equal(code(await bus.call('iam.explain_access', { tenantId, action: 'tenant.read' }, who('stranger'))), 'state.not_found');
});

test('R2-S1-07: an admin changes nothing on an owner’s row, nor gives the owner role', async () => {
  const { bus, tenantId } = await setup();
  value(await bus.call('iam.set_member_role', { tenantId, personId: 'adm', roles: ['owner', 'admin'] }, who('own')));
  value(await bus.call('iam.set_member_role', { tenantId, personId: 'tch', roles: ['admin'] }, who('own')));
  // tch is an admin now, not an owner: the owners' rows stay out of reach, even with the owner role kept
  for (const roles of [['owner', 'admin', 'staff'], ['owner'], ['admin']])
    assert.equal(code(await bus.call('iam.set_member_role', { tenantId, personId: 'own', roles }, who('tch'))), 'auth.forbidden');
  assert.equal(code(await bus.call('iam.remove_member', { tenantId, personId: 'adm' }, who('tch'))), 'auth.forbidden');
});

test('R2-S1-11: a change that changes nothing is a no-op: no audit entry, no event; an agent’s remove_relation waits', async () => {
  const { bus, tenantId, outbox, store } = await setup();
  value(await bus.call('iam.add_relation', { tenantId, kind: 'teacher_of', from: 'tch', to: 'lrn' }, who('own')));
  const events = () => outbox.rows().length;
  const audits = () => store.transact('own', tx => tx.audit.search(tenantId, { limit: 500 })).then(r => r.length);
  const [e0, a0] = [events(), await audits()];
  const again = value(await bus.call('iam.add_relation', { tenantId, kind: 'teacher_of', from: 'tch', to: 'lrn' }, who('own')));
  assert.deepEqual(again.receipt.events, []);
  const missing = value(await bus.call('iam.remove_relation', { tenantId, kind: 'guardian_of', from: 'grd', to: 'lrn' }, who('own')));
  assert.equal(missing.data['removed'], false);
  value(await bus.call('iam.remove_member', { tenantId, personId: 'grd' }, who('own')));
  const [e1, a1] = [events(), await audits()];
  value(await bus.call('iam.remove_member', { tenantId, personId: 'grd' }, who('own')));
  assert.equal(events(), e1, 'removing an ended member again emits nothing');
  assert.equal(await audits(), a1);
  assert.equal(e1 - e0, 1, 'only the real removal emitted an event');
  assert.ok(a1 >= a0);
  assert.equal(
    code(await bus.call('iam.remove_relation', { tenantId, kind: 'teacher_of', from: 'tch', to: 'lrn' }, who('own', 'agent'))),
    'human.approval_required',
  );
});

test('list_members q, list_relations by pages, explain_access for another member', async () => {
  const { bus, tenantId } = await setup();
  for (const id of ['own', 'adm', 'tch', 'lrn', 'grd'])
    value(await bus.call('iam.set_display_name', { tenantId, displayName: `Person ${id}` }, who(id)));
  const found = value(await bus.call('iam.list_members', { tenantId, q: 'son T' }, who('own')));
  assert.deepEqual(
    (found.data['items'] as { personId: string }[]).map(m => m.personId),
    ['tch'],
  );
  value(await bus.call('iam.add_relation', { tenantId, kind: 'teacher_of', from: 'tch', to: 'lrn' }, who('own')));
  value(await bus.call('iam.add_relation', { tenantId, kind: 'guardian_of', from: 'grd', to: 'lrn' }, who('own')));
  const p1 = value(await bus.call('iam.list_relations', { tenantId, limit: 1 }, who('own')));
  assert.equal((p1.data['items'] as unknown[]).length, 1);
  const p2 = value(await bus.call('iam.list_relations', { tenantId, limit: 1, cursor: p1.data['next'] as string }, who('own')));
  assert.equal((p2.data['items'] as unknown[]).length, 1);
  assert.notDeepEqual(p1.data['items'], p2.data['items']);
  assert.equal(p2.data['next'], undefined);
  assert.equal(code(await bus.call('iam.list_relations', { tenantId, cursor: 'x|y' }, who('own'))), 'input.invalid');
  // a manager asks why tch may see lrn; a learner may not ask for someone else
  const why = value(
    await bus.call(
      'iam.explain_access',
      { tenantId, action: 'learner.view', personId: 'lrn', purpose: 'teaching', subjectId: 'tch' },
      who('adm'),
    ),
  );
  assert.equal(why.data['allow'], true);
  assert.equal(
    code(await bus.call('iam.explain_access', { tenantId, action: 'tenant.read', subjectId: 'tch' }, who('lrn'))),
    'auth.forbidden',
  );
});

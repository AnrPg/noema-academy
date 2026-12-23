#!/usr/bin/env node
/* The gate of plan I1-AUTHZ (docs/adr/015): role × action × relation, against an expected table written out HERE by hand
   (not derived from the roles in the code, so a change of a role's rights shows up as a failure to look at). Then: every
   org.* and iam.* operation names its action (or is the asker's own), the attributes (foreign tenant, suspended, switched
   off, purpose, the asker's own data, service principals and their grants), and the same answers over the operation bus.
   Usage: node --experimental-strip-types --no-warnings tests/authz_matrix.js */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const src = f => import(path.join(ROOT, 'src', f));

let fails = 0, passes = 0;
const ok = (cond, what) => {
  if (cond) passes++;
  else { fails++; console.log('  ❌ ' + what); }
};

(async () => {
  const { authorize, OPERATION_ACTIONS, SELF_OPERATIONS, ACTIONS } = await src('features/identity/domain/authorize.ts');
  const { defaultRegistry } = await src('contracts/operations/index.ts');

  const T = 'tn_school1';
  const now = Date.UTC(2026, 11, 23, 9);
  const tenant = { id: T, status: 'active', enabled: true };
  const membership = (person, role) => ({ tenantId: T, personId: person, roles: [role], status: 'active', createdAt: now, updatedAt: now });
  // the relation cases: how the asker "me" stands towards learner L
  const CASES = {
    none: [],
    teacher_of: [{ subjectId: 'me', relation: 'teacher_of', objectId: 'L' }],
    co_teacher: [{ subjectId: 'me', relation: 'co_teacher', objectId: 'T2' }, { subjectId: 'T2', relation: 'teacher_of', objectId: 'L' }],
    guardian_of: [{ subjectId: 'me', relation: 'guardian_of', objectId: 'L' }],
  };
  const R = ['owner', 'admin', 'teacher', 'staff', 'learner', 'guardian'];
  // tenant-wide actions: which roles may
  const WIDE = {
    'tenant.read': R,
    'role.list': R,
    'member.list': ['owner', 'admin', 'staff'],
    'tenant.update': ['owner', 'admin'],
    'member.manage': ['owner', 'admin'],
    'relation.manage': ['owner', 'admin'],
    'service_principal.manage': ['owner', 'admin'],
    'grant.issue': ['owner', 'admin'],
    'audit.read': ['owner', 'admin'],
    'oversight.decide': ['owner', 'admin'],
    'consent.manage': ['owner', 'admin'],
    // the owner alone signs the DPA
    'dpa.sign': ['owner'],
    'retention.manage': ['owner', 'admin'],
    'erasure.request': ['owner', 'admin'],
    // webhooks (P0-HOOK)
    'webhook.manage': ['owner', 'admin'],
  };
  // actions about learner L: role → the relation cases that allow
  const ABOUT = {
    'learner.view': { owner: Object.keys(CASES), admin: Object.keys(CASES), teacher: ['teacher_of', 'co_teacher'], guardian: ['guardian_of'], staff: [], learner: [] },
    'learner.assess': { owner: Object.keys(CASES), admin: Object.keys(CASES), teacher: ['teacher_of', 'co_teacher'], guardian: [], staff: [], learner: [] },
  };
  ok(ACTIONS.every(a => a in WIDE || a in ABOUT) && Object.keys(WIDE).length + Object.keys(ABOUT).length === ACTIONS.length, 'the matrix covers every action of authorize()');

  const me = { id: 'me', kind: 'person' };
  let cells = 0;
  for (const role of R) {
    for (const [action, allowed] of Object.entries(WIDE)) {
      const d = authorize(me, action, { tenantId: T }, { tenant, membership: membership('me', role), relations: [] }, { now });
      ok(d.allow === allowed.includes(role), `${role} × ${action}: expected ${allowed.includes(role) ? 'allow' : 'deny'} (${d.reasons.map(r => r.code)})`);
      cells++;
    }
    for (const [action, byRole] of Object.entries(ABOUT)) {
      for (const [name, relations] of Object.entries(CASES)) {
        const d = authorize(me, action, { tenantId: T, personId: 'L' }, { tenant, membership: membership('me', role), relations }, { now, purpose: 'teaching' });
        const want = byRole[role].includes(name);
        ok(d.allow === want, `${role} × ${action} × ${name}: expected ${want ? 'allow' : 'deny'} (${d.reasons.map(r => r.code)})`);
        if (want && name !== 'none' && !['owner', 'admin'].includes(role)) ok(d.reasons[0]?.code === 'relation' && d.reasons[0].path?.length, `${role} × ${action} × ${name}: the reason names the relation path`);
        cells++;
      }
    }
  }
  console.log(`  ✅ ${cells} cells of role × action × relation`);

  // every tenant-scoped operation names its action
  const ops = defaultRegistry().list().map(d => d.name).filter(n => /^(org|iam|audit|hooks)\./.test(n));
  const unlisted = ops.filter(n => !(n in OPERATION_ACTIONS) && !SELF_OPERATIONS.includes(n));
  ok(!unlisted.length, 'every org.*, iam.*, audit.* and hooks.* operation is checked by authorize() or is the asker’s own: ' + unlisted.join(', '));
  ok(Object.values(OPERATION_ACTIONS).every(a => ACTIONS.includes(a)), 'OPERATION_ACTIONS names real actions');
  ok(Object.keys(OPERATION_ACTIONS).every(n => ops.includes(n)), 'OPERATION_ACTIONS names real operations');

  // attributes
  const owner = membership('me', 'owner');
  const dec = (facts, action = 'tenant.read', res = { tenantId: T }, ctx = { now }) => authorize(me, action, res, facts, ctx);
  ok(!dec({ tenant: null, membership: null, relations: [] }).allow, 'a foreign tenant: always no');
  ok(dec({ tenant: null, membership: null, relations: [] }).reasons[0].code === 'not_member', '… and the reason says not a member (answered as not found)');
  ok(!dec({ tenant, membership: { ...owner, status: 'suspended' }, relations: [] }).allow, 'a suspended membership: no');
  const susp = { tenant: { ...tenant, status: 'suspended' }, membership: owner, relations: [] };
  ok(dec(susp).allow && !dec(susp, 'tenant.update').allow, 'a suspended tenant: reads only');
  const off = { ...tenant, enabled: false };
  ok(dec({ tenant: off, membership: owner, relations: [] }, 'tenant.update').allow, 'a switched-off tenant: its managers still act');
  ok(!dec({ tenant: off, membership: membership('me', 'teacher'), relations: [] }).allow, '… nobody else');
  ok(!dec({ tenant, membership: owner, relations: [] }, 'learner.view', { tenantId: T, personId: 'L' }).allow, 'a look at a learner needs a purpose');
  ok(dec({ tenant, membership: membership('me', 'learner'), relations: [] }, 'learner.view', { tenantId: T, personId: 'me' }, { now, purpose: 'self' }).allow, 'a learner sees their own data');
  ok(!dec({ tenant, membership: membership('me', 'learner'), relations: [] }, 'learner.assess', { tenantId: T, personId: 'me' }, { now, purpose: 'self' }).allow, '… but does not assess themselves');

  // service principals
  const sp = { id: 'sp_report01', status: 'active', expiresAt: null, sponsorActive: true };
  const grant = { actions: ['tenant.read'], expiresAt: null, revokedAt: null };
  const svc = (s, grants, action = 'tenant.read') =>
    authorize({ id: 'sp_report01', kind: 'service' }, action, { tenantId: T }, { tenant, membership: null, relations: [], servicePrincipal: s, grants }, { now });
  ok(svc(sp, [grant]).allow, 'a service principal does what its grant says');
  ok(!svc(sp, [grant], 'tenant.update').allow, '… and nothing else');
  ok(!svc(sp, []).allow, 'no grant: nothing');
  ok(!svc(sp, [{ ...grant, expiresAt: now - 1 }]).allow, 'an expired grant: nothing');
  ok(!svc(sp, [{ ...grant, revokedAt: now - 1 }]).allow, 'a revoked grant: nothing');
  ok(!svc({ ...sp, status: 'disabled' }, [grant]).allow, 'a disabled principal: nothing');
  ok(!svc({ ...sp, expiresAt: now }, [grant]).allow, 'an expired principal: nothing');
  ok(!svc({ ...sp, sponsorActive: false }, [grant]).allow, 'a principal whose sponsor left: nothing');

  // the same answers over the operation bus (memory adapters)
  const { createOperationBus } = await src('features/platform/application/operation-bus.ts');
  const { handleTenancyOperations } = await src('features/org/application/tenancy.ts');
  const { handleAccessOperations } = await src('features/identity/application/access.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  let n = 0;
  const outbox = memoryOutbox(() => now);
  const store = memoryTenancy(outbox);
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: () => now }, newId: () => `op${++n}` });
  const deps = { transact: store.transact, now: () => now, newId: () => `id${String(++n).padStart(6, '0')}` };
  handleTenancyOperations(bus, deps);
  handleAccessOperations(bus, deps);
  const who = id => ({ principal: { id, kind: 'teacher', scopes: ['org:read', 'org:write', 'iam:read', 'iam:write'] } });
  const made = await bus.call('org.create_tenant', { kind: 'tutor', name: 'Practice', country: 'GR' }, who('o'));
  const id = made.value.data.id;
  await store.transact('o', async tx => {
    for (const role of ['admin', 'teacher', 'learner', 'guardian']) await tx.tenancy.addMembership({ ...membership(role, role), tenantId: id });
  });
  const code = r => (r.ok ? 'ok' : r.error.code);
  const want = { o: 'ok', admin: 'ok', teacher: 'auth.forbidden', learner: 'auth.forbidden', guardian: 'auth.forbidden', stranger: 'state.not_found' };
  let rev = 1;
  for (const [p, expected] of Object.entries(want)) {
    const r = await bus.call('org.update_tenant', { id, revision: rev, name: `By ${p}` }, who(p));
    if (r.ok) rev++;
    ok(code(r) === expected, `org.update_tenant by ${p}: ${expected} (got ${code(r)})`);
    const g = await bus.call('org.get_tenant', { id }, who(p));
    ok(code(g) === (p === 'stranger' ? 'state.not_found' : 'ok'), `org.get_tenant by ${p}`);
    const s = await bus.call('iam.create_service_principal', { tenantId: id, name: 'Report' }, who(p));
    ok(code(s) === expected, `iam.create_service_principal by ${p}: ${expected} (got ${code(s)})`);
  }

  console.log(fails ? `${fails} FAILED (${passes} passed)` : `ALL PASSED (${passes} checks)`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});

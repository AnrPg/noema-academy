#!/usr/bin/env node
/* The gate of plan X1-AUD (docs/adr/023, 024): a change to any entry of the audit log is found by the chain check.
   On a chain built through the operations (memory adapters): every field of every entry changed in turn, an entry
   removed, two swapped, one forged and re-hashed — each is found, at the right entry. Then: audit.search and
   audit.verify_chain over the bus (managers only, an outsider learns nothing), refusals logged, and human oversight
   (an agent's `approve` call waits for a manager, then runs once).
   (The same chain on PostgreSQL, and its SQL hashing, are checked by tests/rls_isolation.py.)
   Usage: node --experimental-strip-types --no-warnings tests/audit_chain.js */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const src = f => import(path.join(ROOT, 'src', f));

let fails = 0,
  passes = 0;
const ok = (cond, what) => {
  if (cond) passes++;
  else {
    fails++;
    console.log('  ❌ ' + what);
  }
};

(async () => {
  const { verifyChain, entryHash, GENESIS } = await src('features/compliance/domain/audit.ts');
  const { defaultRegistry } = await src('contracts/operations/index.ts');
  const { createOperationRegistry } = await src('contracts/operations/registry.ts');
  const { command } = await src('contracts/operations/define.ts');
  const { obj, str } = await src('contracts/operations/schemas.ts');
  const { createOperationBus } = await src('features/platform/application/operation-bus.ts');
  const { handleTenancyOperations } = await src('features/org/application/tenancy.ts');
  const { handleAccessOperations } = await src('features/identity/application/access.ts');
  const { handleAuditOperations, oversightGuard, decideOversight } = await src('features/compliance/application/audit.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { NoemaError } = await src('kernel/errors.ts');
  const { ok: okR } = await src('kernel/result.ts');

  let now = Date.UTC(2026, 11, 23, 10);
  let n = 0;
  const outbox = memoryOutbox(() => now);
  const store = memoryTenancy(outbox);
  // the default registry, and one operation with oversight `approve` (as grade.lock_period will be)
  const registry = createOperationRegistry();
  for (const d of defaultRegistry().list()) registry.register(d);
  registry.register(
    command({
      name: 'org.lock_test',
      context: 'C2',
      summary: 'A test operation that needs a person to approve it.',
      audiences: ['admin', 'agent'],
      input: obj({ tenantId: str(), note: str(), boom: { type: 'boolean' } }, ['tenantId']),
      output: obj({ locked: { type: 'boolean' } }, ['locked']),
      emits: ['TenantUpdated'],
      risk: { aiActHighRisk: false, humanOversight: 'approve' },
      examples: [{ title: 'Lock', audience: 'admin', input: { tenantId: 'tn_x' } }],
      runs: 'server',
    }),
  );
  const deps = { transact: store.transact, now: () => now, newId: () => `id${String(++n).padStart(6, '0')}` };
  const own = createOperationBus({ registry, clock: { now: () => now }, newId: () => `op${++n}`, guard: oversightGuard(deps) });
  handleTenancyOperations(own, deps);
  handleAccessOperations(own, deps);
  handleAuditOperations(own, deps);
  let ran = 0;
  let failNext = false;
  own.handle('org.lock_test', async input => {
    if (failNext) {
      failNext = false;
      return { ok: false, error: new NoemaError('state.stale_revision', 'changed meanwhile', { params: { entity: 'tenant' } }) };
    }
    if (input.boom) throw new Error('boom');
    return (ran++, okR({ data: { locked: true }, events: ['ev-lock'] }));
  });
  const bus = own;
  const SC = ['org:read', 'org:write', 'iam:read', 'iam:write', 'audit:read'];
  const who = (id, kind = 'teacher') => ({ principal: { id, kind, scopes: SC }, correlationId: 'corr-' + id });
  const code = r => (r.ok ? 'ok' : r.error.code);

  // a chain made by real operations: create, renames, a refused attempt, a service principal and a grant
  const id = (await bus.call('org.create_tenant', { kind: 'tutor', name: 'P', country: 'GR' }, who('o'))).value.data.id;
  await store.transact('o', tx =>
    tx.tenancy.addMembership({ tenantId: id, personId: 't', roles: ['teacher'], status: 'active', createdAt: now, updatedAt: now }),
  );
  for (let rev = 1; rev <= 3; rev++) await bus.call('org.update_tenant', { id, revision: rev, name: `P${rev}` }, who('o'));
  ok(code(await bus.call('org.update_tenant', { id, revision: 4, name: 'T' }, who('t'))) === 'auth.forbidden', 'a teacher is refused');
  ok(code(await bus.call('org.get_tenant', { id }, who('x'))) === 'state.not_found', 'an outsider learns nothing');
  const sp = (await bus.call('iam.create_service_principal', { tenantId: id, name: 'R' }, who('o'))).value.data.id;
  await bus.call('iam.issue_grant', { servicePrincipalId: sp, actions: ['tenant.read'] }, who('o'));

  const all = (await bus.call('audit.search', { tenantId: id, limit: 500 }, who('o'))).value.data.entries;
  const actions = all.map(e => `${e.action}:${e.outcome}:${e.actorId}`);
  ok(
    JSON.stringify(actions) ===
      JSON.stringify([
        'org.create_tenant:ok:o',
        'org.update_tenant:ok:o',
        'org.update_tenant:ok:o',
        'org.update_tenant:ok:o',
        'tenant.update:denied:t',
        'iam.create_service_principal:ok:o',
        'iam.issue_grant:ok:o',
      ]),
    'every change and every refusal is in the log, in order: ' + actions.join(' '),
  );
  ok(
    all.every(e => e.correlationId === undefined || /^corr-/.test(e.correlationId)),
    'entries carry the call’s correlation id',
  );
  ok(!JSON.stringify(all).includes('"P1"') && !JSON.stringify(all).includes('"R"'), 'entries hold ids and codes, never names');
  ok(all.find(e => e.outcome === 'denied' && e.actorId === 't').reasons.includes('no_permission'), 'a refusal names its reason');
  const v = (await bus.call('audit.verify_chain', { tenantId: id }, who('o'))).value.data;
  ok(v.ok && v.checked === all.length && v.head === all.at(-1).hash, 'audit.verify_chain: the chain holds end to end');
  ok(code(await bus.call('audit.search', { tenantId: id }, who('t'))) === 'auth.forbidden', 'a teacher may not read the log');
  ok(code(await bus.call('audit.verify_chain', { tenantId: id }, who('x'))) === 'state.not_found', 'an outsider: not found');
  const page = (await bus.call('audit.search', { tenantId: id, limit: 3 }, who('o'))).value.data;
  const page2 = (await bus.call('audit.search', { tenantId: id, limit: 3, afterSeq: page.next }, who('o'))).value.data;
  ok(page.entries.length === 3 && page.next === 3 && page2.entries[0].seq === 4, 'audit.search pages with next / afterSeq');

  // tampering, on the entries as stored (the domain check that audit.verify_chain runs)
  const entries = await store.transact('o', tx => tx.audit.search(id, { limit: 500 }));
  ok(verifyChain(id, entries).ok, 'the stored chain verifies');
  const FIELDS = {
    tenantId: 'tn_forged1',
    seq: 99,
    at: 1,
    actorId: 'mallory',
    actorKind: 'service',
    action: 'org.get_tenant',
    target: 'tn_x',
    outcome: 'failed',
    reasons: ['forged'],
    correlationId: 'c-forged',
  };
  let cases = 0;
  for (let i = 0; i < entries.length; i++) {
    for (const [field, value] of Object.entries(FIELDS)) {
      const t = entries.map(e => ({ ...e }));
      t[i] = { ...t[i], [field]: value };
      const r = verifyChain(id, t);
      ok(
        !r.ok && r.broken.seq === (field === 'seq' ? 99 : entries[i].seq),
        `entry ${entries[i].seq}, ${field} changed: found at that entry (${JSON.stringify(r.broken)})`,
      );
      cases++;
    }
  }
  const removed = entries.filter((_, i) => i !== 3);
  ok(verifyChain(id, removed).broken?.problem === 'gap', 'an entry removed: a gap');
  const swapped = [...entries];
  [swapped[2], swapped[3]] = [swapped[3], swapped[2]];
  ok(!verifyChain(id, swapped).ok, 'two entries swapped: found');
  const forged = { ...entries[4], action: 'org.get_tenant' };
  forged.hash = entryHash(forged);
  const withForged = entries.map((e, i) => (i === 4 ? forged : e));
  ok(
    verifyChain(id, withForged).broken?.problem === 'link' && verifyChain(id, withForged).broken.seq === 6,
    'a forged entry with a fresh hash: the next entry no longer links to it',
  );
  const rehashed = [];
  let prev = GENESIS;
  for (const e of entries) {
    const x = { ...e, prevHash: prev, ...(e.seq === 2 ? { action: 'org.get_tenant' } : {}) };
    x.hash = entryHash(x);
    rehashed.push(x);
    prev = x.hash;
  }
  ok(
    verifyChain(id, rehashed).ok && verifyChain(id, rehashed).head !== v.head,
    'a whole chain re-hashed: it holds, but its head differs from the head read before (keep heads outside the database)',
  );
  ok(
    verifyChain(id, entries.slice(3), { seq: entries[2].seq, hash: entries[2].hash }).ok,
    'a chain checks in pages, from where the last page ended',
  );
  console.log(`  ✅ ${cases} tampered fields, each found at its entry`);

  // human oversight: an agent's call to an `approve` operation waits for a manager, then runs once
  const agent = { principal: { id: 't', kind: 'agent', scopes: ['org:write'] } };
  const first = await bus.call('org.lock_test', { tenantId: id }, agent);
  ok(
    code(first) === 'human.approval_required' && first.error.params.itemId && ran === 0,
    'the agent’s call waits (human.approval_required with the item), nothing ran',
  );
  const again = await bus.call('org.lock_test', { tenantId: id }, agent);
  ok(
    code(again) === 'human.approval_required' && again.error.params.itemId === first.error.params.itemId,
    'asking again: the same item, still waiting',
  );
  ok(
    code(await decideOversight(deps, who('t'), id, first.error.params.itemId, 'approved')) === 'auth.forbidden',
    'the requester cannot approve it',
  );
  ok((await decideOversight(deps, who('o'), id, first.error.params.itemId, 'approved')).ok, 'the owner approves it');
  ok(code(await bus.call('org.lock_test', { tenantId: id }, agent)) === 'ok' && ran === 1, 'the approved call runs');
  ok(
    code(await bus.call('org.lock_test', { tenantId: id }, agent)) === 'human.approval_required' && ran === 1,
    'once: the next one waits again',
  );
  ok(
    code(await bus.call('org.lock_test', { tenantId: id }, who('o'))) === 'ok' && ran === 2,
    'a person calling it is the human in the loop: it runs',
  );
  ok(
    code(await bus.call('org.lock_test', { tenantId: 7 }, agent)) === 'input.invalid',
    'an invalid call is refused before it queues anything',
  );
  const keyed = { ...agent, idempotencyKey: 'k-lock-1' };
  const k1 = await bus.call('org.lock_test', { tenantId: id }, keyed);
  ok(code(k1) === 'human.approval_required', 'a keyed call waits too');
  await decideOversight(deps, who('o'), id, k1.error.params.itemId, 'approved');
  const k2 = await bus.call('org.lock_test', { tenantId: id }, keyed);
  const k3 = await bus.call('org.lock_test', { tenantId: id }, keyed);
  ok(
    code(k2) === 'ok' && code(k3) === 'ok' && k3.value.receipt.replayed === true && ran === 3,
    'a retry with the same key replays the receipt, it queues nothing',
  );
  ok(
    code(await decideOversight(deps, { principal: { id: 'o', kind: 'agent', scopes: SC } }, id, 'ov_x', 'approved')) === 'auth.forbidden',
    'an agent never decides, even with a manager’s id',
  );
  const third = await bus.call('org.lock_test', { tenantId: id }, agent);
  ok(
    code(await decideOversight(deps, who('o'), 'tn_elsewhere', third.error.params.itemId, 'approved')) !== 'ok',
    'an item is decided only in its own tenant',
  );
  ok(
    code(await bus.call('org.lock_test', { tenantId: id }, { principal: { id: 'svc', kind: 'service', scopes: SC } })) ===
      'human.approval_required' && ran === 3,
    'a service’s call waits, without a queue of its own',
  );
  // S1-25: an approved call whose run fails keeps its approval; a rejected call is not queued again at once
  const f1 = await bus.call('org.lock_test', { tenantId: id, note: 'f' }, agent);
  await decideOversight(deps, who('o'), id, f1.error.params.itemId, 'approved');
  failNext = true;
  ok(code(await bus.call('org.lock_test', { tenantId: id, note: 'f' }, agent)) === 'state.stale_revision', 'the approved run fails');
  ok(
    code(await bus.call('org.lock_test', { tenantId: id, note: 'f' }, agent)) === 'ok' && ran === 4,
    'its approval was given back: the retry runs',
  );
  const b1 = await bus.call('org.lock_test', { tenantId: id, boom: true }, agent);
  await decideOversight(deps, who('o'), id, b1.error.params.itemId, 'approved');
  ok(code(await bus.call('org.lock_test', { tenantId: id, boom: true }, agent)) === 'internal.unexpected', 'a run that throws');
  const b2 = await bus.call('org.lock_test', { tenantId: id, boom: true }, agent);
  ok(code(b2) === 'internal.unexpected', 'keeps its approval too (it runs again)');
  const r1 = await bus.call('org.lock_test', { tenantId: id, note: 'r' }, agent);
  await decideOversight(deps, who('o'), id, r1.error.params.itemId, 'rejected');
  const r2 = await bus.call('org.lock_test', { tenantId: id, note: 'r' }, agent);
  ok(
    code(r2) === 'auth.forbidden' && r2.error.params.reason === 'oversight_rejected' && r2.error.params.itemId === r1.error.params.itemId,
    'rejected: the same call is refused, naming the rejection, and queues nothing',
  );
  now += 25 * 3_600_000;
  ok(
    code(await bus.call('org.lock_test', { tenantId: id, note: 'r' }, agent)) === 'human.approval_required',
    'a day later it may be asked again',
  );
  const log = (await bus.call('audit.search', { tenantId: id, limit: 500, afterSeq: v.checked }, who('o'))).value.data.entries.map(
    e => `${e.action}:${e.outcome}`,
  );
  ok(
    log.includes('org.lock_test:queued') && log.includes('oversight.decide:ok') && log.includes('oversight.decide:denied'),
    'queueing and deciding are audited: ' + log.join(' '),
  );
  ok((await bus.call('audit.verify_chain', { tenantId: id }, who('o'))).value.data.ok, 'and the chain still holds');

  // S1-09: the worker anchors each head with a key the database never sees; a chain rewritten and re-hashed in the
  // database still links, but its anchored entry changed, and an anchor forged without the key is found too
  const { anchorChains } = await src('features/compliance/application/audit.ts');
  const { memoryAuditAnchors } = await src('adapters/memory/tenancy.ts');
  const KEY = 'test-anchor-key';
  const aBus = createOperationBus({ registry, clock: { now: () => now }, newId: () => `op${++n}` });
  handleAuditOperations(aBus, { ...deps, anchorKey: KEY });
  const vNone = (await aBus.call('audit.verify_chain', { tenantId: id }, who('o'))).value.data;
  ok(vNone.ok && vNone.anchor === undefined, 'no anchor yet: the chain alone is checked');
  const anchors = memoryAuditAnchors(store);
  const toldMacs = [];
  ok(
    (await anchorChains(anchors, KEY, now, 500, a => toldMacs.push(a.mac))) === 1 &&
      (await anchorChains(anchors, KEY, now + 1, 500, a => toldMacs.push(a.mac))) === 0,
    'the worker anchors the head once',
  );
  ok(
    toldMacs.length === 1 && store.db.t.anchors.at(-1).mac === toldMacs[0],
    'each anchor kept is told once (the worker logs its MAC outside the database)',
  );
  const va = (await aBus.call('audit.verify_chain', { tenantId: id }, who('o'))).value.data;
  const headSeq = (await bus.call('audit.search', { tenantId: id, limit: 500 }, who('o'))).value.data.entries.at(-1).seq;
  ok(
    va.ok && va.anchor && va.anchor.ok && va.anchor.seq === headSeq && va.anchor.at === new Date(now).toISOString(),
    'the chain holds at its anchor',
  );
  await bus.call('org.update_tenant', { id, revision: 5, name: 'later' }, who('o'));
  ok(
    (await aBus.call('audit.verify_chain', { tenantId: id }, who('o'))).value.data.anchor.ok,
    'entries after the anchor are checked by the chain',
  );
  // the database's owner rewrites the whole chain consistently: one action changed, every hash after it recomputed
  const saved = store.db.t.audit.get(id);
  const rewritten = [];
  let back = GENESIS;
  for (const e of saved) {
    const base = { ...e, prevHash: back, action: e.seq === 2 ? 'org.get_tenant' : e.action };
    delete base.hash;
    const re = { ...base, hash: entryHash(base) };
    rewritten.push(re);
    back = re.hash;
  }
  store.db.t.audit.set(id, rewritten);
  const plain = (await bus.call('audit.verify_chain', { tenantId: id }, who('o'))).value.data;
  const vr = (await aBus.call('audit.verify_chain', { tenantId: id }, who('o'))).value.data;
  ok(
    !vr.ok && vr.broken.problem === 'anchor' && vr.broken.seq === headSeq && vr.anchor.ok === false,
    'a rewritten chain is found at its anchor: ' + JSON.stringify(vr.broken),
  );
  ok(!plain.ok, 'without the key the anchored hash is still compared');
  // …and re-anchoring it needs the key: an anchor signed with another key is refused
  store.db.t.anchors.length = 0;
  await anchorChains(anchors, 'not-the-key', now + 2);
  const vf = (await aBus.call('audit.verify_chain', { tenantId: id }, who('o'))).value.data;
  ok(!vf.ok && vf.broken.problem === 'anchor', 'an anchor forged without the key is found');
  store.db.t.audit.set(id, saved);

  console.log(fails ? `${fails} FAILED (${passes} passed)` : `ALL PASSED (${passes} checks)`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});

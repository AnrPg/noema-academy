/// <reference types="node" />
/* audit.verify_chain with anchors (phase-2 review R2-S1-04): an entry after the first anchor that no anchor covers in
   time is reported as unanchored; an anchor signed with another key is reported as a broken anchor. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { memoryOutbox } from '../adapters/memory/dispatch.ts';
import { memoryAuditAnchors, memoryTenancy } from '../adapters/memory/tenancy.ts';
import { createOperationBus } from '../features/platform/application/operation-bus.ts';
import { handleTenancyOperations } from '../features/org/application/tenancy.ts';
import { ANCHOR_GRACE_MS, anchorChains, handleAuditOperations } from '../features/compliance/application/audit.ts';

const T0 = Date.UTC(2026, 11, 24, 0);
const H = 3_600_000;
const KEY = 'k'.repeat(64);
const who = (id: string) => ({ principal: { id, kind: 'teacher' as const, scopes: ['org:read', 'org:write', 'audit:read'] } });

async function setup(anchoredSince: number | null = null) {
  let now = T0;
  let n = 0;
  const store = memoryTenancy(memoryOutbox(() => now));
  const deps = { transact: store.transact, now: () => now, newId: () => `id${String(++n).padStart(6, '0')}` };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: () => now }, newId: () => `op${String(++n)}` });
  handleTenancyOperations(bus, deps);
  handleAuditOperations(bus, { ...deps, anchorKey: KEY, anchoredSince });
  const t = await bus.call('org.create_tenant', { kind: 'tutor', name: 'P', country: 'GR' }, who('own'));
  assert.ok(t.ok);
  const tenantId = (t.value.data as { id: string }).id;
  const write = (at: number) =>
    store.transact('own', tx =>
      tx.audit.append({ tenantId, action: 'x.y', target: null, outcome: 'ok', reasons: [], correlationId: null }, at),
    );
  const verify = async () => {
    const r = await bus.call('audit.verify_chain', { tenantId }, who('own'));
    assert.ok(r.ok, JSON.stringify(r));
    return r.value.data as { ok: boolean; broken?: { problem: string; seq: number } };
  };
  const anchor = (key = KEY) => anchorChains(memoryAuditAnchors(store), key, now);
  return { set: (t: number) => (now = t), write, verify, anchor };
}

test('R2-S1-04: an entry no anchor covers in time is unanchored; the next anchor settles it', async () => {
  const s = await setup();
  await s.write(T0 + 1);
  s.set(T0 + H);
  assert.equal(await s.anchor(), 1);
  s.set(T0 + 2 * H);
  await s.write(T0 + 2 * H);
  assert.equal((await s.verify()).ok, true, 'within the grace, a fresh entry may wait');
  s.set(T0 + 2 * H + ANCHOR_GRACE_MS + 1);
  const late = await s.verify();
  assert.equal(late.ok, false);
  assert.equal(late.broken?.problem, 'unanchored');
  assert.equal(await s.anchor(), 1);
  // anchored now, but after the grace: still reported, so a removed anchor cannot hide behind a later one
  assert.equal((await s.verify()).broken?.problem, 'unanchored');
});

test('R2-S1-04: an anchor signed with another key is broken; with NOEMA_AUDIT_ANCHORED_SINCE the first entries need one too', async () => {
  const s = await setup();
  await s.write(T0 + 1);
  s.set(T0 + H);
  await s.anchor('z'.repeat(64));
  assert.equal((await s.verify()).broken?.problem, 'anchor');
  const since = await setup(T0);
  await since.write(T0 + 1);
  since.set(T0 + ANCHOR_GRACE_MS + H);
  assert.equal((await since.verify()).broken?.problem, 'unanchored', 'no anchor at all, yet entries must have one');
});

/// <reference types="node" />
/**
 * The AuditStore and OversightStore contract (plan X1-AUD): every adapter passes it, with the same answers as
 * cloud/sql/institutions/004_audit.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalEntry, GENESIS, type NewAuditEntry, type OversightItem } from '../../contracts/audit.ts';
import { sha256Hex } from '../../kernel/bytes.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';
import type { AuditAnchorQueue } from '../audit.ts';
import type { TenancyUnitOfWork } from '../tenancy.ts';

const T0 = Date.UTC(2026, 11, 23, 10);
const entry = (tenantId: string, action: string, over: Partial<NewAuditEntry> = {}): NewAuditEntry => ({
  tenantId,
  action,
  target: null,
  outcome: 'ok',
  reasons: [],
  correlationId: null,
  ...over,
});
const item = (id: string, tenantId: string, by: string): OversightItem => ({
  id,
  tenantId,
  kind: 'approve',
  operation: 'grade.lock_period',
  inputHash: 'a'.repeat(64),
  requestedBy: by,
  status: 'pending',
  decidedBy: null,
  createdAt: T0,
  decidedAt: null,
  resultRef: null,
});

export function auditContract(name: string, make: TenancyFactory): void {
  describe(`AuditStore and OversightStore contract: ${name}`, () => {
    async function practice() {
      const run = await make();
      const a = sampleTenant('tn_audit01', 'o');
      await run('o', tx => tx.tenancy.createTenant(a.tenant, a.owner));
      await run('o', tx =>
        tx.tenancy.addMembership({
          tenantId: 'tn_audit01',
          personId: 't',
          roles: ['teacher'],
          status: 'active',
          createdAt: T0,
          updatedAt: T0,
        }),
      );
      return run;
    }

    test('did: the person’s own successful entry of an action on a target, whatever their role (R4-09)', async () => {
      const run = await practice();
      await run('t', tx => tx.audit.append(entry('tn_audit01', 'plan.delete_draft', { target: 'lp_1' }), T0));
      await run('t', tx => tx.audit.append(entry('tn_audit01', 'plan.delete_draft', { target: 'lp_2', outcome: 'denied' }), T0 + 1));
      assert.equal(await run('t', tx => tx.audit.did('tn_audit01', 'plan.delete_draft', 'lp_1')), true, 'a teacher asks about their own');
      assert.equal(await run('o', tx => tx.audit.did('tn_audit01', 'plan.delete_draft', 'lp_1')), false, 'not someone else’s');
      assert.equal(await run('t', tx => tx.audit.did('tn_audit01', 'plan.delete_draft', 'lp_2')), false, 'not a refusal');
      assert.equal(await run('t', tx => tx.audit.did('tn_audit01', 'plan.discard_draft', 'lp_1')), false, 'not another action');
    });

    test('entries are numbered and chained per tenant, with the person as actor; the hash covers the canonical form', async () => {
      const run = await practice();
      const e1 = await run('o', tx =>
        tx.audit.append(entry('tn_audit01', 'org.update_tenant', { target: 'tn_audit01', reasons: ['name'] }), T0),
      );
      const e2 = await run('t', tx =>
        tx.audit.append(entry('tn_audit01', 'tenant.update', { outcome: 'denied', reasons: ['no_permission'] }), T0 + 1),
      );
      assert.ok(e1 && e2);
      assert.deepEqual([e1.seq, e2.seq], [1, 2]);
      assert.equal(e1.prevHash, GENESIS);
      assert.equal(e2.prevHash, e1.hash);
      assert.equal(e1.actorId, 'o');
      assert.equal(e2.actorId, 't');
      const { hash, ...rest } = e2;
      assert.equal(hash, sha256Hex(canonicalEntry(rest)));
      // the store's hash is canonicalEntry()'s, also for commas, non-Latin text and empty or missing fields
      const e3 = await run('o', tx =>
        tx.audit.append(entry('tn_audit01', 'org.update_tenant', { target: '', reasons: ['a,b', 'σχολή'], correlationId: 'κ-1' }), T0 + 2),
      );
      assert.ok(e3);
      const { hash: h3, ...rest3 } = e3;
      assert.equal(h3, sha256Hex(canonicalEntry(rest3)));
    });

    test('only managers read the log; nothing of an outsider’s reaches it (a refusal is only counted apart: S1-10)', async () => {
      const run = await practice();
      await run('o', tx => tx.audit.append(entry('tn_audit01', 'org.create_tenant'), T0));
      assert.equal(await run('x', tx => tx.audit.append(entry('tn_audit01', 'org.update_tenant'), T0)), null);
      const denied = await run('x', tx =>
        tx.audit.append(entry('tn_audit01', 'tenant.read', { outcome: 'denied', reasons: ['not_member'] }), T0),
      );
      assert.equal(denied, null);
      assert.equal(await run('o', tx => tx.audit.append(entry('tn_nowhere1', 'tenant.read', { outcome: 'denied' }), T0)), null);
      await run('o', tx => tx.audit.append(entry('tn_audit01', 'tenant.sign', { outcome: 'denied', reasons: ['no_permission'] }), T0 + 1));
      assert.deepEqual(
        (await run('o', tx => tx.audit.search('tn_audit01', { limit: 10 }))).map(e => [e.seq, e.actorId, e.outcome]),
        [
          [1, 'o', 'ok'],
          [2, 'o', 'denied'],
        ],
      );
      assert.deepEqual(await run('t', tx => tx.audit.search('tn_audit01', { limit: 10 })), []);
      assert.deepEqual(await run('x', tx => tx.audit.search('tn_audit01', { limit: 10 })), []);
      assert.deepEqual(
        (await run('o', tx => tx.audit.search('tn_audit01', { limit: 10, outcome: 'denied' }))).map(e => e.seq),
        [2],
      );
      assert.deepEqual(
        (await run('o', tx => tx.audit.search('tn_audit01', { limit: 1, afterSeq: 1 }))).map(e => e.seq),
        [2],
      );
    });

    test('a unit of work that fails leaves no entry behind', async () => {
      const run = await practice();
      await assert.rejects(
        run('o', async tx => {
          await tx.audit.append(entry('tn_audit01', 'org.update_tenant'), T0);
          throw new Error('boom');
        }),
      );
      assert.deepEqual(await run('o', tx => tx.audit.search('tn_audit01', { limit: 10 })), []);
    });

    test('oversight: the requester waits, a manager decides, an approval is used once', async () => {
      const run = await practice();
      await assert.rejects(run('x', tx => tx.oversight.enqueue(item('ov_item0001', 'tn_audit01', 'x'))));
      await assert.rejects(run('t', tx => tx.oversight.enqueue(item('ov_item0001', 'tn_audit01', 'o'))));
      await assert.rejects(
        run('t', tx => tx.oversight.enqueue({ ...item('ov_item0009', 'tn_audit01', 't'), status: 'approved', decidedBy: 't' })),
      );
      await assert.rejects(run('t', tx => tx.oversight.enqueue({ ...item('ov_item0009', 'tn_audit01', 't'), decidedAt: T0 })));
      await run('t', tx => tx.oversight.enqueue(item('ov_item0001', 'tn_audit01', 't')));
      assert.equal((await run('t', tx => tx.oversight.findOwn('tn_audit01', 'grade.lock_period', 'a'.repeat(64))))?.status, 'pending');
      assert.equal(await run('o', tx => tx.oversight.findOwn('tn_audit01', 'grade.lock_period', 'a'.repeat(64))), null);
      assert.deepEqual(
        (await run('o', tx => tx.oversight.pending('tn_audit01'))).map(i => i.id),
        ['ov_item0001'],
      );
      assert.equal(
        await run('o', tx => tx.oversight.decide('tn_other01', 'ov_item0001', 'approved', T0)),
        false,
        'decided only in its own tenant',
      );
      assert.equal(await run('t', tx => tx.oversight.decide('tn_audit01', 'ov_item0001', 'approved', T0)), false);
      assert.equal(await run('t', tx => tx.oversight.use('ov_item0001')), false);
      assert.equal(await run('o', tx => tx.oversight.decide('tn_audit01', 'ov_item0001', 'approved', T0 + 5)), true);
      assert.equal(await run('o', tx => tx.oversight.decide('tn_audit01', 'ov_item0001', 'rejected', T0 + 6)), false);
      const approved = await run('t', tx => tx.oversight.findOwn('tn_audit01', 'grade.lock_period', 'a'.repeat(64)));
      assert.equal(approved?.status, 'approved');
      assert.equal(approved.decidedBy, 'o');
      assert.equal(await run('o', tx => tx.oversight.use('ov_item0001')), false);
      assert.equal(await run('t', tx => tx.oversight.use('ov_item0001')), true);
      assert.equal(await run('t', tx => tx.oversight.use('ov_item0001')), false);
      assert.equal(await run('t', tx => tx.oversight.findOwn('tn_audit01', 'grade.lock_period', 'a'.repeat(64))), null);
      // S1-25: a failed run gives its approval back, to its requester only, unless the call has another open item
      assert.equal(await run('o', tx => tx.oversight.restore('ov_item0001')), false);
      assert.equal(await run('t', tx => tx.oversight.restore('ov_item0001')), true);
      assert.equal((await run('t', tx => tx.oversight.findOwn('tn_audit01', 'grade.lock_period', 'a'.repeat(64))))?.status, 'approved');
      assert.equal(await run('t', tx => tx.oversight.restore('ov_item0001')), false, 'only a used one');
      assert.equal(await run('t', tx => tx.oversight.use('ov_item0001')), true);
      await run('t', tx => tx.oversight.enqueue(item('ov_item0002', 'tn_audit01', 't')));
      assert.equal(await run('t', tx => tx.oversight.restore('ov_item0001')), false, 'the call is open again elsewhere');
      // and a rejection is found, newest first, by its requester only
      assert.equal(await run('t', tx => tx.oversight.lastRejected('tn_audit01', 'grade.lock_period', 'a'.repeat(64))), null);
      assert.equal(await run('o', tx => tx.oversight.decide('tn_audit01', 'ov_item0002', 'rejected', T0 + 7)), true);
      const no = await run('t', tx => tx.oversight.lastRejected('tn_audit01', 'grade.lock_period', 'a'.repeat(64)));
      assert.deepEqual([no?.id, no?.decidedAt], ['ov_item0002', T0 + 7]);
      assert.equal(await run('o', tx => tx.oversight.lastRejected('tn_audit01', 'grade.lock_period', 'a'.repeat(64))), null);
    });

    test('oversight: an agent’s message keeps what its approver reads while pending, and its requester may decide it (S2-R2-05)', async () => {
      const run = await practice();
      const copy = { to: 'p_parent', body: 'Your child’s work is late.' };
      const msg = { ...item('ov_msg00001', 'tn_audit01', 't'), operation: 'comm.send_message', decider: 'requester' as const, copy };
      // what an approver reads belongs to an approve item its requester may decide, nothing else
      await assert.rejects(run('t', tx => tx.oversight.enqueue({ ...msg, id: 'ov_msg00009', kind: 'review' })));
      await run('t', tx => tx.oversight.enqueue(msg));
      const seen = (await run('o', tx => tx.oversight.pending('tn_audit01'))).find(i => i.id === 'ov_msg00001');
      assert.deepEqual([seen?.decider, seen?.copy], ['requester', copy], 'a manager reads it');
      assert.deepEqual(
        (await run('t', tx => tx.oversight.pending('tn_audit01'))).find(i => i.id === 'ov_msg00001')?.copy,
        copy,
        'so does its requester',
      );
      assert.equal((await run('x', tx => tx.oversight.pending('tn_audit01'))).length, 0, 'nobody else');
      // its requester decides it, and what was read goes with the decision
      assert.equal(await run('t', tx => tx.oversight.decide('tn_audit01', 'ov_msg00001', 'rejected', T0 + 3)), true);
      const no = await run('t', tx => tx.oversight.lastRejected('tn_audit01', 'comm.send_message', 'a'.repeat(64)));
      assert.deepEqual([no?.id, no?.decidedBy, no?.copy ?? null], ['ov_msg00001', 't', null]);
      // an item without a requester's decision stays the managers'
      await run('t', tx => tx.oversight.enqueue(item('ov_msg00002', 'tn_audit01', 't')));
      assert.equal(await run('t', tx => tx.oversight.decide('tn_audit01', 'ov_msg00002', 'approved', T0 + 4)), false);
    });
  });
}

export type AuditAnchorFactory = () => Promise<{ readonly transact: TenancyUnitOfWork; readonly queue: AuditAnchorQueue }>;

/** The anchors (phase-2 review S1-09): the worker's queue and the managers' read of the newest one. */
export function auditAnchorContract(name: string, make: AuditAnchorFactory): void {
  describe(`AuditAnchorQueue contract: ${name}`, () => {
    test('each head is anchored once, only as it is in the chain; managers read the newest anchor', async () => {
      const { transact: run, queue } = await make();
      const a = sampleTenant('tn_anchor1', 'o');
      await run('o', tx => tx.tenancy.createTenant(a.tenant, a.owner));
      await run('o', tx =>
        tx.tenancy.addMembership({
          tenantId: 'tn_anchor1',
          personId: 't',
          roles: ['teacher'],
          status: 'active',
          createdAt: T0,
          updatedAt: T0,
        }),
      );
      assert.deepEqual(await queue.unanchored(10), [], 'an empty chain has no head');
      const e1 = await run('o', tx => tx.audit.append(entry('tn_anchor1', 'org.update_tenant'), T0));
      assert.ok(e1);
      assert.deepEqual(await queue.unanchored(10), [{ tenantId: 'tn_anchor1', seq: 1, hash: e1.hash }]);
      const mac = 'c'.repeat(64);
      assert.equal(
        await queue.put({ tenantId: 'tn_anchor1', seq: 1, hash: 'f'.repeat(64), at: T0 + 1, mac }),
        false,
        'not the chain’s hash',
      );
      assert.equal(await queue.put({ tenantId: 'tn_anchor1', seq: 1, hash: e1.hash, at: T0 + 1, mac }), true);
      assert.equal(await queue.put({ tenantId: 'tn_anchor1', seq: 1, hash: e1.hash, at: T0 + 2, mac }), false, 'anchored once');
      assert.deepEqual(await queue.unanchored(10), [], 'the head is anchored');
      const anchor = await run('o', tx => tx.audit.latestAnchor('tn_anchor1'));
      assert.deepEqual(anchor, { tenantId: 'tn_anchor1', seq: 1, hash: e1.hash, at: T0 + 1, mac });
      assert.equal(await run('t', tx => tx.audit.latestAnchor('tn_anchor1')), null, 'a teacher does not read the log');
      assert.equal(await run('x', tx => tx.audit.latestAnchor('tn_anchor1')), null, 'nor an outsider');
      const e2 = await run('o', tx => tx.audit.append(entry('tn_anchor1', 'org.update_tenant'), T0 + 3));
      assert.deepEqual(await queue.unanchored(10), [{ tenantId: 'tn_anchor1', seq: 2, hash: e2?.hash }], 'a newer head');
      // every anchor in order, for the managers (R2-S1-04: audit.verify_chain checks each, and that none is missing)
      assert.ok(e2);
      assert.equal(await queue.put({ tenantId: 'tn_anchor1', seq: 2, hash: e2.hash, at: T0 + 4, mac }), true);
      assert.deepEqual(
        (await run('o', tx => tx.audit.anchors('tn_anchor1'))).map(a => [a.seq, a.at]),
        [
          [1, T0 + 1],
          [2, T0 + 4],
        ],
      );
      assert.deepEqual(await run('t', tx => tx.audit.anchors('tn_anchor1')), [], 'a teacher reads none');
    });
  });
}

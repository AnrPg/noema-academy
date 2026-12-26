/// <reference types="node" />
/**
 * The RetentionStore contract (plan M2-RET): every adapter passes it, with the same answers as
 * cloud/sql/institutions/006_retention.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ERASURE_CONTEXTS, EXPORT_PARTS, erasedId, type ErasureRequest } from '../../contracts/retention.ts';
import type { Consent } from '../../contracts/consent.ts';
import type { Role } from '../../contracts/tenancy.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 23, 10);
const DAY = 86_400_000;
const TN = 'tn_rete01';
const ask = (id: string, subjectId: string, requestedBy: string): ErasureRequest => ({
  id,
  tenantId: TN,
  subjectId,
  requestedBy,
  status: 'requested',
  createdAt: T0,
  finishedAt: null,
});
const consent = (id: string, over: Partial<Consent> = {}): Consent => ({
  id,
  tenantId: TN,
  subjectId: 'l',
  purpose: 'learning_data',
  textVersion: 'learning_data@2026-12-23',
  basis: 'self',
  givenBy: 'l',
  status: 'given',
  givenAt: T0,
  withdrawnBy: null,
  withdrawnAt: null,
  ...over,
});

export function retentionContract(name: string, make: TenancyFactory): void {
  describe(`RetentionStore contract: ${name}`, () => {
    // o owns the tenant, a is an admin, l and k learners, g l's guardian, t a teacher of l, x an outsider
    async function practice() {
      const run = await make();
      const s = sampleTenant(TN, 'o');
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      const members: [string, Role][] = [
        ['a', 'admin'],
        ['l', 'learner'],
        ['k', 'learner'],
        ['g', 'guardian'],
        ['t', 'teacher'],
      ];
      for (const [personId, role] of members)
        await run('o', tx =>
          tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      await run('o', tx =>
        tx.access.addRelation({ tenantId: TN, subjectId: 'g', relation: 'guardian_of', objectId: 'l', createdBy: 'o', createdAt: T0 }),
      );
      await run('o', tx =>
        tx.access.addRelation({ tenantId: TN, subjectId: 't', relation: 'teacher_of', objectId: 'l', createdBy: 'o', createdAt: T0 }),
      );
      return run;
    }

    test('every member reads the periods; a manager sets them, in their own name', async () => {
      const run = await practice();
      assert.deepEqual(await run('l', tx => tx.retention.policies(TN)), []);
      const p = { tenantId: TN, category: 'oversight_items', days: 1095, setBy: 'a', setAt: T0 };
      await assert.rejects(
        run('t', tx => tx.retention.setPolicy({ ...p, setBy: 't' })),
        'a teacher does not',
      );
      await assert.rejects(
        run('o', tx => tx.retention.setPolicy(p)),
        'the policy names who set it',
      );
      await run('a', tx => tx.retention.setPolicy(p));
      await run('o', tx => tx.retention.setPolicy({ ...p, days: 900, setBy: 'o', setAt: T0 + 1 }));
      for (const who of ['l', 't', 'g', 'a'])
        assert.deepEqual(
          (await run(who, tx => tx.retention.policies(TN))).map(x => [x.category, x.days, x.setBy]),
          [['oversight_items', 900, 'o']],
        );
      assert.deepEqual(await run('x', tx => tx.retention.policies(TN)), [], 'an outsider sees none');
    });

    test('who may ask for an erasure: the person, a guardian of a marked learner, a manager; never of an active owner', async () => {
      const run = await practice();
      await assert.rejects(
        run('t', tx => tx.retention.requestErasure(ask('er_000001', 'l', 't'))),
        'a teacher may not',
      );
      await assert.rejects(
        run('g', tx => tx.retention.requestErasure(ask('er_000001', 'l', 'g'))),
        'a guardian of an unmarked learner',
      );
      await assert.rejects(
        run('x', tx => tx.retention.requestErasure(ask('er_000001', 'x', 'x'))),
        'an outsider',
      );
      await assert.rejects(
        run('l', tx => tx.retention.requestErasure(ask('er_000001', 'l', 'a'))),
        'the request names who asked',
      );
      await assert.rejects(
        run('l', tx => tx.retention.requestErasure(ask('er_000001', 'k', 'l'))),
        'a learner for another',
      );
      assert.equal(await run('a', tx => tx.retention.requestErasure(ask('er_000001', 'o', 'a'))), false, 'never the active owner');
      assert.equal(await run('l', tx => tx.retention.requestErasure(ask('er_000001', 'l', 'l'))), true);
      assert.equal(await run('a', tx => tx.retention.requestErasure(ask('er_000002', 'k', 'a'))), true);
      await run('o', tx => tx.consent.markUnderAge({ tenantId: TN, personId: 'l', adultOn: null, markedBy: 'o', markedAt: T0 }));
      assert.equal(await run('g', tx => tx.retention.requestErasure(ask('er_000003', 'l', 'g'))), true);
      assert.equal((await run('l', tx => tx.retention.erasure('er_000001')))?.status, 'requested');
      assert.equal((await run('o', tx => tx.retention.erasure('er_000001')))?.subjectId, 'l', 'a manager sees it');
      assert.equal(await run('t', tx => tx.retention.erasure('er_000001')), null, 'a teacher does not');
      assert.equal(await run('k', tx => tx.retention.erasure('er_000001')), null, 'nor another learner');
    });

    test('the steps run as the person who asked, once each; the receipt then names the person no more', async () => {
      const run = await practice();
      await run('l', tx => tx.consent.record(consent('cs_000001')));
      assert.equal(await run('l', tx => tx.retention.requestErasure(ask('er_000001', 'l', 'l'))), true);
      assert.equal(await run('a', tx => tx.retention.eraseStep('er_000001', 'consent', T0 + 1)), null, 'only the one who asked');
      assert.equal(await run('l', tx => tx.retention.finishErasure('er_000001', T0 + 1)), false, 'not before every step');
      const c = await run('l', tx => tx.retention.eraseStep('er_000001', 'consent', T0 + 2));
      assert.ok(c);
      assert.equal(c.anonymised['consents'], 1);
      assert.ok(c.retained.some(r => r.startsWith('consents:')));
      assert.deepEqual(await run('l', tx => tx.retention.eraseStep('er_000001', 'consent', T0 + 9)), c, 'once');
      assert.equal((await run('o', tx => tx.retention.erasure('er_000001')))?.status, 'running');
      assert.deepEqual(await run('o', tx => tx.consent.list(TN, 'l')), [], 'nothing names the learner');
      assert.deepEqual(
        (await run('o', tx => tx.consent.list(TN, erasedId('er_000001')))).map(x => [x.id, x.givenBy]),
        [['cs_000001', erasedId('er_000001')]],
        'the proof stays, linked to nobody',
      );
      for (const context of ['oversight', 'platform', 'audit', 'enrolment'] as const)
        assert.ok(await run('l', tx => tx.retention.eraseStep('er_000001', context, T0 + 3)));
      const identity = await run('l', tx => tx.retention.eraseStep('er_000001', 'identity', T0 + 3));
      assert.deepEqual(identity?.erased, { relations: 2, person_state: 0, memberships: 1 });
      assert.equal(await run('o', tx => tx.tenancy.countMembers(TN)), 5, 'the learner is no longer a member');
      assert.equal(await run('l', tx => tx.retention.finishErasure('er_000001', T0 + 4)), true);
      assert.equal(await run('l', tx => tx.retention.finishErasure('er_000001', T0 + 5)), false, 'once');
      assert.equal(await run('l', tx => tx.retention.eraseStep('er_000001', 'identity', T0 + 6)), null, 'a closed request runs nothing');
      const done = await run('o', tx => tx.retention.erasure('er_000001'));
      assert.deepEqual(
        [done?.status, done?.finishedAt, done?.subjectId, done?.requestedBy],
        ['done', T0 + 4, erasedId('er_000001'), erasedId('er_000001')],
        'a manager sees the receipt, which names nobody',
      );
      assert.deepEqual((await run('a', tx => tx.retention.steps('er_000001'))).map(s => s.context).sort(), [...ERASURE_CONTEXTS].sort());
      assert.deepEqual(await run('t', tx => tx.retention.steps('er_000001')), []);
    });

    test('S1-13: a manager who left before the end: the completion is recorded by service:erasure, only for their open request', async () => {
      const run = await practice();
      assert.equal(await run('a', tx => tx.retention.requestErasure(ask('er_000001', 'k', 'a'))), true);
      assert.equal(await run('o', tx => tx.tenancy.endMembership(TN, 'a', T0 + 1)), true);
      const own = await run('a', tx =>
        tx.audit.append(
          { tenantId: TN, action: 'audit.erasure_completed', target: 'er_000001', outcome: 'ok', reasons: [], correlationId: null },
          T0 + 2,
        ),
      );
      assert.equal(own, null, 'their own entry is refused');
      assert.equal(await run('l', tx => tx.retention.completionEntry('er_000001', null, T0 + 2)), false, 'not someone else’s request');
      assert.equal(await run('a', tx => tx.retention.completionEntry('er_000001', 'c1', T0 + 2)), true);
      const entry = (await run('o', tx => tx.audit.search(TN, { limit: 100 }))).find(e => e.action === 'audit.erasure_completed');
      assert.deepEqual(
        [entry?.actorId, entry?.actorKind, entry?.target, entry?.correlationId],
        ['service:erasure', 'service', 'er_000001', 'c1'],
      );
      const chain = await run('o', tx => tx.audit.search(TN, { limit: 100 }));
      for (let i = 1; i < chain.length; i++) assert.equal(chain[i]?.prevHash, chain[i - 1]?.hash, 'one chain');
    });

    test('an erased manager: what they did stays under an id linked to nobody, services they sponsored stop', async () => {
      const run = await practice();
      await run('a', tx =>
        tx.access.addRelation({ tenantId: TN, subjectId: 't', relation: 'teacher_of', objectId: 'k', createdBy: 'a', createdAt: T0 }),
      );
      await run('a', tx =>
        tx.access.createServicePrincipal({
          id: 'sp_ret0001',
          tenantId: TN,
          name: 'Bot',
          sponsorId: 'a',
          status: 'active',
          createdAt: T0,
          expiresAt: null,
          updatedAt: T0,
          revision: 1,
        }),
      );
      assert.equal(await run('o', tx => tx.retention.requestErasure(ask('er_000001', 'a', 'o'))), true);
      const r = await run('o', tx => tx.retention.eraseStep('er_000001', 'identity', T0 + 1));
      assert.deepEqual([r?.anonymised['relations_created_by'], r?.anonymised['service_principals_sponsored']], [1, 1]);
      const rel = (await run('o', tx => tx.access.relations(TN))).find(x => x.objectId === 'k');
      assert.equal(rel?.createdBy, erasedId('er_000001'));
      const sp = await run('o', tx => tx.access.getServicePrincipal('sp_ret0001'));
      assert.deepEqual([sp?.sponsorId, sp?.status], [erasedId('er_000001'), 'disabled']);
    });

    test('an export of the subject: their membership and every relation, for them or a guardian of a marked learner', async () => {
      const run = await practice();
      assert.equal(await run('g', tx => tx.retention.subjectRecord(TN, 'l')), null, 'not for an unmarked learner');
      assert.equal(await run('t', tx => tx.retention.subjectRecord(TN, 'l')), null, 'nor a teacher');
      await run('o', tx => tx.consent.markUnderAge({ tenantId: TN, personId: 'l', adultOn: null, markedBy: 'o', markedAt: T0 }));
      for (const who of ['l', 'g']) {
        const rec = await run(who, tx => tx.retention.subjectRecord(TN, 'l'));
        assert.deepEqual(rec?.membership?.roles, ['learner'], `${who}: the membership`);
        assert.deepEqual(
          rec.relations.map(x => x.relation).sort(),
          ['guardian_of', 'teacher_of'],
          `${who}: every relation naming the learner`,
        );
      }
    });

    test('S1-12: every part of an export, for the subject or a guardian of a marked learner; a device without its keys', async () => {
      const run = await practice();
      await run('l', tx =>
        tx.notify.subscribePush(
          { endpoint: 'https://fcm.googleapis.com/fcm/send/devx1', p256dh: 'B' + 'A'.repeat(86), auth: 'a'.repeat(22), createdAt: T0 },
          5,
        ),
      );
      const mine = await run('l', tx => tx.retention.exportParts(TN, 'l'));
      assert.ok(mine);
      assert.deepEqual(Object.keys(mine), [...EXPORT_PARTS], 'every part, in the order of EXPORT_PARTS (028_iam.sql exports them in it)');
      assert.deepEqual(mine.push_devices, [{ createdAt: T0 }], 'no endpoint, no keys');
      assert.deepEqual(mine.notifications, []);
      assert.equal(await run('t', tx => tx.retention.exportParts(TN, 'l')), null, 'a teacher may not');
      assert.equal(await run('g', tx => tx.retention.exportParts(TN, 'l')), null, 'nor a guardian of an unmarked learner');
      assert.equal(await run('x', tx => tx.retention.exportParts(TN, 'x')), null, 'nor an outsider');
      await run('o', tx => tx.consent.markUnderAge({ tenantId: TN, personId: 'l', adultOn: null, markedBy: 'o', markedAt: T0 }));
      assert.deepEqual((await run('g', tx => tx.retention.exportParts(TN, 'l')))?.push_devices, [{ createdAt: T0 }]);
    });

    test('the sweep deletes what is older than its period, the tenant’s own or the default', async () => {
      const run = await practice();
      // in the past (Postgres never sweeps later than its own clock)
      const long = T0 - 800 * DAY;
      await run('l', tx => tx.consent.record(consent('cs_000001', { givenAt: long })));
      await run('l', tx => tx.consent.record(consent('cs_000002', { purpose: 'media', givenAt: long })));
      await run('l', tx => tx.consent.withdraw(TN, 'l', 'learning_data', T0 - 500 * DAY));
      const later = T0 - DAY;
      assert.equal(
        (await run('service:retention', tx => tx.retention.sweep(later)))['withdrawn_consents'],
        0,
        'within the default (1825 days)',
      );
      await run('o', tx => tx.retention.setPolicy({ tenantId: TN, category: 'withdrawn_consents', days: 365, setBy: 'o', setAt: T0 }));
      assert.equal((await run('service:retention', tx => tx.retention.sweep(later)))['withdrawn_consents'], 1);
      assert.deepEqual(
        (await run('l', tx => tx.consent.list(TN, 'l'))).map(x => x.id),
        ['cs_000002'],
        'a consent in force stays',
      );
      // S1-27: in batches: at most `limit` per category in one unit of work (an adapter without locks may take all)
      await run('l', tx => tx.consent.withdraw(TN, 'l', 'media', T0 - 500 * DAY));
      await run('l', tx => tx.consent.record(consent('cs_000003', { purpose: 'learning_data', givenAt: long })));
      await run('l', tx => tx.consent.withdraw(TN, 'l', 'learning_data', T0 - 499 * DAY));
      const first = (await run('service:retention', tx => tx.retention.sweep(later, 1)))['withdrawn_consents'] ?? 0;
      const second = (await run('service:retention', tx => tx.retention.sweep(later, 1)))['withdrawn_consents'] ?? 0;
      assert.ok(first >= 1 && first + second === 2, `${String(first)} then ${String(second)}`);
    });
  });
}

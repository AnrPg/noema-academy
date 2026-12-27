/// <reference types="node" />
/**
 * The LrsStore and LrsQueue contracts (plan S1-LRS, docs/adr/097): every adapter passes them, with the same answers as
 * cloud/sql/institutions/060_lrs_wellbeing.sql and the generated policies. A school's managers keep the configuration and
 * read the record; the sealed secrets are written, never read back by a person; the worker's queue turns a learning event
 * into one statement per learner (the same event once), only for an active LRS that wants its kind, claims what is due with
 * the secrets, and records what became of each try (a stopped worker's late word changes nothing).
 * `make()` gives a fresh unit of work and the worker's queue over the same data.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { CloudEvent } from '../../contracts/events/cloudevents.ts';
import type { GradeEntry } from '../../contracts/gradebook.ts';
import { defaultHomePage, LRS_STATEMENT_ID_PATTERN, type LrsConfig } from '../../contracts/lrs.ts';
import type { LrsQueue } from '../lrs.ts';
import type { TenancyUnitOfWork } from '../tenancy.ts';
import { gradeSchool } from './gradebook.contract.ts';
import { T0, TN } from './assignments.contract.ts';

export type LrsFactory = () => Promise<{ readonly transact: TenancyUnitOfWork; readonly queue: LrsQueue }>;

const config = (by: string, over: Partial<LrsConfig> = {}): LrsConfig => ({
  tenantId: TN,
  endpoint: 'https://lrs.example.org/xapi',
  version: '1.0.3',
  actor: 'pseudonym',
  homePage: defaultHomePage(TN),
  kinds: ['submitted', 'attended', 'scored'],
  basis: 'school',
  status: 'active',
  keyHint: 'abcd…',
  createdBy: by,
  createdAt: T0,
  updatedBy: by,
  updatedAt: T0,
  revision: 1,
  lastSentAt: null,
  lastError: null,
  lastErrorAt: null,
  ...over,
});
const SEALED = { credentials: 'sb1.sealed-credentials', pseudonymKey: 'sb1.sealed-pseudonym-key' };
const entry = (id: string, learnerId: string, score: number): GradeEntry => ({
  id,
  tenantId: TN,
  classId: 'cl_tclass1',
  learnerId,
  category: 'tests',
  score,
  raw: String(score),
  outcomes: [],
  assignmentId: null,
  takenAt: T0 + 1000,
  replaces: null,
  reason: '',
  recordedBy: 't',
  recordedAt: T0 + 2000,
});
const graded = (id: string, entryId: string): CloudEvent => ({
  specversion: '1.0',
  id,
  source: '/noema/grade',
  type: 'noema.grade.GradeRecorded.v1',
  subject: entryId,
  time: new Date(T0 + 2000).toISOString(),
  datacontenttype: 'application/json',
  tenantid: TN,
  data: { tenantId: TN, classId: 'cl_tclass1', learnerId: 'l', entryId },
});

export function lrsContract(name: string, make: LrsFactory): void {
  describe(`LrsStore and LrsQueue contracts: ${name}`, () => {
    test('the managers keep the configuration; its secrets are never read back; nobody else sees it', async () => {
      const { transact } = await make();
      const run = await gradeSchool(() => transact);
      await assert.rejects(
        run('t', tx => tx.lrs.saveConfig(config('t'), SEALED, 0)),
        'a teacher configures nothing',
      );
      await assert.rejects(
        run('o', tx => tx.lrs.saveConfig(config('t'), SEALED, 0)),
        'nor in another’s name',
      );
      assert.equal(await run('o', tx => tx.lrs.saveConfig(config('o'), SEALED, 0)), true);
      assert.equal(await run('o', tx => tx.lrs.saveConfig(config('o'), SEALED, 0)), false, 'one per school');
      const c = await run('o', tx => tx.lrs.config(TN));
      assert.ok(c);
      assert.deepEqual([c.endpoint, c.version, c.kinds.length, c.revision], ['https://lrs.example.org/xapi', '1.0.3', 3, 1]);
      assert.equal('credentials' in c || 'pseudonymKey' in c, false, 'no secret comes back');
      for (const who of ['t', 'l', 'x']) assert.equal(await run(who, tx => tx.lrs.config(TN)), null, `${who} reads none`);
      const paused = config('o', { status: 'paused', updatedAt: T0 + 5, revision: 2 });
      assert.equal(await run('o', tx => tx.lrs.saveConfig(paused, { credentials: null, pseudonymKey: null }, 1)), true);
      assert.equal(
        await run('o', tx => tx.lrs.saveConfig(paused, { credentials: null, pseudonymKey: null }, 1)),
        false,
        'a stale revision',
      );
      assert.equal(await run('t', tx => tx.lrs.saveConfig({ ...paused, updatedBy: 't', revision: 3 }, SEALED, 2)), false, 'nor a teacher');
      assert.equal((await run('o', tx => tx.lrs.config(TN)))?.status, 'paused');
      assert.equal(await run('t', tx => tx.lrs.removeConfig(TN, T0 + 9)), null, 'a teacher removes nothing');
      assert.equal(await run('o', tx => tx.lrs.removeConfig(TN, T0 + 9)), 0);
      assert.equal(await run('o', tx => tx.lrs.config(TN)), null);
      assert.equal(await run('o', tx => tx.lrs.removeConfig(TN, T0 + 9)), null, 'gone');
    });

    test('the queue: a learning event becomes a statement once, sent with the secrets, its tries recorded', async () => {
      const { transact, queue } = await make();
      const run = await gradeSchool(() => transact);
      await run('t', tx => tx.gradebook.record(entry('ge_lrs000001', 'l', 7500)));
      assert.equal(await queue.enqueue(graded('ev_1', 'ge_lrs000001'), T0 + 10), 0, 'no LRS: nothing');
      await run('o', tx => tx.lrs.saveConfig(config('o', { kinds: ['submitted'] }), SEALED, 0));
      assert.equal(await queue.enqueue(graded('ev_1', 'ge_lrs000001'), T0 + 10), 0, 'a kind it does not want: nothing');
      await run('o', tx => tx.lrs.saveConfig(config('o', { revision: 2 }), { credentials: null, pseudonymKey: null }, 1));
      assert.equal(await queue.enqueue(graded('ev_1', 'ge_lrs000001'), T0 + 10), 1);
      assert.equal(await queue.enqueue(graded('ev_2', 'ge_lrs000001'), T0 + 11), 0, 'the same statement once');
      const listed = await run('o', tx => tx.lrs.statements(TN, { limit: 10 }));
      assert.equal(listed.length, 1);
      const s = listed[0];
      assert.ok(s);
      assert.match(s.id, new RegExp(LRS_STATEMENT_ID_PATTERN));
      assert.deepEqual(
        [s.kind, s.object, s.objectId, s.learnerId, s.score, s.status],
        ['scored', 'grade', 'ge_lrs000001', 'l', 7500, 'pending'],
      );
      assert.deepEqual(await run('t', tx => tx.lrs.statements(TN, { limit: 10 })), [], 'a teacher reads no record');

      const batches = await queue.claim(T0 + 20, 50);
      assert.equal(batches.length, 1);
      const b = batches[0];
      assert.ok(b);
      assert.deepEqual(
        [b.credentials, b.pseudonymKey, b.endpoint],
        [SEALED.credentials, SEALED.pseudonymKey, 'https://lrs.example.org/xapi'],
      );
      assert.deepEqual(
        b.statements.map(x => [x.id, x.attempts, x.rosterId]),
        [[s.id, 1, null]],
      );
      assert.deepEqual(await queue.claim(T0 + 21, 50), [], 'claimed once');
      await queue.finish(TN, [{ id: s.id, attempt: 0 }], 'sent', T0 + 22, null, 200, null);
      assert.equal((await run('o', tx => tx.lrs.statements(TN, { limit: 10 })))[0]?.status, 'sending', 'a late word changes nothing');
      await queue.finish(TN, [{ id: s.id, attempt: 1 }], 'pending', T0 + 22, T0 + 60_000, 503, 'http_503');
      assert.deepEqual(await queue.claim(T0 + 30, 50), [], 'not before it is due');
      const again = await queue.claim(T0 + 60_000, 50);
      assert.equal(again[0]?.statements[0]?.attempts, 2);
      await queue.finish(TN, [{ id: s.id, attempt: 2 }], 'failed', T0 + 60_001, null, 400, 'http_400');
      const c = await run('o', tx => tx.lrs.config(TN));
      assert.deepEqual([c?.lastError, c?.lastErrorAt], ['http_400', T0 + 60_001]);
      assert.deepEqual(await run('o', tx => tx.lrs.counts(TN, T0)), { pending: 0, sent: 0, failed: 1, cancelled: 0 });
      assert.equal(await run('t', tx => tx.lrs.retry(TN, T0 + 70_000, { cancelled: false, limit: 10 })), 0, 'a teacher retries nothing');
      assert.equal(await run('o', tx => tx.lrs.retry(TN, T0 + 70_000, { cancelled: false, limit: 10 })), 1);
      const third = await queue.claim(T0 + 70_000, 50);
      assert.equal(third[0]?.statements[0]?.attempts, 1, 'tried afresh');
      await queue.finish(TN, [{ id: s.id, attempt: 1 }], 'sent', T0 + 70_001, null, 200, null);
      assert.equal((await run('o', tx => tx.lrs.config(TN)))?.lastSentAt, T0 + 70_001);
      assert.deepEqual(await run('o', tx => tx.lrs.counts(TN, T0)), { pending: 0, sent: 1, failed: 0, cancelled: 0 });
    });

    test('an export: a class’s facts as the queue would say them, for its managers alone, with consent as the school asks', async () => {
      const { transact, queue } = await make();
      const run = await gradeSchool(() => transact);
      await run('t', tx => tx.gradebook.record(entry('ge_lrsx00001', 'l', 8000)));
      await run('t', tx => tx.gradebook.record(entry('ge_lrsx00002', 'm', 4000)));
      const window = (who: string) => run(who, tx => tx.lrs.exportSource(TN, 'cl_tclass1', T0, T0 + 10_000, 100));
      assert.equal(await window('o'), null, 'no LRS: nothing');
      await run('o', tx => tx.lrs.saveConfig(config('o', { kinds: ['submitted'] }), SEALED, 0));
      const none = await window('o');
      assert.ok(none);
      assert.deepEqual(
        [none.actor, none.homePage, none.pseudonymKey, none.facts],
        ['pseudonym', defaultHomePage(TN), SEALED.pseudonymKey, []],
      );
      assert.equal('credentials' in none, false, 'never the credentials');
      await run('o', tx => tx.lrs.saveConfig(config('o', { revision: 2 }), { credentials: null, pseudonymKey: null }, 1));
      const got = await window('o');
      assert.deepEqual((got?.facts ?? []).map(f => [f.kind, f.object, f.objectId, f.learnerId, f.score, f.occurredAt, f.rosterId]).sort(), [
        ['scored', 'grade', 'ge_lrsx00001', 'l', 8000, T0 + 1000, null],
        ['scored', 'grade', 'ge_lrsx00002', 'm', 4000, T0 + 1000, null],
      ]);
      assert.equal(got?.facts.length, 2);
      assert.equal((await run('o', tx => tx.lrs.exportSource(TN, 'cl_tclass1', T0, T0 + 10_000, 1)))?.facts.length, 1, 'at most the limit');
      assert.deepEqual(
        (await run('o', tx => tx.lrs.exportSource(TN, 'cl_tclass1', T0 + 2000, T0 + 10_000, 100)))?.facts,
        [],
        'outside the window',
      );
      assert.equal(await window('t'), null, 'a teacher exports nothing');
      // the same statement the queue makes, by id
      assert.equal(await queue.enqueue(graded('ev_x1', 'ge_lrsx00001'), T0 + 10), 1);
      const queued = (await run('o', tx => tx.lrs.statements(TN, { limit: 10 })))[0];
      assert.ok(queued);
      assert.equal(got.facts.find(f => f.objectId === 'ge_lrsx00001')?.id, queued.id);
      await run('o', tx => tx.lrs.saveConfig(config('o', { basis: 'consent', revision: 3 }), { credentials: null, pseudonymKey: null }, 2));
      assert.deepEqual((await window('o'))?.facts, [], 'on the basis of consent: only learners who gave it');
      await run('o', tx => tx.features.setSwitch({ tenantId: TN, feature: 'lrs', enabled: false, setBy: 'o', setAt: T0 }));
      assert.equal(await window('o'), null, 'the switch lrs off: nothing (phase-4 review S1-17)');
    });

    test('paused: nothing is added or sent; removed: what waits is cancelled, the record stays', async () => {
      const { transact, queue } = await make();
      const run = await gradeSchool(() => transact);
      await run('t', tx => tx.gradebook.record(entry('ge_lrs000002', 'l', 5000)));
      await run('t', tx => tx.gradebook.record(entry('ge_lrs000003', 'm', 6000)));
      await run('o', tx => tx.lrs.saveConfig(config('o'), SEALED, 0));
      assert.equal(await queue.enqueue(graded('ev_3', 'ge_lrs000002'), T0 + 10), 1);
      await run('o', tx => tx.lrs.saveConfig(config('o', { status: 'paused', revision: 2 }), { credentials: null, pseudonymKey: null }, 1));
      assert.equal(await queue.enqueue(graded('ev_4', 'ge_lrs000003'), T0 + 11), 0, 'paused: nothing added');
      assert.deepEqual(await queue.claim(T0 + 20, 50), [], 'nor sent');
      assert.equal(await run('o', tx => tx.lrs.removeConfig(TN, T0 + 30)), 1);
      assert.deepEqual(
        (await run('o', tx => tx.lrs.statements(TN, { limit: 10 }))).map(x => x.status),
        ['cancelled'],
      );
    });
  });
}

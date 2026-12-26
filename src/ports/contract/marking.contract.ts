/// <reference types="node" />
/**
 * The MarkingStore contract (plan S1-MARK, docs/adr/089): every adapter passes it, with the same answers as
 * cloud/sql/institutions/053_marking.sql and the generated policies. The setup is the exam's staff's, read by its markers;
 * a script (the code's learner) is the staff's alone, and its learner's and their guardian's once released; a response is
 * read by its markers, never by a learner; a score is given in one's own name naming the response's markers as they
 * stand, never changed, and read by the staff and whoever gave it; an appeal is filed by the learner or their guardian and
 * moved on by the staff; an analysis is the staff's; a flag is the tenant's staff's and keeps its first raise. `make()`
 * gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Role } from '../../contracts/tenancy.ts';
import { DEFAULT_DELIVERY } from '../../contracts/exams.ts';
import type { Appeal, MarkingSetup, Response, Score, Script } from '../../contracts/marking.ts';
import type { TenancyUnitOfWork } from '../tenancy.ts';
import { sampleTenant } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 26, 9);
const TN = 'tn_mark0001';
const CL = 'cl_markt01';
const EX = 'ex_mark0001';

export type MarkingFactory = () => Promise<TenancyUnitOfWork> | TenancyUnitOfWork;

const setup = (by: string, over: Partial<MarkingSetup> = {}): MarkingSetup => ({
  tenantId: TN,
  examId: EX,
  classId: CL,
  unitId: null,
  blind: true,
  allocation: 'question',
  markers: ['mk'],
  rules: [],
  rubrics: [],
  second: null,
  appealDays: 10,
  status: 'marking',
  revealedAt: null,
  revealedBy: null,
  revealedEarly: false,
  revealedReason: '',
  finalisedAt: null,
  finalisedBy: null,
  releasedAt: null,
  releasedBy: null,
  category: null,
  updatedBy: by,
  updatedAt: T0,
  revision: 1,
  ...over,
});
const script = (learnerId: string, code: string, by: string, over: Partial<Script> = {}): Script => ({
  tenantId: TN,
  examId: EX,
  classId: CL,
  unitId: null,
  learnerId,
  code,
  variantId: null,
  status: 'marking',
  items: [],
  total: null,
  max: null,
  comparable: true,
  entries: [],
  releasedAt: null,
  appealUntil: null,
  updatedBy: by,
  updatedAt: T0,
  revision: 1,
  ...over,
});
const response = (code: string, by: string, over: Partial<Response> = {}): Response => ({
  tenantId: TN,
  examId: EX,
  classId: CL,
  unitId: null,
  code,
  position: 1,
  itemId: 'xi_mark0001',
  version: 1,
  kind: 'short',
  outcomeId: 'lo_markout1',
  level: 'apply',
  max: 2,
  values: {},
  order: [],
  answer: { text: '42' },
  markers: ['mk'],
  second: false,
  recordedBy: by,
  recordedAt: T0,
  revision: 1,
  ...over,
});
const score = (id: string, code: string, by: string, over: Partial<Score> = {}): Score => ({
  id,
  tenantId: TN,
  examId: EX,
  classId: CL,
  unitId: null,
  code,
  position: 1,
  round: 'first',
  points: 2,
  levels: null,
  note: '',
  replaces: null,
  reason: '',
  markers: ['mk'],
  markedBy: by,
  markedAt: T0 + 1000,
  ...over,
});
const appeal = (id: string, learnerId: string, by: string, over: Partial<Appeal> = {}): Appeal => ({
  id,
  tenantId: TN,
  examId: EX,
  classId: CL,
  unitId: null,
  learnerId,
  position: 1,
  reason: 'My answer is equivalent.',
  filedBy: by,
  filedAt: T0 + 5000,
  status: 'submitted',
  reviewerId: null,
  sameMarker: false,
  before: 0,
  after: null,
  scoreId: null,
  decision: '',
  decidedBy: null,
  decidedAt: null,
  updatedBy: by,
  updatedAt: T0 + 5000,
  revision: 1,
  ...over,
});

export function markingContract(name: string, make: MarkingFactory): void {
  describe(`MarkingStore contract: ${name}`, () => {
    // o owns the school; t teaches class CL (learners l, with guardian g, and a); mk is a teacher who marks; u teaches
    // nothing of it and marks nothing
    async function school() {
      const run = await make();
      const s = sampleTenant(TN, 'o', { kind: 'school', structure: 'units' });
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      const members: [string, Role][] = [
        ['t', 'teacher'],
        ['u', 'teacher'],
        ['mk', 'teacher'],
        ['l', 'learner'],
        ['a', 'learner'],
        ['g', 'guardian'],
      ];
      for (const [personId, role] of members)
        await run('o', tx =>
          tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      await run('t', tx => tx.classroom.createSpace({ id: CL, tenantId: TN, title: 'Class', unitId: null, createdBy: 't', createdAt: T0 }));
      await run('t', tx =>
        tx.enrolment.createInvitation({
          id: 'iv_markt01',
          tenantId: TN,
          code: 'MNPQRSTV',
          role: 'learner',
          classId: CL,
          maxUses: 10,
          uses: 0,
          expiresAt: T0 + 86_400_000,
          status: 'active',
          createdBy: 't',
          createdAt: T0,
          revokedBy: null,
          revokedAt: null,
        }),
      );
      await run('l', tx => tx.enrolment.accept('MNPQRSTV', 'en_markl1', T0 + 1));
      await run('a', tx => tx.enrolment.accept('MNPQRSTV', 'en_marka1', T0 + 1));
      await run('o', tx =>
        tx.access.addRelation({ tenantId: TN, subjectId: 'g', relation: 'guardian_of', objectId: 'l', createdBy: 'o', createdAt: T0 }),
      );
      await run('t', tx =>
        tx.exams.addItem(
          {
            id: 'xi_mark0001',
            tenantId: TN,
            unitId: null,
            sharedWith: [],
            family: null,
            status: 'active',
            version: 1,
            createdBy: 't',
            createdAt: T0,
            updatedBy: 't',
            updatedAt: T0,
          },
          {
            tenantId: TN,
            itemId: 'xi_mark0001',
            version: 1,
            content: {
              kind: 'short',
              stem: '6 × 7',
              options: [],
              key: '42',
              points: 2,
              outcomes: ['lo_markout1'],
              levels: [{ dimension: 'cognitive-process', value: 'apply' }],
              difficulty: 2,
              params: [],
              tags: [],
            },
            madeBy: 't',
            madeAt: T0,
          },
        ),
      );
      await run('t', tx =>
        tx.exams.createExam(
          {
            id: EX,
            tenantId: TN,
            termId: 'cp_markterm1',
            classId: CL,
            unitId: null,
            title: 'Test',
            kind: 'written',
            measures: [],
            minutes: 45,
            day: null,
            starts: null,
            startsAt: null,
            timeZone: null,
            rooms: [],
            reservations: [],
            status: 'draft',
            createdBy: 't',
            createdAt: T0,
            updatedBy: 't',
            updatedAt: T0,
            revision: 1,
          },
          {
            tenantId: TN,
            examId: EX,
            classId: CL,
            unitId: null,
            blueprint: null,
            delivery: DEFAULT_DELIVERY,
            rubric: [],
            seed: 'seed-mark-01',
            generation: 0,
            updatedBy: 't',
            updatedAt: T0,
            revision: 1,
          },
        ),
      );
      for (const l of ['l', 'a'])
        await run('t', tx =>
          tx.exams.saveSitting(
            {
              tenantId: TN,
              examId: EX,
              classId: CL,
              unitId: null,
              learnerId: l,
              variantId: null,
              minutes: 45,
              roomId: null,
              accommodationsSealed: null,
              accommodated: false,
              comparable: true,
              pending: false,
              oralCheck: false,
              status: 'done',
              oralStartedAt: null,
              updatedBy: 't',
              updatedAt: T0,
              revision: 0,
            },
            0,
          ),
        );
      return run;
    }

    test('the setup: the staff keep it, its markers read it, nobody else; a stale revision answers false', async () => {
      const run = await school();
      assert.equal(await run('u', tx => tx.marking.saveSetup(setup('u'), 0)).catch(() => 'refused'), 'refused');
      assert.equal(await run('t', tx => tx.marking.saveSetup(setup('t'), 0)), true);
      assert.equal(await run('t', tx => tx.marking.saveSetup(setup('t'), 0)), false);
      assert.equal((await run('mk', tx => tx.marking.setup(TN, EX)))?.blind, true);
      assert.equal(await run('u', tx => tx.marking.setup(TN, EX)), null);
      assert.equal(await run('l', tx => tx.marking.setup(TN, EX)), null);
      assert.equal(await run('mk', tx => tx.marking.saveSetup(setup('mk', { blind: false }), 1)), false);
      assert.equal(
        await run('t', tx => tx.marking.saveSetup(setup('t', { status: 'finalised', finalisedAt: T0, finalisedBy: 't' }), 1)),
        true,
      );
      assert.equal(await run('t', tx => tx.marking.saveSetup(setup('t'), 1)), false);
      assert.equal((await run('o', tx => tx.marking.setup(TN, EX)))?.revision, 2);
    });

    test('scripts: the staff alone until released, then the learner and their guardian; a code once per exam', async () => {
      const run = await school();
      assert.equal(await run('t', tx => tx.marking.saveScript(script('l', 'ABCD-EFGH', 't'), 0)), true);
      assert.equal(await run('t', tx => tx.marking.saveScript(script('a', 'ABCD-EFGH', 't'), 0)), false);
      assert.equal(await run('t', tx => tx.marking.saveScript(script('a', 'HJKM-NPQR', 't'), 0)), true);
      await assert.rejects(run('mk', tx => tx.marking.saveScript(script('x', 'STVW-XYZ2', 'mk'), 0)));
      assert.deepEqual(
        (await run('t', tx => tx.marking.scripts(TN, EX))).map(s => s.code),
        ['ABCD-EFGH', 'HJKM-NPQR'],
      );
      assert.deepEqual(await run('mk', tx => tx.marking.scripts(TN, EX)), []);
      assert.equal(await run('l', tx => tx.marking.script(TN, EX, 'l')), null);
      assert.deepEqual(await run('g', tx => tx.marking.scriptsOf(TN, 'l')), []);
      const final = script('l', 'ABCD-EFGH', 't', {
        status: 'released',
        releasedAt: T0,
        appealUntil: T0 + 1,
        total: 2,
        max: 2,
        items: [{ position: 1, itemId: 'xi_mark0001', version: 1, points: 2, max: 2 }],
      });
      assert.equal(await run('t', tx => tx.marking.saveScript(final, 1)), true);
      assert.equal((await run('l', tx => tx.marking.script(TN, EX, 'l')))?.total, 2);
      assert.equal((await run('g', tx => tx.marking.scriptsOf(TN, 'l'))).length, 1);
      assert.equal(await run('a', tx => tx.marking.script(TN, EX, 'l')), null);
      assert.deepEqual((await run('l', tx => tx.marking.script(TN, EX, 'l')))?.items[0]?.points, 2);
    });

    test('responses and scores: a marker reads what is given to them, scores in their own name, never changes one', async () => {
      const run = await school();
      await run('t', tx => tx.marking.saveScript(script('l', 'ABCD-EFGH', 't'), 0));
      await run('t', tx => tx.marking.saveScript(script('a', 'HJKM-NPQR', 't'), 0));
      assert.equal(await run('t', tx => tx.marking.saveResponse(response('ABCD-EFGH', 't'), 0)), true);
      assert.equal(await run('t', tx => tx.marking.saveResponse(response('HJKM-NPQR', 't', { markers: ['t'] }), 0)), true);
      assert.deepEqual(
        (await run('mk', tx => tx.marking.responses(TN, EX))).map(r => r.code),
        ['ABCD-EFGH'],
      );
      assert.deepEqual(await run('l', tx => tx.marking.responses(TN, EX)), []);
      assert.equal((await run('t', tx => tx.marking.responses(TN, EX, 'HJKM-NPQR'))).length, 1);
      await run('mk', tx => tx.marking.addScore(score('xk_score001', 'ABCD-EFGH', 'mk')));
      // a response not given to them, or naming themselves as its marker: refused
      await assert.rejects(run('mk', tx => tx.marking.addScore(score('xk_score002', 'HJKM-NPQR', 'mk', { markers: ['mk'] }))));
      await assert.rejects(run('u', tx => tx.marking.addScore(score('xk_score003', 'ABCD-EFGH', 'u', { markers: ['u'] }))));
      // in someone else's name: refused; a replacement without its reason: refused
      await assert.rejects(run('mk', tx => tx.marking.addScore(score('xk_score004', 'ABCD-EFGH', 't'))));
      await assert.rejects(run('mk', tx => tx.marking.addScore(score('xk_score005', 'ABCD-EFGH', 'mk', { replaces: 'xk_score001' }))));
      await run('mk', tx =>
        tx.marking.addScore(
          score('xk_score006', 'ABCD-EFGH', 'mk', { replaces: 'xk_score001', reason: 'Misread', points: 1, markedAt: T0 + 2000 }),
        ),
      );
      await run('t', tx => tx.marking.addScore(score('xk_score007', 'HJKM-NPQR', 't', { markers: ['t'], points: 0 })));
      assert.deepEqual(
        (await run('t', tx => tx.marking.scores(TN, EX))).map(s => s.id),
        ['xk_score001', 'xk_score007', 'xk_score006'],
      );
      assert.deepEqual(
        (await run('mk', tx => tx.marking.scores(TN, EX))).map(s => s.id),
        ['xk_score001', 'xk_score006'],
      );
      assert.deepEqual(await run('u', tx => tx.marking.scores(TN, EX)), []);
      assert.deepEqual(
        (await run('t', tx => tx.marking.scores(TN, EX, { code: 'ABCD-EFGH', position: 1 }))).map(s => s.points),
        [2, 1],
      );
      assert.deepEqual(await run('l', tx => tx.marking.scores(TN, EX)), []);
    });

    test('appeals: filed by the learner or their guardian, read by them and the staff, moved on by the staff', async () => {
      const run = await school();
      await run('t', tx =>
        tx.marking.saveScript(
          script('l', 'ABCD-EFGH', 't', { status: 'released', releasedAt: T0, appealUntil: T0 + 1, total: 0, max: 2 }),
          0,
        ),
      );
      assert.equal(await run('l', tx => tx.marking.saveAppeal(appeal('xa_appeal01', 'l', 'l'), 0)), true);
      assert.equal(await run('g', tx => tx.marking.saveAppeal(appeal('xa_appeal02', 'l', 'g'), 0)), true);
      await assert.rejects(run('a', tx => tx.marking.saveAppeal(appeal('xa_appeal03', 'l', 'a'), 0)));
      await assert.rejects(run('l', tx => tx.marking.saveAppeal(appeal('xa_appeal04', 'l', 'g'), 0)));
      assert.equal((await run('t', tx => tx.marking.appeals(TN, { examId: EX }))).length, 2);
      assert.equal((await run('g', tx => tx.marking.appeals(TN, { learnerId: 'l' }))).length, 2);
      assert.deepEqual(await run('a', tx => tx.marking.appeals(TN, {})), []);
      assert.equal(await run('u', tx => tx.marking.appeal(TN, 'xa_appeal01')), null);
      assert.equal(await run('l', tx => tx.marking.saveAppeal(appeal('xa_appeal01', 'l', 'l', { status: 'upheld' }), 1)), false);
      const review = appeal('xa_appeal01', 'l', 'l', { status: 'under_review', reviewerId: 't', updatedBy: 't' });
      assert.equal(await run('t', tx => tx.marking.saveAppeal(review, 1)), true);
      assert.deepEqual(
        (await run('t', tx => tx.marking.appeals(TN, { status: 'under_review' }))).map(a => a.id),
        ['xa_appeal01'],
      );
    });

    test('analyses are the staff’s; a flag is the tenant’s staff’s and keeps its first raise', async () => {
      const run = await school();
      const a = {
        tenantId: TN,
        examId: EX,
        classId: CL,
        unitId: null,
        run: 1,
        scripts: 2,
        suppressed: true,
        items: [],
        variants: [],
        computedBy: 't',
        computedAt: T0,
      };
      await run('t', tx => tx.marking.addAnalysis(a));
      await assert.rejects(run('u', tx => tx.marking.addAnalysis({ ...a, run: 2, computedBy: 'u' })));
      assert.equal((await run('t', tx => tx.marking.latestAnalysis(TN, EX)))?.run, 1);
      assert.equal(await run('u', tx => tx.marking.latestAnalysis(TN, EX)), null);
      const flag = {
        tenantId: TN,
        itemId: 'xi_mark0001',
        version: 1,
        examId: EX,
        flag: 'too_easy' as const,
        value: 950,
        status: 'open' as const,
        note: '',
        raisedBy: 't',
        raisedAt: T0,
        reviewedBy: null,
        reviewedAt: null,
      };
      await run('t', tx => tx.marking.saveFlag(flag));
      await assert.rejects(run('l', tx => tx.marking.saveFlag({ ...flag, flag: 'too_hard', raisedBy: 'l' })));
      await run('u', tx =>
        tx.marking.saveFlag({
          ...flag,
          status: 'dismissed',
          note: 'Warm-up item',
          raisedBy: 'u',
          raisedAt: T0 + 9,
          reviewedBy: 'u',
          reviewedAt: T0 + 9,
        }),
      );
      const got = await run('mk', tx => tx.marking.flags(TN, { itemIds: ['xi_mark0001'] }));
      assert.deepEqual(
        got.map(f => [f.status, f.raisedBy, f.raisedAt, f.reviewedBy]),
        [['dismissed', 't', T0, 'u']],
      );
      assert.deepEqual(await run('l', tx => tx.marking.flags(TN, {})), []);
      assert.equal((await run('t', tx => tx.marking.flags(TN, { status: 'open' }))).length, 0);
    });
  });
}

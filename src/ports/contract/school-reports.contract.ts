/// <reference types="node" />
/**
 * The SchoolReportsStore contract (plan S1-REP, docs/adr/095): every adapter passes it, with the same answers as
 * cloud/sql/institutions/058_school_reports.sql and the generated policies. A snapshot about learners kept and read by the
 * managers; questionnaires written by the managers and read by the staff; an evaluation opened by a manager and read by
 * its class; one answer per learner, recorded apart from who answered; the answers given only once the evaluation is
 * closed and at least five learners answered, and only to the course's teachers and the managers; texts reviewed once by
 * a manager and shown to the teacher only when approved; an export's receipt read by who made it and the managers.
 * `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type {
  Evaluation,
  EvaluationAnswer,
  EvaluationComment,
  EvaluationForm,
  ExportReceipt,
  ReportSnapshot,
} from '../../contracts/school-reports.ts';
import type { TenancyFactory } from './tenancy.contract.ts';
import { T0, TN } from './assignments.contract.ts';
import { assignmentSchool } from './assignments.contract.ts';

const LEARNERS = ['l', 'l2', 'l3', 'l4', 'l5'];

/** o owns the school; t teaches cl_tclass1 (learners l, l2 … l5); u teaches cl_uclass1 (learner m) */
async function school(make: TenancyFactory) {
  const run = await assignmentSchool(make);
  for (const p of LEARNERS.slice(1)) {
    await run('o', tx =>
      tx.tenancy.addMembership({ tenantId: TN, personId: p, roles: ['learner'], status: 'active', createdAt: T0, updatedAt: T0 }),
    );
    await run(p, tx => tx.enrolment.accept('ABCDEFGH', `en_${p}x1`, T0 + 2));
  }
  return run;
}

const form = (id: string, by: string): EvaluationForm => ({
  id,
  tenantId: TN,
  unitId: null,
  title: 'End of term',
  questions: [
    { id: 'q1', kind: 'likert', prompt: 'The lessons were clear', options: [], multiple: false, required: true },
    { id: 'q2', kind: 'text', prompt: 'Anything else?', options: [], multiple: false, required: false },
  ],
  status: 'active',
  createdBy: by,
  createdAt: T0,
  updatedBy: by,
  updatedAt: T0,
  revision: 1,
});
const evaluation = (id: string, by: string, over: Partial<Evaluation> = {}): Evaluation => ({
  id,
  tenantId: TN,
  formId: 'evf_form0001',
  formRevision: 1,
  title: 'End of term',
  questions: form('evf_form0001', by).questions,
  classId: 'cl_tclass1',
  unitId: null,
  teacherIds: ['t'],
  opensAt: T0,
  closesAt: T0 + 7 * 86_400_000,
  status: 'open',
  openedBy: by,
  openedAt: T0,
  closedBy: null,
  closedAt: null,
  revision: 1,
  ...over,
});
const answer = (id: string, point: number): EvaluationAnswer => ({
  id,
  tenantId: TN,
  evaluationId: 'ev_eval0001',
  classId: 'cl_tclass1',
  values: { q1: point },
});
const text = (id: string, body: string): EvaluationComment => ({
  id,
  tenantId: TN,
  evaluationId: 'ev_eval0001',
  classId: 'cl_tclass1',
  unitId: null,
  questionId: 'q2',
  body,
  status: 'pending',
  reviewedBy: null,
  reviewedAt: null,
});

export function schoolReportsContract(name: string, make: TenancyFactory): void {
  describe(`SchoolReportsStore contract: ${name}`, () => {
    test('a snapshot about learners: a manager keeps and reads it, a teacher and a learner neither', async () => {
      const run = await school(make);
      const snap = (by: string): ReportSnapshot => ({
        id: 'sn_snap0001',
        tenantId: TN,
        kind: 'attendance',
        unitId: null,
        termId: 'cp_term0001',
        table: {
          kind: 'attendance',
          unitId: null,
          termId: 'cp_term0001',
          from: '2026-09-01',
          to: '2026-12-20',
          minGroup: 5,
          columns: [],
          rows: [],
        },
        refreshedBy: by,
        refreshedAt: T0,
      });
      await assert.rejects(run('t', tx => tx.schoolReports.saveSnapshot(snap('t'))));
      await run('o', tx => tx.schoolReports.saveSnapshot(snap('o')));
      await run('o', tx => tx.schoolReports.saveSnapshot({ ...snap('o'), id: 'sn_snap0002', refreshedAt: T0 + 1 }));
      const got = await run('o', tx => tx.schoolReports.snapshot(TN, 'attendance', null, 'cp_term0001'));
      assert.equal(got?.id, 'sn_snap0002', 'refreshing replaces it');
      assert.equal(got.table.kind, 'attendance');
      assert.equal(await run('t', tx => tx.schoolReports.snapshot(TN, 'attendance', null, 'cp_term0001')), null);
      assert.equal(await run('l', tx => tx.schoolReports.snapshotById(TN, 'sn_snap0002')), null);
    });

    test('questionnaires: a manager writes them at their revision; the staff read them, learners not', async () => {
      const run = await school(make);
      await assert.rejects(run('t', tx => tx.schoolReports.saveForm(form('evf_form0001', 't'), 0)));
      assert.equal(await run('o', tx => tx.schoolReports.saveForm(form('evf_form0001', 'o'), 0)), true);
      assert.equal(await run('o', tx => tx.schoolReports.saveForm(form('evf_form0001', 'o'), 0)), false, 'one id once');
      assert.equal(await run('o', tx => tx.schoolReports.saveForm({ ...form('evf_form0001', 'o'), title: 'Term' }, 1)), true);
      assert.equal(await run('o', tx => tx.schoolReports.saveForm({ ...form('evf_form0001', 'o'), title: 'Again' }, 1)), false, 'stale');
      assert.equal((await run('t', tx => tx.schoolReports.form(TN, 'evf_form0001')))?.title, 'Term');
      assert.equal((await run('t', tx => tx.schoolReports.forms(TN))).length, 1);
      assert.equal(await run('l', tx => tx.schoolReports.form(TN, 'evf_form0001')), null);
    });

    test('one anonymous answer per learner; results only once closed with five answers, to the course’s teachers and the managers', async () => {
      const run = await school(make);
      await run('o', tx => tx.schoolReports.saveForm(form('evf_form0001', 'o'), 0));
      await assert.rejects(
        run('t', tx => tx.schoolReports.addEvaluation(evaluation('ev_eval0001', 't'))),
        'a teacher opens none',
      );
      await run('o', tx => tx.schoolReports.addEvaluation(evaluation('ev_eval0001', 'o')));
      assert.ok(await run('l', tx => tx.schoolReports.evaluation(TN, 'ev_eval0001')), 'its class reads it');
      assert.equal(await run('m', tx => tx.schoolReports.evaluation(TN, 'ev_eval0001')), null, 'another class not');
      // the evaluations a person may read (phase-4 review S1-15): the class's learner and the manager list it, by class too;
      // a learner of another class and another tenant's id list nothing
      assert.deepEqual(
        (await run('l', tx => tx.schoolReports.evaluations(TN, {}))).map(e => e.id),
        ['ev_eval0001'],
      );
      assert.deepEqual(
        (await run('o', tx => tx.schoolReports.evaluations(TN, { classIds: ['cl_tclass1'] }))).map(e => e.id),
        ['ev_eval0001'],
      );
      assert.deepEqual(await run('o', tx => tx.schoolReports.evaluations(TN, { classIds: ['cl_nothere1'] })), []);
      assert.equal((await run('o', tx => tx.schoolReports.evaluations(TN, { formId: 'evf_form0001' }))).length, 1);
      assert.deepEqual(await run('m', tx => tx.schoolReports.evaluations(TN, {})), [], 'another class');
      assert.deepEqual(await run('o', tx => tx.schoolReports.evaluations('tn_other01', {})), [], 'another tenant');
      assert.equal(await run('l', tx => tx.schoolReports.answered(TN, 'ev_eval0001')), false);
      assert.equal(
        await run('l', tx => tx.schoolReports.submit(TN, 'ev_eval0001', answer('eva_a000001', 4), [text('evc_c000001', 'More examples')])),
        'ok',
      );
      assert.equal(await run('l', tx => tx.schoolReports.answered(TN, 'ev_eval0001')), true);
      assert.equal(await run('l2', tx => tx.schoolReports.answered(TN, 'ev_eval0001')), false, 'the ledger is each one’s own');
      assert.equal(await run('l', tx => tx.schoolReports.submit(TN, 'ev_eval0001', answer('eva_a000002', 1), [])), 'answered', 'once');
      await assert.rejects(
        run('m', tx => tx.schoolReports.submit(TN, 'ev_eval0001', answer('eva_a000003', 1), [])),
        'not their class',
      );
      for (const [i, p] of LEARNERS.slice(1, 4).entries())
        assert.equal(await run(p, tx => tx.schoolReports.submit(TN, 'ev_eval0001', answer(`eva_b00000${String(i)}`, 5), [])), 'ok');
      assert.equal(await run('t', tx => tx.schoolReports.answerCount(TN, 'ev_eval0001')), 4, 'its teacher counts the answers');
      assert.equal(await run('u', tx => tx.schoolReports.answerCount(TN, 'ev_eval0001')), null, 'another teacher not');
      const later = T0 + 30 * 86_400_000;
      assert.deepEqual(await run('t', tx => tx.schoolReports.shownAnswers(TN, 'ev_eval0001', later)), [], 'four answers: nothing');
      assert.equal(await run('l5', tx => tx.schoolReports.submit(TN, 'ev_eval0001', answer('eva_c000001', 3), [])), 'ok');
      assert.deepEqual(await run('t', tx => tx.schoolReports.shownAnswers(TN, 'ev_eval0001', T0 + 1)), [], 'open: nothing');
      const shown = await run('t', tx => tx.schoolReports.shownAnswers(TN, 'ev_eval0001', later));
      assert.equal(shown.length, 5, 'closed by its window with five answers: shown');
      assert.deepEqual(shown.map(a => a.values['q1']).sort(), [3, 4, 5, 5, 5]);
      assert.ok(!shown.some(a => a.id === 'eva_a000001'), 'no answer’s id comes out');
      assert.equal((await run('o', tx => tx.schoolReports.shownAnswers(TN, 'ev_eval0001', later))).length, 5, 'the manager too');
      assert.deepEqual(await run('u', tx => tx.schoolReports.shownAnswers(TN, 'ev_eval0001', later)), [], 'another teacher not');
      assert.deepEqual(await run('l', tx => tx.schoolReports.shownAnswers(TN, 'ev_eval0001', later)), [], 'a learner not');

      // texts: a manager reviews them once; the teacher reads the approved ones once shown
      assert.equal(
        (await run('t', tx => tx.schoolReports.comments(TN, { evaluationId: 'ev_eval0001' }))).length,
        0,
        'not the teacher’s to review',
      );
      const pending = await run('o', tx => tx.schoolReports.comments(TN, { status: 'pending' }));
      assert.deepEqual(
        pending.map(c => c.body),
        ['More examples'],
      );
      assert.deepEqual(await run('t', tx => tx.schoolReports.shownComments(TN, 'ev_eval0001', later)), [], 'pending: unseen');
      assert.equal(await run('t', tx => tx.schoolReports.reviewComment(TN, 'evc_c000001', 'approved', 't', T0 + 5)), false);
      assert.equal(await run('o', tx => tx.schoolReports.reviewComment(TN, 'evc_c000001', 'approved', 'o', T0 + 5)), true);
      assert.equal(await run('o', tx => tx.schoolReports.reviewComment(TN, 'evc_c000001', 'rejected', 'o', T0 + 6)), false, 'once');
      assert.deepEqual(
        (await run('t', tx => tx.schoolReports.shownComments(TN, 'ev_eval0001', later))).map(c => c.body),
        ['More examples'],
      );
    });

    test('closing: once, by a manager; then no answer is taken', async () => {
      const run = await school(make);
      await run('o', tx => tx.schoolReports.saveForm(form('evf_form0001', 'o'), 0));
      await run('o', tx => tx.schoolReports.addEvaluation(evaluation('ev_eval0001', 'o')));
      const e = await run('o', tx => tx.schoolReports.evaluation(TN, 'ev_eval0001'));
      assert.ok(e);
      const closed = { ...e, status: 'closed' as const, closedBy: 'o', closedAt: T0 + 10 };
      assert.equal(await run('t', tx => tx.schoolReports.saveEvaluation({ ...closed, closedBy: 't' }, 1)), false, 'not the teacher');
      assert.equal(await run('o', tx => tx.schoolReports.saveEvaluation(closed, 1)), true);
      assert.equal(await run('o', tx => tx.schoolReports.saveEvaluation(closed, 2)), false, 'a closed one never changes');
      assert.equal(await run('l', tx => tx.schoolReports.submit(TN, 'ev_eval0001', answer('eva_a000001', 4), [])), 'closed');
      assert.equal(await run('l', tx => tx.schoolReports.answered(TN, 'ev_eval0001')), false);
    });

    test('export receipts: written in one’s own name; read by them and the managers', async () => {
      const run = await school(make);
      const receipt = (id: string, by: string): ExportReceipt => ({
        id,
        tenantId: TN,
        kind: 'report_csv',
        params: { report: 'attendance', termId: 'cp_term0001' },
        snapshotId: null,
        rows: 3,
        sha256: 'a'.repeat(64),
        requestedBy: by,
        requestedAt: T0,
      });
      await assert.rejects(
        run('t', tx => tx.schoolReports.addExport(receipt('xp_exp00001', 'o'))),
        'not in another’s name',
      );
      await assert.rejects(
        run('l', tx => tx.schoolReports.addExport(receipt('xp_exp00001', 'l'))),
        'a learner exports nothing',
      );
      await run('t', tx => tx.schoolReports.addExport(receipt('xp_exp00001', 't')));
      await run('o', tx => tx.schoolReports.addExport({ ...receipt('xp_exp00002', 'o'), requestedAt: T0 + 1 }));
      assert.deepEqual(
        (await run('o', tx => tx.schoolReports.exports(TN, 10))).map(r => r.id),
        ['xp_exp00002', 'xp_exp00001'],
      );
      assert.deepEqual(
        (await run('t', tx => tx.schoolReports.exports(TN, 10))).map(r => r.id),
        ['xp_exp00001'],
      );
      // of one kind (U1-QA's history of quality-assurance packs)
      await run('o', tx => tx.schoolReports.addExport({ ...receipt('xp_exp00003', 'o'), kind: 'qa_pack', requestedAt: T0 + 2 }));
      assert.deepEqual(
        (await run('o', tx => tx.schoolReports.exports(TN, 10, 'qa_pack'))).map(r => r.id),
        ['xp_exp00003'],
      );
      assert.deepEqual(
        (await run('o', tx => tx.schoolReports.exports(TN, 10, 'report_csv'))).map(r => r.id),
        ['xp_exp00002', 'xp_exp00001'],
      );
      assert.equal(await run('u', tx => tx.schoolReports.exportReceipt(TN, 'xp_exp00001')), null);
      assert.equal((await run('o', tx => tx.schoolReports.exportReceipt(TN, 'xp_exp00001')))?.params['report'], 'attendance');
    });
  });
}

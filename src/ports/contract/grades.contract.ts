/// <reference types="node" />
/**
 * The GradesStore and PortfolioStore contracts (plan S1-GRD, docs/adr/091): every adapter passes them, with the same
 * answers as cloud/sql/institutions/055_grades_reports.sql and the generated policies. The grade rules written by the
 * managers, read by the staff; reviews of early warnings kept by the class's staff and read by nobody else; progress
 * reports read by the learner and the guardians they went to once sent, and never changed after; normalisation runs whose
 * marks copy their entries' raw scores, one in force per entry, only reverted; a portfolio's pieces read as their learner
 * chooses, commented on by whoever may see the learner. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { GradeEntry } from '../../contracts/gradebook.ts';
import {
  DEFAULT_THRESHOLDS,
  type NormalisationRun,
  type NormalisedMark,
  type PortfolioPiece,
  type ProgressReport,
  type WarningReview,
} from '../../contracts/grades.ts';
import type { TenancyFactory } from './tenancy.contract.ts';
import { T0, TN } from './assignments.contract.ts';
import { gradeSchool } from './gradebook.contract.ts';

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
const review = (id: string, by: string): WarningReview => ({
  id,
  tenantId: TN,
  classId: 'cl_tclass1',
  learnerId: 'l',
  signals: [{ kind: 'absences', key: 'inst.grades.signal.absences', params: { count: 3, threshold: 3 }, refs: [] }],
  decision: 'act',
  action: 'talk_with_learner',
  note: '',
  reviewedBy: by,
  reviewedAt: T0 + 5000,
});
const report = (id: string, by: string, over: Partial<ProgressReport> = {}): ProgressReport => ({
  id,
  tenantId: TN,
  classId: 'cl_tclass1',
  learnerId: 'l',
  periodLabel: 'Autumn',
  periodFrom: T0,
  periodTo: T0 + 90 * 86_400_000,
  facts: {
    scale: 'gr20',
    final: null,
    finalLabel: null,
    passes: null,
    categories: [],
    outcomes: { reached: 0, total: 0 },
    attendance: { lessons: 0, present: 0, late: 0, absent: 0, excused: 0, rate: null },
    work: { due: 0, handedIn: 0, late: 0, missing: 0, excused: 0 },
  },
  comment: '',
  aiDrafted: false,
  status: 'draft',
  recipients: [],
  createdBy: by,
  createdAt: T0,
  updatedBy: by,
  updatedAt: T0,
  approvedBy: null,
  approvedAt: null,
  sentBy: null,
  sentAt: null,
  revision: 1,
  ...over,
});
const run = (id: string, by: string): NormalisationRun => ({
  id,
  tenantId: TN,
  scope: { classIds: ['cl_tclass1'], category: 'tests', assignmentId: null, from: T0, to: T0 + 86_400_000 },
  method: 'z',
  params: {},
  summary: { n: 1, mean: 5000, sd: 0, adjustedN: 1, adjustedMean: 5000, adjustedSd: 0, clipped: 0, warnings: [] },
  status: 'active',
  appliedBy: by,
  appliedAt: T0 + 9000,
  revertedBy: null,
  revertedAt: null,
  revertReason: '',
});
const mark = (runId: string, entryId: string, learnerId: string, raw: number, by: string): NormalisedMark => ({
  runId,
  tenantId: TN,
  classId: 'cl_tclass1',
  entryId,
  learnerId,
  raw,
  adjusted: 6000,
  value: 1,
  status: 'active',
  appliedBy: by,
});
const piece = (id: string, over: Partial<PortfolioPiece> = {}): PortfolioPiece => ({
  id,
  tenantId: TN,
  learnerId: 'l',
  kind: 'project',
  classId: null,
  refId: null,
  title: 'My bridge',
  note: '',
  url: 'https://example.org/bridge',
  outcomes: ['design'],
  takenAt: T0 + 100,
  visibility: 'self',
  starred: false,
  createdAt: T0 + 100,
  updatedAt: T0 + 100,
  revision: 1,
  ...over,
});

export function gradesContract(name: string, make: TenancyFactory): void {
  describe(`GradesStore contract: ${name}`, () => {
    // o owns the school; t teaches cl_tclass1 (learner l, guardian g); u teaches cl_uclass1 (learner m)
    test('grade rules: the managers write the school’s, at their revision; the staff read them, learners not', async () => {
      const r = await gradeSchool(make);
      const rules = { tenantId: TN, unitId: null, warnings: DEFAULT_THRESHOLDS, normalisers: 'assessors' as const, setAt: T0, revision: 1 };
      await assert.rejects(
        r('t', tx => tx.grades.saveRules({ ...rules, setBy: 't' }, 0)).then(ok => {
          assert.ok(ok);
        }),
        'a teacher sets none',
      );
      assert.equal(await r('o', tx => tx.grades.saveRules({ ...rules, setBy: 'o' }, 0)), true);
      assert.equal(await r('o', tx => tx.grades.saveRules({ ...rules, setBy: 'o' }, 0)), false, 'one each');
      assert.equal(await r('o', tx => tx.grades.saveRules({ ...rules, normalisers: 'managers', setBy: 'o' }, 1)), true);
      assert.equal(await r('o', tx => tx.grades.saveRules({ ...rules, setBy: 'o' }, 1)), false, 'moved on');
      const read = await r('t', tx => tx.grades.rules(TN));
      assert.deepEqual(
        read.map(x => [x.unitId, x.normalisers, x.revision]),
        [[null, 'managers', 2]],
      );
      assert.deepEqual(await r('l', tx => tx.grades.rules(TN)), []);
    });

    test('reviews of early warnings: kept by the class’s staff in their name, read by nobody else', async () => {
      const r = await gradeSchool(make);
      await r('t', tx => tx.grades.addReview(review('wr_review001', 't')));
      await assert.rejects(
        r('u', tx => tx.grades.addReview(review('wr_review002', 'u'))),
        'not their class',
      );
      await assert.rejects(
        r('t', tx => tx.grades.addReview(review('wr_review003', 'o'))),
        'not in another’s name',
      );
      await r('o', tx => tx.grades.addReview({ ...review('wr_review004', 'o'), decision: 'seen', action: null, reviewedAt: T0 + 6000 }));
      assert.deepEqual(
        (await r('t', tx => tx.grades.reviews(TN, 'cl_tclass1', 'l'))).map(x => x.id),
        ['wr_review004', 'wr_review001'],
      );
      for (const who of ['l', 'g', 'u', 'm']) assert.deepEqual(await r(who, tx => tx.grades.reviews(TN, 'cl_tclass1', null)), [], who);
    });

    test('progress reports: the staff’s until sent; then the learner’s and its guardians’, never changed', async () => {
      const r = await gradeSchool(make);
      await r('t', tx => tx.grades.addReports([report('pr_report001', 't')]));
      await assert.rejects(
        r('t', tx => tx.grades.addReports([report('pr_report002', 't')])),
        'one a period',
      );
      await assert.rejects(r('u', tx => tx.grades.addReports([report('pr_report003', 'u', { periodLabel: 'x', periodFrom: T0 + 1 })])));
      assert.equal(await r('l', tx => tx.grades.report(TN, 'pr_report001')), null, 'a draft is the staff’s');
      assert.equal(await r('g', tx => tx.grades.report(TN, 'pr_report001')), null);
      assert.deepEqual(await r('t', tx => tx.grades.reportRecipients(TN, 'l')), ['g']);
      assert.deepEqual(await r('u', tx => tx.grades.reportRecipients(TN, 'l')), [], 'only who writes their reports asks');
      const was = await r('t', tx => tx.grades.report(TN, 'pr_report001'));
      assert.ok(was);
      const sent = {
        ...was,
        comment: 'Well done.',
        status: 'sent' as const,
        approvedBy: 't',
        approvedAt: T0 + 10,
        sentBy: 't',
        sentAt: T0 + 20,
        recipients: ['g'],
      };
      assert.equal(await r('t', tx => tx.grades.saveReport(sent, 2)), false, 'moved on');
      assert.equal(await r('t', tx => tx.grades.saveReport(sent, 1)), true);
      assert.equal((await r('l', tx => tx.grades.report(TN, 'pr_report001')))?.comment, 'Well done.');
      assert.equal((await r('g', tx => tx.grades.reports(TN, { learnerId: 'l' }))).length, 1);
      assert.equal(await r('m', tx => tx.grades.report(TN, 'pr_report001')), null);
      const again = await r('t', tx => tx.grades.saveReport({ ...sent, comment: 'Changed.' }, 2)).catch(() => false);
      assert.equal(again, false, 'a sent report never changes');
      assert.equal((await r('t', tx => tx.grades.report(TN, 'pr_report001')))?.comment, 'Well done.');
    });

    test('normalisation: marks copy their entries’ raw scores, one in force per entry, only reverted; raw entries stay', async () => {
      const r = await gradeSchool(make);
      await r('t', tx => tx.gradebook.record(entry('ge_norm00001', 'l', 4000)));
      await assert.rejects(
        r('t', tx => tx.grades.addRun(run('nr_wrongraw1', 't'), [mark('nr_wrongraw1', 'ge_norm00001', 'l', 4100, 't')])),
        'the raw is the entry’s',
      );
      await r('t', tx => tx.grades.addRun(run('nr_first0001', 't'), [mark('nr_first0001', 'ge_norm00001', 'l', 4000, 't')]));
      await assert.rejects(
        r('t', tx => tx.grades.addRun(run('nr_second001', 't'), [mark('nr_second001', 'ge_norm00001', 'l', 4000, 't')])),
        'one in force',
      );
      assert.equal((await r('l', tx => tx.grades.marks(TN, { active: true }))).length, 1, 'the learner reads theirs');
      assert.equal((await r('g', tx => tx.grades.marks(TN, { learnerId: 'l' }))).length, 1);
      assert.equal((await r('m', tx => tx.grades.marks(TN, {}))).length, 0);
      assert.equal(await r('l', tx => tx.grades.run(TN, 'nr_first0001')), null, 'runs are the staff’s');
      assert.deepEqual(
        (await r('u', tx => tx.grades.runs(TN, 'cl_tclass1'))).map(x => x.id),
        ['nr_first0001'],
      );
      assert.equal(await r('t', tx => tx.grades.revertRun(TN, 'nr_first0001', 't', T0 + 20_000, 'wrong group')), true);
      assert.equal(await r('t', tx => tx.grades.revertRun(TN, 'nr_first0001', 't', T0 + 30_000, 'again')), false, 'once');
      const back = await r('t', tx => tx.grades.run(TN, 'nr_first0001'));
      assert.equal(back?.status, 'reverted');
      assert.equal(back.revertReason, 'wrong group');
      assert.equal((await r('t', tx => tx.grades.marks(TN, { active: true }))).length, 0);
      assert.equal((await r('t', tx => tx.grades.marks(TN, { runId: 'nr_first0001' })))[0]?.status, 'reverted');
      await r('t', tx => tx.grades.addRun(run('nr_second001', 't'), [mark('nr_second001', 'ge_norm00001', 'l', 4000, 't')]));
      const raw = await r('t', tx => tx.gradebook.entries('cl_tclass1', 'l'));
      assert.deepEqual(
        raw.map(e => [e.id, e.score]),
        [['ge_norm00001', 4000]],
        'the raw entry never changes',
      );
    });
  });

  describe(`PortfolioStore contract: ${name}`, () => {
    test('a learner keeps their pieces; the school reads what is shown to it, the family what is shown to them', async () => {
      const r = await gradeSchool(make);
      await assert.rejects(
        r('t', tx => tx.portfolio.addPiece(piece('pf_bystaff01', { learnerId: 'l' }))),
        'the learner’s own',
      );
      await r('l', tx => tx.portfolio.addPiece(piece('pf_self00001')));
      await r('l', tx => tx.portfolio.addPiece(piece('pf_school001', { visibility: 'school', takenAt: T0 + 200 })));
      await r('l', tx => tx.portfolio.addPiece(piece('pf_family001', { visibility: 'family', takenAt: T0 + 300 })));
      const ids = async (who: string) => (await r(who, tx => tx.portfolio.pieces(TN, 'l'))).map(p => p.id);
      assert.deepEqual(await ids('l'), ['pf_family001', 'pf_school001', 'pf_self00001']);
      assert.deepEqual(await ids('t'), ['pf_family001', 'pf_school001']);
      assert.deepEqual(await ids('o'), ['pf_family001', 'pf_school001']);
      assert.deepEqual(await ids('g'), ['pf_family001']);
      assert.deepEqual(await ids('u'), []);
      assert.deepEqual(await ids('m'), []);
      const p = await r('l', tx => tx.portfolio.piece(TN, 'pf_self00001'));
      assert.ok(p);
      assert.equal(await r('l', tx => tx.portfolio.savePiece({ ...p, starred: true }, 2)), false, 'moved on');
      assert.equal(await r('l', tx => tx.portfolio.savePiece({ ...p, starred: true }, 1)), true);
      assert.equal((await r('l', tx => tx.portfolio.piece(TN, 'pf_self00001')))?.revision, 2);
      assert.equal(await r('t', tx => tx.portfolio.removePiece(TN, 'pf_school001')), false, 'not theirs to remove');
    });

    test('comments: by whoever may see the learner, on what the school sees; gone with their piece', async () => {
      const r = await gradeSchool(make);
      await r('l', tx => tx.portfolio.addPiece(piece('pf_self00001')));
      await r('l', tx => tx.portfolio.addPiece(piece('pf_school001', { visibility: 'school' })));
      const c = (id: string, pieceId: string, by: string) => ({
        id,
        tenantId: TN,
        pieceId,
        learnerId: 'l',
        authorId: by,
        body: 'Nice work.',
        createdAt: T0 + 500,
      });
      await r('t', tx => tx.portfolio.addComment(c('pc_comment01', 'pf_school001', 't')));
      await assert.rejects(
        r('t', tx => tx.portfolio.addComment(c('pc_comment02', 'pf_self00001', 't'))),
        'hidden',
      );
      await assert.rejects(
        r('u', tx => tx.portfolio.addComment(c('pc_comment03', 'pf_school001', 'u'))),
        'not their learner',
      );
      await assert.rejects(
        r('t', tx => tx.portfolio.addComment(c('pc_comment04', 'pf_school001', 'o'))),
        'not in another’s name',
      );
      assert.deepEqual(
        (await r('l', tx => tx.portfolio.comments(TN, 'l'))).map(x => x.id),
        ['pc_comment01'],
      );
      assert.deepEqual(await r('u', tx => tx.portfolio.comments(TN, 'l')), []);
      assert.equal(await r('l', tx => tx.portfolio.removePiece(TN, 'pf_school001')), true);
      assert.deepEqual(await r('t', tx => tx.portfolio.comments(TN, 'l')), []);
    });
  });
}

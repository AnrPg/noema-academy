/// <reference types="node" />
/**
 * The ExamDiagnosisStore contract and the contract of the narrow port of an exam's final results (plan LX-EXAM,
 * docs/adr/090): every adapter passes it, with the same answers as cloud/sql/institutions/054_exam_diagnosis.sql and the
 * generated policies. The map and every draft are the exam's staff's; a learner reads their own diagnosis, a guardian their
 * ward's, only once approved; another teacher nothing of a class they do not teach; changes compare and swap on the
 * revision. examFinalResults reads S1-ASM's sittings, variants, item versions and the sheet `exam` (never the oral check)
 * with S1-MARK's extension, and nothing is final without it. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Role } from '../../contracts/tenancy.ts';
import type { DiagnosisMap, LearnerDiagnosis } from '../../contracts/exam-diagnosis.ts';
import { DEFAULT_DELIVERY, type Exam, type ExamPlan, type ItemContent, type Sitting, type Variant } from '../../contracts/exams.ts';
import type { FinalResultsSource, MarkingExtension } from '../exam-results.ts';
import type { TenancyUnitOfWork } from '../tenancy.ts';
import { sampleTenant } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 26, 9);
const TN = 'tn_diag0001';
const CL = 'cl_diagt001';
const EX = 'ex_diag00001';

export type ExamDiagnosisFactory = () => Promise<TenancyUnitOfWork> | TenancyUnitOfWork;
/** the adapter of the final results under test (src/adapters/exam-results/final-results.ts), given S1-MARK's extension */
export type FinalResultsFactory = (marking: MarkingExtension | null) => FinalResultsSource;

const exam = (id: string, kind: Exam['kind']): Exam => ({
  id,
  tenantId: TN,
  termId: 'cp_diagterm1',
  classId: CL,
  unitId: null,
  title: 'Fractions',
  kind,
  measures: ['calculation'],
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
});
const plan = (examId: string, rubric: ExamPlan['rubric'] = []): ExamPlan => ({
  tenantId: TN,
  examId,
  classId: CL,
  unitId: null,
  blueprint: null,
  delivery: DEFAULT_DELIVERY,
  rubric,
  seed: 'seed-0001',
  generation: 1,
  updatedBy: 't',
  updatedAt: T0,
  revision: 1,
});
const content = (kind: ItemContent['kind'], outcomes: string[]): ItemContent => ({
  kind,
  stem: 'Add 1/2 and 1/3.',
  options: kind === 'choice' ? ['5/6', '2/5', '1/5'] : [],
  key: kind === 'choice' ? '0' : '5/6',
  points: 2,
  outcomes,
  levels: [{ dimension: 'cognitive-process', value: 'apply' }],
  difficulty: 2,
  params: [],
  tags: [],
});
const sitting = (examId: string, learnerId: string, over: Partial<Sitting> = {}): Sitting => ({
  tenantId: TN,
  examId,
  classId: CL,
  unitId: null,
  learnerId,
  variantId: null,
  minutes: 45,
  roomId: null,
  accommodationsSealed: null,
  accommodated: false,
  comparable: true,
  pending: false,
  oralCheck: false,
  status: 'done',
  oralStartedAt: T0,
  updatedBy: 't',
  updatedAt: T0,
  revision: 1,
  ...over,
});
const map = (by: string, over: Partial<DiagnosisMap> = {}): DiagnosisMap => ({
  tenantId: TN,
  examId: EX,
  classId: CL,
  unitId: null,
  distractors: [{ itemId: 'xi_diagit01', version: 1, option: 1, misconception: 'adds-denominators', subtype: null }],
  criteria: [],
  updatedBy: by,
  updatedAt: T0,
  revision: 1,
  ...over,
});
const diagnosis = (learnerId: string, by: string, over: Partial<LearnerDiagnosis> = {}): LearnerDiagnosis => ({
  tenantId: TN,
  examId: EX,
  classId: CL,
  unitId: null,
  learnerId,
  finalisedAt: T0,
  round: 1,
  comparable: true,
  outcomes: [
    {
      outcomeId: 'lo_diagout1',
      independent: { points: 2, max: 4, pieces: 2 },
      supported: null,
      state: 'developing',
      misconceptions: [],
      nextStep: 'practise',
    },
  ],
  criteria: [],
  status: 'draft',
  note: null,
  computedBy: by,
  computedAt: T0,
  approvedBy: null,
  approvedAt: null,
  updatedBy: by,
  updatedAt: T0,
  revision: 1,
  ...over,
});

export function examDiagnosisContract(name: string, make: ExamDiagnosisFactory, examFinalResults: FinalResultsFactory): void {
  describe(`ExamDiagnosisStore contract: ${name}`, () => {
    // o owns the school; t teaches class T (learners l, with guardian g, and a); u teaches no class of it
    async function school() {
      const run = await make();
      const s = sampleTenant(TN, 'o', { kind: 'school', structure: 'units' });
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      const members: [string, Role][] = [
        ['t', 'teacher'],
        ['u', 'teacher'],
        ['l', 'learner'],
        ['a', 'learner'],
        ['g', 'guardian'],
      ];
      for (const [personId, role] of members)
        await run('o', tx =>
          tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      await run('t', tx =>
        tx.classroom.createSpace({ id: CL, tenantId: TN, title: 'Class T', unitId: null, createdBy: 't', createdAt: T0 }),
      );
      await run('t', tx =>
        tx.enrolment.createInvitation({
          id: 'iv_diagt001',
          tenantId: TN,
          code: 'DGHJKMNP',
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
      await run('l', tx => tx.enrolment.accept('DGHJKMNP', 'en_diagl01', T0 + 1));
      await run('a', tx => tx.enrolment.accept('DGHJKMNP', 'en_diaga01', T0 + 1));
      await run('o', tx =>
        tx.access.addRelation({ tenantId: TN, subjectId: 'g', relation: 'guardian_of', objectId: 'l', createdBy: 'o', createdAt: T0 }),
      );
      await run('t', tx => tx.exams.createExam(exam(EX, 'written'), plan(EX)));
      await run('t', tx => tx.exams.createExam(exam('ex_diag00002', 'written'), plan('ex_diag00002')));
      return run;
    }

    test('the map: the exam’s staff keep it, nobody else reads or writes it; a stale revision answers false', async () => {
      const run = await school();
      assert.equal(await run('t', tx => tx.examDiagnosis.map(TN, EX)), null);
      assert.equal(await run('t', tx => tx.examDiagnosis.saveMap(map('t'), 0)), true);
      assert.equal(await run('t', tx => tx.examDiagnosis.saveMap(map('t'), 0)), false, 'one map an exam');
      assert.deepEqual(
        (await run('t', tx => tx.examDiagnosis.map(TN, EX)))?.distractors.map(d => d.misconception),
        ['adds-denominators'],
      );
      assert.equal(await run('l', tx => tx.examDiagnosis.map(TN, EX)), null);
      assert.equal(await run('u', tx => tx.examDiagnosis.map(TN, EX)), null);
      assert.equal((await run('o', tx => tx.examDiagnosis.map(TN, EX)))?.examId, EX, 'a manager reads it');
      await assert.rejects(run('u', tx => tx.examDiagnosis.saveMap(map('u', { examId: 'ex_diag00002' }), 0)));
      assert.equal(await run('u', tx => tx.examDiagnosis.saveMap(map('u', { revision: 2 }), 1)), false);
      assert.equal(
        await run('t', tx =>
          tx.examDiagnosis.saveMap(map('t', { criteria: [{ criterion: 'c1', outcomes: ['lo_diagout1'] }], revision: 2 }), 1),
        ),
        true,
      );
      assert.equal(await run('t', tx => tx.examDiagnosis.saveMap(map('t', { revision: 2 }), 1)), false, 'stale');
      const m = await run('t', tx => tx.examDiagnosis.map(TN, EX));
      assert.equal(m?.revision, 2);
      assert.deepEqual(m.criteria, [{ criterion: 'c1', outcomes: ['lo_diagout1'] }]);
    });

    test('diagnoses: a draft is the staff’s; approved, the learner reads their own and a guardian their ward’s', async () => {
      const run = await school();
      await assert.rejects(run('l', tx => tx.examDiagnosis.saveDiagnosis(diagnosis('l', 'l'), 0)));
      await assert.rejects(run('u', tx => tx.examDiagnosis.saveDiagnosis(diagnosis('l', 'u'), 0)));
      assert.equal(await run('t', tx => tx.examDiagnosis.saveDiagnosis(diagnosis('l', 't'), 0)), true);
      assert.equal(await run('t', tx => tx.examDiagnosis.saveDiagnosis(diagnosis('a', 't'), 0)), true);
      assert.equal(await run('t', tx => tx.examDiagnosis.saveDiagnosis(diagnosis('a', 't'), 0)), false, 'one a learner');
      assert.deepEqual(
        (await run('t', tx => tx.examDiagnosis.diagnoses(TN, EX))).map(x => [x.learnerId, x.status]),
        [
          ['a', 'draft'],
          ['l', 'draft'],
        ],
      );
      assert.equal(await run('l', tx => tx.examDiagnosis.diagnosis(TN, EX, 'l')), null, 'a draft is not the learner’s');
      assert.equal(await run('g', tx => tx.examDiagnosis.diagnosis(TN, EX, 'l')), null);
      assert.deepEqual(await run('u', tx => tx.examDiagnosis.diagnoses(TN, EX)), []);
      assert.equal(
        await run('l', tx =>
          tx.examDiagnosis.saveDiagnosis(diagnosis('l', 'l', { status: 'approved', approvedBy: 'l', approvedAt: T0 }), 1),
        ),
        false,
      );
      const approved = diagnosis('l', 't', { status: 'approved', approvedBy: 't', approvedAt: T0 + 5, note: 'Well done', revision: 2 });
      assert.equal(await run('t', tx => tx.examDiagnosis.saveDiagnosis(approved, 1)), true);
      assert.equal(await run('t', tx => tx.examDiagnosis.saveDiagnosis(approved, 1)), false, 'stale');
      const mine = await run('l', tx => tx.examDiagnosis.diagnosis(TN, EX, 'l'));
      assert.equal(mine?.status, 'approved');
      assert.equal(mine.note, 'Well done');
      assert.equal(mine.approvedAt, T0 + 5);
      assert.deepEqual(mine.outcomes[0]?.independent, { points: 2, max: 4, pieces: 2 });
      assert.equal((await run('g', tx => tx.examDiagnosis.diagnosis(TN, EX, 'l')))?.learnerId, 'l');
      assert.deepEqual(
        (await run('l', tx => tx.examDiagnosis.diagnoses(TN, EX))).map(x => x.learnerId),
        ['l'],
      );
      assert.deepEqual(
        (await run('g', tx => tx.examDiagnosis.diagnosesOf(TN, 'l'))).map(x => x.examId),
        [EX],
      );
      assert.deepEqual(await run('a', tx => tx.examDiagnosis.diagnosesOf(TN, 'l')), []);
      assert.equal(await run('a', tx => tx.examDiagnosis.diagnosis(TN, EX, 'a')), null, 'a’s is still a draft');
    });
  });

  describe(`FinalResultsSource over S1-ASM: ${name}`, () => {
    const ext = (round: number | null): MarkingExtension => ({
      finalisation: () => Promise.resolve(round === null ? null : { finalisedAt: T0 + 100, finalisedBy: 't', round }),
      regradedAfter: (_tx, _tenant, _exam, learnerId, since) => Promise.resolve(learnerId === 'l' && since < T0 + 100),
      written: () =>
        Promise.resolve([
          { learnerId: 'l', itemId: 'xi_diagit01', version: 1, points: 0, choice: 1, supported: false },
          { learnerId: 'l', itemId: 'xi_diagit02', version: 1, points: 2, choice: null, supported: true },
        ]),
    });

    async function written() {
      const run = await make();
      const s = sampleTenant(TN, 'o', { kind: 'school', structure: 'units' });
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      for (const [personId, role] of [
        ['t', 'teacher'],
        ['l', 'learner'],
      ] as [string, Role][])
        await run('o', tx =>
          tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      await run('t', tx =>
        tx.classroom.createSpace({ id: CL, tenantId: TN, title: 'Class T', unitId: null, createdBy: 't', createdAt: T0 }),
      );
      const item = (id: string, kind: ItemContent['kind'], outcomes: string[]) =>
        run('t', tx =>
          tx.exams.addItem(
            {
              id,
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
            { tenantId: TN, itemId: id, version: 1, content: content(kind, outcomes), madeBy: 't', madeAt: T0 },
          ),
        );
      await item('xi_diagit01', 'choice', ['lo_diagout1']);
      await item('xi_diagit02', 'short', ['lo_diagout1', 'lo_diagout2']);
      const vi = (itemId: string, family: string) => ({
        itemId,
        version: 1,
        outcomeId: 'lo_diagout1',
        level: 'apply',
        difficulty: 2,
        points: 2,
        family,
        values: {},
        order: [2, 0, 1],
      });
      const v: Variant = {
        id: 'xv_diagvar1',
        tenantId: TN,
        examId: EX,
        classId: CL,
        unitId: null,
        generation: 1,
        number: 1,
        seed: 'seed-0001|learner|l',
        items: [vi('xi_diagit01', 'f1'), vi('xi_diagit02', 'f2')],
        difficulty: 200,
        points: 4,
        generatedBy: 't',
        generatedAt: T0,
      };
      await run('t', tx => tx.exams.createExam(exam(EX, 'written'), plan(EX)));
      await run('t', tx => tx.exams.replaceVariants(TN, EX, [v]));
      await run('t', tx => tx.exams.saveSitting(sitting(EX, 'l', { variantId: 'xv_diagvar1' }), 0));
      return run;
    }

    test('without S1-MARK nothing is final; with it, a written sitting’s items carry the final points and the option chosen', async () => {
      const run = await written();
      assert.equal(await run('t', tx => examFinalResults(null).finalisation(tx, TN, EX)), null);
      const none = await run('t', tx => examFinalResults(null).results(tx, TN, EX));
      assert.deepEqual(
        none[0]?.items.map(i => [i.position, i.itemId, i.points, i.choice]),
        [
          [1, 'xi_diagit01', null, null],
          [2, 'xi_diagit02', null, null],
        ],
      );
      const src = examFinalResults(ext(2));
      assert.deepEqual(await run('t', tx => src.finalisation(tx, TN, EX)), { finalisedAt: T0 + 100, finalisedBy: 't', round: 2 });
      // a regrade after a report was made reaches the family's view through the extension (S2-11); none without one
      assert.equal(await run('l', tx => src.regradedAfter(tx, TN, EX, 'l', T0)), true);
      assert.equal(await run('l', tx => src.regradedAfter(tx, TN, EX, 'l', T0 + 100)), false);
      assert.equal(await run('l', tx => examFinalResults(null).regradedAfter(tx, TN, EX, 'l', T0)), false);
      const [l] = await run('t', tx => src.results(tx, TN, EX));
      assert.equal(l?.learnerId, 'l');
      assert.deepEqual(
        l.items.map(i => [i.kind, i.outcomes, i.points, i.maxPoints, i.choice, i.supported, i.family]),
        [
          ['choice', ['lo_diagout1'], 0, 2, 1, false, 'f1'],
          ['short', ['lo_diagout1', 'lo_diagout2'], 2, 2, null, true, 'f2'],
        ],
      );
      assert.deepEqual(l.criteria, []);
    });

    test('an oral exam: the levels of its rubric on the sheet exam, never the oral check; an absent learner has no results', async () => {
      const run = await make();
      const s = sampleTenant(TN, 'o', { kind: 'school', structure: 'units' });
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      for (const [personId, role] of [
        ['t', 'teacher'],
        ['l', 'learner'],
        ['a', 'learner'],
      ] as [string, Role][])
        await run('o', tx =>
          tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      await run('t', tx =>
        tx.classroom.createSpace({ id: CL, tenantId: TN, title: 'Class T', unitId: null, createdBy: 't', createdAt: T0 }),
      );
      const rubric = [
        {
          id: 'fluency',
          title: 'Fluency',
          levels: [
            { id: 'low', label: 'Hesitant', points: 1, description: '' },
            { id: 'high', label: 'Fluent', points: 3, description: '' },
          ],
        },
      ];
      await run('t', tx => tx.exams.createExam(exam(EX, 'oral'), plan(EX, rubric)));
      await run('t', tx => tx.exams.saveSitting(sitting(EX, 'l'), 0));
      await run('t', tx => tx.exams.saveSitting(sitting(EX, 'a', { status: 'absent' }), 0));
      const mark = (sheet: 'exam' | 'check', criterion: string, level: string, points: number) =>
        run('t', tx =>
          tx.exams.saveMark({
            tenantId: TN,
            examId: EX,
            classId: CL,
            unitId: null,
            learnerId: 'l',
            sheet,
            criterion,
            level,
            points,
            note: '',
            markedBy: 't',
            markedAt: T0 + 10,
            recordedAt: T0 + 10,
          }),
        );
      await mark('exam', 'fluency', 'high', 3);
      await mark('check', 'explains', 'no', 0);
      const results = await run('t', tx => examFinalResults(ext(1)).results(tx, TN, EX));
      assert.deepEqual(
        results.map(r => r.learnerId),
        ['l'],
      );
      assert.deepEqual(results[0]?.criteria, [
        { criterion: 'fluency', title: 'Fluency', level: 'high', levelLabel: 'Fluent', points: 3, maxPoints: 3 },
      ]);
    });
  });
}

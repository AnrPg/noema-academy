/// <reference types="node" />
/**
 * The ExamStore contract (plan S1-ASM, docs/adr/087): every adapter passes it, with the same answers as
 * cloud/sql/institutions/051_exams.sql and the generated policies. The bank is the staff's (a learner reads no item), a
 * version is never changed and a new one follows the current; an exam's header is read by every member, its plan and
 * variants only by its staff; a learner reads their own sitting and marks, a guardian their ward's, another teacher
 * nothing of a class they do not teach; a sheet's mark given later on a device wins. `make()` gives a fresh, empty unit
 * of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClassSpace } from '../../contracts/classroom.ts';
import type { Invitation } from '../../contracts/enrolment.ts';
import type { Role } from '../../contracts/tenancy.ts';
import {
  DEFAULT_DELIVERY,
  type CriterionMark,
  type Exam,
  type ExamItem,
  type ExamItemVersion,
  type ExamPlan,
  type ItemContent,
  type Sitting,
  type Variant,
} from '../../contracts/exams.ts';
import type { TenancyUnitOfWork } from '../tenancy.ts';
import { sampleTenant } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 26, 9);
const TN = 'tn_exam001';
const CL = 'cl_examt01';

export type ExamFactory = () => Promise<TenancyUnitOfWork> | TenancyUnitOfWork;

const space = (id: string, by: string): ClassSpace => ({
  id,
  tenantId: TN,
  title: `Class ${id}`,
  unitId: null,
  createdBy: by,
  createdAt: T0,
});
const invite = (id: string, code: string, classId: string, by: string): Invitation => ({
  id,
  tenantId: TN,
  code,
  role: 'learner',
  classId,
  maxUses: 10,
  uses: 0,
  expiresAt: T0 + 86_400_000,
  status: 'active',
  createdBy: by,
  createdAt: T0,
  revokedBy: null,
  revokedAt: null,
});
const content = (stem: string, difficulty = 2): ItemContent => ({
  kind: 'short',
  stem,
  options: [],
  key: '42',
  points: 2,
  outcomes: ['lo_examout1'],
  levels: [{ dimension: 'cognitive-process', value: 'apply' }],
  difficulty,
  params: [],
  tags: [],
});
const item = (id: string, by: string, over: Partial<ExamItem> = {}): ExamItem => ({
  id,
  tenantId: TN,
  unitId: null,
  sharedWith: [],
  family: null,
  status: 'active',
  version: 1,
  createdBy: by,
  createdAt: T0,
  updatedBy: by,
  updatedAt: T0,
  ...over,
});
const version = (itemId: string, v: number, by: string, stem: string): ExamItemVersion => ({
  tenantId: TN,
  itemId,
  version: v,
  content: content(stem),
  madeBy: by,
  madeAt: T0,
});
const exam = (id: string, by: string, over: Partial<Exam> = {}): Exam => ({
  id,
  tenantId: TN,
  termId: 'cp_examterm1',
  classId: CL,
  unitId: null,
  title: 'Fractions test',
  kind: 'written',
  measures: ['calculation'],
  minutes: 45,
  day: null,
  starts: null,
  startsAt: null,
  timeZone: null,
  rooms: [],
  reservations: [],
  status: 'draft',
  createdBy: by,
  createdAt: T0,
  updatedBy: by,
  updatedAt: T0,
  revision: 1,
  ...over,
});
const plan = (examId: string, by: string): ExamPlan => ({
  tenantId: TN,
  examId,
  classId: CL,
  unitId: null,
  blueprint: null,
  delivery: DEFAULT_DELIVERY,
  rubric: [],
  seed: 'seed-0001',
  generation: 0,
  updatedBy: by,
  updatedAt: T0,
  revision: 1,
});
const variant = (id: string, examId: string, n: number, by: string): Variant => ({
  id,
  tenantId: TN,
  examId,
  classId: CL,
  unitId: null,
  generation: 1,
  number: n,
  seed: `seed-0001|learner|${String(n)}`,
  items: [],
  difficulty: 200,
  points: 0,
  generatedBy: by,
  generatedAt: T0,
});
const sitting = (examId: string, learnerId: string, by: string, over: Partial<Sitting> = {}): Sitting => ({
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
  status: 'planned',
  oralStartedAt: null,
  updatedBy: by,
  updatedAt: T0,
  revision: 1,
  ...over,
});
const mark = (examId: string, learnerId: string, by: string, level: string, at: number): CriterionMark => ({
  tenantId: TN,
  examId,
  classId: CL,
  unitId: null,
  learnerId,
  sheet: 'check',
  criterion: 'explains',
  level,
  points: level === 'yes' ? 2 : 0,
  note: '',
  markedBy: by,
  markedAt: at,
  recordedAt: T0 + 10_000,
});

export function examsContract(name: string, make: ExamFactory): void {
  describe(`ExamStore contract: ${name}`, () => {
    // o owns the school; t teaches class T (learners l, with guardian g, and a); u teaches no class of it; x is outside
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
      await run('t', tx => tx.classroom.createSpace(space(CL, 't')));
      await run('t', tx => tx.enrolment.createInvitation(invite('iv_examt01', 'CDEFGHJK', CL, 't')));
      await run('l', tx => tx.enrolment.accept('CDEFGHJK', 'en_examl1', T0 + 1));
      await run('a', tx => tx.enrolment.accept('CDEFGHJK', 'en_exama1', T0 + 1));
      await run('o', tx =>
        tx.access.addRelation({ tenantId: TN, subjectId: 'g', relation: 'guardian_of', objectId: 'l', createdBy: 'o', createdAt: T0 }),
      );
      return run;
    }

    test('the bank: the staff keep it, a learner reads no item; a new version follows the current one, never changed', async () => {
      const run = await school();
      await run('t', tx => tx.exams.addItem(item('xi_item0001', 't'), version('xi_item0001', 1, 't', 'Work out 6 × 7.')));
      await assert.rejects(run('l', tx => tx.exams.addItem(item('xi_item0002', 'l'), version('xi_item0002', 1, 'l', 'Mine'))));
      assert.deepEqual(await run('l', tx => tx.exams.bank(TN, { units: [null] })), []);
      assert.equal(await run('l', tx => tx.exams.item(TN, 'xi_item0001')), null);
      const bank = await run('u', tx => tx.exams.bank(TN, { units: [null] }));
      assert.deepEqual(
        bank.map(b => [b.item.id, b.content.stem]),
        [['xi_item0001', 'Work out 6 × 7.']],
      );
      // another teacher may not change it; its maker adds version 2; a stale version answers false
      assert.equal(
        await run('u', tx =>
          tx.exams.saveItem(item('xi_item0001', 't', { version: 2, updatedBy: 'u' }), 1, version('xi_item0001', 2, 'u', 'Theirs')),
        ),
        false,
      );
      assert.equal(
        await run('t', tx =>
          tx.exams.saveItem(item('xi_item0001', 't', { version: 2 }), 1, version('xi_item0001', 2, 't', 'Work out 7 × 8.')),
        ),
        true,
      );
      assert.equal(await run('t', tx => tx.exams.saveItem(item('xi_item0001', 't'), 1)), false);
      const vs = await run('t', tx =>
        tx.exams.itemVersions(TN, [
          { itemId: 'xi_item0001', version: 1 },
          { itemId: 'xi_item0001', version: 2 },
        ]),
      );
      assert.deepEqual(
        vs.map(v => v.content.stem),
        ['Work out 6 × 7.', 'Work out 7 × 8.'],
      );
      assert.equal((await run('t', tx => tx.exams.bank(TN, { units: [null] })))[0]?.content.stem, 'Work out 7 × 8.');
      // kept in a unit: it reaches that unit's place, and a unit it is shared with
      const unit = (id: string, parentId: string | null) => ({
        id,
        tenantId: TN,
        parentId,
        kind: parentId === null ? ('school' as const) : ('section' as const),
        name: id,
        code: null,
        classId: null,
        status: 'active' as const,
        createdBy: 'o',
        createdAt: T0,
        archivedAt: null,
        updatedAt: T0,
        revision: 1,
      });
      for (const [id, parent] of [
        ['ou_examroot1', null],
        ['ou_examunit1', 'ou_examroot1'],
        ['ou_examunit2', 'ou_examroot1'],
      ] as const)
        await run('o', tx => tx.school.createUnit(unit(id, parent)));
      await run('t', tx =>
        tx.exams.addItem(
          item('xi_item0003', 't', { unitId: 'ou_examunit1', sharedWith: ['ou_examunit2'] }),
          version('xi_item0003', 1, 't', 'Unit'),
        ),
      );
      const ids = async (units: (string | null)[]) => (await run('t', tx => tx.exams.bank(TN, { units }))).map(b => b.item.id);
      assert.deepEqual(await ids(['ou_examunit1']), ['xi_item0003']);
      assert.deepEqual(await ids(['ou_examunit2']), ['xi_item0003']);
      assert.deepEqual(await ids(['ou_examunit9']), []);
      // retired: only when asked
      await run('t', tx =>
        tx.exams.saveItem(item('xi_item0003', 't', { unitId: 'ou_examunit1', sharedWith: ['ou_examunit2'], status: 'retired' }), 1),
      );
      assert.deepEqual(await ids(['ou_examunit1']), []);
      assert.deepEqual(
        (await run('t', tx => tx.exams.bank(TN, { units: ['ou_examunit1'], retired: true }))).map(b => b.item.id),
        ['xi_item0003'],
      );
    });

    test('an exam: every member reads its header, its plan and variants only its staff; another teacher cannot change it', async () => {
      const run = await school();
      await assert.rejects(
        run('u', tx => tx.exams.createExam(exam('ex_exam0001', 'u'), plan('ex_exam0001', 'u'))),
        'not their class',
      );
      await run('t', tx => tx.exams.createExam(exam('ex_exam0001', 't'), plan('ex_exam0001', 't')));
      assert.equal((await run('l', tx => tx.exams.exam(TN, 'ex_exam0001')))?.title, 'Fractions test');
      assert.equal((await run('u', tx => tx.exams.exams(TN, { termId: 'cp_examterm1' }))).length, 1);
      assert.equal(await run('x', tx => tx.exams.exam(TN, 'ex_exam0001')), null, 'someone outside reads nothing');
      assert.equal(await run('l', tx => tx.exams.plan(TN, 'ex_exam0001')), null);
      assert.equal(await run('u', tx => tx.exams.plan(TN, 'ex_exam0001')), null);
      assert.equal((await run('o', tx => tx.exams.plan(TN, 'ex_exam0001')))?.seed, 'seed-0001');
      assert.equal(
        await run('u', tx => tx.exams.saveExam(exam('ex_exam0001', 't', { title: 'Theirs', updatedBy: 'u', revision: 2 }), 1)),
        false,
      );
      assert.equal(await run('t', tx => tx.exams.saveExam(exam('ex_exam0001', 't', { title: 'Fractions', revision: 2 }), 1)), true);
      assert.equal(await run('t', tx => tx.exams.saveExam(exam('ex_exam0001', 't', { title: 'Stale', revision: 2 }), 1)), false);
      assert.equal(await run('t', tx => tx.exams.savePlan({ ...plan('ex_exam0001', 't'), generation: 1, revision: 2 }, 1)), true);
      assert.equal((await run('t', tx => tx.exams.plan(TN, 'ex_exam0001')))?.revision, 2);
      // the list: by start, the unscheduled last; a span reads only scheduled ones
      await run('t', tx =>
        tx.exams.createExam(
          exam('ex_exam0002', 't', {
            day: '2027-03-18',
            starts: '09:00',
            startsAt: T0 + 86_400_000,
            timeZone: 'Europe/Athens',
            status: 'scheduled',
          }),
          plan('ex_exam0002', 't'),
        ),
      );
      assert.deepEqual(
        (await run('l', tx => tx.exams.exams(TN, {}))).map(e => e.id),
        ['ex_exam0002', 'ex_exam0001'],
      );
      assert.deepEqual(
        (await run('l', tx => tx.exams.exams(TN, { from: T0, to: T0 + 2 * 86_400_000, classIds: [CL] }))).map(e => e.id),
        ['ex_exam0002'],
      );
      assert.deepEqual(await run('l', tx => tx.exams.exams(TN, { kind: 'oral' })), []);
    });

    test('variants and sittings: the staff draw them; a learner reads their own sitting, a guardian their ward’s', async () => {
      const run = await school();
      await run('t', tx => tx.exams.createExam(exam('ex_exam0001', 't'), plan('ex_exam0001', 't')));
      await run('t', tx =>
        tx.exams.replaceVariants(TN, 'ex_exam0001', [
          variant('xv_var00001', 'ex_exam0001', 1, 't'),
          variant('xv_var00002', 'ex_exam0001', 2, 't'),
        ]),
      );
      await assert.rejects(run('u', tx => tx.exams.replaceVariants(TN, 'ex_exam0001', [variant('xv_var00009', 'ex_exam0001', 3, 'u')])));
      assert.deepEqual(
        (await run('t', tx => tx.exams.variants(TN, 'ex_exam0001'))).map(v => v.number),
        [1, 2],
      );
      assert.deepEqual(await run('l', tx => tx.exams.variants(TN, 'ex_exam0001')), []);
      assert.equal(await run('l', tx => tx.exams.variant(TN, 'xv_var00001')), null);
      await assert.rejects(run('u', tx => tx.exams.saveSitting(sitting('ex_exam0001', 'l', 'u'), 0)));
      assert.equal(await run('t', tx => tx.exams.saveSitting(sitting('ex_exam0001', 'l', 't', { variantId: 'xv_var00001' }), 0)), true);
      assert.equal(await run('t', tx => tx.exams.saveSitting(sitting('ex_exam0001', 'a', 't', { variantId: 'xv_var00002' }), 0)), true);
      assert.equal(await run('t', tx => tx.exams.saveSitting(sitting('ex_exam0001', 'l', 't'), 0)), false, 'one sitting a learner');
      assert.deepEqual(
        (await run('t', tx => tx.exams.sittings(TN, 'ex_exam0001'))).map(s => s.learnerId),
        ['a', 'l'],
      );
      assert.deepEqual(
        (await run('l', tx => tx.exams.sittings(TN, 'ex_exam0001'))).map(s => s.learnerId),
        ['l'],
      );
      assert.deepEqual(
        (await run('g', tx => tx.exams.sittingsOf(TN, 'l'))).map(s => s.examId),
        ['ex_exam0001'],
      );
      assert.deepEqual(await run('g', tx => tx.exams.sittingsOf(TN, 'a')), []);
      assert.deepEqual(await run('u', tx => tx.exams.sittings(TN, 'ex_exam0001')), []);
      assert.equal(await run('t', tx => tx.exams.saveSitting(sitting('ex_exam0001', 'l', 't', { minutes: 60, revision: 2 }), 1)), true);
      assert.equal(
        await run('t', tx => tx.exams.saveSitting(sitting('ex_exam0001', 'l', 't', { minutes: 70, revision: 2 }), 1)),
        false,
        'stale',
      );
      // drawing again lets the old variants go: the sittings keep everything else
      await run('t', tx => tx.exams.replaceVariants(TN, 'ex_exam0001', [variant('xv_var00003', 'ex_exam0001', 1, 't')]));
      const l = await run('t', tx => tx.exams.sitting(TN, 'ex_exam0001', 'l'));
      assert.equal(l?.variantId, null);
      assert.equal(l.minutes, 60);
    });

    test('marks of a sheet: the latest given on a device wins; the learner reads their own, another learner nothing', async () => {
      const run = await school();
      await run('t', tx => tx.exams.createExam(exam('ex_exam0001', 't'), plan('ex_exam0001', 't')));
      await run('t', tx => tx.exams.saveSitting(sitting('ex_exam0001', 'l', 't', { oralStartedAt: T0 }), 0));
      await assert.rejects(run('u', tx => tx.exams.saveMark(mark('ex_exam0001', 'l', 'u', 'yes', T0 + 1000))));
      assert.equal(await run('t', tx => tx.exams.saveMark(mark('ex_exam0001', 'l', 't', 'yes', T0 + 2000))), true);
      assert.equal(
        await run('t', tx => tx.exams.saveMark(mark('ex_exam0001', 'l', 't', 'no', T0 + 1000))),
        false,
        'an older one is superseded',
      );
      assert.equal(await run('t', tx => tx.exams.saveMark(mark('ex_exam0001', 'l', 't', 'no', T0 + 3000))), true);
      const marks = await run('t', tx => tx.exams.marks(TN, 'ex_exam0001', { learnerId: 'l', sheet: 'check' }));
      assert.deepEqual(
        marks.map(m => [m.criterion, m.level, m.markedAt]),
        [['explains', 'no', T0 + 3000]],
      );
      assert.equal((await run('l', tx => tx.exams.marks(TN, 'ex_exam0001'))).length, 1);
      assert.equal((await run('g', tx => tx.exams.marks(TN, 'ex_exam0001'))).length, 1);
      assert.deepEqual(await run('a', tx => tx.exams.marks(TN, 'ex_exam0001')), []);
      assert.deepEqual(await run('t', tx => tx.exams.marks(TN, 'ex_exam0001', { sheet: 'exam' })), []);
    });
  });
}

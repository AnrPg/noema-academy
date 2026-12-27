/// <reference types="node" />
/**
 * The GradebookStore contract (plan G1-BOOK, docs/adr/045): every adapter passes it, with the same answers as
 * cloud/sql/institutions/022_gradebook.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { GradeEntry, Gradebook, Scale } from '../../contracts/gradebook.ts';
import type { TenancyFactory } from './tenancy.contract.ts';
import { T0, TN, assignmentSchool } from './assignments.contract.ts';

const book = (classId: string, by: string, over: Partial<Gradebook> = {}): Gradebook => ({
  tenantId: TN,
  classId,
  categories: [
    { key: 'homework', name: 'Homework', weight: 30 },
    { key: 'tests', name: 'Tests', weight: 70 },
  ],
  scale: 'gr20',
  mastery: 8500,
  lockedUntil: null,
  setBy: by,
  setAt: T0,
  ...over,
});
const entry = (id: string, over: Partial<GradeEntry> = {}): GradeEntry => ({
  id,
  tenantId: TN,
  classId: 'cl_tclass1',
  learnerId: 'l',
  category: 'tests',
  score: 8500,
  raw: '17',
  outcomes: ['fractions'],
  assignmentId: null,
  takenAt: T0 + 1000,
  replaces: null,
  reason: '',
  recordedBy: 't',
  recordedAt: T0 + 2000,
  ...over,
});
const scale = (id: string, by: string): Scale => ({
  id,
  tenantId: TN,
  name: 'Words',
  def: {
    kind: 'bands',
    pass: 'Good',
    bands: [
      { label: 'Very good', min: 7000 },
      { label: 'Good', min: 5000 },
      { label: 'Fail', min: 0 },
    ],
  },
  createdBy: by,
  createdAt: T0,
});

/** the assignments' school, with g as l's guardian */
export async function gradeSchool(make: TenancyFactory) {
  const run = await assignmentSchool(make);
  await run('o', tx =>
    tx.tenancy.addMembership({ tenantId: TN, personId: 'g', roles: ['guardian'], status: 'active', createdAt: T0, updatedAt: T0 }),
  );
  await run('o', tx =>
    tx.access.addRelation({ tenantId: TN, subjectId: 'g', relation: 'guardian_of', objectId: 'l', createdBy: 'o', createdAt: T0 }),
  );
  return run;
}

export function gradebookContract(name: string, make: TenancyFactory): void {
  describe(`GradebookStore contract: ${name}`, () => {
    test('a class’s teachers and the managers set its gradebook in their own name; every member reads it', async () => {
      const run = await gradeSchool(make);
      await assert.rejects(
        run('l', tx => tx.gradebook.setBook(book('cl_tclass1', 'l'))),
        'a learner sets nothing',
      );
      await assert.rejects(
        run('u', tx => tx.gradebook.setBook(book('cl_tclass1', 'u'))),
        'nor another class’s teacher',
      );
      await assert.rejects(
        run('t', tx => tx.gradebook.setBook(book('cl_tclass1', 'o'))),
        'nor in another’s name',
      );
      await run('t', tx => tx.gradebook.setBook(book('cl_tclass1', 't')));
      await run('o', tx => tx.gradebook.setBook(book('cl_tclass1', 'o', { mastery: 9000 })));
      await assert.rejects(run('u', tx => tx.gradebook.setBook(book('cl_tclass1', 'u', { mastery: 8000 }))));
      for (const who of ['t', 'u', 'l', 'm', 'g', 'o']) {
        const b = await run(who, tx => tx.gradebook.book(TN, 'cl_tclass1'));
        assert.ok(b, `${who} reads it`);
        assert.equal(b.mastery, 9000);
        assert.equal(b.categories.length, 2);
      }
      assert.equal(await run('t', tx => tx.gradebook.book(TN, 'cl_uclass1')), null);
    });

    test('a lock never moves back, and is kept', async () => {
      const run = await gradeSchool(make);
      await run('t', tx => tx.gradebook.setBook(book('cl_tclass1', 't', { lockedUntil: T0 + 5000 })));
      await assert.rejects(
        run('t', tx => tx.gradebook.setBook(book('cl_tclass1', 't', { lockedUntil: T0 }))),
        'back',
      );
      await assert.rejects(
        run('t', tx => tx.gradebook.setBook(book('cl_tclass1', 't', { lockedUntil: null }))),
        'undone',
      );
      await run('t', tx => tx.gradebook.setBook(book('cl_tclass1', 't', { lockedUntil: T0 + 9000 })));
      assert.equal((await run('l', tx => tx.gradebook.book(TN, 'cl_tclass1')))?.lockedUntil, T0 + 9000);
    });

    test('scales: teachers and managers make the tenant’s own; every member reads them', async () => {
      const run = await gradeSchool(make);
      await assert.rejects(
        run('l', tx => tx.gradebook.addScale(scale('gs_byl000001', 'l'))),
        'a learner makes none',
      );
      await assert.rejects(
        run('t', tx => tx.gradebook.addScale(scale('gs_ino000001', 'o'))),
        'nor in another’s name',
      );
      await run('t', tx => tx.gradebook.addScale(scale('gs_byt000001', 't')));
      await run('o', tx => tx.gradebook.addScale(scale('gs_byo000001', 'o')));
      assert.equal((await run('l', tx => tx.gradebook.scales(TN))).length, 2);
      assert.equal((await run('m', tx => tx.gradebook.scale('gs_byt000001')))?.def.kind, 'bands');
      assert.equal(await run('x', tx => tx.gradebook.scale('gs_byt000001')), null, 'not outside the tenant');
    });

    test('entries: the class’s teachers record them; the learner, their guardian, the teachers and managers read them', async () => {
      const run = await gradeSchool(make);
      await run('t', tx => tx.gradebook.setBook(book('cl_tclass1', 't')));
      await assert.rejects(
        run('l', tx => tx.gradebook.record(entry('ge_byl000001', { recordedBy: 'l' }))),
        'a learner grades nobody',
      );
      await assert.rejects(
        run('u', tx => tx.gradebook.record(entry('ge_byu000001', { recordedBy: 'u' }))),
        'nor another class’s teacher',
      );
      await assert.rejects(
        run('t', tx => tx.gradebook.record(entry('ge_ino000001', { recordedBy: 'o' }))),
        'nor in another’s name',
      );
      await run('t', tx => tx.gradebook.record(entry('ge_l00000001')));
      await run('o', tx => tx.gradebook.record(entry('ge_m00000001', { learnerId: 'm', recordedBy: 'o', score: 4000, raw: '8' })));
      assert.equal((await run('t', tx => tx.gradebook.entries('cl_tclass1', null))).length, 2, 'the teacher reads all');
      assert.equal((await run('o', tx => tx.gradebook.entries('cl_tclass1', null))).length, 2, 'a manager too');
      assert.deepEqual(
        (await run('l', tx => tx.gradebook.entries('cl_tclass1', null))).map(e => e.id),
        ['ge_l00000001'],
        'the learner their own',
      );
      assert.deepEqual(
        (await run('g', tx => tx.gradebook.entries('cl_tclass1', 'l'))).map(e => e.id),
        ['ge_l00000001'],
        'the guardian their child’s',
      );
      assert.equal((await run('g', tx => tx.gradebook.entries('cl_tclass1', 'm'))).length, 0, 'never another child’s');
      assert.deepEqual(
        (await run('g', tx => tx.gradebook.entriesOf(TN, 'l'))).map(e => e.id),
        ['ge_l00000001'],
        'every class’s entries of the child, for the guardian',
      );
      assert.equal((await run('g', tx => tx.gradebook.entriesOf(TN, 'm'))).length, 0);
      assert.equal((await run('l', tx => tx.gradebook.entriesOf(TN, 'm'))).length, 0, 'nor another learner’s');
      assert.equal((await run('o', tx => tx.gradebook.entriesOf(TN, 'm'))).length, 1, 'a manager reads them');
      assert.equal((await run('u', tx => tx.gradebook.entries('cl_tclass1', null))).length, 0, 'nor another class’s teacher');
      const [e] = await run('l', tx => tx.gradebook.entries('cl_tclass1', 'l'));
      assert.deepEqual(e, entry('ge_l00000001'), 'kept as recorded');
    });

    test('a learner’s record: the learner, their guardian and the office, its staff included, read its grades (ADR 102)', async () => {
      const run = await gradeSchool(make);
      await run('o', tx =>
        tx.tenancy.addMembership({ tenantId: TN, personId: 's', roles: ['staff'], status: 'active', createdAt: T0, updatedAt: T0 }),
      );
      await run('t', tx => tx.gradebook.setBook(book('cl_tclass1', 't')));
      await run('t', tx => tx.gradebook.record(entry('ge_rec000002', { takenAt: T0 + 3000 })));
      await run('t', tx => tx.gradebook.record(entry('ge_rec000001')));
      const ids = (who: string, learner: string, classes: string[]) =>
        run(who, tx => tx.gradebook.recordEntries(TN, learner, classes)).then(es => es.map(e => e.id));
      for (const who of ['l', 'g', 'o', 's'])
        assert.deepEqual(await ids(who, 'l', ['cl_tclass1']), ['ge_rec000001', 'ge_rec000002'], `${who} reads them, oldest first`);
      assert.equal((await run('s', tx => tx.gradebook.entries('cl_tclass1', 'l'))).length, 0, 'the staff read no gradebook');
      assert.deepEqual(await ids('s', 'l', ['cl_other001']), [], 'only the classes named');
      assert.deepEqual(await ids('s', 'l', []), []);
      for (const who of ['m', 'u', 'x']) assert.deepEqual(await ids(who, 'l', ['cl_tclass1']), [], `never ${who}`);
      const [e] = await run('s', tx => tx.gradebook.recordEntries(TN, 'l', ['cl_tclass1']));
      assert.deepEqual(e, entry('ge_rec000001'), 'kept as recorded');
    });

    test('a correction replaces an entry of the same learner, class and category, once, with a reason', async () => {
      const run = await gradeSchool(make);
      await run('t', tx => tx.gradebook.setBook(book('cl_tclass1', 't')));
      await run('t', tx => tx.gradebook.record(entry('ge_l00000001')));
      await assert.rejects(
        run('t', tx => tx.gradebook.record(entry('ge_fix000001', { replaces: 'ge_l00000001' }))),
        'no reason',
      );
      await assert.rejects(
        run('t', tx => tx.gradebook.record(entry('ge_fix000002', { replaces: 'ge_l00000001', reason: 'typo', category: 'homework' }))),
        'another category',
      );
      await assert.rejects(
        run('o', tx =>
          tx.gradebook.record(entry('ge_fix000003', { replaces: 'ge_l00000001', reason: 'typo', learnerId: 'm', recordedBy: 'o' })),
        ),
        'another learner',
      );
      await run('t', tx =>
        tx.gradebook.record(entry('ge_fix000004', { replaces: 'ge_l00000001', reason: 'typo', score: 9000, raw: '18' })),
      );
      await assert.rejects(
        run('t', tx => tx.gradebook.record(entry('ge_fix000005', { replaces: 'ge_l00000001', reason: 'again' }))),
        'replaced once',
      );
      assert.equal((await run('t', tx => tx.gradebook.entries('cl_tclass1', 'l'))).length, 2, 'both kept');
    });

    test('work dated before the lock is recorded only with a reason', async () => {
      const run = await gradeSchool(make);
      await run('t', tx => tx.gradebook.setBook(book('cl_tclass1', 't', { lockedUntil: T0 + 5000 })));
      await assert.rejects(
        run('t', tx => tx.gradebook.record(entry('ge_late00001'))),
        'locked',
      );
      await run('t', tx => tx.gradebook.record(entry('ge_late00002', { reason: 'missed exam taken late' })));
      await run('t', tx => tx.gradebook.record(entry('ge_after0001', { takenAt: T0 + 6000 })));
      assert.equal((await run('t', tx => tx.gradebook.entries('cl_tclass1', 'l'))).length, 2);
    });
  });
}

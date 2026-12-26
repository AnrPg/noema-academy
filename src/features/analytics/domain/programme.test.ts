/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ProgrammeAnswer, ProgrammeDiagnosis, ProgrammeSources } from '../../../contracts/programme.ts';
import { gapsOf, programmeCoverage, programmeResults, programmeWindow, withinLimit } from './programme.ts';

const DAY = 86_400_000;
const START = Date.UTC(2027, 0, 4); // Monday 4 January 2027
const NOW = START + 30 * DAY;
const O1 = 'lo_fractions1';
const O2 = 'lo_ratios0001';

/** the school R: department M (classes A of t1 and B of t2), department P (class C of t3), department S (D and E, both t4's) */
const school = (over: Partial<ProgrammeSources> = {}): ProgrammeSources => ({
  tenantId: 'tn_school1',
  timeZone: 'UTC',
  units: [
    { id: 'ou_root0001', parentId: null, kind: 'school', classId: null },
    { id: 'ou_maths001', parentId: 'ou_root0001', kind: 'department', classId: null },
    { id: 'ou_phys0001', parentId: 'ou_root0001', kind: 'department', classId: null },
    { id: 'ou_solo0001', parentId: 'ou_root0001', kind: 'department', classId: null },
    { id: 'ou_classA01', parentId: 'ou_maths001', kind: 'class', classId: 'cl_A' },
    { id: 'ou_classB01', parentId: 'ou_maths001', kind: 'class', classId: 'cl_B' },
    { id: 'ou_classC01', parentId: 'ou_phys0001', kind: 'class', classId: 'cl_C' },
    { id: 'ou_classD01', parentId: 'ou_solo0001', kind: 'class', classId: 'cl_D' },
    { id: 'ou_classE01', parentId: 'ou_solo0001', kind: 'class', classId: 'cl_E' },
  ],
  teachers: [
    { classId: 'cl_A', personId: 't1' },
    { classId: 'cl_B', personId: 't2' },
    { classId: 'cl_C', personId: 't3' },
    { classId: 'cl_D', personId: 't4' },
    { classId: 'cl_E', personId: 't4' },
  ],
  outcomes: [{ id: O1 }, { id: O2 }],
  maps: [
    { outcomeId: O1, subject: 'math', item: 'q1' },
    { outcomeId: O1, subject: 'math', item: 'q2' },
    { outcomeId: O2, subject: 'math', item: 'r1' },
  ],
  plans: [{ classId: 'cl_A', outcomes: [O1] }],
  assignments: [{ classId: 'cl_B', subject: 'math', items: ['q2'], whole: false }],
  exams: [{ classId: null, unitId: 'ou_maths001', outcomes: [O1] }],
  syllabus: [{ classId: 'cl_C', stepId: 'math' }],
  voided: [],
  terms: [{ startsOn: '2027-01-04', endsOn: '2027-03-26', status: 'open' }],
  ...over,
});

const answers = (classId: string, learners: readonly string[], week: number, right: boolean): ProgrammeAnswer[] =>
  learners.flatMap(p =>
    ['q1', 'q2'].map(item => ({ classId, personId: p, subject: 'math', item, at: START + (week - 1) * 7 * DAY + DAY, ok: right })),
  );
const names = (prefix: string, n: number): string[] => Array.from({ length: n }, (_, i) => `${prefix}${String(i + 1)}`);

test('the window is the open term of the school, cut into weeks up to today', () => {
  const w = programmeWindow(school().terms, '2027-02-03', 'UTC', NOW);
  assert.equal(w.from, '2027-01-04');
  assert.equal(w.to, '2027-02-03');
  assert.equal(w.weeks, 5);
  assert.ok(w.term);
  assert.equal(w.ends[0], START + 7 * DAY);
  assert.equal(w.ends[4], NOW);
  const none = programmeWindow([], '2027-02-03', 'UTC', NOW);
  assert.equal(none.weeks, 16);
  assert.ok(!none.term);
});

test('coverage counts the classes of a unit that teach, set work on and examine an outcome', () => {
  const rows = programmeCoverage(school(), [O1, O2]);
  const of = (u: string, o: string) => rows.find(r => r.unitId === u && r.outcomeId === o);
  assert.deepEqual(
    { ...of('ou_maths001', O1) },
    {
      tenantId: 'tn_school1',
      unitId: 'ou_maths001',
      outcomeId: O1,
      classes: 2,
      syllabus: 0,
      planned: 1,
      taught: 1,
      assigned: 1,
      examined: 2,
    },
  );
  assert.equal(of('ou_root0001', O1)?.classes, 5);
  assert.equal(of('ou_root0001', O1)?.taught, 2, 'A by its plan, C by its syllabus');
  assert.equal(of('ou_root0001', O2)?.syllabus, 1, 'a syllabus step names the subject of an item mapped to O2');
  assert.equal(of('ou_classA01', O1)?.planned, 1, 'a class unit says what covers its own class');
  assert.equal(of('ou_classD01', O1), undefined, 'and nothing when nothing does');
  assert.deepEqual(gapsOf(of('ou_solo0001', O1), undefined), ['not_taught', 'not_assessed', 'no_evidence']);
});

test('results: units above the classes only, held back under 5 learners, one teacher’s, or given away by subtraction', () => {
  const s = school();
  const w = programmeWindow(s.terms, '2027-02-03', 'UTC', NOW);
  const ev = {
    answers: [
      ...answers('cl_A', names('a', 4), 1, true),
      ...answers('cl_B', names('b', 4), 1, false),
      ...answers('cl_C', names('c', 3), 2, true),
      ...answers('cl_D', names('d', 3), 2, true),
      ...answers('cl_E', names('e', 3), 2, false),
    ],
    diagnoses: [],
    cut: false,
  };
  const r = programmeResults(s, ev, w, [O1, O2]);
  const last = (u: string, o = O1) => r.cells.find(c => c.unitId === u && c.outcomeId === o && c.week === w.weeks);
  assert.ok(!r.cells.some(c => c.unitId.startsWith('ou_class')), 'no class has results of its own: a class is its teacher’s');
  assert.equal(last('ou_phys0001')?.hidden, 'few_learners');
  assert.equal(last('ou_solo0001')?.hidden, 'one_teacher', 'six learners, but both classes are t4’s');
  // the school minus maths would be physics and t4's classes: 9 learners from two teachers, so maths may stay
  assert.equal(last('ou_maths001')?.hidden, null);
  assert.equal(last('ou_maths001')?.n, 8);
  assert.equal(last('ou_maths001')?.mastered, 4);
  assert.equal(last('ou_maths001')?.notYet, 4);
  assert.equal(last('ou_root0001')?.n, 17);
  // the school minus maths minus nothing else is fine; but drop t4's classes and physics' 3 learners would stand alone
  const r2 = programmeResults(s, { ...ev, answers: ev.answers.filter(a => a.classId !== 'cl_D' && a.classId !== 'cl_E') }, w, [O1]);
  const last2 = (u: string) => r2.cells.find(c => c.unitId === u && c.outcomeId === O1 && c.week === w.weeks);
  assert.equal(last2('ou_root0001')?.hidden, null);
  assert.equal(last2('ou_maths001')?.hidden, 'differencing', 'the school minus maths would show physics’ three learners');
  for (const c of r.cells) if (c.hidden) assert.equal(c.n + c.mastered + c.counted, 0, 'a held-back cell keeps no count');
});

test('the trend follows one cohort; an approved exam diagnosis outranks practice', () => {
  const s = school();
  const w = programmeWindow(s.terms, '2027-02-03', 'UTC', NOW);
  const early = names('a', 3);
  const late = names('b', 3);
  const dx: ProgrammeDiagnosis[] = late.map(l => ({
    classId: 'cl_B',
    learnerId: l,
    at: START + 3 * 7 * DAY + DAY,
    outcomes: [{ outcomeId: O1, state: 'mastered' }],
  }));
  const ev = { answers: [...answers('cl_A', early, 1, true), ...answers('cl_B', late, 2, false)], diagnoses: dx, cut: false };
  const r = programmeResults(s, ev, w, [O1]);
  const series = r.cells.filter(c => c.unitId === 'ou_maths001' && c.outcomeId === O1).sort((a, b) => a.week - b.week);
  assert.equal(series.length, w.weeks);
  assert.ok(
    series.every(c => c.n === 6 && c.mastered + c.developing + c.notYet + c.none === 6),
    'the same six every week',
  );
  assert.deepEqual(
    series.map(c => [c.mastered, c.notYet, c.none]),
    [
      [3, 0, 3],
      [3, 3, 0],
      [3, 3, 0],
      [6, 0, 0],
      [6, 0, 0],
    ],
  );
  assert.equal(series[4]?.exams, 3);
  assert.equal(series[4].practice, 3);
  const all = r.cells.find(c => c.unitId === 'ou_maths001' && c.outcomeId === '' && c.week === w.weeks);
  assert.equal(all?.counted, 6);
});

test('voided exercises count for nothing; the limit drops the trend of single outcomes first', () => {
  const s = school({ voided: [{ classId: null, subject: 'math', item: 'q2' }] });
  const w = programmeWindow(s.terms, '2027-02-03', 'UTC', NOW);
  const r = programmeResults(s, { answers: answers('cl_A', names('a', 6), 1, true), diagnoses: [], cut: false }, w, [O1]);
  assert.equal(r.cells.length, 0, 'one item left is too little practice to decide a state');
  const r2 = programmeResults(
    school(),
    { answers: answers('cl_A', names('a', 3), 1, true).concat(answers('cl_B', names('b', 3), 1, true)), diagnoses: [], cut: false },
    w,
    [O1],
  );
  const kept = withinLimit([], r2.cells, w.weeks, 4);
  assert.ok(kept.cut);
  assert.ok(kept.cells.every(c => c.outcomeId === '' || c.week === w.weeks));
});

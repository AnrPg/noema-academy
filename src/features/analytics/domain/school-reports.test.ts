import { test } from 'node:test';
import assert from 'node:assert/strict';
import { binned, mergeBins, suppression, type Suppressible } from './k-anon.ts';
import { learnerReport, treeRows, weeklyMinutes, workloadReport, type ResultsFacts, type Scope } from './school-reports.ts';
import { cleanAnswers, questionsProblem, resultsOf, windowOk } from './evaluation.ts';
import type { Question } from '../../../contracts/school-reports.ts';

const scope: Scope = {
  unitId: null,
  label: 'School',
  units: [
    { id: 'ou_y7', parentId: null, name: 'Year 7' },
    { id: 'ou_y8', parentId: null, name: 'Year 8' },
  ],
  classes: [
    { id: 'cl_7b', unitId: 'ou_y7', title: '7B' },
    { id: 'cl_7a', unitId: 'ou_y7', title: '7A' },
    { id: 'cl_8a', unitId: 'ou_y8', title: '8A' },
  ],
};
const span = { termId: 'cp_t1', from: '2027-01-11', to: '2027-03-31' };
const learners = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${String(i)}`);
const results = (p: string, n: number, score: number): ResultsFacts => ({
  learners: learners(p, n),
  finals: learners(p, n).map(learnerId => ({ learnerId, final: score, passes: score >= 5000 })),
});

test('the tree’s order: the top, each unit with its classes by name — never by a number', () => {
  const rows = treeRows(scope);
  assert.deepEqual(
    rows.map(r => `${r.level}:${r.id ?? ''}`),
    ['school:', 'unit:ou_y7', 'class:cl_7a', 'class:cl_7b', 'unit:ou_y8', 'class:cl_8a'],
  );
  assert.deepEqual(rows[1]?.classIds.sort(), ['cl_7a', 'cl_7b']);
});

test('a class of fewer than five is suppressed, and a sibling with it, so the unit’s total does not give it away', () => {
  const t = learnerReport(
    'results',
    scope,
    span,
    new Map([
      ['cl_7a', results('a', 3, 9000)],
      ['cl_7b', results('b', 8, 6000)],
      ['cl_8a', results('c', 6, 7000)],
    ]),
    new Map(),
  );
  const row = (id: string) => t.rows.find(r => r.id === id);
  assert.equal(row('cl_7a')?.cells['mean'], null);
  assert.deepEqual(row('cl_7a')?.suppressed, ['mean', 'passing']);
  assert.equal(row('cl_7b')?.cells['mean'], null, 'the complementary cell');
  assert.equal(row('ou_y7')?.cells['mean'], Math.round((3 * 9000 + 8 * 6000) / 11), 'the unit pools both');
  assert.equal(row('cl_8a')?.cells['mean'], 7000);
  assert.equal(row('cl_8a')?.cells['passing'], 10_000);
  assert.equal(row('cl_7a')?.distribution, undefined, 'no distribution of a suppressed row');
  for (const r of t.rows) for (const b of r.distribution ?? []) assert.ok(b.count === 0 || b.count >= 5, 'no small bin');
  assert.equal(t.minGroup, 5);
});

test('small bins merge with their neighbours until none holds 1–4', () => {
  const m = mergeBins(binned([100, 2500, 2600, 2700, 5000, 5100, 5200, 5300, 5400, 9000]));
  assert.ok(
    m.every(b => b.count === 0 || b.count >= 5),
    JSON.stringify(m),
  );
  assert.equal(
    m.reduce((s, b) => s + b.count, 0),
    10,
  );
  assert.deepEqual(
    suppression([
      { key: 'p', parentKey: null, learners: 20 },
      { key: 'a', parentKey: 'p', learners: 2 },
      { key: 'b', parentKey: 'p', learners: 18 },
    ]),
    new Map([
      ['a', 'few_learners'],
      ['b', 'differencing'],
    ]),
  );
});

/**
 * Whether a hidden row can be worked out from the rows shown by any combination of the tree's equations (parent = Σ
 * children): is its unit vector in the row space of the equations over the hidden rows? Gaussian elimination.
 */
function recoverable(rows: readonly Suppressible[], hidden: ReadonlySet<string>): string[] {
  const unknowns = [...hidden];
  const at = new Map(unknowns.map((k, i) => [k, i]));
  const eqs: number[][] = [];
  for (const p of rows) {
    const kids = rows.filter(r => r.parentKey === p.key);
    if (!kids.length) continue;
    const e = new Array<number>(unknowns.length).fill(0);
    if (at.has(p.key)) e[at.get(p.key) as number] = 1;
    for (const k of kids) if (at.has(k.key)) e[at.get(k.key) as number] = -1;
    if (e.some(x => x !== 0)) eqs.push(e);
  }
  const rank = (m: number[][]): number => {
    const a = m.map(r => [...r]);
    let r = 0;
    for (let c = 0; c < unknowns.length && r < a.length; c++) {
      const piv = a.findIndex((row, i) => i >= r && Math.abs(row[c] as number) > 1e-9);
      if (piv < 0) continue;
      [a[r], a[piv]] = [a[piv] as number[], a[r] as number[]];
      for (let i = 0; i < a.length; i++) {
        if (i === r) continue;
        const f = ((a[i] as number[])[c] as number) / ((a[r] as number[])[c] as number);
        if (f) a[i] = (a[i] as number[]).map((x, j) => x - f * ((a[r] as number[])[j] as number));
      }
      r++;
    }
    return r;
  };
  const base = rank(eqs);
  return unknowns.filter((_, i) => rank([...eqs, unknowns.map((__, j) => (j === i ? 1 : 0))]) === base);
}

test('complementary suppression reaches every level: no hidden row follows from the rows shown (S2-04)', () => {
  // the review's case: P(13) → C1(3), C2(10); C2 → D1(5), D2(5). Hiding C1 and C2 alone gives C2 = D1 + D2, then C1.
  const rows: Suppressible[] = [
    { key: 'P', parentKey: null, learners: 13 },
    { key: 'C1', parentKey: 'P', learners: 3 },
    { key: 'C2', parentKey: 'P', learners: 10 },
    { key: 'D1', parentKey: 'C2', learners: 5 },
    { key: 'D2', parentKey: 'C2', learners: 5 },
  ];
  const hide = suppression(rows);
  assert.deepEqual([...hide].sort(), [
    ['C1', 'few_learners'],
    ['C2', 'differencing'],
    ['D1', 'differencing'],
  ]);
  assert.deepEqual(recoverable(rows, new Set(['C1', 'C2'])), ['C1', 'C2'], 'the old one-level answer gave both away');
  assert.deepEqual(recoverable(rows, new Set(hide.keys())), []);
  // a single child equals its parent: both go
  const only = suppression([
    { key: 'S', parentKey: null, learners: 40 },
    { key: 'U', parentKey: 'S', learners: 3 },
    { key: 'V', parentKey: 'S', learners: 37 },
    { key: 'W', parentKey: 'U', learners: 3 },
  ]);
  assert.ok(only.has('U') && only.has('W') && only.has('V'));
  // seeded random trees of three to five levels, some groups small and some one teacher's: never a recoverable row
  let seed = 42;
  const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
  for (let t = 0; t < 300; t++) {
    const tree: Suppressible[] = [{ key: 'r0', parentKey: null, learners: 0 }];
    const n = 4 + Math.floor(next() * 14);
    for (let i = 1; i < n; i++) {
      const parent = tree[Math.floor(next() * tree.length)] as Suppressible;
      tree.push({ key: `r${String(i)}`, parentKey: parent.key, learners: 0, oneTeacher: next() < 0.15 });
    }
    // a leaf's learners at random (often small), a parent's the sum of its children's
    const sizeOf = (k: string): number => {
      const kids = tree.filter(r => r.parentKey === k);
      return kids.length ? kids.reduce((s, r) => s + sizeOf(r.key), 0) : 1 + Math.floor(next() * 12);
    };
    const sized = tree.map(r => ({ ...r, learners: sizeOf(r.key) }));
    const hidden = suppression(sized);
    assert.deepEqual(
      recoverable(sized, new Set(hidden.keys())),
      [],
      `tree ${String(t)}: ${JSON.stringify(sized)} hid ${JSON.stringify([...hidden])}`,
    );
    for (const r of sized) if (r.learners < 5) assert.equal(hidden.get(r.key), 'few_learners');
  }
});

test('teachers are never ranked: in results a row of one teacher’s classes shows no learners’ numbers (S2-05)', () => {
  const facts = new Map([
    ['cl_7a', results('a', 6, 9000)],
    ['cl_7b', results('b', 8, 6000)],
    ['cl_8a', results('c', 7, 7000)],
  ]);
  const teachers = new Map([
    ['cl_7a', new Set(['t1'])],
    ['cl_7b', new Set(['t2'])],
    ['cl_8a', new Set(['t3'])],
  ]);
  const t = learnerReport('results', scope, span, facts, teachers);
  const row = (id: string | null) => t.rows.find(r => r.id === id);
  for (const c of ['cl_7a', 'cl_7b', 'cl_8a']) {
    assert.equal(row(c)?.cells['mean'], null, `${c} is one teacher’s`);
    assert.equal(row(c)?.hidden, 'one_teacher');
  }
  assert.equal(row('ou_y8')?.hidden, 'one_teacher', 'Year 8 is t3’s alone');
  assert.equal(row('ou_y7')?.hidden, 'differencing', 'the school less Year 8 would give Year 7… and so Year 8');
  assert.equal(row(null)?.cells['mean'], Math.round((6 * 9000 + 8 * 6000 + 7 * 7000) / 21), 'the school stands on three teachers');
  // two teachers share 7A and 7B: Year 7 is not one teacher's, its classes are
  const shared = learnerReport('results', scope, span, facts, new Map([...teachers, ['cl_7b', new Set(['t2', 't1'])]]));
  assert.equal(shared.rows.find(r => r.id === 'ou_y7')?.hidden, 'one_teacher', 't1 teaches both classes of Year 7');
  // the homework load is not about what learners achieve: its rows stay
  const hw = learnerReport(
    'homework',
    scope,
    span,
    new Map([['cl_7a', { learners: learners('a', 6), pieces: 2, minutes: 60, perLearner: [], overLimit: 0, weeks: 10 }]]),
    teachers,
  );
  assert.equal(hw.rows.find(r => r.id === 'cl_7a')?.hidden, undefined);
});

test('a class of five or more with no lessons is not "fewer than five" (S3-08), and one teacher’s still shows nothing (S2-05)', () => {
  const none = (p: string, n: number) => ({ learners: learners(p, n), lessons: 0, marks: [] });
  const facts = new Map([
    ['cl_7a', none('a', 6)],
    ['cl_7b', none('b', 7)],
    ['cl_8a', none('c', 5)],
  ]);
  // no teacher on record: nothing is hidden, the empty cells are only empty
  const open = learnerReport('attendance', scope, span, facts, new Map());
  for (const r of open.rows) {
    assert.deepEqual(r.suppressed, [], `${r.id ?? 'school'} is not hidden`);
    assert.equal(r.hidden, undefined);
  }
  // each class one teacher's: hidden, and why is the teacher, never the size of the group
  const t = learnerReport(
    'attendance',
    scope,
    span,
    facts,
    new Map([
      ['cl_7a', new Set(['t1'])],
      ['cl_7b', new Set(['t2'])],
      ['cl_8a', new Set(['t3'])],
    ]),
  );
  for (const r of t.rows) assert.notEqual(r.hidden, 'few_learners', `${r.id ?? 'school'}: ${String(r.hidden)}`);
  assert.equal(t.rows.find(r => r.id === 'cl_7a')?.hidden, 'one_teacher');
});

test('a report asked for below the top hides what the wider tree hid: no hidden row by the difference of two (S2-R2-02)', () => {
  // the review's tree as units and classes: P (the school) → C1 (3 learners), C2 → D1 (5), D2 (5)
  const wide: Scope = {
    unitId: null,
    label: 'P',
    units: [{ id: 'ou_c2', parentId: null, name: 'C2' }],
    classes: [
      { id: 'cl_c1', unitId: null, title: 'C1' },
      { id: 'cl_d1', unitId: 'ou_c2', title: 'D1' },
      { id: 'cl_d2', unitId: 'ou_c2', title: 'D2' },
    ],
  };
  const atC2: Scope = {
    unitId: 'ou_c2',
    label: 'C2',
    units: [],
    classes: [
      { id: 'cl_d1', unitId: 'ou_c2', title: 'D1' },
      { id: 'cl_d2', unitId: 'ou_c2', title: 'D2' },
    ],
  };
  const facts = new Map([
    ['cl_c1', results('a', 3, 9000)],
    ['cl_d1', results('b', 5, 6000)],
    ['cl_d2', results('c', 5, 7000)],
  ]);
  const top = learnerReport('results', wide, span, facts, new Map());
  const hiddenAt = (t: typeof top) => t.rows.filter(r => r.hidden !== undefined).map(r => `${r.level}:${r.id ?? ''}`);
  assert.deepEqual(hiddenAt(top), ['class:cl_c1', 'unit:ou_c2', 'class:cl_d1']);
  // worked out over C2 alone (the old answer), C2's row is shown: P − C2 gives C1's three learners' mean
  const alone = learnerReport('results', atC2, span, facts, new Map());
  const p = top.rows[0]?.cells['mean'] as number;
  const c2 = alone.rows[0]?.cells['mean'] as number;
  assert.equal(Math.round((p * 13 - c2 * 10) / 3), 9000, 'the leak the review found');
  // over the wider tree, the report of C2 hides C2's row and D1's as the school's report does: nothing to subtract
  const below = learnerReport('results', atC2, span, facts, new Map(), 5, wide);
  assert.deepEqual(hiddenAt(below), ['unit:ou_c2', 'class:cl_d1']);
  assert.equal(below.rows[0]?.cells['mean'], null);
  assert.equal(below.rows[0].hidden, 'differencing');
  assert.equal(below.over, null, 'it says the tree it was worked out over');
  // every number one person can read in either report: C1's mean follows from none of them
  const shown = [...top.rows, ...below.rows].filter(r => r.cells['mean'] !== null).map(r => `${r.level}:${r.id ?? ''}`);
  assert.deepEqual([...new Set(shown)].sort(), ['class:cl_d2', 'school:']);
});

test('the results stand on learners, not grades: three learners in two classes show nothing (S2-R2-04)', () => {
  const both: Scope = {
    unitId: 'ou_el',
    label: 'Electives',
    units: [],
    classes: [
      { id: 'cl_art', unitId: 'ou_el', title: 'Art' },
      { id: 'cl_mus', unitId: 'ou_el', title: 'Music' },
    ],
  };
  const same = (score: number): ResultsFacts => ({
    learners: ['x1', 'x2', 'x3'],
    finals: ['x1', 'x2', 'x3'].map(learnerId => ({ learnerId, final: score, passes: true })),
  });
  const t = learnerReport(
    'results',
    both,
    span,
    new Map([
      ['cl_art', same(7000)],
      ['cl_mus', same(7000)],
    ]),
    new Map(),
  );
  const unit = t.rows[0];
  assert.equal(unit?.learners, 3, 'three learners, six grades');
  assert.equal(unit.cells['graded'], 6);
  assert.equal(unit.cells['mean'], null);
  assert.equal(unit.cells['passing'], null);
  assert.equal(unit.hidden, 'few_learners');
  assert.equal(unit.distribution, undefined);
  // five learners in two classes, with a bin of four grades from two learners: the bin merges by its learners
  const five: ResultsFacts = {
    learners: learners('y', 5),
    finals: learners('y', 5).map((learnerId, i) => ({ learnerId, final: i < 2 ? 1000 : 9000, passes: i >= 2 })),
  };
  const t5 = learnerReport(
    'results',
    both,
    span,
    new Map([
      ['cl_art', five],
      ['cl_mus', five],
    ]),
    new Map(),
  );
  const dist = t5.rows[0]?.distribution ?? [];
  assert.equal(t5.rows[0]?.learners, 5);
  assert.ok(!dist.some(b => b.from === 0 && b.to === 2000 && b.count === 4), 'four grades of two learners are not a bin of their own');
  assert.equal(
    dist.reduce((s, b) => s + b.count, 0),
    10,
    'the bins still count the grades',
  );
  // a bin that says who is in it is judged by them
  assert.deepEqual(
    mergeBins([
      { from: 0, to: 50, count: 6, who: new Set(['a', 'b', 'c']) },
      { from: 50, to: 100, count: 5, who: new Set(['d', 'e', 'f', 'g', 'h']) },
    ]),
    [{ from: 0, to: 100, count: 11 }],
  );
});

test('the workload: a fact sheet by person, no learners’ results, never ordered by a number', () => {
  const staff = [
    { personId: 'u_b', classes: 1, taught: 900, scheduled: 100, marking: 3, officeWeekly: 60, bookings: 2 },
    { personId: 'u_a', classes: 3, taught: 100, scheduled: 900, marking: 0, officeWeekly: 0, bookings: 0 },
  ];
  const t = workloadReport({ unitId: null, label: 'School' }, span, staff);
  assert.deepEqual(
    t.rows.map(r => r.id),
    [null, 'u_a', 'u_b'],
  );
  assert.equal(t.rows[0]?.cells['taught'], 1000);
  assert.ok(!t.columns.some(c => /mean|pass|grade|result|rank/i.test(c.key)));
  assert.equal(
    weeklyMinutes([
      { start: '14:00', end: '15:30' },
      { start: '09:00', end: '09:45' },
    ]),
    135,
  );
});

const qs: Question[] = [
  { id: 'q1', kind: 'likert', prompt: 'Clear', options: [], multiple: false, required: true },
  { id: 'q2', kind: 'choice', prompt: 'Pace', options: ['slow', 'right', 'fast'], multiple: false, required: false },
  { id: 'q3', kind: 'choice', prompt: 'Liked', options: ['labs', 'talks'], multiple: true, required: false },
  { id: 'q4', kind: 'text', prompt: 'More?', options: [], multiple: false, required: false },
];

test('questionnaires and answers are checked; free text goes apart', () => {
  assert.equal(questionsProblem(qs), null);
  assert.equal(questionsProblem([{ ...qs[1], options: ['one'] } as Question]), 'options');
  assert.equal(questionsProblem([qs[0] as Question, qs[0] as Question]), 'id');
  assert.equal(cleanAnswers(qs, { q2: 1 }), 'answers', 'a required question');
  assert.equal(cleanAnswers(qs, { q1: 6 }), 'answers');
  assert.equal(cleanAnswers(qs, { q1: 3, q9: 1 }), 'answers', 'an unknown question');
  assert.equal(cleanAnswers(qs, { q1: 3, q2: [0, 1] }), 'answers', 'one option only');
  const a = cleanAnswers(qs, { q1: 3, q3: [1, 0], q4: '  more labs ' });
  assert.notEqual(a, 'answers');
  if (a === 'answers') return;
  assert.deepEqual(a.values, { q1: 3, q3: [0, 1] });
  assert.deepEqual(a.texts, [{ questionId: 'q4', body: 'more labs' }]);
  assert.ok(windowOk(0, 86_400_000, 10));
  assert.ok(!windowOk(0, 61 * 86_400_000, 10));
});

test('results per question: numbers only over five answers or more', () => {
  const answers = [1, 2, 4, 5, 5].map(p => ({ values: { q1: p, q2: 1 } }));
  const r = resultsOf(qs, answers, [{ questionId: 'q4', body: 'ok' }]);
  assert.deepEqual(r[0]?.counts, [1, 1, 0, 1, 2]);
  assert.equal(r[0].mean, 340);
  assert.deepEqual(r[1]?.counts, [0, 5, 0]);
  assert.equal(r[2]?.suppressed, true, 'nobody answered q3');
  assert.deepEqual(r[3]?.texts, ['ok']);
  assert.equal(resultsOf(qs, answers.slice(0, 4), [])[0]?.suppressed, true);
});

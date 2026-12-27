import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CourseFact, GradFacts, RuleNode } from '../../../../contracts/graduation.ts';
import { builtinScale } from '../../../gradebook/domain/scales.ts';
import { compareTrees } from './compare.ts';
import { boundVersion, compareAudits, evaluate, flatten, publishable, reaches, threshold } from './evaluate.ts';
import { applyChanges } from './facts.ts';
import { canonical, digestOf, readTree, references } from './tree.ts';
import { transcriptDocument, weightedMean } from './transcript.ts';

const gr10 = builtinScale('gr10')?.def;
const ects = builtinScale('ects')?.def;
if (!gr10 || !ects) throw new Error('built-in scales');
const SCALES = { gr10, ects };

const co = (n: number) => `co_course${String(n).padStart(3, '0')}`;
const fact = (n: number, code: string, e: number, score: number | null, completed = true): CourseFact => ({
  courseId: co(n),
  code,
  ects: e,
  unitId: null,
  completed,
  score,
  hypothetical: false,
});
const known = [
  { courseId: co(1), code: 'CS101', ects: 6, unitId: null },
  { courseId: co(2), code: 'CS102', ects: 6, unitId: null },
  { courseId: co(3), code: 'CS201', ects: 6, unitId: null },
  { courseId: co(4), code: 'CS305', ects: 6, unitId: null },
  { courseId: co(5), code: 'CS330', ects: 6, unitId: null },
  { courseId: co(6), code: 'TH400', ects: 18, unitId: null },
  { courseId: co(7), code: 'IN490', ects: 12, unitId: null },
  { courseId: co(8), code: 'CS490', ects: 6, unitId: null },
];
const facts = (courses: CourseFact[], programmes = ['pg_bsc_cs01']): GradFacts => ({
  programmes,
  courses,
  known,
  catalogue: {
    pg_bsc_cs01: [
      { courseId: co(1), kind: 'compulsory' },
      { courseId: co(2), kind: 'compulsory' },
      { courseId: co(3), kind: 'compulsory' },
      { courseId: co(4), kind: 'elective' },
      { courseId: co(5), kind: 'elective' },
    ],
    pg_bsc_cs_sec: [{ courseId: co(5), kind: 'compulsory' }],
  },
  scales: SCALES,
});

/** the mockup's rules: every compulsory course, 12 ECTS of electives, 60 in all, an average of 5, thesis or internship + project */
const RAW = {
  kind: 'all_of',
  id: 'root',
  children: [
    { kind: 'all_passed', id: 'compulsory', label: 'Every compulsory course', from: { programmeId: 'pg_bsc_cs01', kind: 'compulsory' } },
    { kind: 'min_ects', id: 'electives', label: 'Electives A', min: 12, from: { programmeId: 'pg_bsc_cs01', kind: 'elective' } },
    { kind: 'min_ects', id: 'total', min: 60 },
    { kind: 'min_average', id: 'average', min: '5', scale: 'gr10', weighting: 'ects' },
    {
      kind: 'any_of',
      id: 'project',
      children: [
        { kind: 'course_passed', courseId: co(6) },
        {
          kind: 'all_of',
          children: [
            { kind: 'course_passed', courseId: co(7) },
            { kind: 'course_passed', courseId: co(8) },
          ],
        },
      ],
    },
  ],
};
const tree = (): RuleNode => {
  const r = readTree(RAW);
  assert.ok(r.ok);
  return r.tree;
};

test('a tree is read, its missing keys given in order, its references listed, its text canonical', () => {
  const t = tree();
  const ids = flatten(evaluate(1, t, facts([]))?.tree ?? assert.fail()).map(e => e.id);
  assert.deepEqual(ids, ['root', 'compulsory', 'electives', 'total', 'average', 'project', 'n1', 'n2', 'n3', 'n4']);
  assert.deepEqual(references(t).programmes, ['pg_bsc_cs01']);
  assert.deepEqual(references(t).scales, ['gr10']);
  assert.equal(canonical({ b: 1, a: [{ d: 2, c: 1 }] }), '{"a":[{"c":1,"d":2}],"b":1}');
  assert.equal(digestOf(t), digestOf(JSON.parse(JSON.stringify(t))));
  for (const [raw, problem] of [
    [{ kind: 'nope' }, 'kind'],
    [{ kind: 'all_of', children: [] }, 'children'],
    [{ kind: 'at_least', n: 3, children: [{ kind: 'in_programme', programmeId: 'pg_bsc_cs01' }] }, 'n'],
    [{ kind: 'min_ects', min: 7.3 }, 'min'],
    [
      {
        kind: 'all_of',
        children: [
          { kind: 'in_programme', id: 'a', programmeId: 'pg_bsc_cs01' },
          { kind: 'in_programme', id: 'a', programmeId: 'pg_bsc_cs01' },
        ],
      },
      'id_twice',
    ],
    [{ kind: 'course_passed', courseId: co(1), extra: 1 }, 'unknown extra'],
  ] as const) {
    const r: { ok: boolean; problem?: string } = readTree(raw);
    assert.equal(r.ok, false);
    assert.equal(r.problem, problem);
  }
  let deep: unknown = { kind: 'in_programme', programmeId: 'pg_bsc_cs01' };
  for (let i = 0; i < 12; i++) deep = { kind: 'all_of', children: [deep] };
  assert.equal(readTree(deep).ok, false);
});

test('grades are compared as the scale writes them', () => {
  assert.equal(threshold(gr10, '5'), 5000);
  assert.equal(threshold(gr10, '11'), null);
  assert.equal(threshold(ects, 'C'), 7000);
  assert.equal(reaches(gr10, 4950, '5'), true); // shows 5.0
  assert.equal(reaches(gr10, 4940, '5'), false); // shows 4.9
  assert.equal(reaches(ects, 7000, 'c'), true);
  assert.equal(reaches(ects, 6999, 'C'), false);
});

test('the audit: what is missing, with progress per requirement, and none of it once met', () => {
  const t = tree();
  const some = facts([fact(1, 'CS101', 6, 8000), fact(2, 'CS102', 6, 6000), fact(4, 'CS305', 6, 7000)]);
  const a = evaluate(1, t, some) ?? assert.fail();
  assert.equal(a.met, false);
  const by = new Map(flatten(a.tree).map(e => [e.id, e]));
  assert.deepEqual([by.get('compulsory')?.have, by.get('compulsory')?.need], [2, 3]);
  assert.deepEqual([by.get('electives')?.have, by.get('electives')?.need, by.get('electives')?.progress], [6, 12, 5000]);
  assert.equal(by.get('average')?.met, true);
  assert.equal(by.get('average')?.shown?.have, '7.0');
  assert.deepEqual(
    a.missing.map(m => m.kind),
    ['course', 'ects', 'ects', 'choose'],
  );
  const all = facts([
    fact(1, 'CS101', 6, 8000),
    fact(2, 'CS102', 6, 6000),
    fact(3, 'CS201', 6, 7000),
    fact(4, 'CS305', 6, 7000),
    fact(5, 'CS330', 6, 9000),
    fact(6, 'TH400', 18, 8000),
    fact(7, 'IN490', 12, null),
  ]);
  const done = evaluate(1, t, all) ?? assert.fail();
  assert.equal(done.met, true);
  assert.equal(done.progress, 10000);
  assert.deepEqual(done.missing, []);
});

test('min ECTS with a cap, max ECTS, at least n, a grade, a programme', () => {
  const f = facts([fact(1, 'CS101', 6, 8000), fact(2, 'CS102', 6, 3000), fact(3, 'CS201', 6, 9000)]);
  const r = readTree({
    kind: 'at_least',
    id: 'r',
    n: 3,
    children: [
      { kind: 'min_ects', id: 'cap', min: 12, caps: [{ from: { level: 1 }, max: 6 }] },
      { kind: 'max_ects', id: 'max', max: 6, from: { codePrefixes: ['CS1'] } },
      { kind: 'course_grade', id: 'g', courseId: co(2), min: '5', scale: 'gr10' },
      { kind: 'in_programme', id: 'sec', programmeId: 'pg_bsc_cs_sec' },
    ],
  });
  assert.ok(r.ok);
  const a = evaluate(1, r.tree, f) ?? assert.fail();
  const by = new Map(flatten(a.tree).map(e => [e.id, e]));
  assert.deepEqual([by.get('cap')?.have, by.get('cap')?.met], [12, true]);
  assert.deepEqual(
    [by.get('max')?.have, by.get('max')?.met, by.get('max')?.missing],
    [12, false, [{ kind: 'over', node: 'max', ects: 6 }]],
  );
  assert.deepEqual(by.get('g')?.missing, [{ kind: 'grade', node: 'g', courseId: co(2), need: '5', have: '3.0', scale: 'gr10' }]);
  assert.equal(by.get('sec')?.met, false);
  assert.equal(a.met, false);
  const m = a.missing[0];
  assert.ok(m?.kind === 'choose' && m.n === 2 && m.options.length === 3);
});

/** a random tree of every kind, and random facts */
function rand(seed: number) {
  let s = seed;
  const next = (): number => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)] as T;
  const node = (depth: number): unknown => {
    const k =
      depth < 3 && next() < 0.4
        ? pick(['all_of', 'any_of', 'at_least'])
        : pick(['course_passed', 'course_grade', 'all_passed', 'min_ects', 'max_ects', 'min_average', 'in_programme']);
    const c = (): string => co(1 + Math.floor(next() * 8));
    switch (k) {
      case 'all_of':
      case 'any_of':
      case 'at_least': {
        const children = Array.from({ length: 1 + Math.floor(next() * 4) }, () => node(depth + 1));
        return k === 'at_least' ? { kind: k, n: 1 + Math.floor(next() * children.length), children } : { kind: k, children };
      }
      case 'course_passed':
        return { kind: k, courseId: c() };
      case 'course_grade':
        return { kind: k, courseId: c(), min: String(Math.floor(next() * 10)), scale: 'gr10' };
      case 'all_passed':
        return { kind: k, from: pick([{ level: 1 }, { programmeId: 'pg_bsc_cs01', kind: 'elective' }, { courses: [c(), c()] }]) };
      case 'min_ects':
        return { kind: k, min: 6 * (1 + Math.floor(next() * 8)), ...(next() < 0.5 ? { caps: [{ from: { level: 3 }, max: 6 }] } : {}) };
      case 'max_ects':
        return { kind: k, max: 6 * Math.floor(next() * 5), from: { codePrefixes: ['CS'] } };
      case 'min_average':
        return { kind: k, min: pick(['C', 'E', 'A']), scale: 'ects', weighting: pick(['ects', 'plain']) };
      default:
        return { kind: 'in_programme', programmeId: pick(['pg_bsc_cs01', 'pg_bsc_cs_sec']) };
    }
  };
  const courses = known
    .filter(() => next() < 0.6)
    .map(k => ({ ...k, completed: true, score: next() < 0.15 ? null : Math.floor(next() * 10001), hypothetical: false }));
  return { raw: node(1), facts: facts(courses, next() < 0.5 ? ['pg_bsc_cs01'] : ['pg_bsc_cs01', 'pg_bsc_cs_sec']) };
}

test('over 500 random trees and facts: met exactly when nothing is missing, at every node; the same answer every time', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const { raw, facts: f } = rand(seed);
    const r = readTree(raw);
    assert.ok(r.ok, `seed ${String(seed)}`);
    const a = evaluate(1, r.tree, f) ?? assert.fail();
    for (const e of flatten(a.tree)) {
      assert.equal(e.met, e.missing.length === 0, `seed ${String(seed)} node ${e.id}`);
      assert.equal(e.met, e.progress === 10000, `seed ${String(seed)} node ${e.id} progress`);
    }
    assert.equal(a.met, a.missing.length === 0);
    // the same tree (a copy, its keys in another order) gives the same answer
    const copy = JSON.parse(canonical(r.tree)) as RuleNode;
    assert.equal(canonical(evaluate(1, copy, f)), canonical(a));
  }
});

test('versions: a learner is bound to their intake year; a version never moves a learner already bound', () => {
  const vs = [
    { version: 1, intakeYear: 2025 },
    { version: 2, intakeYear: 2027 },
  ];
  assert.equal(boundVersion(vs, 2024), null);
  assert.equal(boundVersion(vs, 2025)?.version, 1);
  assert.equal(boundVersion(vs, 2026)?.version, 1);
  assert.equal(boundVersion(vs, 2030)?.version, 2);
  assert.equal(publishable(vs, 2028), true);
  assert.equal(publishable(vs, 2024), true);
  assert.equal(publishable(vs, 2026), false);
  assert.equal(publishable(vs, 2027), false);
  assert.equal(evaluate(9, tree(), facts([])), null);
});

test('compare two trees: added, removed, changed, moved by key', () => {
  const a = tree();
  const r = readTree({
    ...RAW,
    children: [
      { kind: 'min_ects', id: 'electives', label: 'Electives A', min: 18, from: { programmeId: 'pg_bsc_cs01', kind: 'elective' } },
      RAW.children[0],
      RAW.children[2],
      { kind: 'all_of', id: 'grp', children: [RAW.children[3] as object] },
    ],
  });
  assert.ok(r.ok);
  const ch = compareTrees(a, r.tree);
  assert.deepEqual(
    ch.map(c => `${c.change}:${c.id}`),
    ['changed:electives', 'added:grp', 'moved:average', 'removed:project', 'removed:n1', 'removed:n2', 'removed:n3', 'removed:n4'],
  );
  assert.deepEqual(compareTrees(a, a), []);
});

test('what-if changes the facts in memory: planned courses, assumed grades, another programme', () => {
  const f = facts([fact(1, 'CS101', 6, 8000)]);
  const before = JSON.stringify(f);
  const r = applyChanges(
    f,
    {
      planned: [{ courseId: co(5), grade: 'B', scale: 'ects' }],
      grades: [{ courseId: co(1), grade: '9', scale: 'gr10' }],
      addProgrammes: ['pg_bsc_cs_sec'],
    },
    SCALES,
  );
  assert.ok(r.ok);
  assert.equal(JSON.stringify(f), before);
  assert.deepEqual(r.facts.programmes, ['pg_bsc_cs01', 'pg_bsc_cs_sec']);
  assert.deepEqual(
    r.facts.courses.map(c => [c.code, c.score, c.hypothetical]),
    [
      ['CS101', 9000, true],
      ['CS330', 8500, true],
    ],
  );
  const bad = applyChanges(f, { grades: [{ courseId: co(1), grade: 'Z', scale: 'ects' }] }, SCALES);
  assert.deepEqual(!bad.ok && bad.problem, { rule: 'grade_not_in_scale', grade: 'Z', scale: 'ects' });
  assert.equal(!applyChanges(f, { planned: [{ courseId: 'co_unknown01' }] }, SCALES).ok, true);
  const now = evaluate(1, tree(), f) ?? assert.fail();
  const after = evaluate(1, tree(), r.facts) ?? assert.fail();
  const cmp = compareAudits(now, after);
  assert.equal(cmp.find(c => c.id === 'electives')?.changed, true);
  assert.equal(cmp.find(c => c.id === 'compulsory')?.changed, false);
});

test('the transcript document: the same snapshot prints the same document; pages carry the table', () => {
  const words = Object.fromEntries(
    [
      'title',
      'learner',
      'programme',
      'intake',
      'course',
      'code',
      'term',
      'ects',
      'grade',
      'completed',
      'total_ects',
      'average',
      'requirements_met',
      'requirements_open',
      'issued',
      'signed',
      'check',
      'page',
    ].map(k => [k, k]),
  ) as never;
  const snap = {
    format: 1 as const,
    tenantId: 'tn_abcdef',
    institution: 'Westbay University',
    personId: 'p_1',
    learnerName: 'Άννα Παπαδοπούλου',
    programme: { id: 'pg_bsc_cs01', code: 'BSc-CS', name: 'BSc Computer Science', ects: 240 },
    intakeYear: 2024,
    language: 'el' as const,
    lines: Array.from({ length: 80 }, (_, i) => ({
      courseId: co(i),
      code: `CS${String(100 + i)}`,
      title: `Course ${String(i)}`,
      ects: 6,
      termId: null,
      grade: '8.0',
      completedOn: '2026-06-30',
    })),
    totals: { ects: 420, average: '8.0', scale: '0–10' },
    audit: { ruleId: 'rl_abcdef', version: 1, met: true },
    issuedOn: '2027-03-04',
    words,
    status: null,
  };
  const sig = { alg: 'EdDSA' as const, kid: 'k1', value: 'x'.repeat(86) };
  const a = transcriptDocument(snap, 'd'.repeat(64), sig, 'https://noema-academy.com/check');
  assert.equal(canonical(a), canonical(transcriptDocument(snap, 'd'.repeat(64), sig, 'https://noema-academy.com/check')));
  assert.equal(a.pages.length, 3);
  assert.ok(a.pages.every(p => p.some(i => i.kind === 'text' && i.text === 'code')));
  assert.equal(
    weightedMean([
      { ects: 6, score: 8000 },
      { ects: 12, score: 5000 },
      { ects: 6, score: null },
    ]),
    6000,
  );
});

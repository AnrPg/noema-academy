/// <reference types="node" />
/**
 * The exams' domain (plan S1-ASM, docs/adr/087): the seeded generator, items, the blueprint's check, variants and their
 * comparability, accommodations as an exam applies them. Pure: no store, no clock.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Accommodation } from '../../../contracts/enrolment.ts';
import { DEFAULT_DELIVERY, type BankItem, type Blueprint, type ItemContent } from '../../../contracts/exams.ts';
import { applyTo, minutesWith } from './accommodations.ts';
import { checkBlueprint, cleanBlueprint, marksPlan, matchCells } from './blueprint.ts';
import { cleanContent, placeholdersOf, withValues } from './items.ts';
import { rngOf, shuffled } from './seed.ts';
import { comparability, drawVariant, oralCheckFor, totalsOf, variantSeed } from './variants.ts';

const LO = 'lo_frac00001';
const LO2 = 'lo_frac00002';
const content = (over: Partial<ItemContent> = {}): ItemContent => ({
  kind: 'short',
  stem: 'Work out 1 + 1.',
  options: [],
  key: '2',
  points: 2,
  outcomes: [LO],
  levels: [{ dimension: 'cognitive-process', value: 'apply' }],
  difficulty: 2,
  params: [],
  tags: [],
  ...over,
});
const bankItem = (id: string, family: string | null, over: Partial<ItemContent> = {}): BankItem => ({
  item: {
    id,
    tenantId: 'tn_abc123',
    unitId: null,
    sharedWith: [],
    family,
    status: 'active',
    version: 1,
    createdBy: 't',
    createdAt: 0,
    updatedBy: 't',
    updatedAt: 0,
  },
  content: content(over),
});
/** apply × LO: 6 families of difficulty 2–3; understand × LO2: 3 families */
const BANK: BankItem[] = [
  ...['a', 'b', 'c', 'd', 'e', 'f'].map((f, i) =>
    bankItem(`xi_apply00${String(i)}`, `fam-${f}`, { difficulty: 2 + (i % 2), params: [], stem: `Apply ${f}` }),
  ),
  ...['g', 'h', 'i'].map((f, i) =>
    bankItem(`xi_under00${String(i)}`, `fam-${f}`, {
      outcomes: [LO2],
      levels: [{ dimension: 'cognitive-process', value: 'understand' }],
      difficulty: 3,
    }),
  ),
];
const BP: Blueprint = {
  dimension: 'cognitive-process',
  levels: ['understand', 'apply'],
  cells: [
    { outcomeId: LO, level: 'apply', count: 2 },
    { outcomeId: LO2, level: 'understand', count: 1 },
  ],
  unitId: null,
};

test('the generator: the same seed gives the same numbers, another seed others', () => {
  const a = rngOf('seed');
  const b = rngOf('seed');
  const xs = [a.next(), a.next(), a.below(10)];
  assert.deepEqual([b.next(), b.next(), b.below(10)], xs);
  assert.notDeepEqual([rngOf('other').next()], [xs[0]]);
  assert.deepEqual(shuffled([1, 2, 3, 4, 5], rngOf('s')), shuffled([1, 2, 3, 4, 5], rngOf('s')));
});

test('an item: a choice names its right options; a parametric stem declares every parameter it uses', () => {
  assert.equal(cleanContent({ ...content(), kind: 'choice', options: ['1', '2'], key: '1' }).ok, true);
  assert.deepEqual(cleanContent({ ...content(), kind: 'choice', options: ['1', '2'], key: '2' }), { ok: false, path: 'key' });
  assert.deepEqual(cleanContent({ ...content(), stem: 'Work out {{a}} + 1.' }), { ok: false, path: 'stem' });
  const p = cleanContent({ ...content(), stem: 'Work out {{a}} + 1.', params: [{ name: 'a', min: 1, max: 9 }] });
  assert.equal(p.ok, true);
  assert.deepEqual(placeholdersOf('{{a}} and {{b}} and {{a}}'), ['a', 'b']);
  assert.equal(withValues('Work out {{a}} + 1.', { a: 4 }), 'Work out 4 + 1.');
  assert.deepEqual(cleanContent({ ...content(), points: 0.3 }), { ok: false, path: 'points' });
});

test('the blueprint: cells unique on declared levels; the check reports the cells the bank cannot fill', () => {
  assert.equal(cleanBlueprint({ levels: ['apply'], cells: [{ outcomeId: LO, level: 'apply', count: 2 }] }).ok, true);
  assert.deepEqual(cleanBlueprint({ levels: ['apply'], cells: [{ outcomeId: LO, level: 'create', count: 2 }] }), {
    ok: false,
    path: 'cells/0/level',
  });
  const one = checkBlueprint(BP, BANK, 1);
  assert.equal(one.complete, true);
  assert.equal(one.distinct, true);
  const short = checkBlueprint({ ...BP, cells: [{ outcomeId: LO2, level: 'understand', count: 3 }] }, BANK, 30);
  assert.equal(short.complete, true);
  assert.equal(short.distinct, false, 'three families for three items: every variant alike');
  assert.equal(short.cells[0]?.short, 1);
  const gap = checkBlueprint({ ...BP, cells: [{ outcomeId: LO2, level: 'apply', count: 1 }] }, BANK, 1);
  assert.equal(gap.complete, false);
});

test('variants: deterministic by seed, every cell filled with different families, close in difficulty', () => {
  const seedA = variantSeed('exam-seed', { learnerId: 'maria' });
  const a1 = drawVariant(seedA, BP, BANK, DEFAULT_DELIVERY);
  const a2 = drawVariant(seedA, BP, BANK, DEFAULT_DELIVERY);
  assert.ok(a1);
  assert.deepEqual(a1, a2, 'the same seed gives the same variant');
  assert.equal(a1.length, 3);
  assert.equal(new Set(a1.map(i => i.family)).size, 3, 'never two items of one family');
  const learners = Array.from({ length: 12 }, (_, k) => `p${String(k)}`);
  const variants = learners.map(l => {
    const items = drawVariant(variantSeed('exam-seed', { learnerId: l }), BP, BANK, DEFAULT_DELIVERY) ?? [];
    return { items, ...totalsOf(items) };
  });
  const c = comparability(variants, BP, 50);
  assert.equal(c.cellsMatch, true);
  assert.equal(c.comparable, true, `spread ${String(c.spread)}`);
  assert.ok(c.distinct > 1, 'variants differ');
  assert.equal(drawVariant('x', { ...BP, cells: [{ outcomeId: LO2, level: 'understand', count: 4 }] }, BANK, DEFAULT_DELIVERY), null);
  // parametric: each variant its own values, within the bounds
  const param = [bankItem('xi_param0001', null, { stem: '{{a}} + 1', params: [{ name: 'a', min: 10, max: 20, step: 2 }] })];
  const pb: Blueprint = { ...BP, cells: [{ outcomeId: LO, level: 'apply', count: 1 }] };
  const values = learners.map(
    l => drawVariant(variantSeed('s', { learnerId: l }), pb, param, { ...DEFAULT_DELIVERY, mode: 'parametric' })?.[0]?.values['a'],
  );
  assert.ok(values.every(v => v !== undefined && v >= 10 && v <= 20 && v % 2 === 0));
  assert.ok(new Set(values).size > 1);
  // the oral check: a share of the learners, chosen by the seed
  assert.equal(oralCheckFor('s', learners, 25).size, 3);
  assert.deepEqual(oralCheckFor('s', learners, 25), oralCheckFor('s', learners, 25));
});

test('accommodations: extra time and breaks lengthen the minutes; one that changes what is measured waits for a person', () => {
  const reader: Accommodation = { id: 'ac_reader001', kind: 'reader', appliesTo: ['exams'], alters: ['reading'] };
  const extra: Accommodation = { id: 'ac_extra0001', kind: 'extra_time', extraTimePercent: 25, appliesTo: ['exams'], alters: [] };
  const later: Accommodation = { id: 'ac_later0001', kind: 'separate_room', appliesTo: ['exams'], alters: [], from: '2028-01-01' };
  const e = applyTo(60, '2027-03-18', ['reading'], [reader, extra, later], [], new Map());
  assert.equal(e.minutes, 75);
  assert.equal(e.pending, true);
  assert.equal(e.comparable, true, 'nothing measured is changed until a person applies the reader');
  assert.deepEqual(
    e.applied.map(a => [a.accommodationId, a.decision]),
    [
      ['ac_reader001', 'pending'],
      ['ac_extra0001', 'applied'],
    ],
  );
  const decided = applyTo(
    60,
    '2027-03-18',
    ['reading'],
    [reader, extra],
    e.applied,
    new Map([['ac_reader001', { decision: 'apply' as const, by: 't', at: 1 }]]),
  );
  assert.equal(decided.comparable, false, 'flagged not comparable');
  assert.equal(decided.pending, false);
  // kept on the next reading while what it changes stays the same
  assert.equal(applyTo(60, '2027-03-18', ['reading'], [reader], decided.applied, new Map()).applied[0]?.decision, 'applied');
  assert.equal(
    applyTo(60, '2027-03-18', ['calculation'], [reader], [], new Map()).comparable,
    true,
    'a reader in a maths test changes nothing measured',
  );
  assert.equal(
    minutesWith(90, [
      {
        accommodationId: 'x',
        kind: 'rest_breaks',
        breakMinutesPerHour: 5,
        constructs: [],
        decision: 'applied',
        decidedBy: null,
        decidedAt: null,
      },
    ]),
    100,
  );
});

test('accommodations: rest breaks count the hours begun of the extended time (S2-18)', () => {
  const on = (kind: 'extra_time' | 'rest_breaks', n: number) => ({
    accommodationId: kind,
    kind,
    ...(kind === 'extra_time' ? { extraTimePercent: n } : { breakMinutesPerHour: n }),
    constructs: [],
    decision: 'applied' as const,
    decidedBy: null,
    decidedAt: null,
  });
  // 120 minutes + 50 % = 180 minutes sat: three hours begun, three breaks of 10
  assert.equal(minutesWith(120, [on('extra_time', 50), on('rest_breaks', 10)]), 210);
});

/** two cells that share isomorph families: A has f1, f2, f3; B has f1, f2, f4 (S2-01) */
const SHARED_LO = 'lo_share0001';
const sharedItem = (id: string, family: string, level: string, points = 2): BankItem =>
  bankItem(id, family, { outcomes: [SHARED_LO], levels: [{ dimension: 'cognitive-process', value: level }], points });
const SHARED_BANK: BankItem[] = [
  sharedItem('xi_a_f1', 'f1', 'apply'),
  sharedItem('xi_a_f2', 'f2', 'apply'),
  sharedItem('xi_a_f3', 'f3', 'apply'),
  sharedItem('xi_b_f1', 'f1', 'understand'),
  sharedItem('xi_b_f2', 'f2', 'understand'),
  sharedItem('xi_b_f4', 'f4', 'understand'),
];
const SHARED_BP: Blueprint = {
  dimension: 'cognitive-process',
  levels: ['understand', 'apply'],
  cells: [
    { outcomeId: SHARED_LO, level: 'apply', count: 2 },
    { outcomeId: SHARED_LO, level: 'understand', count: 2 },
  ],
  unitId: null,
};

test('variants: cells that share families are filled whenever the bank can fill them, for every seed (S2-01)', () => {
  assert.equal(checkBlueprint(SHARED_BP, SHARED_BANK, 30).complete, true);
  const learners = Array.from({ length: 200 }, (_, k) => `learner${String(k)}`);
  for (const l of learners) {
    const v = drawVariant(variantSeed('exam-seed', { learnerId: l }), SHARED_BP, SHARED_BANK, DEFAULT_DELIVERY);
    assert.ok(v, `a variant for ${l}`);
    assert.equal(v.length, 4);
    assert.equal(new Set(v.map(i => i.family)).size, 4, 'never two items of one family');
    assert.equal(v.filter(i => i.level === 'apply').length, 2);
  }
  // deterministic per seed, and the seeds do not all find the same filling
  const one = (l: string) => drawVariant(variantSeed('s', { learnerId: l }), SHARED_BP, SHARED_BANK, DEFAULT_DELIVERY);
  assert.deepEqual(one('x'), one('x'));
  assert.ok(
    new Set(
      learners.map(l =>
        JSON.stringify(
          one(l)
            ?.map(i => i.itemId)
            .sort(),
        ),
      ),
    ).size > 1,
  );
  // a bank that truly cannot: three cells of 2 over four families — the check and the draw agree, naming what is unfilled
  const three: Blueprint = {
    ...SHARED_BP,
    levels: ['understand', 'apply', 'create'],
    cells: [...SHARED_BP.cells, { outcomeId: SHARED_LO, level: 'create', count: 1 }],
  };
  const bank3 = [...SHARED_BANK, sharedItem('xi_c_f1', 'f1', 'create')];
  const check = checkBlueprint(three, bank3, 1);
  assert.equal(check.complete, false, 'four families for five places');
  assert.equal(
    check.cells.reduce((s, c) => s + c.unfilled, 0),
    1,
  );
  assert.ok(
    check.cells.every(c => c.families >= c.count),
    'each cell alone has enough families: only the matching sees it',
  );
  assert.equal(drawVariant('x', three, bank3, DEFAULT_DELIVERY), null);
  assert.deepEqual(
    matchCells(three, bank3, rngOf('a')).unfilled.reduce((s, n) => s + n, 0),
    1,
  );
});

test('variants: every variant is drawn to one marks plan, and comparability refuses unequal totals (S2-09, S2-R2-03)', () => {
  // cell A: three families worth 2 and one worth 5 — every variant takes two of the 2-point ones
  const bank = [
    sharedItem('xi_p1', 'p1', 'apply', 2),
    sharedItem('xi_p2', 'p2', 'apply', 2),
    sharedItem('xi_p3', 'p3', 'apply', 5),
    sharedItem('xi_p4', 'p4', 'apply', 2),
  ];
  const bp: Blueprint = { ...SHARED_BP, cells: [{ outcomeId: SHARED_LO, level: 'apply', count: 2 }] };
  assert.equal(marksPlan(bp, bank)?.total, 4);
  const vs = Array.from({ length: 40 }, (_, k) => {
    const items = drawVariant(variantSeed('e', { learnerId: `l${String(k)}` }), bp, bank, DEFAULT_DELIVERY) ?? [];
    return { items, ...totalsOf(items) };
  });
  assert.ok(vs.every(v => v.points === 4));
  assert.equal(comparability(vs, bp, 50).comparable, true);
  // two variants that fill the grid alike but carry 4 and 7 marks are not comparable
  const first = vs[0] as (typeof vs)[number];
  const unequal = [first, { ...first, points: 7 }];
  const c = comparability(unequal, bp, 50);
  assert.equal(c.pointsSpread, 3);
  assert.equal(c.comparable, false);
});

test('variants: a cell mixing 1-, 2- and 3-mark items gives every learner the same total, with papers that differ (S2-R2-03)', () => {
  // the review's bank: one cell of three places; three families worth 1 and seven worth 2 to 8 (one each)
  const bank = [
    ...['a1', 'a2', 'a3'].map(f => sharedItem(`xi_${f}`, f, 'apply', 1)),
    ...[2, 3, 4, 5, 6, 7, 8].map((p, i) => sharedItem(`xi_b${String(i)}`, `b${String(i)}`, 'apply', p)),
  ];
  const bp: Blueprint = { ...SHARED_BP, cells: [{ outcomeId: SHARED_LO, level: 'apply', count: 3 }] };
  const plan = marksPlan(bp, bank);
  // two of the three 1-mark families and the 2-mark one: three different papers, each worth 4
  assert.deepEqual(plan?.cells[0], [
    { points: 1, count: 2, families: 3 },
    { points: 2, count: 1, families: 1 },
  ]);
  assert.equal(plan.total, 4);
  const vs = Array.from({ length: 30 }, (_, k) => {
    const items = drawVariant(variantSeed('exam', { learnerId: `l${String(k)}` }), bp, bank, DEFAULT_DELIVERY) ?? [];
    return { items, ...totalsOf(items) };
  });
  assert.ok(
    vs.every(v => v.items.length === 3 && v.points === 4),
    'every learner’s paper carries 4 marks',
  );
  const c = comparability(vs, bp, 1000);
  assert.equal(c.pointsSpread, 0);
  assert.equal(c.distinct, 3);
  assert.equal(checkBlueprint(bp, bank, 30).total, 4);

  // two cells of 1-, 2- and 3-mark items: one plan, and the totals hold over many seeds
  const LO_B = 'lo_share0002';
  const mixed = [
    ...[1, 1, 2, 2, 3, 3, 1, 2].map((p, i) => sharedItem(`xi_m${String(i)}`, `m${String(i)}`, 'apply', p)),
    ...[3, 2, 1, 3, 2].map((p, i) =>
      bankItem(`xi_n${String(i)}`, `n${String(i)}`, {
        outcomes: [LO_B],
        levels: [{ dimension: 'cognitive-process', value: 'apply' }],
        points: p,
      }),
    ),
  ];
  const two: Blueprint = {
    ...SHARED_BP,
    cells: [
      { outcomeId: SHARED_LO, level: 'apply', count: 4 },
      { outcomeId: LO_B, level: 'apply', count: 2 },
    ],
  };
  const p2 = marksPlan(two, mixed);
  assert.ok(p2);
  const totals = new Set(
    Array.from(
      { length: 60 },
      (_, k) => totalsOf(drawVariant(variantSeed('s', { learnerId: `x${String(k)}` }), two, mixed, DEFAULT_DELIVERY, p2) ?? []).points,
    ),
  );
  assert.deepEqual([...totals], [p2.total]);
  // each cell's places add up to its count
  assert.deepEqual(
    p2.cells.map(c => c.reduce((s, x) => s + x.count, 0)),
    [4, 2],
  );
});

test('variants: the marks plan follows the grid when cells share families, and is refused only when the grid cannot be filled (S2-R2-03)', () => {
  // f1 and f2 serve both cells; the 'understand' cell's 1-mark items are f1 and f2 only, the 'apply' cell's wanted mix
  // would take f1 and f2 too — the plan comes from a filling of the grid instead, and every variant carries its total
  const bank = [
    sharedItem('xi_a_f1', 'f1', 'apply', 1),
    sharedItem('xi_a_f2', 'f2', 'apply', 1),
    sharedItem('xi_a_f3', 'f3', 'apply', 3),
    sharedItem('xi_b_f1', 'f1', 'understand', 1),
    sharedItem('xi_b_f2', 'f2', 'understand', 1),
  ];
  const bp: Blueprint = {
    ...SHARED_BP,
    cells: [
      { outcomeId: SHARED_LO, level: 'apply', count: 1 },
      { outcomeId: SHARED_LO, level: 'understand', count: 2 },
    ],
  };
  const plan = marksPlan(bp, bank);
  assert.ok(plan);
  assert.equal(plan.total, 5);
  for (let k = 0; k < 40; k++) assert.equal(totalsOf(drawVariant(`s${String(k)}`, bp, bank, DEFAULT_DELIVERY, plan) ?? []).points, 5);
  // three places of 'understand' from two families: no filling, no plan
  assert.equal(marksPlan({ ...bp, cells: [{ outcomeId: SHARED_LO, level: 'understand', count: 3 }] }, bank), null);
  assert.equal(checkBlueprint({ ...bp, cells: [{ outcomeId: SHARED_LO, level: 'understand', count: 3 }] }, bank, 1).total, null);
});

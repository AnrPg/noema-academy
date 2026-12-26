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
import { checkBlueprint, cleanBlueprint } from './blueprint.ts';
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

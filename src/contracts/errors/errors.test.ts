/** The error ontology's data: sound (families, frames, cards, priors summing to 1), the 13 map categories in the crosswalk,
    and the two subtypes that are not the learner's. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ERROR_CROSSWALK, ERROR_TAXONOMY, causePriors, checkTaxonomy, expectedForCats, isFailureSubtype, subtypeOf } from './index.ts';

test('the taxonomy and the crosswalk are sound', () => {
  assert.deepEqual(checkTaxonomy(), []);
});

test('10 families, 78 subtypes, causes D01–D21, 20 cards', () => {
  assert.equal(ERROR_TAXONOMY.families.length, 10);
  assert.equal(Object.keys(ERROR_TAXONOMY.subtypes).length, 78);
  assert.deepEqual(
    Object.keys(ERROR_TAXONOMY.causes),
    Array.from({ length: 21 }, (_, i) => `D${String(i + 1).padStart(2, '0')}`),
  );
  assert.equal(ERROR_TAXONOMY.cards.length, 20);
});

test('the 13 categories of a knowledge point are in the crosswalk', () => {
  const cats = [
    'pitfall',
    'confusable',
    'falsefriend',
    'detail',
    'sequence',
    'multipart',
    'nomenclature',
    'acronym',
    'formula',
    'edge',
    'recent',
    'hard-understand',
    'hard-remember',
  ];
  assert.deepEqual(Object.keys(ERROR_CROSSWALK.cats).sort(), [...cats].sort());
});

test('item_defect and interface_barrier invalidate, they are not the learner’s errors', () => {
  for (const id of ['item_defect', 'interface_barrier']) {
    const s = subtypeOf(id);
    assert.ok(s);
    assert.equal(s.learner, false);
    assert.equal(s.action, 'invalidate');
  }
  assert.deepEqual(causePriors('item_defect'), { D11: 1 });
});

test('a subtype takes its family’s priors; several cats average theirs', () => {
  assert.equal(isFailureSubtype('near_neighbor_swap'), true);
  assert.equal(isFailureSubtype('learning_style'), false);
  assert.deepEqual(causePriors('near_neighbor_swap'), { D13: 0.5, D03: 0.3, D02: 0.2 });
  const e = expectedForCats(['confusable', 'edge', 'nope']);
  assert.ok(Math.abs(Object.values(e.causes).reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.ok(e.subtypes.includes('prototype_trap') && e.cards.includes('contrastive_pair'));
});

test('a broken prior is caught', () => {
  const [first, ...rest] = ERROR_TAXONOMY.families;
  assert.ok(first);
  const bad = { ...ERROR_TAXONOMY, families: [{ ...first, causes: { D05: 0.4 } }, ...rest] };
  assert.ok(checkTaxonomy(bad).some(m => m.includes('priors sum to 0.4')));
});

test('checkTaxonomy reads the taxonomy it is given: a new family is known, a bad prior of a new subtype is found', () => {
  const fam = { ...ERROR_TAXONOMY.families[0], id: 'new_family' } as (typeof ERROR_TAXONOMY.families)[number];
  const first = Object.values(ERROR_TAXONOMY.subtypes).find(s => s.learner);
  assert.ok(first);
  const t = {
    ...ERROR_TAXONOMY,
    families: [...ERROR_TAXONOMY.families, fam],
    subtypes: { ...ERROR_TAXONOMY.subtypes, new_one: { ...first, family: 'new_family' } },
  };
  assert.deepEqual(checkTaxonomy(t), []);
  const bad = { ...t, subtypes: { ...t.subtypes, new_one: { ...first, family: 'new_family', causes: { D01: 0.3 } } } };
  assert.ok(checkTaxonomy(bad).some(m => m.startsWith('subtype new_one: priors sum to 0.3')));
});

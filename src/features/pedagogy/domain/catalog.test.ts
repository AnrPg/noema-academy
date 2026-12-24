import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleRelease } from '../../../ports/contract/pedagogy.contract.ts';
import type { PedagogyRelease } from '../../../contracts/pedagogy.ts';
import { canonicalJson, compareVersions, firstLine, indexRelease, itemSchema, releaseHash, releaseProblems, searchKey } from './catalog.ts';
import { releaseWarnings } from './release-warnings.ts';
import { UNRATED } from '../../../contracts/pedagogy.ts';

const en = (s: string) => ({ en: s });
const rich = (): PedagogyRelease => {
  const r = sampleRelease();
  return {
    ...r,
    dimensions: [
      ...r.dimensions,
      {
        id: 'poe-phase',
        name: en('POE phase'),
        ordered: true,
        values: [
          { id: 'predict', name: en('Predict') },
          { id: 'observe', name: en('Observe') },
          { id: 'explain', name: en('Explain') },
        ],
      },
    ],
    terms: [
      ...r.terms,
      {
        id: 'predict-observe-explain',
        axis: 'technique',
        name: { en: 'Predict–observe–explain', el: 'Πρόβλεψη–παρατήρηση–εξήγηση', ru: 'Предскажи–понаблюдай–объясни' },
        aliases: ['POE'],
        field: 'general',
        evidence: 'strong',
        itemDimensions: [{ dimension: 'poe-phase', required: true, coverage: { rule: 'each_value' } }],
      },
      {
        id: 'bloom-low',
        axis: 'technique',
        name: en('Recall drill'),
        aliases: [],
        field: 'general',
        itemDimensions: [{ dimension: 'bloom-process', required: false, values: ['remember'], coverage: { rule: 'any_item', min: 2 } }],
      },
    ],
  };
};

test('the hash names the content: key order does not matter, a changed letter does', () => {
  assert.equal(canonicalJson({ b: 1, a: [{ d: 2, c: undefined }] }), '{"a":[{"d":2}],"b":1}');
  const r = sampleRelease();
  const { bindings, ...rest } = r;
  const shuffled = JSON.parse(JSON.stringify({ bindings, ...rest })) as PedagogyRelease;
  assert.equal(releaseHash(shuffled), releaseHash(r));
  assert.notEqual(releaseHash(sampleRelease('1.0.0', 'Revised Bloom!')), releaseHash(r));
  assert.match(releaseHash(r), /^[0-9a-f]{64}$/);
});

test('versions order by number, not by text', () => {
  assert.equal(compareVersions('1.10.0', '1.9.3'), 1);
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
  assert.equal(compareVersions('0.9.9', '1.0.0'), -1);
});

test('a release’s warnings name what its readers lack: a language of a name or of a summary (review S2-06, round 2 S2-R2-03)', () => {
  const r = rich();
  const w = releaseWarnings(r);
  assert.deepEqual(releaseProblems(r), []);
  assert.ok(w.some(x => / term name\(s\) have no de$/.test(x)));
  const full = (l: { en: string }) => ({ el: l.en, ru: l.en, de: l.en, fr: l.en, ...l });
  const done: PedagogyRelease = {
    ...r,
    fields: r.fields.map(f => ({ ...f, name: full(f.name) })),
    axes: r.axes.map(a => ({ ...a, name: full(a.name), question: full(a.question) })),
    templates: r.templates.map(t => ({ ...t, name: full(t.name) })),
    terms: r.terms.map(t => ({ ...t, name: full(t.name), summary: full({ en: 'x' }) })),
    dimensions: r.dimensions.map(d => ({ ...d, name: full(d.name), values: d.values.map(v => ({ ...v, name: full(v.name) })) })),
  };
  assert.deepEqual(releaseWarnings(done), []);
  const noEn = { ...done, terms: done.terms.map((t, i) => (i === 0 ? { ...t, summary: { el: 'Ιδέα' } } : t)) };
  assert.deepEqual(releaseWarnings(noEn), ['1 term(s) have no English summary']);
  const enOnly = { ...done, terms: done.terms.map((t, i) => (i === 0 ? { ...t, summary: { en: 'x', el: 'χ' } } : t)) };
  assert.deepEqual(releaseWarnings(enOnly), [
    '1 term(s) have no ru summary',
    '1 term(s) have no de summary',
    '1 term(s) have no fr summary',
  ]);
});

test('a sound release has no problem; the 20 axes, the sub-axis and every reference are checked', () => {
  assert.deepEqual(releaseProblems(rich()), []);
  const r = rich();
  const bad: PedagogyRelease = {
    ...r,
    axes: [...r.axes, { ...(r.axes[0] as PedagogyRelease['axes'][number]), id: 'learning-theory', number: 21 }],
    terms: r.terms.map(t =>
      t.id === 'bloom-low'
        ? {
            ...t,
            subAxis: 'objective-taxonomy',
            itemDimensions: [{ dimension: 'difficulty', required: true, coverage: { rule: 'every_item' } }],
          }
        : t,
    ),
    templates: [
      {
        id: 'tpl',
        name: en('T'),
        aliases: [],
        family: 'planning',
        field: 'nowhere',
        rules: [{ axis: 'myth', mode: 'locked', terms: ['bloom-low'] }],
      },
    ],
    bindings: [{ term: 'nope', rules: ['x'], coverage: 'executable' }],
  };
  const p = releaseProblems(bad).join('\n');
  for (const want of [
    'exactly the 20 axes',
    'sub-axis objective-taxonomy is not on technique',
    'unknown dimension difficulty',
    'unknown field nowhere',
    'never chosen',
    'myth',
    'binding: unknown term nope',
  ])
    assert.ok(p.includes(want), want);
  const moved = {
    ...r,
    axes: r.axes.map(a => ({
      ...a,
      subAxes: a.id === 'technique' ? [{ id: 'objective-taxonomy', name: en('x') }] : a.id === 'planning-model' ? [] : a.subAxes,
    })),
  };
  assert.ok(releaseProblems(moved).some(x => x.includes('must be inside planning-model')));
});

test('search: any language, accents and case ignored, best first, filters', () => {
  const i = indexRelease(rich());
  assert.equal(searchKey('Ταξινομία ΑΝΑΘΕΩΡΗΜΈΝΗ'), 'ταξινομια αναθεωρημενη');
  assert.equal(i.search('poe').hits[0]?.term.id, 'predict-observe-explain');
  assert.equal(i.search('ΠΡΟΒΛΕΨΗ').hits[0]?.term.id, 'predict-observe-explain');
  assert.equal(i.search('понаблюдай').hits[0]?.term.id, 'predict-observe-explain');
  assert.equal(i.search('revised bloom').hits[0]?.score, 100);
  // an apostrophe joins its word: "Bloom's" is found by "blooms" (review S2-20)
  assert.equal(searchKey('Bloom’s revised taxonomy'), 'blooms revised taxonomy');
  assert.equal(searchKey("Fink's taxonomy"), 'finks taxonomy');
  // a French elision is a word break: its word is found with or without the article (round 2 S2-R2-07)
  assert.equal(searchKey('Grille d’évaluation'), 'grille d evaluation');
  const fr = indexRelease({
    ...rich(),
    terms: rich().terms.map(t =>
      t.id === 'predict-observe-explain' ? { ...t, name: { ...t.name, fr: 'Théorie cognitive de l’apprentissage multimédia' } } : t,
    ),
  });
  for (const q of ['apprentissage multimédia', 'l’apprentissage', "l'apprentissage multimedia", 'de l’apprentissage'])
    assert.ok((fr.search(q).hits[0]?.score ?? 0) > 20 && fr.search(q).hits[0]?.term.id === 'predict-observe-explain', q);
  assert.deepEqual(i.search('bloom', { axis: 'technique' }), { hits: [], total: 0 });
  assert.deepEqual(i.search('   '), { hits: [], total: 0 });
  assert.equal(i.termsOn('planning-model').length, 1);
});

test('search by filters alone: family, evidence (or none rated), in the axes’ order; the total beside the hits', () => {
  const r = rich();
  const i = indexRelease(r);
  const all = i.search(undefined);
  assert.equal(all.total, r.terms.length);
  const numbers = all.hits.map(h => r.axes.find(a => a.id === h.term.axis)?.number ?? 0);
  assert.deepEqual(
    numbers,
    [...numbers].sort((a, b) => a - b),
    'in the axes’ order',
  );
  const teacher = i.search(undefined, { family: 'teacher' });
  assert.ok(teacher.total > 0);
  assert.ok(teacher.hits.every(h => r.axes.find(a => a.id === h.term.axis)?.family === 'teacher'));
  assert.ok(i.search(undefined, { evidence: UNRATED }).hits.every(h => h.term.evidence === undefined));
  assert.deepEqual(
    i.search(undefined, { evidence: 'strong' }).hits.map(h => h.term.id),
    ['predict-observe-explain'],
  );
  assert.equal(i.search(undefined, { limit: 1 }).hits.length, 1);
  assert.equal(i.search(undefined, { limit: 1 }).total, r.terms.length);
});

test('a term’s line: its first sentence, cut at a word', () => {
  assert.equal(firstLine('One thing. Another thing.'), 'One thing.');
  assert.equal(firstLine('  No   stop at all  '), 'No stop at all');
  const long = firstLine('word '.repeat(80), 40);
  assert.ok(long.length <= 40 && long.endsWith('…'), long);
});

test('the item schema comes from the chosen terms: required if any requires, values both allow, every coverage rule', () => {
  const s = itemSchema(rich(), ['revised-bloom', 'bloom-low', 'predict-observe-explain']);
  assert.deepEqual(s.conflicts, []);
  const bloom = s.dimensions.find(d => d.dimension === 'bloom-process');
  assert.ok(bloom);
  assert.deepEqual(bloom.values, ['remember']);
  assert.equal(bloom.required, true);
  assert.deepEqual(
    bloom.coverage.map(c => `${c.term}:${c.rule}:${String(c.min)}`),
    ['bloom-low:any_item:2', 'revised-bloom:every_item:1'],
  );
  assert.deepEqual(s.dimensions.find(d => d.dimension === 'poe-phase')?.values, ['predict', 'observe', 'explain']);
  assert.deepEqual(itemSchema(rich(), []).dimensions, [], 'no term, no facet');
  assert.deepEqual(itemSchema(rich(), ['ghost']).conflicts, ['unknown term ghost']);
});

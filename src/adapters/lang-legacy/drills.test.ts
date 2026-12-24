/* The drills' models over a small fake of the older course runtime: the words met only, the least sure first, the
   records as recognition reviews, the rail and the language switch. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { legacyDrills } from './drills.ts';
import type { LegacyCourse, LegacyLangRuntime, LegacyLearner, LegacyUiState } from './runtime.ts';

function fake(): { rt: LegacyLangRuntime; reviews: string[]; saved: () => number; went: string[] } {
  const lex = { w1: { lemma: 'Karotte' }, w2: { lemma: 'Apfel' }, w3: { lemma: 'Birne' } };
  const C = {
    languages: ['de'],
    lang: { de: { lex, byConcept: { carrot: ['w1'], apple: ['w2'], pear: ['w3'] }, applies: {}, grammar: {}, language: {} } },
    nodes: {},
    order: [],
    concepts: { carrot: { gloss: 'carrot' }, apple: { gloss: 'apple' }, pear: { gloss: 'pear' } },
    functions: {},
    explainLang: 'en',
    data: {
      fields: [
        {
          field: 'food',
          title: 'Food',
          concepts: [
            { id: 'carrot', subgroup: 'veg' },
            { id: 'apple', subgroup: 'fruit' },
            { id: 'pear', subgroup: 'fruit' },
          ],
          subgroups: [
            { id: 'veg', title: 'Vegetables' },
            { id: 'fruit', title: 'Fruit' },
            { id: 'nuts', title: 'Nuts' },
          ],
        },
      ],
    },
  } satisfies LegacyCourse;
  const L: LegacyLearner = { settings: {} };
  const UI: LegacyUiState = { acc: 'a', id: 'poly', C, L, lang: 'de', scope: null, view: 'sort', prefs: {} };
  const reviews: string[] = [],
    went: string[] = [];
  let saves = 0;
  const rt = {
    UI,
    FR: { on: true, base: '#/lang/poly', viewActs: [] },
    N: {
      known: () => ({ state: { w1: 'mastered', w2: 'seen' } }), // w3 not met
      review: (_C: LegacyCourse, _L: LegacyLearner, c: string, lexId: string, mode: string, grade: string) => {
        reviews.push([c, lexId, mode, grade].join(' '));
      },
      principalParts: (_C: LegacyCourse, _c: string, x: { lemma: string }) =>
        x.lemma === 'Apfel' ? [['plural', 'die Äpfel', 'plural'] as [string, string, string]] : [],
    },
    COURSE_PORT: {},
    SUB_EMOJI: { veg: '🥕' },
    LX: (c: string) => C.lang[c as 'de'],
    info: () => ({ flag: '🇩🇪', label: 'German', name: 'German' }),
    courseLang: (c: string) => ({ code: c, flag: '🇩🇪', label: 'German', name: 'German', known: 1, total: 3 }),
    railModel: (_cid: string | null, current: string, onPick: (c: string) => void) => {
      onPick('he');
      return { label: 'Languages', langs: [{ code: current, flag: '', title: '', on: true, state: null }] };
    },
    today: () => 100,
    save: () => {
      saves++;
    },
    render: () => undefined,
    frameMenu: () => undefined,
    go: (h: string) => {
      went.push(h);
    },
    toHash: (h: string) => h,
    activeLangs: () => ['de'],
    gloss: (_c: string, id: string) => (id === 'w2' ? 'apple' : id),
    shuffle: <T>(a: readonly T[]) => [...a],
    LT: (k: string, p?: Record<string, unknown>) => k + (p ? JSON.stringify(p) : ''),
  } as unknown as LegacyLangRuntime; // a fake of the members drills.ts reads (each group augments the runtime with its own)
  return { rt, reviews, saved: () => saves, went };
}

describe('legacy adapter · drills', () => {
  test('sorting: only the words met, the least sure first, only the groups they fill', () => {
    const { rt } = fake();
    const d = legacyDrills(rt).sortDrill('food');
    assert.ok(d);
    assert.deepEqual(
      d.pool.map(p => [p.lemma, p.group, p.gloss]),
      [
        ['Apfel', 'fruit', 'apple'],
        ['Karotte', 'veg', 'carrot'],
      ],
    );
    assert.deepEqual(
      d.groups.map(g => [g.id, g.emoji]),
      [
        ['veg', '🥕'],
        ['fruit', ''],
      ],
    );
    assert.equal(rt.UI.prefs['lang'], 'he', 'the rail picks another language and keeps it');
    assert.equal(legacyDrills(rt).sortDrill('nope'), null);
  });
  test('the records are recognition reviews of the day, then saved', () => {
    const { rt, reviews, saved } = fake();
    legacyDrills(rt).sortRecord('de', [
      { id: 'w1', ok: true },
      { id: 'w2', ok: false },
    ]);
    legacyDrills(rt).partsRecord('de', 'w2', true);
    assert.deepEqual(reviews, ['de w1 r good', 'de w2 r again', 'de w2 r good']);
    assert.equal(saved(), 2);
  });
  test('principal parts: a part of a word met, its distractors with it, the reading kept when it is not the answer', () => {
    const { rt, went } = fake();
    const d = legacyDrills(rt).partsDrill('de');
    assert.ok(d);
    assert.equal(d.items.length, 1);
    const it = d.items[0];
    assert.ok(it);
    assert.equal(it.val, 'die Äpfel');
    assert.equal(it.ask, 'lang.parts.its{"label":"plural"}');
    assert.equal(it.sub, true);
    assert.deepEqual(
      it.options?.map(o => [o.val, o.ok]),
      [
        ['die Äpfel', true],
        ['die Apfel', false],
        ['die Apfele', false],
        ['die Apfelen', false],
      ],
      'German plurals made from the same word (parts-distractors.ts), never another word’s form',
    );
    assert.deepEqual(went, ['#/parts/he'], 'the rail opens the drill of the language picked');
  });
});

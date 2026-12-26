/* The parallel lanes and the page of an aspect over a small fake of the older course runtime: the lanes' rows, sections and
   cells; a step's card in one language; opening it; the aspects' labels and order; an aspect's page — grammar by feature
   and level, the profile parts with their chips, and null while the profiles are still loading. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { aspectTools } from './aspects.ts';
import { laneCode, laneShort, lanesTools } from './lanes.ts';
import type { LegacyLangRuntime } from './runtime.ts';

const CAT: Record<string, string> = {
  phonology: 'sounds',
  morphology: 'grammar',
  syntax: 'grammar',
  semantics: 'meaning',
  pragmatics: 'use',
};

function fake(profiles = true) {
  const went: string[] = [];
  const C = {
    languages: ['de', 'he'],
    lang: { de: { applies: { l1: true, l2: true } }, he: { applies: { l1: true } } },
    order: ['l1', 'l2', 'veg.2a'],
    nodes: {
      l1: { id: 'l1', kind: 'lesson', title: 'Hello: greetings', step: 1, stage: 'foundations' },
      l2: { id: 'l2', kind: 'lesson', title: 'A very long title that runs on and on past the end', step: 20, stage: 'core' },
      'veg.2a': { id: 'veg.2a', kind: 'field', title: 'Vegetables II', field: 'veg' },
    },
    functions: {
      'fn.past': { title: 'Past', category: 'morphology', tags: ['Tense'], after: ['l2'] },
      'fn.pl': { title: 'Plural', category: 'morphology', tags: ['Number'], after: ['l1'] },
      'fn.pl2': { title: 'Dual', category: 'morphology', tags: ['Number'], after: ['l1'] },
      'fn.wo': { title: 'Word order', category: 'syntax', level: 'A1', after: ['l1'] },
      'fn.snd': { title: 'Stress', category: 'phonology', after: ['l1'] },
      'fn.ov': { title: 'Overview', category: 'pragmatics' },
    },
    data: { fields: [{ field: 'veg', title: 'Vegetables' }] },
  };
  const lex = {
    w1: { lemma: 'Hund', ...(profiles ? { profile: { register: ['colloquial'], connotation: 'positive' } } : {}) },
    w2: { lemma: 'Katze' },
  };
  const UI = { C, L: { settings: {} }, lang: 'de', prefs: { lanesView: 'dots' } as Record<string, unknown>, profiles };
  const rt = {
    UI,
    FR: { on: false, base: '', viewActs: [] },
    N: {
      parallelLanes: () => ({
        rows: [
          { section: 'foundations', common: true, cells: { de: 'l1', he: 'l1' } },
          { section: 'foundations', cells: { de: 'l2', he: null } },
          { section: 'field:veg', cells: { de: 'veg.2a', he: 'veg.2a' } },
        ],
      }),
      nodeStates: (_C: unknown, _L: unknown, c: string) =>
        c === 'de' ? { l1: 'passed', l2: 'locked', 'veg.2a': 'open' } : { l1: 'learning' },
      lessonFunctions: () => ['fn.overview', 'fn.past'],
      wordCard: (_C: unknown, _L: unknown, _c: string, id: string) => ({
        sections:
          id === 'w1'
            ? [
                {
                  key: 'phrases',
                  items: [
                    { kind: 'idiom', text: 'auf den Hund kommen', register: 'colloquial' },
                    { kind: 'proverb', text: 'Hunde, die bellen…' },
                  ],
                },
                { key: 'funFacts', items: ['a fact'] },
              ]
            : [],
      }),
    },
    LX: () => ({
      lex,
      byNode: { l1: ['w1', 'w2'] },
      applies: { l1: true },
      grammar: {
        'fn.past': { status: 'realized' },
        'fn.pl': { status: 'periphrastic' },
        'fn.pl2': {},
        'fn.wo': {},
        'fn.snd': {},
        'fn.ov': { status: 'absent' },
      },
      language: { script: 'Hebr' },
    }),
    LT: (k: string, p?: object) => k + (p ? JSON.stringify(p) : ''),
    LE: (k: string) => k,
    info: (c: string) => ({ flag: '', label: c.toUpperCase(), name: c }),
    STATE_LABEL: { passed: '✓ passed', learning: '◑ learning', locked: '🔒 locked', open: '○ open' },
    courseLang: (c: string) => ({ code: c }),
    aspectOf: (f: string) => CAT[(C.functions as Record<string, { category?: string }>)[f]?.category ?? ''] ?? null,
    toHash: (h: string) => '#/lang/poly' + h.slice(1),
    gloss: (_c: string, id: string) => 'gloss ' + id,
    save: () => went.push('save'),
    go: (h: string) => went.push(h),
  } as unknown as LegacyLangRuntime;
  return {
    lanes: lanesTools(rt),
    aspects: aspectTools(
      rt,
      () => ({}) as never,
      { doc: {} as Document, fold: t => t.toLowerCase() },
      (t: unknown) => ({ md: t }) as unknown as Node,
    ),
    went,
    UI,
  };
}

describe('legacy adapter · the parallel lanes', () => {
  test('rows of the same level; a section label where it starts; a lane without the step is empty', () => {
    const m = fake().lanes.lanes();
    assert.equal(m.view, 'dots');
    assert.deepEqual(
      m.rows.map(r => [r.section, r.common]),
      [
        ['lang.lanes.sec.foundations', true],
        [null, false],
        ['Vegetables', false],
      ],
    );
    assert.deepEqual(m.rows[0]?.cells['de'], {
      node: 'l1',
      step: 'S01',
      title: 'Hello: greetings',
      short: 'Hello',
      code: 'S1',
      state: 'passed',
      stateLabel: 'passed',
      sign: '✓',
    });
    assert.equal(m.rows.at(1)?.cells['he'], null);
    assert.deepEqual(
      [m.rows.at(1)?.cells['de']?.step, m.rows.at(2)?.cells['de']?.step, m.rows.at(2)?.cells['de']?.code],
      ['C02', '·', 'V2a'],
    );
  });

  test("a step's card: its points but the overview, a note where a point is not plain, its words, its other languages", () => {
    const i = fake().lanes.laneInfo('de', 'l1');
    assert.equal(i.title, 'S01 Hello: greetings');
    assert.equal(i.state, 'passed');
    assert.deepEqual(i.functions, [{ title: 'Past', note: null }]);
    assert.equal(i.words, 2);
    assert.deepEqual(i.others, [{ code: 'he', label: 'HE', state: 'learning' }]);
  });

  test('opening a step shows it in that language', () => {
    const f = fake();
    f.lanes.openStep('he', 'l1');
    assert.equal(f.UI.lang, 'he');
    assert.deepEqual(f.went, ['save', '#/lesson/l1']);
    f.lanes.openStep('de', 'veg.2a');
    assert.equal(f.went.at(-1), '#/node/veg.2a');
  });

  test('short titles and codes', () => {
    assert.equal(laneShort('A very long title that runs on and on past the end'), 'A very long title that runs on a…');
    assert.equal(laneCode({ id: 'x.12', kind: 'field', title: 'fruit' }, undefined), 'F12');
  });
});

describe('legacy adapter · the aspects', () => {
  test("a grammar card's label and the order of a lesson's cards", () => {
    const A = fake().aspects;
    assert.equal(A.aspectText('fn.wo'), 'lang.aspect.grammar · lang.aspect.syntax');
    assert.equal(A.aspectText('fn.past'), 'lang.aspect.grammar · lang.aspect.morphology');
    assert.equal(A.aspectText('fn.snd'), 'lang.aspect.sounds');
    assert.deepEqual(
      ['fn.ov', 'fn.past', 'fn.snd'].map(f => A.aspectRank(f)),
      [3, 1, 0],
    );
  });

  test('grammar: the word forms by the feature they inflect (the most first), the sentences by level', () => {
    const p = fake().aspects.aspectPage('de', 'grammar');
    assert.ok(p?.grammar);
    assert.deepEqual(
      p.grammar.forms.map(g => [g.tag, g.fns.map(f => f.id)]),
      [
        ['Number', ['fn.pl', 'fn.pl2']],
        ['Tense', ['fn.past']],
      ],
    );
    assert.deepEqual(p.grammar.sentences, [{ level: 'A1', fns: [{ id: 'fn.wo', title: 'Word order' }] }]);
    assert.deepEqual(p.points, []);
    assert.deepEqual(p.parts, []);
  });

  test('use: idioms and registers from the profiles, with their chips; culture: sayings and facts; writing: its views', () => {
    const A = fake().aspects;
    const use = A.aspectPage('de', 'use')?.parts;
    assert.ok(use);
    assert.deepEqual(
      use.map(p => [p.key, p.entries.map(e => e.kind)]),
      [
        ['idioms', ['phrase']],
        ['registers', ['use']],
      ],
    );
    const reg = use[1]?.entries[0];
    assert.ok(reg);
    assert.equal(reg.href, '#/lang/poly/w/de/w1');
    assert.deepEqual(reg.meta, { reg: ['colloquial'], conn: ['positive'], status: [] });
    assert.equal(reg.badges?.length, 2);
    const culture = A.aspectPage('xx', 'culture');
    assert.ok(culture?.parts);
    assert.equal(culture.lang.code, 'de', 'a code that is not a language of the course: the one on screen');
    assert.deepEqual(
      culture.parts.map(p => [p.key, p.entries.map(e => e.text ?? e.note)]),
      [
        ['sayings', ['Hunde, die bellen…']],
        ['facts', [{ md: 'a fact' }]],
      ],
    );
    assert.deepEqual(A.aspectPage('de', 'writing')?.views, ['script', 'write']);
    assert.equal(A.aspectPage('de', 'nonsense'), null);
  });

  test('the profiles still loading: no parts yet (the page waits), the grammar points at once', () => {
    const p = fake(false).aspects.aspectPage('de', 'use');
    assert.equal(p?.parts, null);
  });
});

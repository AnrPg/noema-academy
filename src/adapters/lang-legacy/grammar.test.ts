/* A function's grammar card, the 📐 lane and the page of a function over a small fake of the older course runtime (a DOM for
   the nodes the notes and the comparison strip are drawn in). */
import type { CourseParts } from '../../ports/lang-screens/parts.ts';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { RunsPort } from '../../ports/lang-screens/runs.ts';
import type { LangScreenPorts } from '../../ports/lang-screens/views.ts';
import { legacyGrammar } from './grammar.ts';
import type { LegacyLangRuntime } from './runtime.ts';

if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register({ url: 'http://localhost/' });

function fake() {
  const went: string[] = [],
    ran: string[] = [];
  const grammar = {
    de: {
      'fn.art': {
        status: 'realized',
        summary: 'Der, die, das. Three genders.',
        blocks: [{ t: 'p', text: 'Like שלום.' }, { t: 'table', head: ['m', 'f'], rows: [['der', 'die']] }, { t: 'nothing' }],
        traps: ['die Mädchen'],
        procedure: { askYourself: ['Which gender?'] },
        seeAlso: [{ lang: 'de', fn: 'fn.case', note: 'cases' }],
      },
    },
    he: { 'fn.art': { status: 'periphrastic', summary: 'Only ה. Nothing else.' } },
  };
  const C = {
    nodes: { n1: { kind: 'lesson', title: 'Animals', step: 3 } },
    functions: { 'fn.art': { title: 'Articles' }, 'fn.case': { title: 'Cases' } },
    data: {},
    lang: { de: {}, he: {} },
    languages: ['de', 'he'],
    explainLang: 'en',
  };
  const lane = [
    { fn: 'fn.art', title: 'Articles', state: 'new', lesson: 'n1', feasibility: { state: 'ready', sentences: 9, usesBank: true } },
    { fn: 'fn.case', title: 'Cases', state: 'mastered', feasibility: { state: 'locked', unlockBy: ['n1'], needs: { NOUN: [2, 5] } } },
  ];
  const el = (tag: string, text = '') => {
    const e = document.createElement(tag);
    e.textContent = text;
    return e;
  };
  const rt = {
    UI: { C, L: { settings: {} }, lang: 'de', prefs: {} },
    FR: { on: true, viewActs: [] },
    N: {
      known: () => ({ state: {}, R: new Set() }),
      selectSentences: () => [{ id: 's1', text: 'Der Hund.', unknown: ['w1'], gloss: 'The dog.' }],
      familiarFrom: () => [],
      feasibility: () => lane[0]?.feasibility,
      functionState: () => 'new',
      exercises: () => [{ kind: 'gender' }, { kind: 'gender' }, { kind: 'build' }],
      grammarLane: () => lane,
      forLearner: () => null,
      POS_LABEL: { NOUN: 'nouns (things)' },
    },
    LX: (c: 'de' | 'he') => ({ grammar: grammar[c], lex: { w1: { lemma: 'Hund' } } }),
    LT: (k: string, p?: object) => k + (p ? JSON.stringify(p) : ''),
    LE: (k: string) => k,
    LLIST: (a: string[]) => a.join(', '),
    parts: () =>
      new Proxy({} as CourseParts, {
        get:
          (_, k) =>
          (...args: unknown[]) =>
            Object.assign(document.createElement('x-part'), { part: String(k), args }), // the screens' parts, recorded
      }),
    LNUM: (n: number) => String(n),
    info: (c: string) => ({ flag: c === 'de' ? '🇩🇪' : '🇮🇱', label: c.toUpperCase(), name: c }),
    noteNew: () => undefined,
    knowsL: () => [],
    nativeL: () => null,
    aspectOf: () => 'grammar',
    aspectText: () => 'Grammar · word forms',
    sentenceView: (_c: string, s: { text: string }) => el('span', s.text),
    gloss: () => 'dog',
    word: (_c: string, t: string) => el('span', t),
    stripPick: () => undefined,
    h: (tag: string) => document.createElement(tag),
    activeLangs: () => ['de'],
    uniq: <T>(a: readonly T[]) => [...new Set(a)],
    save: () => undefined,
    go: (h: string) => went.push(h),
    frameMenu: () => undefined,
  } as unknown as LegacyLangRuntime;
  const runs = {
    practiseFn: (c: string, f: string) => ran.push(`practise ${c} ${f}`),
    practiseMixed: (c: string) => ran.push(`mixed ${c}`),
  } as unknown as RunsPort;
  const notes = { yours: [{ title: 'n' }], learning: [], others: [] };
  const ports = {
    words: { notes: () => notes, contrast: () => notes },
    course: {},
    polyprod: {
      fnStrip: () => null,
      openTutor: (ctx: { intent?: string }) => ran.push('tutor ' + (ctx.intent ?? '')),
    },
  } as unknown as LangScreenPorts;
  return { g: legacyGrammar(rt, runs, () => ports, document), went, ran };
}

describe('legacy adapter · grammar', () => {
  test('a card: its parts as data, foreign runs marked, the feasibility light, the same point in the other languages', () => {
    const { g } = fake();
    const card = g.card('de', 'fn.art');
    if (card.kind !== 'point') return assert.fail('a point expected');
    assert.equal(card.title, 'Articles');
    assert.equal(card.status, null, 'realized: no badge');
    assert.deepEqual(
      card.blocks.map(b => b.t),
      ['p', 'table'],
      'a block of an unknown kind without text is left out',
    );
    assert.deepEqual(card.feas && [card.feas.state, card.feas.light, card.feas.can], ['ready', '🟢 lang.feas.readyN{"n":9}', true]);
    assert.equal(card.feas?.kinds, 'lang.glane.exercises{"kinds":"lang.kind.gender · lang.kind.build"}');
    assert.equal(card.examples[0]?.fresh, 'Hund = dog');
    assert.deepEqual(card.seeAlso[0]?.href, '#/fn/fn.case/de');
    assert.deepEqual(
      card.across?.map(r => [r.code, r.on, r.status]),
      [
        ['de', true, ''],
        ['he', false, '≈ lang.gram.periphrastic'],
      ],
    );
    const p = card.blocks[0];
    assert.ok(p?.t === 'p' && p.text.some(x => typeof x === 'object' && 'w' in x && x.w === 'שלום'), 'the Hebrew run is a word');
  });

  test('a card without the point in that language: missing, with the note', () => {
    const { g } = fake();
    const card = g.card('he', 'fn.case');
    assert.equal(card.kind, 'missing');
  });

  test('the lane: each function’s state and light, the locked one with what it needs; mixed practice when one is ready', () => {
    const { g, ran } = fake();
    const lane = g.lane('de');
    assert.equal(lane.mixed, true);
    assert.deepEqual(
      lane.rows.map(r => [r.fn, r.step, r.can, r.light]),
      [
        ['fn.art', 'S03', true, '🟢 lang.feas.readyN{"n":9}'],
        [
          'fn.case',
          '',
          false,
          '🔒 lang.feas.needsNode{"node":"S03 Animals"} (lang.feas.missPosN{"have":2,"need":5,"pos":"NOUN","posWord":"nouns"})',
        ],
      ],
    );
    g.practiseFn('de', 'fn.art');
    g.practiseMixed('de');
    assert.deepEqual(ran, ['practise de fn.art', 'mixed de']);
  });

  test('the page of a function: the tutor’s intents for the frame’s ⋮', () => {
    const { g, ran } = fake();
    const page = g.fnPage('fn.art', 'xx');
    assert.ok(page);
    assert.equal(page.lang, 'de', 'a language not in the course: the one shown');
    assert.deepEqual(
      page.acts.map(a => a.label),
      ['lang.tutor.intent.explain', 'lang.tutor.intent.compare', 'lang.tutor.intent.quiz'],
    );
    page.acts[0]?.run();
    assert.deepEqual(ran, ['tutor explain']);
    assert.equal(g.fnPage('fn.nothing', 'de'), null);
  });
});

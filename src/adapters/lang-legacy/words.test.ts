/* The words' models over a small fake of the older course runtime: the notes' runs and Markdown, the comparison notes
   only once the native language is known, a word's card (chips, parameters before the facade, the 🏋️ link, example
   badges only where the course gave them), tiles, a node's page, ⏱️ name them all (spellings, a review for each learned
   word named), the settings' commands, the peculiarities by filter and the depth items as reviews. */
import type { CourseParts } from '../../ports/lang-screens/parts.ts';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { DeepItem, WordsPort } from '../../ports/lang-screens/words.ts';
import type { LangScreenPorts } from '../../ports/lang-screens/views.ts';
import type { LegacyCourse, LegacyLangRuntime, LegacyLearner, LegacyUiState } from './runtime.ts';
import { legacyWords } from './words.ts';
import { notesTools } from './words-notes.ts';

if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register({ url: 'http://localhost/' });

interface Fake {
  rt: LegacyLangRuntime;
  W: WordsPort;
  log: string[];
  UI: LegacyUiState;
  L: LegacyLearner;
  acc: Record<string, unknown>;
}

/** The card asks whether a lesson runs on the page (.lx-session): none here. */
(globalThis as { document?: unknown }).document ??= { querySelector: () => null };

function fake(o: { native?: boolean; world?: boolean; profiles?: boolean } = {}): Fake {
  const lex = {
    'de.karotte': { id: 'de.karotte', lemma: 'Karotte', senses: ['carrot'], forms: { pl: 'Karotten' }, compound: ['Karo', 'tte'] },
    'de.apfel': { id: 'de.apfel', lemma: 'Apfel', senses: ['apple'], root: 'apf' },
    'de.birne': { id: 'de.birne', lemma: 'Birne', senses: ['pear'] },
  };
  const de = {
    lex,
    byConcept: { carrot: ['de.karotte'], apple: ['de.apfel'], pear: ['de.birne'] },
    byNode: { 'n.food': ['de.karotte', 'de.apfel', 'de.birne'] },
    applies: {},
    grammar: {},
    language: {},
    absent: {},
    prepared: { 'n.food': true },
    owner: { carrot: 'n.food', apple: 'n.food' },
  };
  const C = {
    languages: ['de'],
    allLanguages: ['de', 'he'],
    lang: { de },
    nodes: { 'n.food': { id: 'n.food', kind: 'field', title: 'Food', field: 'food', tier: 1, concepts: ['carrot', 'apple'] } },
    order: ['n.food'],
    concepts: {
      carrot: { gloss: 'carrot', field: 'food' },
      apple: { gloss: 'apple', field: 'food' },
      pear: { gloss: 'pear', field: 'food' },
    },
    functions: {},
    explainLang: 'en',
    owner: {},
    data: {
      fields: [
        {
          field: 'food',
          title: 'Food',
          concepts: [
            { id: 'carrot', subgroup: 'veg', tier: 1, rank: 1 },
            { id: 'apple', subgroup: 'fruit', tier: 1, rank: 2 },
            { id: 'pear', subgroup: 'fruit', tier: 2, rank: 1 },
          ],
          subgroups: [
            { id: 'veg', title: 'Vegetables' },
            { id: 'fruit', title: 'Fruit' },
          ],
        },
      ],
      ...(o.world
        ? {
            world: {
              languages: [
                { code: 'de', family: 'Germanic' },
                { code: 'ru', family: 'Slavic' },
              ],
              phenomena: {
                de: [
                  { id: 'p.case', area: 'morphology', title: 'Cases', what: 'Four cases', examples: [{ text: 'der Hund' }] },
                  { id: 'p.v2', area: 'syntax', title: 'Verb second', what: 'The verb comes second' },
                ],
              },
            },
          }
        : {}),
    },
  } as unknown as LegacyCourse;
  const L: LegacyLearner = { settings: { knows: [{ code: 'en', level: 'native' }] } };
  const UI: LegacyUiState = { acc: 'a', id: 'poly', C, L, lang: 'de', scope: null, view: 'node', prefs: {} };
  if (o.profiles) UI.profiles = true;
  const log: string[] = [],
    acc: Record<string, unknown> = o.native ? { native: { code: 'ru' } } : {};
  const info = (c: string) => ({ flag: c.toUpperCase(), label: c + '-label', name: c + '-name' });
  const rt = {
    UI,
    FR: { on: true, base: '#/lang/poly', viewActs: [] },
    N: {
      known: () => ({
        state: { 'de.karotte': 'mastered', 'de.apfel': 'seen' },
        nodes: { 'n.food': 'learning' },
        R: new Set(['de.karotte']),
      }),
      conceptState: (_C: unknown, _L: unknown, _c: string, cid: string) => (cid === 'pear' ? 'locked' : 'known'),
      review: (_C: unknown, _L: unknown, c: string, id: string, mode: string, grade: string) =>
        log.push(`review ${c} ${id} ${mode} ${grade}`),
      wordParams: (_C: unknown, id: string) => {
        if (id === 'de.birne') throw new Error('broken');
        return [
          {
            id: 'gender',
            title: 'Gender',
            prominent: true,
            values: [{ forms: [{ text: 'die' }, { text: '-n', role: 'pattern' }], tags: [], senses: [] }],
          },
        ];
      },
      wordCard: (_C: unknown, _L: unknown, _c: string, id: string) => ({
        gloss: id === 'de.apfel' ? 'apple' : 'carrot',
        state: 'mastered',
        frequency: null,
        status: 'archaic',
        register: [],
        connotation: 'positive',
        intensity: 2,
        feeling: '',
        synonymsNone: 'none',
        hasProfile: true,
        params:
          id === 'de.apfel'
            ? []
            : [{ id: 'gender', title: 'Gender', values: [{ forms: [{ text: 'die', lex: 'de.birne' }], tags: [], senses: [] }] }],
        parts: [['Plural', 'Äpfel']],
        examples: [{ text: 'Ein Apfel.', tr: 'An apple.' }],
        sections: [
          { key: 'facade', title: 'Facade', items: [{ title: 'Script', text: 'Latin' }] },
          {
            key: 'examples',
            title: 'Examples',
            items: [
              { text: 'Ein Apfel.', tr: 'An apple.' },
              { text: 'x', context: 'market' },
            ],
          },
          { key: 'mystery', title: '?', items: [] },
        ],
      }),
      noteMarkdown: (t: string) => [{ t: 'p', lines: [[{ t: 'text', s: t }]] }],
      speaksOf: () => [],
      contrastFor: () => ({
        yours: [{ for: 'ru', kind: 'lang', lang: 'ru', notes: [{ for: 'ru', text: 'like **ру**' }] }],
        learning: [{ for: 'de', kind: 'lang', lang: 'de', notes: [{ for: 'de', text: 'so' }], seeAlso: [{ lang: 'de' }, { lang: 'fr' }] }],
        others: [],
      }),
      planSession: () => 'plan',
      stripMarks: (_c: string, s: string) => s,
      nfc: (s: string) => s.normalize('NFC'),
      pinyinMarksToNumbers: (s: string) => s,
      TYPES: ['fusional'],
      forLearner: () => ({ new: [{ p: { id: 'p.case' } }], familiar: [{ p: { id: 'p.v2' }, from: ['en'] }], knownProfiles: ['en'] }),
      deepTypes: () => ['root_family'],
      deepItems: (_C: unknown, _L: unknown, c: string, ids: readonly string[]) =>
        ids.slice(0, 1).map(id => ({
          kind: 'root_family',
          type: 'vpick',
          lang: c,
          lex: id,
          options: ['a', 'b'],
          answer: 'a',
          why: [{ w: 'Apfel', lang: 'de' }],
        })),
      deepRecord: (_C: unknown, _L: unknown, c: string, it: DeepItem, ok: boolean) => log.push(`deep ${c} ${it.lex} ${String(ok)}`),
    },
    LX: (c: string) => C.lang[c],
    info,
    gloss: (_c: string, id: string) => (id === 'de.apfel' ? 'apple' : id === 'de.birne' ? 'pear' : 'carrot'),
    STATE_LABEL: { mastered: '★ mastered', known: '● known', locked: '🔒' },
    SUB_EMOJI: { veg: '🥕' },
    LT: (k: string, p?: Record<string, unknown>) => (p ? `${k}${JSON.stringify(p)}` : k),
    LE: (k: string) => k,
    LNUM: (n: number) => String(n),
    LLIST: (a: readonly string[]) => a.join(' & '),
    parts: () =>
      new Proxy({} as CourseParts, {
        get:
          (_, k) =>
          (...args: unknown[]) =>
            Object.assign(document.createElement('x-part'), { part: String(k), args }), // the screens' parts, recorded
      }),
    toHash: (h: string) => '#/lang/poly' + h.slice(1),
    needTranslit: () => false,
    stripPick: () => undefined,
    activeLangs: () => ['de'],
    today: () => 100,
    save: (now?: boolean) => log.push('save' + (now ? ' now' : '')),
    render: () => log.push('render'),
    go: (h: string) => log.push('go ' + h),
    runSession: (plan: unknown, opts?: { only?: string }) => log.push(`session ${String(plan)} ${opts?.only ?? ''}`),
    accSettings: () => acc,
    putAccSettings: (p: Record<string, unknown>) => {
      Object.assign(acc, p);
      log.push('acc ' + JSON.stringify(p));
    },
    toggleStudy: (c: string, on: boolean) => (log.push(`study ${c} ${String(on)}`), true),
    applyExplanationLocale: () => log.push('locale'),
    explanationLocales: () => ['en', 'en-GB'],
    uiLangName: (l: string) => l,
    screenPart: (_v: unknown, name: string, cls: string, opts: { course: string; onDone(): void }) => {
      log.push(`part ${name} ${cls} ${opts.course}`);
      opts.onDone();
      return null;
    },
    restudy: () => log.push('restudy'),
    knowsL: () => [],
    nativeL: () => (acc['native'] ? { code: 'ru' } : null),
    langName: (c: string) => c + '-name',
    capFirst: (s: string) => s.charAt(0).toUpperCase() + s.slice(1),
    shuffle: <T>(a: readonly T[]) => [...a],
    uniq: <T>(a: readonly T[]) => [...new Set(a)],
    metNew: new Map([['x', 1]]),
    noteNew: (c: string, ids: readonly string[]) => log.push(`new ${c} ${ids.join(',')}`),
    newWordsList: () => null,
  } as unknown as LegacyLangRuntime; // a fake of the members the words' modules read
  const ports = {
    words: {},
    course: {},
    script: {},
    polyprod: { wordBridges: (_c: string, lex: string) => (lex === 'de.apfel' ? { bridges: [] } : null) },
  } as unknown as LangScreenPorts;
  return { rt, W: legacyWords(rt, () => ports, document), log, UI, L, acc };
}

describe('the notes (formerly 46_notes.js)', () => {
  test("a mixed text: its foreign runs in their language, the explanation language's own script left as text", () => {
    const { rt } = fake();
    const T = notesTools(rt);
    assert.deepEqual(T.runs('Hebrew שָׁלוֹם and 你好.'), [
      'Hebrew ',
      { run: 'שָׁלוֹם', lang: 'he', course: false, dir: 'rtl' },
      ' and ',
      { run: '你好', lang: 'zh', course: false, dir: 'ltr' },
      '.',
    ]);
    assert.deepEqual(T.rich('plain'), ['plain']);
  });
  test("comparison notes: none until the native language is known, then the learner's section with the language's endonym", () => {
    const before = fake();
    assert.deepEqual(before.W.notes([{}], 'de'), { yours: [], learning: [], others: [] });
    const after = fake({ native: true });
    const m = after.W.notes([{}], 'de');
    assert.equal(m.yours.length, 1);
    const g = m.yours[0];
    assert.ok(g);
    assert.equal(g.lang, 'ru');
    assert.equal(g.flag, null); // a flag only in the section of the languages studied
    assert.deepEqual(g.notes[0]?.text.blocks[0], {
      t: 'p',
      lines: [[{ t: 'text', runs: ['like **', { run: 'ру', lang: 'ru', course: false, dir: 'ltr' }, '**'] }]],
    });
  });
});

describe("the notes for the older views and the grammar's adapter (formerly 46_notes.js)", () => {
  test('a mixed text as runs; notes already sorted as the sections, their links to the same point in the other languages', () => {
    const { W, rt } = fake({ native: true });
    assert.deepEqual(W.runs('so 你好', 'zh'), ['so ', { run: '你好', lang: 'zh', course: false, dir: 'ltr' }]);
    const sorted = rt.N.contrastFor([], null);
    const m = W.contrast(sorted, 'past');
    assert.equal(m.yours[0]?.lang, 'ru');
    assert.deepEqual(
      m.learning[0]?.seeAlso?.map(x => x.href),
      ['#/fn/past/de', null], // fr: not a course language, no page
    );
    assert.equal(W.notes([{}], 'de', [], 'past').learning[0]?.seeAlso?.[0]?.href, '#/fn/past/de');
    assert.equal(W.contrast({}).yours.length, 0);
  });
});

describe("the home's question and the chooser of languages (formerly 30_vocab.js)", () => {
  test('D19: asked while the native language is not known and the course has its world data; “Later” stores it', () => {
    assert.equal(fake().W.askNative(), false); // no world data
    assert.equal(fake({ native: true, world: true }).W.askNative(), false);
    const { W, UI, log } = fake({ world: true });
    assert.equal(W.askNative(), true);
    W.nativeLater();
    assert.equal(UI.prefs['nativeAsked'], true);
    assert.deepEqual(log, ['save']);
    assert.equal(W.askNative(), false);
  });
  test("D21: “Which languages?” in the frame's sheet; done, it closes and the course takes the choice", () => {
    const { W, log } = fake();
    const g = globalThis as { NoemaShell?: unknown };
    const before = g.NoemaShell;
    try {
      g.NoemaShell = undefined;
      assert.throws(() => {
        W.studyAll();
      }, /no frame/);
      g.NoemaShell = {
        sheet: (title: string, build: (body: unknown, close: () => void) => void) => {
          log.push('sheet ' + title);
          build({}, () => log.push('close'));
          return () => undefined;
        },
      };
      W.studyAll();
      assert.deepEqual(log, ['sheet lang.study.menu', 'part study-chooser lx-studypart poly', 'close', 'restudy']);
    } finally {
      g.NoemaShell = before;
    }
  });
});

describe('the card of a word (formerly 20_cards.js)', () => {
  test('chips, parameters instead of the facade, unknown sections left out, example badges only where given', () => {
    const { W } = fake();
    const m = W.card('de', 'de.karotte');
    assert.ok(m);
    assert.deepEqual(m.chips, ['★ mastered', 'archaic', 'lang.card.conn.positive', 'lang.card.strength{"dots":"●●○○○"}']);
    assert.equal(m.params?.[0]?.values[0]?.forms[0]?.href, '#/lang/poly/w/de/de.birne'); // a form that is a word of the course links to it
    assert.deepEqual(
      m.sections.map(s => s.key),
      ['examples'],
    );
    const ex = m.sections[0];
    assert.ok(ex?.key === 'examples');
    assert.deepEqual(ex.items[0]?.badges, []);
    assert.deepEqual(ex.items[1]?.badges, [{ text: '📍 market', cls: 'ctx' }]);
    assert.equal(m.deep, '#/deep/de/de.karotte'); // a profile: depth items
    assert.equal(m.notes.yours.length, 0);
    assert.equal(m.extras, null, 'no bridge: no 🌐 across your languages');
    assert.equal(W.card('de', 'nope'), null);
  });
  test('no parameters: the facade stays; a word without depth data has no 🏋️', () => {
    const { W } = fake();
    const m = W.card('de', 'de.apfel');
    assert.ok(m);
    assert.equal(m.params, null);
    assert.equal((m.extras as (HTMLElement & { part: string }) | null)?.part, 'polyWords', 'its bridges across your languages');
    assert.deepEqual(
      m.sections.map(s => s.key),
      ['facade', 'examples'],
    );
    assert.equal(W.card('de', 'de.birne')?.deep, null);
  });
  test('one line of parameters without patterns; a broken word reports and shows none', () => {
    const { W } = fake();
    assert.deepEqual(W.paramLine('de', 'de.karotte'), { parts: [{ title: 'Gender', forms: [{ text: 'die', latin: false }] }] });
    const reports: unknown[] = [];
    (globalThis as { NoemaCore?: unknown }).NoemaCore = { errors: { report: (e: unknown) => reports.push(e) } };
    assert.equal(W.paramLine('de', 'de.birne'), null);
    assert.equal(reports.length, 1);
    delete (globalThis as { NoemaCore?: unknown }).NoemaCore;
  });
  test('a tile: blurred until met unless peeking; a language not open has none', () => {
    const f = fake();
    const t = f.W.tile('de', { cid: 'pear' });
    assert.ok(t);
    assert.equal(t.unmet, true);
    assert.deepEqual(t.words, [{ lemma: 'Birne', lex: 'de.birne' }]);
    f.UI.prefs['peek'] = true;
    assert.equal(f.W.tile('de', { cid: 'pear' })?.unmet, false);
    assert.equal(f.W.tile('xx', { cid: 'pear' }), null);
    assert.equal(f.W.tile('de', { lex: 'de.karotte' })?.href, '#/w/de/de.karotte');
  });
  test("compare: a row per language, its first word's parameters or parts", () => {
    const { W } = fake();
    const [row] = W.compare('apple');
    assert.ok(row);
    assert.equal(row.code, 'de');
    assert.equal(row.params, 'Plural: Äpfel');
    assert.deepEqual(row.example, { text: 'Ein Apfel.', tr: 'An apple.' });
  });
});

describe('the pages of the vocabulary (formerly 20_cards.js, 30_vocab.js)', () => {
  test('a field node: its tiles, the field map, name them all once learned, deepen for the words met with depth data', () => {
    const { W, log } = fake();
    const p = W.node('n.food');
    assert.ok(p);
    assert.equal(p.learn, true);
    assert.equal(p.fieldMap, '#/field/food/1');
    assert.equal(p.recall, '#/recall/food');
    assert.deepEqual(p.deepen, { n: 2, href: '#/deepen/n.food/de' });
    assert.deepEqual(
      p.tiles.map(t => t.key),
      ['carrot', 'apple'],
    );
    W.learnNode('n.food');
    assert.deepEqual(log, ['session plan n.food']);
  });
  test('a concept: its words, the next concept of its node, then back to the node', () => {
    const { W } = fake();
    assert.deepEqual(W.concept('carrot')?.next, { kind: 'word', href: '#/c/apple', gloss: 'apple' });
    assert.deepEqual(W.concept('apple')?.next, { kind: 'last', href: '#/node/n.food', lesson: 'Food' });
    assert.equal(W.concept('nope'), null);
  });
  test('the field map by tier and subgroup; peeking is stored', () => {
    const { W, log } = fake();
    const all = W.field('food', 0);
    assert.deepEqual(
      all?.groups.map(g => [g.title, g.tiles.map(t => t.key)]),
      [
        ['Vegetables', ['carrot']],
        ['Fruit', ['apple', 'pear']],
      ],
    );
    assert.equal(W.field('food', 2)?.groups.length, 1);
    W.setPeek(true);
    assert.deepEqual(log, ['save', 'render']);
  });
  test('name them all: any spelling, a word once, a production review for every learned word named', () => {
    const { W, log } = fake();
    const r = W.recall('food');
    assert.ok(r);
    assert.equal(r.total, 3);
    const found = new Set<string>();
    const hit = r.find(' karotten ', found);
    assert.deepEqual(hit, { kind: 'hit', id: 'de.karotte', lemma: 'Karotte', gloss: 'carrot' });
    found.add('de.karotte');
    assert.deepEqual(r.find('Karotte', found), { kind: 'already' });
    assert.deepEqual(r.find('Banane', found), { kind: 'none' });
    const res = r.finish(['de.karotte', 'de.birne']);
    assert.equal(res.named, 1);
    assert.equal(res.bonus, 1);
    assert.deepEqual(
      res.missed.map(t => t.key),
      ['apple'],
    );
    assert.deepEqual(log, ['review de de.karotte p good', 'save now']);
  });
  test('the settings: what is studied, the native language, the languages known; their commands save through the runtime', () => {
    const f = fake({ world: true });
    const s = f.W.settings();
    assert.ok(s);
    assert.deepEqual(
      s.study.map(x => [x.code, x.on, x.depth]),
      [
        ['de', true, 3],
        ['he', false, null],
      ],
    );
    assert.equal(s.kept, true);
    assert.equal(s.native.value, '');
    assert.deepEqual(
      s.speaker?.options.map(o => o.code),
      ['en', 'en-GB'],
    );
    f.W.setDepth('de', 5);
    f.W.addKnown({ code: 'ru' });
    f.W.addKnown({ code: 'ru' });
    f.W.setKnownLevel('ru', 'B1');
    f.W.removeKnown('en');
    assert.deepEqual(f.L.settings['depth'], { de: 5 });
    assert.deepEqual(f.L.settings['knows'], [{ code: 'ru', level: 'B1' }]);
    f.W.setNative({ name: 'Klingon', type: 'agglutinative' });
    assert.deepEqual(f.acc['native'], { name: 'Klingon', type: 'agglutinative' });
    assert.equal(f.W.settings()?.native.value, '=');
    assert.equal(f.W.settings()?.native.other, 'Klingon');
    f.W.setSpeaker('en-GB');
    assert.equal(f.L.settings['speaker'], 'en-GB');
    assert.ok(f.log.includes('locale'));
  });
  test('the peculiarities: by area, new or familiar, the filter stored', () => {
    const f = fake({ world: true });
    const p = f.W.peculiar('de');
    assert.ok(p);
    assert.equal(p.nNew, 1);
    assert.equal(p.from, 'en-name');
    assert.deepEqual(
      p.areas.map(a => [a.area, a.label, a.items.map(i => [i.id, i.isNew, i.familiarFrom])]),
      [
        ['morphology', 'lang.pec.area.morphology', [['p.case', true, '']]],
        ['syntax', 'lang.pec.area.syntax', [['p.v2', false, 'en-name']]],
      ],
    );
    f.W.setPeculiarFilter('new');
    assert.deepEqual(
      f.W.peculiar('de')?.areas.map(a => a.area),
      ['morphology'],
    );
    assert.equal(fake().W.peculiar('de')?.catalogue, false);
  });
});

describe('vocabulary depth (formerly 75_vocab2.js)', () => {
  test("a word's page waits for the profiles, then names its kinds; its items are reviews", () => {
    assert.equal(fake().W.deepWord('de', 'de.apfel')?.loading, true);
    const { W, log, UI } = fake({ profiles: true });
    const p = W.deepWord('de', 'de.apfel');
    assert.ok(p && !p.loading);
    assert.deepEqual(p.types, [{ type: 'root_family', label: '🌳 lang.deep.kind.root_family' }]);
    const set = W.deepSet(p);
    assert.equal(set.items.length, 1);
    const it = set.items[0];
    assert.ok(it);
    const v = W.deepView(it);
    assert.equal(v.label, '🌳 lang.deep.kind.root_family');
    assert.deepEqual(
      v.options.map(o => o.value),
      ['a', 'b'],
    );
    assert.deepEqual(v.why, [{ run: 'Apfel', lang: 'de', course: true, dir: 'ltr' }]);
    W.deepCurrent(it);
    assert.deepEqual(UI.current, { kind: 'deep', it });
    W.deepRecord(it, true);
    assert.deepEqual(log, ['deep de de.apfel true', 'save']);
  });
  test("a node's page: the words met only, a mixed set named by its kinds", () => {
    const { W } = fake({ profiles: true });
    const p = W.deepNode('n.food', 'de');
    assert.ok(p);
    assert.equal(p.empty, null);
    assert.deepEqual(p.title, { node: 'Food', href: '#/node/n.food' });
    const set = W.deepSet(p);
    assert.deepEqual(set.mixed, { n: 2, kinds: ['🌳 lang.deep.kind.root_family'] });
    assert.equal(W.deepNode('nope', 'de'), null);
  });
  test('the kinds by their sign and name; the words met of a node that have depth data', () => {
    const { W } = fake();
    assert.equal(W.deepLabel('root_family'), '🌳 lang.deep.kind.root_family');
    assert.equal(W.deepLabel('nope'), null);
    assert.equal(W.deepLabel('toString'), null);
    assert.equal(W.deepenCount('n.food', 'de'), 2); // Karotte (mastered, a compound), Apfel (seen, a root); not Birne (not met)
  });
});

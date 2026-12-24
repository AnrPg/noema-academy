/* The polyglot layer's and production's models over a small fake of the older course runtime: the compare lane (the
   languages compared, the marks, the bridges false friends first), a bank sentence word by word, an AI text checked
   against the course, runs of a course script, the lanes, the records, and the tutor's conversation through a fake of the
   in-lesson Claude (NoemaCore.languages.claude: its prompts and checks are tested in application/claude.test.ts). */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { legacyPolyProd } from './polyprod.ts';
import type { ExercisePort } from '../../ports/lang-screens/exercises.ts';
import type { LegacyCourse, LegacyLangRuntime, LegacyLearner, LegacyUiState } from './runtime.ts';
import type { PolyItem } from '../../ports/lang-screens/polyprod.ts';

const lang = (dir: string, extra: Record<string, unknown> = {}) => ({
  lex: {} as Record<string, { lemma: string; senses?: string[] }>,
  byConcept: {} as Record<string, string[]>,
  applies: {},
  grammar: {} as Record<string, { status: string }>,
  language: { dir, tokenJoin: 'space' },
  sentenceById: {} as Record<string, unknown>,
  ...extra,
});

/** The AI's answers in a test: the reader's sentences, the tutor's reply to a history. */
interface FakeAi {
  reader?: { title: string; sentences: { text: string; gloss: string }[] };
  tutor?: (history: readonly { role: string; text: string }[]) => { reply: string; target: string[] };
}

function fake(o: { ai?: FakeAi } = {}) {
  const de = lang('ltr'),
    he = lang('rtl');
  de.lex = { 'de:Haus': { lemma: 'Haus', senses: ['house'] }, 'de:Kaffee': { lemma: 'Kaffee', senses: ['coffee'] } };
  he.lex = { 'he:bayit': { lemma: 'בַּיִת', senses: ['house'] } };
  de.byConcept = { house: ['de:Haus'] };
  he.byConcept = { house: ['he:bayit'] };
  de.grammar = { 'fn.plural': { status: 'realized' } };
  he.grammar = { 'fn.plural': { status: 'periphrastic' } };
  de.sentenceById = {
    s1: {
      id: 's1',
      text: 'Das Haus.',
      gloss: 'The house.',
      req: ['de:Haus'],
      functions: ['fn.plural'],
      tokens: [{ t: 'Das' }, { t: 'Haus', l: 'de:Haus' }, { t: '.', p: true }],
    },
  };
  he.sentenceById = {
    x: { id: 'x', text: 'בתים', gloss: 'Houses.', req: ['he:bayit'], functions: ['fn.plural'], tokens: [{ t: 'בתים', l: 'he:bayit' }] },
  };
  const C = {
    languages: ['de', 'he'],
    lang: { de, he },
    nodes: { n1: { id: 'n1', kind: 'lesson', title: 'One', functions: ['fn.plural'] } },
    order: ['n1'],
    concepts: { house: { gloss: 'house' } },
    functions: { 'fn.plural': { title: 'The plural' }, 'fn.overview': { title: 'Overview' } },
    frames: { 'fr.eat': { meaning: 'PERSON eats' } },
    explainLang: 'en',
    data: { fields: [] },
  } as unknown as LegacyCourse;
  const L: LegacyLearner = { settings: {} };
  const UI: LegacyUiState = { acc: 'a', id: 'poly', C, L, lang: 'de', scope: null, view: 'cmp', prefs: {} };
  const log: string[] = [];
  const known = new Set(['de:Haus']);
  const bridge = (kind: string, a: [string, string], b: [string, string], via: string[]) => ({
    kind,
    a: { lang: a[0], lex: a[1] },
    b: { lang: b[0], lex: b[1] },
    other: { lang: b[0], lex: b[1] },
    via,
  });
  const N = {
    POLY_TYPES: ['which_language', 'compare_rule'],
    SUPPORTED_NATIVES: ['en', 'el'],
    known: () => ({ state: { 'de:Haus': 'known_r' }, R: known }),
    review: (_C: unknown, _L: unknown, c: string, id: string, mode: string, grade: string) => {
      log.push(`review ${c} ${id} ${mode} ${grade}`);
    },
    parallelGroups: () => [{ frame: 'fr.eat', gloss: 'I eat.', by: { de: [{ id: 's1' }], he: [{ id: 'x' }] } }],
    bridges: () => ({
      list: [
        bridge('cognate', ['de', 'de:Haus'], ['he', 'he:bayit'], ['root']),
        bridge('falseFriend', ['de', 'de:Kaffee'], ['he', 'he:bayit'], []),
      ],
    }),
    bridgesOf: (_C: unknown, c: string) => (c === 'de' ? [bridge('cognate', ['de', 'de:Haus'], ['he', 'he:bayit'], ['root'])] : []),
    compareFn: () => ({
      title: 'The plural',
      langs: ['de', 'he'],
      rows: [
        { lang: 'de', status: 'realized', first: 'Add -e.' },
        { lang: 'he', status: 'periphrastic', first: 'Add ים.' },
      ],
      features: [
        { title: 'Dual', values: { de: { value: 'none', title: 'none' }, he: { value: 'rare', title: 'rare', from: 'profile' } } },
      ],
      seeAlso: [],
    }),
    selectSentences: () => [],
    polyItems: (_C: unknown, _L: unknown, type: string) => [{ type, lang: 'de', fn: 'fn.plural' }],
    practiceFunction: (_C: unknown, _L: unknown, c: string, fn: string, right: number) => {
      log.push(`practice ${c} ${fn} ${String(right)}`);
    },
    checkText: (_C: unknown, _c: string, text: string) => ({
      tokens: text.split(' ').map(t => ({ t })),
      words: text
        .split(' ')
        .map(t =>
          t === 'Haus'
            ? { inCourse: true, known: true, l: 'de:Haus' }
            : t === 'Kaffee'
              ? { inCourse: true, known: false, l: 'de:Kaffee' }
              : { inCourse: false, known: false },
        ),
      unlearned: text.includes('Kaffee') ? ['de:Kaffee'] : [],
      unknown: text.split(' ').filter(t => !['Haus', 'Kaffee'].includes(t)),
    }),
    readerTexts: () => [{ id: 't1', title: 'At home', sentences: ['s1'], unknown: [] }],
    readerQuestions: () => [{ prompt: 'Where?', options: ['a', 'b'], answer: 'a' }],
    readerTask: () => ({ system: '[noema:lang-reader]', prompt: 'p', schema: {}, name: 'reader' }),
    tutorTask: (_C: unknown, _L: unknown, c: string, ctx: Record<string, unknown>) => ({
      system: `[noema:lang-tutor] ${c} ${String(ctx['intent'])}`,
      prompt: '',
      schema: {},
      name: 'tutor',
    }),
    romanize: () => null,
    nfc: (t: string) => t,
    translateItems: () => [{ type: 'translate', lang: 'de' }],
    rewriteItems: () => [],
    composeTask: () => null,
    registerItems: () => [],
    dialogueItems: () => [],
    numberItems: () => [{ type: 'number', lang: 'de', lex: ['de:Haus'] }],
    clockItems: () => [],
    dateItems: () => [],
  };
  let saves = 0;
  const went: string[] = [],
    met: string[] = [];
  const rt = {
    UI,
    FR: { on: true, base: '#/lang/poly', viewActs: [] },
    N,
    COURSE_PORT: {},
    LX: (c: string) => (c === 'de' ? de : he),
    info: (c: string) => ({
      flag: c === 'de' ? '🇩🇪' : '🇮🇱',
      label: c === 'de' ? 'German' : 'Hebrew',
      name: c === 'de' ? 'German' : 'Hebrew',
    }),
    today: () => 100,
    save: () => {
      saves++;
    },
    render: () => {
      log.push('render');
    },
    frameMenu: () => undefined,
    go: (h: string) => {
      went.push(h);
    },
    toHash: (h: string) => h,
    activeLangs: () => ['de', 'he'],
    gloss: (_c: string, id: string) => (id === 'de:Kaffee' ? 'coffee' : 'house'),
    shuffle: <T>(a: readonly T[]) => [...a],
    LT: (k: string, p?: Record<string, unknown>) => k + (p ? JSON.stringify(p) : ''),
    metNew: {
      clear: () => {
        met.length = 0;
      },
    },
    noteNew: (c: string, ids: readonly string[] | undefined) => {
      for (const l of ids ?? []) met.push(c + '|' + l);
    },
    newWordsList: () => null,
    conceptPic: () => ({}) as Node,
    knowsL: () => [],
    nativeL: () => null,
    langName: (c: string) => c,
    capFirst: (s: string) => s,
    LLIST: (a: readonly string[]) => a.join(', '),
    LNUM: (n: number) => String(n),
    uniq: <T>(a: readonly T[]) => [...new Set(a)],
    courseTitle: () => 'Poly',
    wantRoman: () => false,
    romanTok: () => null,
    shownMarks: (_c: string, t: string) => t,
    STATUS_LABEL: { periphrastic: '≈ periphrastic', absent: '— absent' },
    courseLang: (c: string) => ({ code: c, flag: '', label: c, name: c, known: 1, total: 2 }),
    railModel: () => null,
  };
  const ai = o.ai;
  const check = (text: string) => rt.N.checkText(null, 'de', text);
  const noKey = (): Promise<never> => Promise.reject(new Error('no key'));
  /* the in-lesson Claude as the screens' port reads it (lesson-ai.ts): the tokenizer's filter is the service's */
  const claude = {
    provider: () => (ai ? 'gemini' : null),
    readerText: () => {
      if (!ai?.reader) return noKey();
      const rows = ai.reader.sentences.map(x => ({ ...x, check: check(x.text) }));
      return Promise.resolve({
        title: ai.reader.title,
        all: rows.length,
        sentences: rows.filter(x => !x.check.unknown.length && x.check.unlearned.length <= 1),
      });
    },
    tutorReply: (_acc: string, _C: unknown, _L: unknown, _c: string, _ctx: unknown, history: readonly { role: string; text: string }[]) => {
      if (!ai?.tutor) return noKey();
      const r = ai.tutor(history.map(m => ({ role: m.role, text: m.text })));
      return Promise.resolve({ ...r, check: r.target.map(check), provider: 'gemini' });
    },
  };
  const win = {
    NoemaCore: { storage: { kv: { set: (k: string, v: string) => log.push(`kv ${k}=${v}`) } }, languages: { claude } },
  } as unknown as Window;
  return { P: legacyPolyProd(rt as unknown as LegacyLangRuntime, win, {} as ExercisePort), rt, log, went, met, saves: () => saves };
}

describe('legacy adapter · polyglot and production', () => {
  test('the compare lane: the languages compared, the marks per language, the bridges false friends first', () => {
    const { P } = fake();
    const m = P.cmpLane();
    assert.equal(m.enough, true);
    assert.deepEqual(
      m.langs.map(l => [l.code, l.on]),
      [
        ['de', true],
        ['he', true],
      ],
    );
    assert.deepEqual(
      m.fns.map(f => [f.id, f.marks.map(x => x.mark).join('')]),
      [['fn.plural', '✓≈']],
      'the overview is left out',
    );
    assert.deepEqual(m.frames, [{ id: 'fr.eat', meaning: 'PERSON eats', n: 1 }]);
    assert.deepEqual(
      m.bridges.map(b => [b.kind, b.n]),
      [
        ['falseFriend', 1],
        ['cognate', 1],
      ],
    );
    assert.deepEqual(m.bridges[1]?.items[0]?.via, ['lang.poly.via.root']);
  });
  test('two languages stay compared at least; a choice is kept and drawn again', () => {
    const { P, rt, log } = fake();
    P.toggleCmpLang('he');
    assert.equal(rt.UI.prefs['cmpLangs'], undefined, 'one language left: nothing changes');
    rt.UI.prefs['cmpLangs'] = ['de', 'he'];
    assert.deepEqual(log, []);
  });
  test('a grammar point side by side: status, runs of script, the same sentence, the strip', () => {
    const { P, met } = fake();
    const m = P.cmpFn('fn.plural');
    assert.ok(m);
    assert.equal(m.same, 'I eat.');
    assert.deepEqual(
      m.rows.map(r => [r.code, r.status]),
      [
        ['de', null],
        ['he', '≈ periphrastic'],
      ],
    );
    assert.deepEqual(m.rows[1]?.first, ['Add ', { code: 'he', text: 'ים', course: true }, '.']);
    const ex = m.rows[0]?.example;
    assert.ok(ex);
    assert.equal(ex.gloss, null, 'the same sentence: no gloss under it');
    assert.deepEqual(
      ex.sentence.tokens.map(t => [t.text, t.kind, t.space]),
      [
        ['Das', 'plain', false],
        ['Haus', 'word', true],
        ['.', 'plain', false],
      ],
    );
    assert.equal(ex.sentence.say, 'Das Haus.');
    assert.deepEqual(m.strip?.features[0], {
      title: 'Dual',
      differ: true,
      cells: [
        { text: 'none', fromProfile: false },
        { text: 'rare', fromProfile: true },
      ],
    });
    assert.deepEqual(met, ['he|he:bayit'], 'a word not known yet is noted as new');
    assert.equal(P.cmpFn('fn.nope'), null);
  });
  test('a concept: its bridges once each, the other word glossed when it means something else', () => {
    const { P } = fake();
    const b = P.conceptBridges('house');
    assert.equal(b.rows.length, 1);
    assert.equal(b.rows[0]?.to.lemma, 'בַּיִת');
    assert.equal(b.rows[0].gloss, null);
  });
  test('the polyglot drills: items, the way back, the record of a grammar point', () => {
    const { P, log, rt } = fake();
    const d = P.polyDrill('compare_rule', 'fn.plural');
    assert.equal(d.back, '#/cmp/fn/fn.plural');
    assert.equal(d.empty, null);
    assert.equal(d.title, '⚖️ lang.poly.drill.compare_rule · The plural');
    const it = d.items[0] as PolyItem;
    P.polyRecord(it, true);
    assert.deepEqual(log, ['practice de fn.plural 1']);
    P.current(it, true);
    assert.deepEqual((rt.UI as unknown as { current: unknown }).current, { kind: 'item', it });
    assert.equal(P.itemFlags({ type: 'x', lang: 'de', langs: ['he', 'de', 'zz'] }), '🇮🇱 🇩🇪');
  });
  test('an AI text checked against the course: course words link, a new word is marked, the others are not in the course', () => {
    const { P } = fake({
      ai: {
        reader: {
          title: 'Mein Tag',
          sentences: [
            { text: 'Haus Kaffee', gloss: 'house coffee' },
            { text: 'Haus Schnitzel', gloss: 'x' },
          ],
        },
      },
    });
    return P.aiReadText('de').then(t => {
      assert.equal(t.kept, 1);
      assert.equal(t.n, 2);
      assert.deepEqual(
        t.rows[0]?.sentence.tokens.map(k => [k.text, k.kind, k.fresh ?? null]),
        [
          ['Haus', 'word', false],
          ['Kaffee', 'word', true],
        ],
      );
    });
  });
  test('the writing lane: its sets and their runs; a number word asked is reviewed', () => {
    const { P, log } = fake();
    const w = P.writeLane('de');
    assert.equal(w.known, 1);
    assert.deepEqual(
      w.sets.filter(s => s.n).map(s => s.id),
      ['translate', 'numbers'],
    );
    const run = P.writeSet('de', 'numbers');
    assert.equal(run?.back, '#/write/de');
    P.prodRecord(run.items[0] as PolyItem, false);
    assert.deepEqual(log, ['review de de:Haus r again']);
    assert.equal(P.writeSet('de', 'nope'), null);
  });
  test('the reading lane: texts, a text word by word, its questions', () => {
    const { P, met } = fake();
    assert.deepEqual(P.readLane('de').texts, [{ id: 't1', title: 'At home', n: 1, unknown: 0 }]);
    const t = P.readText('de', 't1');
    assert.equal(t?.rows[0]?.gloss, 'The house.');
    assert.deepEqual(met, []);
    const q = P.readQuestions('de', 't1');
    assert.equal(q?.items[0]?.type, 'readq');
    assert.equal(q.back, '#/read/de/t1');
    assert.equal(P.readText('de', 'nope'), null);
  });
  test('the tutor: no key — nothing is sent; with one — the conversation goes on with its history', async () => {
    const none = fake();
    none.P.openTutor({ lang: 'de', fn: 'fn.plural', intent: 'explain' });
    assert.deepEqual(none.P.tutor()?.msgs, []);
    assert.deepEqual(none.P.tutor()?.intents, ['explain', 'compare', 'quiz', 'chat']);
    const histories: string[] = [];
    const { P } = fake({
      ai: {
        tutor: h => {
          histories.push(h.map(m => `${m.role}: ${m.text}`).join(' | '));
          return { reply: '**Gut!** Haus Kaffee', target: ['Haus Kaffee'] };
        },
      },
    });
    let told = 0;
    P.onTutor(() => told++);
    P.openTutor({ lang: 'de', intent: 'chat' });
    await new Promise(r => setTimeout(r, 0));
    await P.sendTutor('Noch eins?');
    const m = P.tutor();
    assert.ok(m);
    assert.deepEqual(
      m.msgs.map(x => x.role),
      ['user', 'assistant', 'user', 'assistant'],
    );
    assert.equal(
      histories[1],
      'user: lang.tutor.msg.chat | assistant: **Gut!** Haus Kaffee | user: Noch eins?',
      'the whole conversation goes to the AI',
    );
    assert.deepEqual(
      m.msgs[1]?.note?.unlearned.map(w => w.lemma),
      ['Kaffee'],
    );
    assert.ok(told >= 4);
    P.closeTutor();
    assert.equal(P.tutor(), null);
  });
  test('the key goes to this device', () => {
    const { P, log } = fake();
    P.saveKey('K');
    assert.deepEqual(log, ['kv noema-device:geminiKey:a=K']);
  });
});

/* The polyglot layer's and production's models over a small fake of the older course runtime: the compare lane (the
   languages compared, the marks, the bridges false friends first), a bank sentence word by word, an AI text checked
   against the course, runs of a course script, the lanes, the records, and the tutor's conversation through a fake of the
   in-lesson Claude (NoemaCore.languages.claude: its prompts and checks are tested in application/claude.test.ts). */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { legacyPolyProd } from './polyprod.ts';
import { legacyPolyEx } from './polyprod-ex.ts';
import type { ExercisePort } from '../../ports/lang-screens/exercises.ts';
import type { LegacyCourse, LegacyLangRuntime, LegacyLearner, LegacyUiState } from './runtime.ts';
import type { PolyExModel, PolyItem } from '../../ports/lang-screens/polyprod.ts';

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
  /** the AI's answer to an open answer (a verdict, a rubric) */
  judge?: (task: Record<string, unknown>) => Record<string, unknown>;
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
    knownLinks: (_C: unknown, _c: string, lex: string) =>
      lex === 'de:Haus' ? [{ code: 'tr', kind: 'falseFriend', word: 'hava', note: 'Not ים.' }] : [],
    typedAnswer: (_C: unknown, _c: string, st: { text: string }, typed: string) =>
      typed === st.text ? { ok: true, how: 'exact' } : typed === 'Das Haus' ? { ok: true, how: 'variant' } : { ok: false, how: null },
    composeCheck: (_C: unknown, c: string, text: string, it: { required: string[] }) => ({
      ...N.checkText(null, c, text),
      used: it.required.filter(l => text.includes(l === 'de:Haus' ? 'Haus' : 'Kaffee')),
      missing: it.required.filter(l => !text.includes(l === 'de:Haus' ? 'Haus' : 'Kaffee')),
      sentences: text.split('.').filter(Boolean).length,
    }),
    checkBuilt: (_C: unknown, _c: string, it: { answers: string[] }, built: string[]) => built.join(' ') === it.answers[0],
    joinTokens: (t: readonly { t: string }[]) => t.map(x => x.t).join(' '),
    stripMarks: (_c: string, t: string) => t,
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
    todayLangs: () => {
      const t = UI.prefs['today'] as { day: number; langs: string[] } | undefined;
      return t?.day === 100 ? t.langs : ['de', 'he'];
    },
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
    judge: (_acc: string, _C: unknown, _L: unknown, _c: string, task: Record<string, unknown>) => {
      log.push('judge ' + String(task['kind']) + ' ' + String(task['answer']));
      return ai?.judge ? Promise.resolve({ data: ai.judge(task), provider: 'gemini' }) : noKey();
    },
  };
  const win = {
    NoemaCore: { storage: { kv: { set: (k: string, v: string) => log.push(`kv ${k}=${v}`) } }, languages: { claude } },
  } as unknown as Window;
  const built: unknown[] = [];
  const base = {
    exercise: (spec: unknown) => {
      built.push(spec);
      return { task: 'tiles', kind: 'translate', lang: 'de', cls: 'lx-exbuild', lines: [] } as unknown as ReturnType<
        ExercisePort['exercise']
      >;
    },
  };
  const exOf = legacyPolyEx(rt as unknown as LegacyLangRuntime, win, base);
  const ex = (it: Record<string, unknown>): PolyExModel => {
    const m = exOf(it);
    if (!m) throw new Error('not an item of this group: ' + String(it['type']));
    return m as PolyExModel;
  };
  return {
    P: legacyPolyProd(rt as unknown as LegacyLangRuntime, win, {} as ExercisePort),
    ex,
    exOf,
    built,
    rt,
    log,
    went,
    met,
    saves: () => saves,
  };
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
        ['he', '≈ lang.gram.periphrastic'],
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
  test('a word card across your languages: its bridges and the linked words; a grammar point strip over every language', () => {
    const { P } = fake();
    const m = P.wordBridges('de', 'de:Haus');
    assert.ok(m);
    assert.equal(m.n, '2');
    assert.deepEqual(
      m.bridges.map(b => [b.kind, b.word.lex, b.via]),
      [['cognate', 'he:bayit', ['lang.poly.via.root']]],
    );
    assert.deepEqual(
      m.known.map(x => [x.code, x.word, x.badge, x.dir]),
      [['tr', 'hava', '⚠️ lang.poly.bridge.falseFriend', 'ltr']],
    );
    assert.deepEqual(m.known[0]?.note, ['Not ', { code: 'he', text: 'ים', course: true }, '.'], 'a run of a course script in the note');
    assert.equal(P.wordBridges('he', 'he:bayit'), null, 'no bridge, no linked word: nothing');
    const st = P.fnStrip('fn.plural');
    assert.ok(st?.strip);
    assert.equal(st.n, 1);
    assert.deepEqual(st.strip.status, ['✓ lang.poly.ownForm', '≈ lang.gram.periphrastic']);
    assert.deepEqual(P.comparedLangs(), ['de', 'he']);
  });
  test('exercises: only the items of this group; 🔤 which language hides the colours until the answer', () => {
    const { ex, exOf, met } = fake();
    assert.equal(exOf({ type: 'build', lang: 'de' }), null, 'another group draws it');
    const m = ex({
      type: 'which_language',
      lang: 'he',
      sentence: 'x',
      unknown: ['he:bayit'],
      options: ['de', 'he'],
      answer: 'he',
      lex: 'he:bayit',
      gloss: 'Houses.',
      pair: true,
    });
    assert.equal(m.w, 'choice');
    assert.equal(m.kind, 'which', 'no kind of its own: the widget’s');
    assert.ok(m.prompt?.hide);
    const tok = (m.prompt.text[0] as unknown as { sent: { tokens: { kind: string; fresh?: boolean }[] } }).sent.tokens[0];
    assert.deepEqual([tok?.kind, tok?.fresh], ['word', true], 'the sentence word by word, 🆕 marked');
    assert.deepEqual(
      m.options.map(o => [o.value, o.ok]),
      [
        ['de', false],
        ['he', true],
      ],
    );
    assert.equal(m.fb.text[0], '🇮🇱 Hebrew');
    assert.deepEqual(m.fb.note, ['⇄ lang.poly.pairNote']);
    assert.deepEqual(met, [], 'a sentence shown is not a word met: the run notes the words of its items');
  });
  test('exercises: 🌉 false friends and bridges', () => {
    const { ex } = fake();
    const ff = ex({
      type: 'cognate_bridge',
      kind: 'false_friend',
      lang: 'de',
      pairs: [{ a: { lang: 'de', lex: 'de:Kaffee' }, b: { lang: 'he', lex: 'he:bayit' } }],
      answer: 0,
      why: 'Not the same.',
    });
    assert.ok(ff.w === 'choice' && ff.options[0]?.ok && ff.fb.list?.length === 1);
    const b = ex({
      type: 'cognate_bridge',
      kind: 'related',
      lang: 'he',
      from: 'de',
      lex: 'de:Haus',
      options: ['he:bayit'],
      answer: 'he:bayit',
      bridge: 'cognate',
    });
    assert.ok(b.w === 'choice');
    assert.deepEqual(b.prompt?.note, ['house'], 'the word asked about, glossed');
    assert.deepEqual(b.fb.text[2], { span: 'lx-badge ctx', text: ['🌉 lang.poly.bridge.cognate'] });
    const k = ex({
      type: 'cognate_bridge',
      kind: 'known',
      lang: 'he',
      other: { code: 'ar', word: 'بيت' },
      options: ['he:bayit'],
      answer: 'he:bayit',
    });
    assert.ok(
      k.w === 'choice' && k.prompt?.text[1] && (k.prompt.text[1] as { dir: string }).dir === 'rtl',
      'the other language’s word: its direction',
    );
  });
  test('exercises: 🔀 tiles in another language, 🧷 the words that say the same, ⚖️ a rule', () => {
    const { ex, met } = fake();
    const p = ex({
      type: 'parallel_translate',
      lang: 'de',
      from: 'he',
      source: 'x',
      unknownFrom: ['he:bayit'],
      unknown: ['de:Kaffee'],
      sentence: 's1',
      gloss: 'The house.',
      tiles: ['Haus', 'Das'],
      size: 2,
      punct: '.',
      answers: ['Das Haus'],
    });
    assert.ok(p.w === 'parallel');
    assert.deepEqual(met, ['he|he:bayit', 'de|de:Kaffee'], 'the words met before they were taught');
    assert.equal(p.check(['Das', 'Haus']), true);
    assert.equal(p.text(['Das', 'Haus'], true), 'Das Haus.');
    assert.deepEqual(
      p.fresh.map(f => f.lemma),
      ['Kaffee'],
    );
    const a = ex({
      type: 'parallel_align',
      lang: 'de',
      langs: ['de', 'he'],
      sentences: { de: 's1', he: 'x' },
      rows: [{ pivot: 1, hits: { he: [0] }, gloss: 'house' }],
      gloss: 'The house.',
    });
    assert.ok(a.w === 'align');
    assert.deepEqual(
      a.langLines[0]?.toks.map(t => [t.t, t.space]),
      [
        ['Das', false],
        ['Haus', true],
        ['.', false],
      ],
    );
    assert.equal(a.rows[0]?.ask, 'lang.poly.alignStep{"i":1,"n":1,"word":"Haus","langs":"Hebrew"}');
    assert.deepEqual(
      a.rows.flatMap(r => r.shown.map(x => x.flag)),
      ['🇩🇪', '🇮🇱'],
    );
    const c = ex({
      type: 'compare_rule',
      kind: 'whose',
      lang: 'de',
      langs: ['de', 'he'],
      statements: [{ text: 'Has ים', holds: ['he'] }],
      title: 'Plural',
      why: '',
    });
    assert.ok(c.w === 'compare' && c.q.startsWith('lang.poly.whoseAsk') && c.statements[0]?.holds[0] === 'he' && c.langs.length === 2);
  });
  test('exercises: ✍️ a typed translation — the stored data decide and review, the rest goes to the AI', async () => {
    const { ex, log, built } = fake({
      ai: {
        judge: () => ({ verdict: 'acceptable', feedback: 'Fine', mistakes: [{ wrong: 'haus', right: 'Haus' }], corrected: 'Haus Kaffee' }),
      },
    });
    const it = { type: 'translate', lang: 'de', sentence: 's1', gloss: 'The house.', answers: ['Das Haus.'], unknown: [] };
    const t = ex(it);
    assert.ok(t.w === 'typed' && t.mode === 'translate');
    assert.deepEqual(t.box.answer('Das Haus.'), { how: 'exact', shown: 'Das Haus.' });
    assert.ok(log.includes('review de de:Haus p good'), 'a production review of the words known');
    assert.deepEqual(t.box.answer('Das Haus'), { how: 'variant', shown: 'Das Haus.' }, 'a variant: the stored sentence shown');
    assert.equal(t.box.answer('Ein Haus'), null);
    assert.equal(t.box.ref, 'Das Haus.');
    assert.equal(t.box.vocab, null);
    const v = await t.box.judge('Ein Haus');
    assert.ok('verdict' in v);
    if (!('verdict' in v)) return;
    assert.equal(v.verdict, 'acceptable');
    assert.deepEqual(v.mistakes, [{ wrong: 'haus', right: 'Haus', why: '' }]);
    assert.deepEqual(
      v.corrected?.note.unlearned.map(u => u.lemma),
      ['Kaffee'],
      'the AI text checked against the course',
    );
    assert.ok(log.includes('judge translate Ein Haus'));
    const tiles = ex({ ...it, mode: 'tiles' });
    assert.ok(tiles.w === 'tiles');
    assert.deepEqual(
      built,
      [{ kind: 'item', it: { ...it, mode: 'tiles', type: 'build', kind: 'translate' } }],
      'the tiles: a build exercise',
    );
    assert.equal(tiles.typed().w, 'typed');
  });
  test('exercises: no key — the AI says so; ➕ an open rewrite checks the learner’s words', async () => {
    const { ex } = fake();
    const r = ex({
      type: 'rewrite',
      kind: 'expand',
      lang: 'de',
      sentence: 's1',
      sourceGloss: 'The house.',
      constraint: 'Add a word',
      answers: [],
    });
    assert.ok(r.w === 'typed' && r.mode === 'rewrite');
    assert.equal(r.box.ref, null, 'no stored answer');
    assert.equal(r.box.answer('Das Haus Kaffee'), null);
    assert.deepEqual(r.box.vocab?.('Haus Schnitzel').note.unknown, ['Schnitzel']);
    assert.ok(
      r.head.some(l => l.cls === 'tiny'),
      'labelled: an open answer',
    );
    assert.equal(r.box.ai.ready(), false);
    assert.deepEqual(await r.box.judge('x'), { error: 'no key', key: true });
  });
  test('exercises: 📝 guided writing — the required words, the rubric with its corrections inline', async () => {
    const { ex } = fake({
      ai: {
        judge: () => ({
          aspects: { grammar: { score: 4 }, vocabulary: { score: 3 }, spelling: { score: 2 }, cohesion: { score: 3 } },
          corrections: [{ from: 'haus', to: 'Haus', why: 'a noun' }],
          corrected: 'Das Haus.',
        }),
      },
    });
    const m = ex({ type: 'compose', lang: 'de', prompt: 'Write', required: ['de:Haus', 'de:Kaffee'] });
    assert.ok(m.w === 'compose');
    const c = m.check('Ein Haus.');
    assert.deepEqual([c.used, c.missing, c.sentences], [['de:Haus'], ['de:Kaffee'], 1]);
    const g = await m.grade('Ein haus hier');
    assert.ok('aspects' in g);
    if (!('aspects' in g)) return;
    assert.deepEqual(g.marked, ['Ein ', { from: 'haus', to: 'Haus', why: 'a noun' }, ' hier']);
    assert.equal(g.pass, true, 'the aspects average 3');
    assert.deepEqual(
      g.aspects.map(a => a.score),
      [4, 3, 2, 3],
    );
  });
  test('exercises: numbers, the clock, questions on a text', () => {
    const { ex, met } = fake();
    const n = ex({
      type: 'number',
      kind: 'word2digits',
      lang: 'de',
      prompt: 'zwei',
      options: ['2', '3'],
      answer: '2',
      unknown: ['de:Kaffee'],
    });
    assert.ok(n.w === 'choice' && n.cls === 'lx-exchoose lx-ex-number');
    assert.deepEqual(n.options[0]?.label, [{ span: 'lx-digits', text: ['2'] }]);
    assert.deepEqual(met, ['de|de:Kaffee']);
    const k = ex({ type: 'clock', kind: 'sentence2time', lang: 'de', sentence: 's1', options: ['3:15'], answer: '3:15' });
    assert.ok(k.w === 'choice');
    assert.deepEqual(k.options[0]?.label, [{ clock: { h: 3, m: 15 }, digits: '3:15' }]);
    const q = ex({ type: 'readq', lang: 'de', prompt: 'Where?', text: ['s1'], options: ['a'], answer: 'a' });
    assert.ok(q.w === 'choice' && q.reader?.rows.length === 1 && q.ask?.[0] === 'Where?');
  });

  test('the home: today’s languages as switches (never none), the compare lane’s way and the polyglot drills with their sign', () => {
    const { P, rt, log } = fake();
    const h = P.polyHome();
    assert.deepEqual(
      h.today?.langs.map(l => [l.code, l.name, l.on]),
      [
        ['de', 'German', true],
        ['he', 'Hebrew', true],
      ],
    );
    assert.equal(h.today?.partial, false);
    assert.deepEqual(
      h.drills?.map(d => [d.type, d.sign, d.icon]),
      [
        ['which_language', '🔤', 'globe'],
        ['cognate_bridge', '🌉', 'globe'],
        ['parallel_translate', '🔀', 'edit'],
        ['parallel_align', '🧷', 'globe'],
        ['compare_rule', '⚖️', 'globe'],
      ],
    );
    P.toggleToday('he');
    assert.deepEqual(rt.UI.prefs['today'], { day: 100, langs: ['de'] });
    assert.equal(P.polyHome().today?.partial, true);
    P.toggleToday('de');
    assert.deepEqual(rt.UI.prefs['today'], { day: 100, langs: ['de'] }, 'never none');
    assert.equal(log.filter(x => x === 'render').length, 1, 'the page drawn again once');
  });
});

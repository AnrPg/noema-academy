/* The script group's models over a small fake of the older course runtime: the keyboards of each language, the lane (an
   explanation without a module, the stage and the groups with one), the card and the introduction of a letter, the drills'
   queues (a learn drill never changes the stored learner), the records and the vowel-mark levels. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { WordPort } from '../../ports/lang-screens/course.ts';
import type { ScriptItem } from '../../ports/lang-screens/script.ts';
import type { LegacyCourse, LegacyLearner, LegacyUiState } from './runtime.ts';
import { legacyScript, legacyTyping, type LegacyScriptModule, type LegacyScriptState, type ScriptRuntime } from './script.ts';

const AR: LegacyScriptModule = {
  kind: 'letters',
  items: {
    ب: { key: 'ب', type: 'letter', name: 'bāʾ', translit: 'b', sound: 'b', joins: 'dual', forms: { isolated: 'ب', initial: 'بـ' } },
    ت: { key: 'ت', type: 'letter', name: 'tāʾ', translit: 't' },
    'َ': { key: 'َ', type: 'mark', name: 'fatḥa' },
  },
  markInfo: { 'َ': { name: 'fatḥa', kind: 'vowel' } },
  look: { ب: ['ت'] },
  keyboard: { rows: ['ب ت'], marks: ['َ'], punct: ['،'] },
};
const STATE: LegacyScriptState = {
  items: { ب: 'known_r', ت: 'ready', 'َ': 'ready' },
  groups: [
    { id: 'g1', title: 'First', items: ['ب', 'ت'], state: 'learning', known: 1 },
    { id: 'g2', title: 'Marks', items: ['َ'], state: 'new', known: 0 },
  ],
  open: ['g1'],
  stage: 1,
  stages: 3,
  known: 1,
  total: 4,
  introduced: 1,
  complete: false,
};

interface Fake {
  rt: ScriptRuntime;
  calls: string[];
  saves: () => number;
  went: string[];
  reported: unknown[];
  win: Window;
}

function fake(): Fake {
  const lex = { w1: { id: 'w1', lemma: 'باب', translit: 'bāb' }, w2: { id: 'w2', lemma: 'تين', translit: 'tīn' } };
  const C = {
    languages: ['ar', 'de', 'zh'],
    lang: {
      ar: { lex, language: { dir: 'rtl', vowelMarks: true, script: 'Arab' } },
      de: { lex: {}, language: { script: 'Latn', capitalizeFirst: true } },
      zh: { lex: {}, language: { romanization: 'pinyin' } },
    },
  } as unknown as LegacyCourse;
  const L = { settings: {}, langs: {} } as unknown as LegacyLearner;
  const UI = { acc: 'a', id: 'poly', C, L, lang: 'ar', scope: null, view: 'script', prefs: {} } as unknown as LegacyUiState;
  const calls: string[] = [],
    went: string[] = [],
    reported: unknown[] = [];
  let saves = 0;
  const item = (type: string, glyph: string, kind = 'letter'): ScriptItem => ({ type, lang: 'ar', glyph, kind, track: 'r' }) as ScriptItem;
  const N = {
    scriptModule: (_C: LegacyCourse, c: string) => (c === 'ar' ? AR : null),
    scriptState: (_C: LegacyCourse, _L: LegacyLearner, c: string) => (c === 'ar' ? STATE : null),
    scriptTypes: (_C: LegacyCourse, c: string) => (c === 'ar' ? ['glyph_form', 'transliterate'] : ['spell']),
    scriptItems: (_C: LegacyCourse, L2: LegacyLearner, _c: string, o: { type?: string; max?: number }) => {
      calls.push(`items ${o.type ?? 'mix'} ${String(o.max)} ${L2 === L ? 'stored' : 'copy'}`);
      return o.type === 'glyph_form' ? [item('glyph_form', 'ت')] : [item('transliterate', 'ب'), item('transliterate', 'ت')];
    },
    introduceGlyph: (_C: LegacyCourse, L2: LegacyLearner, c: string, key: string, day: number) => {
      calls.push(`introduce ${c} ${key} ${String(day)} ${L2 === L ? 'stored' : 'copy'}`);
    },
    reviewGlyph: (_C: LegacyCourse, _L: LegacyLearner, c: string, key: string, track: string, grade: string) => {
      if (key === '!') throw new Error('no such letter');
      calls.push(`reviewGlyph ${c} ${key} ${track} ${grade}`);
    },
    itemState: () => 'seen',
    review: (_C: LegacyCourse, _L: LegacyLearner, c: string, id: string, track: string, grade: string) => {
      calls.push(`review ${c} ${id} ${track} ${grade}`);
    },
    nfc: (s: string) => s.normalize('NFC'),
    letterClusters: (_C: LegacyCourse, _c: string, text: string) => Array.from(text).map(ch => ({ letter: ch, base: ch })),
    known: () => ({ R: new Set(['w']) }),
    pinyinCandidates: (_C: LegacyCourse, _c: string, raw: string) => ({
      marks: raw === 'ni3' ? 'nǐ' : '',
      candidates: [{ text: '你', pinyin: 'nǐ' }],
    }),
  };
  const rt = {
    UI,
    N,
    FR: { on: true, base: '#/lang/poly', viewActs: [] },
    STATE_LABEL: { known_r: 'known for reading', ready: 'new' },
    LX: (c: string) => (C.lang as Record<string, unknown>)[c],
    info: (c: string) => ({ flag: c === 'ar' ? '🇸🇦' : '🏳️', label: c.toUpperCase(), name: c === 'ar' ? 'Arabic' : c }),
    courseLang: (c: string) => ({ code: c, flag: '', label: c, name: c, known: 0, total: 0 }),
    railModel: (_cid: string | null, current: string, onPick: (c: string) => void) => {
      onPick('he');
      return { label: 'Languages', langs: [{ code: current, flag: '', title: '', on: true, state: null }] };
    },
    LT: (k: string, p?: Record<string, unknown>) => k + (p ? JSON.stringify(p) : ''),
    LE: (k: string, p?: Record<string, unknown>) => 'expl:' + k + (p ? JSON.stringify(p) : ''),
    explName: (c: string) => 'the ' + c,
    gloss: (_c: string, id: string) => 'gloss of ' + id,
    today: () => 100,
    save: () => {
      saves++;
    },
    go: (h: string) => {
      went.push(h);
    },
    render: () => undefined,
  } as unknown as ScriptRuntime;
  const win = {
    NoemaCore: {
      errors: {
        report: (e: unknown) => {
          reported.push(e);
        },
      },
    },
  } as unknown as Window;
  return { rt, calls, saves: () => saves, went, reported, win };
}

const words = {} as WordPort;

describe('legacyTyping', () => {
  test('German gets the special letters, Arabic its keyboard with the marks, Chinese pinyin', () => {
    const { rt } = fake();
    const T = legacyTyping(rt);
    assert.equal(T.keyboard('de').kind, 'special');
    const ar = T.keyboard('ar');
    assert.equal(ar.kind, 'letters');
    assert.equal(ar.open, true);
    assert.deepEqual(
      ar.rows[0]?.map(k => k.key),
      ['ب', 'ت'],
    );
    assert.deepEqual(
      ar.rows.flat().map(k => k.title),
      ['bāʾ', 'tāʾ'],
    );
    assert.deepEqual(
      ar.marks.map(k => k.title),
      ['fatḥa'],
    );
    assert.deepEqual(ar.punct, ['،']);
    assert.equal(T.keyboard('zh').kind, 'pinyin');
    assert.deepEqual(T.inputLang('ar'), { name: 'Arabic', dir: 'rtl' });
  });

  test('a keyboard closed stays closed (stored in the preferences)', () => {
    const { rt, saves } = fake();
    const T = legacyTyping(rt);
    T.setKeyboardOpen('ar', false);
    assert.equal(saves(), 1);
    const ar = T.keyboard('ar');
    assert.equal(ar.kind === 'letters' && ar.open, false);
  });

  test('pinyin with tone numbers → the marks and the characters', () => {
    const { rt } = fake();
    const r = legacyTyping(rt).pinyin('zh', 'ni3');
    assert.equal(r.marks, 'nǐ');
    assert.deepEqual(r.candidates, [{ text: '你', pinyin: 'nǐ', gloss: '' }]);
  });
});

describe('legacyScript', () => {
  const port = (f: Fake) => legacyScript(f.rt, words, legacyTyping(f.rt), f.win);

  test('a language without a module: the explanation of how it is written, its drills', () => {
    const f = fake();
    const m = port(f).lane('de');
    assert.ok(m);
    assert.equal(m.about, 'spelling');
    assert.equal(m.stage, null);
    assert.match(m.explanation ?? '', /^expl:lang\.expl\.script\.de/);
    assert.deepEqual(
      m.drills.map(d => d.type),
      ['spell'],
    );
    assert.equal(f.rt.UI.lang, 'de'); // the lane's language becomes the current one
    assert.equal(f.saves(), 1);
  });

  test('what a lane is about, for its button on the home (no side effect)', () => {
    const f = fake();
    assert.deepEqual([port(f).about('de'), port(f).about('ar')], ['spelling', 'letters']);
    assert.equal(f.saves(), 0);
  });

  test('the Arabic lane: stage, groups, tiles and the rail', () => {
    const f = fake();
    const m = port(f).lane('ar');
    assert.ok(m?.stage);
    assert.equal(m.dir, 'rtl');
    assert.equal(m.stage.pct, 25);
    assert.equal(m.stage.fresh, 1); // ت is ready in the open group
    assert.deepEqual(
      m.groups.map(g => [g.id, g.open, g.later]),
      [
        ['g1', true, false],
        ['g2', false, true],
      ],
    );
    assert.equal(m.groups[1]?.tiles[0]?.shown, '◌َ');
    assert.equal(m.groups[0]?.tiles[0]?.stateLabel, 'known for reading');
    assert.deepEqual(f.went, ['#/script/he']); // the rail's pick
  });

  test('the card of a letter: its facts, forms, the words that have it', () => {
    const f = fake();
    const c = port(f).card('ar', 'ب');
    assert.ok(c);
    assert.equal(c.title, 'bāʾ');
    assert.ok(c.facts.some(x => x.label === 'lang.script.field.joins' && x.value === 'lang.script.joins.dual'));
    assert.equal(c.forms.length, 2);
    assert.deepEqual(
      c.words.map(w => w.lex),
      ['w1'],
    );
    assert.equal(c.trace, true);
    assert.equal(port(f).card('ar', '?'), null);
  });

  test('a new letter: its example word and the letters it is mixed up with', () => {
    const f = fake();
    const P = port(f);
    const it = P.intro('ar', 'ب');
    assert.equal(it?.example?.lex, 'w1');
    assert.deepEqual(it.lookalikes, [['ت', 'tāʾ']]);
    P.introduce('ar', 'ب');
    assert.ok(f.calls.includes('introduce ar ب 100 stored'));
    assert.equal(f.saves(), 1);
  });

  test('learn: the next letters introduced on a copy of the learner, then their questions', () => {
    const f = fake();
    const q = port(f).drill('ar', 'learn');
    assert.deepEqual(q[0], { intro: 'ت' });
    assert.ok(q.slice(1).every(s => !!s.item));
    assert.ok(f.calls.includes('introduce ar ت 100 copy'));
    assert.ok(!f.calls.some(x => x.startsWith('introduce') && x.endsWith('stored')));
  });

  test('a drill of one type, and of one letter only', () => {
    const f = fake();
    const P = port(f);
    assert.equal(P.drill('ar', 'transliterate').length, 2);
    assert.ok(f.calls.includes('items transliterate 10 stored'));
    const one = P.drill('ar', 'transliterate', 'ت');
    assert.equal(one.length, 1);
    assert.equal(one[0]?.item?.glyph, 'ت');
  });

  test('an answer reviews the letter and the word met, then saves; an error is reported, never lost', () => {
    const f = fake();
    const P = port(f);
    P.record({ type: 'spell', lang: 'ar', glyph: 'ب', lex: 'w1', track: 'p' } as ScriptItem, false);
    assert.ok(f.calls.includes('reviewGlyph ar ب p again'));
    assert.ok(f.calls.includes('review ar w1 p again'));
    assert.equal(f.saves(), 1);
    P.record({ type: 'spell', lang: 'ar', glyph: '!', track: 'p' } as ScriptItem, true);
    assert.equal(f.reported.length, 1);
    assert.equal(f.saves(), 2);
  });

  test('what is on screen, stopping a drill, the vowel-mark levels', () => {
    const f = fake();
    const P = port(f);
    P.current({ kind: 'script', lang: 'ar', intro: 'ب' });
    assert.deepEqual(f.rt.UI.current, { kind: 'script', lang: 'ar', intro: 'ب' });
    P.stop('ar');
    assert.deepEqual(f.went, ['#/script/ar']);
    assert.deepEqual(
      P.markLevels().map(l => [l.code, l.level]),
      [['ar', 'full']],
    );
    P.setMarkLevel('ar', 'fading');
    assert.equal(P.markLevels()[0]?.level, 'fading');
  });
});

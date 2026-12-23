/* The exercises' models over a small fake of the older course runtime: the four exercises of a word (options, the
   follow-up question of a German noun, tiles), the items langcore makes (choose, build, slots, table, proofread), their
   checks through langcore, the widgets of other groups left to their old code, and the foreign runs of mixed text. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { ExChoice, ExSlots, ExTable, ExTiles, ExWord } from '../../ports/lang-screens/exercises.ts';
import { legacyExercises, richIn } from './exercises.ts';
import type { LegacyCourse, LegacyLangRuntime } from './runtime.ts';

function fake(): { rt: LegacyLangRuntime; calls: string[] } {
  const calls: string[] = [];
  const lex = {
    haus: { id: 'haus', lemma: 'Haus', pos: 'NOUN', gender: 'NEUT', senses: ['house'] },
    baum: { id: 'baum', lemma: 'Baum', pos: 'NOUN', gender: 'MASC', senses: ['tree'] },
    tisch: { id: 'tisch', lemma: 'Tisch', pos: 'NOUN', gender: 'MASC', senses: ['table'] },
    rot: { id: 'rot', lemma: 'rot', pos: 'ADJ', senses: ['red'] },
  };
  const C = {
    languages: ['de', 'he'],
    lang: {
      de: { lex, byConcept: {}, applies: {}, grammar: {}, language: { dir: 'ltr', tokenJoin: 'space' }, sentenceById: {} },
      he: { lex: {}, byConcept: {}, applies: {}, grammar: {}, language: { dir: 'rtl' } },
    },
    nodes: {},
    order: [],
    concepts: { house: { gloss: 'house' }, tree: { gloss: 'tree' }, table: { gloss: 'table' }, red: { gloss: 'red' } },
    functions: {},
    explainLang: 'en',
    data: { fields: [] },
  } as unknown as LegacyCourse;
  const rt = {
    UI: { acc: 'a', id: 'c', C, L: { settings: {} }, lang: 'de', scope: null, view: 'home', prefs: {} },
    N: {
      nfc: (s: string) => s.normalize('NFC'),
      stripMarks: (_c: string, s: string) => s,
      joinTokens: (t: { t: string }[]) => t.map(x => x.t).join(' '),
      checkBuilt: (_C: unknown, _c: string, it: { answers: string[] }, built: string[]) => built.join(' ') === it.answers[0],
      checkSlots: (_it: unknown, v: string[]) => ({ ok: v.every(x => x === 'A'), wrong: v.flatMap((x, i) => (x === 'A' ? [] : [i])) }),
      checkTable: (_it: unknown, v: string[]) => ({ ok: v[0] === 'Häuser', wrong: v[0] === 'Häuser' ? [] : [0] }),
      checkProofread: (_it: unknown, at: number, fix: string) => ({ ok: at === 1 && fix === 'ist' }),
      wordCard: () => ({
        gloss: 'house',
        parts: [['plural', 'die Häuser']],
        examples: [{ text: 'Das Haus.', tr: 'The house.' }],
        sections: [],
      }),
    },
    LX: (c: string) => (C.lang as Record<string, unknown>)[c],
    info: (c: string) => ({ flag: '🇩🇪', label: c === 'de' ? 'German' : c, name: 'German' }),
    gloss: (_c: string, id: string) =>
      (C.concepts as Record<string, { gloss: string }>)[(lex as Record<string, { senses: string[] }>)[id]?.senses[0] ?? '']?.gloss ?? id,
    shuffle: <T>(a: readonly T[]) => [...a],
    uniq: <T>(a: readonly T[]) => [...new Set(a)],
    LT: (k: string, p?: Record<string, unknown>) => k + (p ? JSON.stringify(p) : ''),
    conceptPic: () => ({ nodeType: 1 }) as unknown as Node,
    sentenceView: () => ({ nodeType: 1 }) as unknown as Node,
    noteNew: (c: string, ids?: readonly string[]) => calls.push('new ' + c + ' ' + (ids ?? []).join(',')),
    paramsBlock: () => null,
    produceTyping: () => null,
    WIDGETS: { vpick: () => null },
    exItem: (it: { type: string }) => {
      calls.push('old ' + it.type);
      return { nodeType: 1 } as unknown as Node;
    },
    spPrefs: () => ({}),
    spToday: () => false,
    hasVoice: () => false,
    say: () => Promise.resolve(true),
  } as unknown as LegacyLangRuntime;
  return { rt, calls };
}

describe('legacy adapter · exercises', () => {
  test('recognise: the word asked, its meaning among the meanings of its neighbours', () => {
    const { rt } = fake();
    const m = legacyExercises(rt).port.exercise({ kind: 'rec', lang: 'de', lex: 'haus' }) as ExChoice;
    assert.equal(m.task, 'choice');
    assert.equal(m.cls, 'lx-exrec');
    assert.equal((m.lines[1]?.text[0] as ExWord).w, 'Haus');
    assert.deepEqual(
      m.options.filter(o => o.ok).map(o => o.value),
      ['house'],
    );
    assert.equal(m.options.length, 4);
    assert.equal(new Set(m.options.map(o => o.value)).size, 4, 'no meaning twice');
  });
  test('produce: letter tiles of the word and a few others; a German noun asks its article after the word', () => {
    const { rt } = fake();
    const X = legacyExercises(rt),
      m = X.port.exercise({ kind: 'prod', lang: 'de', lex: 'haus' }) as ExTiles;
    assert.equal(m.task, 'tiles');
    assert.equal(m.size, 4);
    for (const t of ['H', 'a', 'u', 's']) assert.ok(m.tiles.includes(t));
    assert.ok(m.tiles.length > 4, 'other letters too');
    assert.ok(m.follow);
    assert.deepEqual(
      m.follow.options.filter(o => o.ok).map(o => o.value),
      ['das'],
    );
    assert.equal(m.follow.askAfterWrong, 'lang.ex.article');
    assert.equal(X.port.check(m, { tiles: ['H', 'a', 'u', 's'] }).ok, true);
    assert.equal(X.port.check(m, { tiles: ['H', 'u', 'a', 's'] }).ok, false);
    assert.equal(X.port.tilesText(m, ['H', 'a'], false), 'Ha');
  });
  test('an item: build checked by langcore, its 🆕 words noted and listed under the prompt', () => {
    const { rt, calls } = fake();
    const X = legacyExercises(rt);
    const it = {
      type: 'build',
      kind: 'build',
      lang: 'de',
      tiles: ['rot', 'Haus', 'das'],
      size: 3,
      answers: ['das Haus rot'],
      punct: '.',
      gloss: 'the red house',
      unknown: ['rot'],
    };
    const m = X.port.exercise({ kind: 'item', it }) as ExTiles;
    assert.equal(m.cls, 'lx-exbuild');
    assert.deepEqual(calls, ['new de rot']);
    assert.equal(m.extra.length, 1);
    assert.equal(X.port.check(m, { tiles: ['das', 'Haus', 'rot'] }).ok, true);
    assert.equal(X.port.tilesText(m, ['das', 'Haus', 'rot'], true), 'das Haus rot.');
    assert.equal(X.itemOf(m), it);
    assert.equal(m.fbNote, 'the red house');
  });
  test('slots, a table and proofreading: what Show me puts in, the checks per slot', () => {
    const { rt } = fake();
    const X = legacyExercises(rt);
    const slots = X.port.exercise({
      kind: 'item',
      it: {
        type: 'slots',
        kind: 'gloss',
        lang: 'de',
        ask: 'Gloss it',
        units: [
          { t: 'Haus', l: 'haus', slot: { options: ['A', 'N.ACC'], answer: ['A'] } },
          { t: '.', p: true },
        ],
      },
    }) as ExSlots;
    assert.equal(slots.layout, 'line');
    assert.deepEqual(slots.reveal, ['A']);
    assert.equal(slots.legend, '🔤 ACC = ACC');
    assert.deepEqual(X.port.check(slots, { values: ['B'] }), { ok: false, wrong: [0] });
    const table = X.port.exercise({
      kind: 'item',
      it: {
        type: 'table',
        kind: 'paradigm',
        lang: 'de',
        lex: 'haus',
        prompt: 'Haus',
        rows: [
          { label: 'plural', form: 'Häuser', hidden: true, options: ['Häuser', 'Hause'] },
          { label: 'singular', form: 'Haus' },
        ],
      },
    }) as ExTable;
    assert.deepEqual(table.reveal, ['Häuser']);
    assert.equal(table.rows[1]?.select, null);
    assert.equal(X.port.check(table, { values: ['Häuser'] }).ok, true);
    const pr = X.port.exercise({
      kind: 'item',
      it: {
        type: 'proofread',
        kind: 'proofread',
        lang: 'de',
        units: [{ t: 'Das' }, { t: 'sind' }, { t: '.', p: true }],
        wrongAt: 1,
        fix: { options: ['ist', 'bist'], accept: ['ist'] },
      },
    });
    assert.equal(X.port.check(pr, { at: 1, fix: 'ist' }).ok, true);
  });
  test("another group's widget stays its older code until its port; an unknown type is a choice", () => {
    const { rt, calls } = fake();
    const X = legacyExercises(rt);
    const m = X.port.exercise({ kind: 'item', it: { type: 'vpick', kind: 'collocation', lang: 'de' } });
    assert.ok(m.task === 'legacy');
    m.make(() => undefined);
    assert.deepEqual(calls, ['old vpick']);
    const c = X.port.exercise({
      kind: 'item',
      it: { type: 'quizzy', kind: 'quiz', lang: 'de', prompt: 'Which?', options: ['a', 'b'], answer: 'b' },
    }) as ExChoice;
    assert.equal(c.task, 'choice');
    assert.deepEqual(
      c.options.map(o => o.ok),
      [false, true],
    );
  });
  test('mixed text: runs of Hebrew, Arabic and Chinese become words of their language (or marked spans)', () => {
    const has = (c: string) => c === 'he';
    assert.deepEqual(richIn(has, 'say שלום and 你好!'), [
      'say ',
      { w: 'שלום', lang: 'he' },
      ' and ',
      { span: '你好', lang: 'zh', dir: 'ltr' },
      '!',
    ]);
    assert.deepEqual(richIn(has, null), []);
  });
});

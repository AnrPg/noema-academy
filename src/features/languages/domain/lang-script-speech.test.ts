/* P4 (scripts and input, lang-script.ts) and P9 (listening and speaking, lang-speech.ts) on the mini course of the tests and on
   plain values. tools/lang_golden.mjs compares every function with the golden fixtures of engine/langcore.js. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import * as N from './lang-api.ts';
import { GEN } from './lang-exercises.ts';
import type { Course } from './lang-types.ts';

const MINI = path.join(import.meta.dirname, '..', '..', '..', '..', 'tests', 'fixtures', 'lang-mini');
const read = (rel: string): unknown => {
  const p = path.join(MINI, rel);
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as unknown) : null;
};
const list = (rel: string): string[] => {
  const p = path.join(MINI, rel);
  return existsSync(p)
    ? readdirSync(p)
        .filter(f => f.endsWith('.json'))
        .sort()
    : [];
};
const mini = (): Course => N.course(N.readCourse(read, list));

describe('P4 — scripts and input', () => {
  test('tones: 3 + 3 → 2 + 3, 不 before a fourth tone; pinyin typed with numbers, marks or neither', () => {
    assert.deepEqual(N.toneSandhi(['你', '好'], [3, 3]), [2, 3]);
    assert.deepEqual(N.toneSandhi(['不', '是'], [4, 4]), [2, 4]);
    assert.equal(N.toneSandhi(['好'], [3]), null);
    assert.deepEqual(N.parsePinyin('ni3hao3'), [
      { base: 'ni', tone: 3 },
      { base: 'hao', tone: 3 },
    ]);
    assert.deepEqual(N.parsePinyin('nǐ hao'), [
      { base: 'ni', tone: 3 },
      { base: 'hao', tone: null },
    ]);
    assert.equal(N.parsePinyin('hello'), null);
  });
  test('typed answers letter by letter; the Swiss ss for ß accepted with a note', () => {
    assert.deepEqual(
      N.letterDiff('Haus', 'Hause').map(d => d.op),
      ['same', 'same', 'same', 'same', 'extra'],
    );
    assert.deepEqual(N.letterDiff('ab', 'xb')[0], { t: 'x', op: 'wrong', want: 'a' });
    const C = mini(),
      id = Object.values(C.lang.de?.lex ?? {}).find(x => x.lemma.includes('ß'))?.id;
    if (id) {
      const lemma = String(C.lang.de?.lex[id]?.lemma);
      assert.equal(N.checkTyped(C, 'de', id, lemma).ok, true);
      const r = N.checkTyped(C, 'de', id, lemma.replace(/ß/g, 'ss'));
      assert.equal(r.ok, true);
      assert.equal(r.notes.length, 1);
    }
  });
  test('strokes: the same path matches, the reversed one does not', () => {
    const line: [number, number][] = [
      [0, 0],
      [500, 0],
      [1000, 0],
    ];
    assert.equal(N.strokeMatch(line, line).ok, true);
    const back = N.strokeMatch(line.slice().reverse(), line);
    assert.equal(back.ok, false);
    assert.equal(back.reversed, true);
    assert.equal(N.resample([[1, 2]], 3).length, 3);
    assert.deepEqual(N.idsParts('⿰女子'), ['女', '子']);
  });
  test('the script stage of a learner: letters reviewed become known; the generators are registered', () => {
    const C = mini(),
      L = N.newLearner(C),
      code = ['he', 'ar'].find(c => N.scriptModule(C, c));
    for (const t of ['glyph_form', 'transliterate', 'vowelize', 'tone_mark', 'char_compose', 'trace', 'spell'])
      assert.equal(typeof GEN[t], 'function');
    if (!code) return;
    const s0 = N.scriptState(C, L, code);
    assert.ok(s0 && s0.total > 0 && s0.known === 0);
    const key = N.scriptModule(C, code)?.order[0] ?? '';
    for (const d of [1, 2, 6, 14]) {
      N.reviewGlyph(C, L, code, key, 'r', 'good', d);
      N.reviewGlyph(C, L, code, key, 'p', 'good', d);
    }
    assert.equal(N.scriptState(C, L, code)?.items[key], 'known_p');
    assert.throws(() => N.reviewGlyph(C, L, code, 'nope', 'r', true, 1), /unknown letter or character nope/);
    assert.equal(N.needsTranslit(C, L, code), true);
  });
  test('parallel lanes: one row per node, every language of the course a lane', () => {
    const C = mini(),
      { langs, rows } = N.parallelLanes(C);
    assert.deepEqual(langs, C.languages);
    assert.equal(
      new Set(rows.flatMap(r => Object.values(r.cells))).size,
      C.order.filter(n => C.languages.some(c => C.lang[c]?.applies[n])).length,
    );
  });
});

describe('P9 — listening and speaking', () => {
  test('voices: the same tag first, local voices first, Cantonese never for Mandarin', () => {
    const vs = [
      { name: 'hk', lang: 'zh-HK' },
      { name: 'tw', lang: 'zh-TW', localService: false },
      { name: 'cn', lang: 'zh_CN' },
    ];
    assert.deepEqual(
      N.voicesFor(vs, 'zh-CN').map(v => v.name),
      ['cn', 'tw'],
    );
    assert.equal(N.pickVoice(vs, 'zh-CN', 'tw')?.name, 'tw');
    assert.equal(N.pickVoice(vs, 'de-DE'), null);
    assert.equal(N.speechTag(null, 'he'), 'he-IL');
  });
  test('text for the voice and folded speech; romanization of pointed Hebrew and vowelled Arabic', () => {
    assert.equal(N.speechText(null, 'he', 'שָׁלוֹם'), 'שלום');
    assert.equal(N.spokenFold('de', 'Guten Tag!'), 'guten tag');
    assert.equal(N.romanize('he', 'שָׁלוֹם'), 'shalom');
    assert.equal(N.romanize('ar', 'كِتَابٌ'), 'kitābun');
    assert.equal(N.romanize('de', 'Haus'), null);
  });
  test('device capabilities: no voice, no listening items', () => {
    const C = mini(),
      L = N.newLearner(C);
    assert.deepEqual(N.setSpeechCaps({ noListen: true }), { noListen: true });
    assert.deepEqual(N.speechItems(C, L, 'de', 'dictation'), []);
    assert.equal(N.setSpeechCaps(null), null);
    assert.equal(N.getSpeechCaps(), null);
    assert.deepEqual(N.speechPlan(C, L, { caps: { noListen: true } }), []);
  });
  test('a spoken word is checked against its stored forms', () => {
    const C = mini(),
      lx = Object.values(C.lang.de?.lex ?? {})[0];
    if (!lx) return;
    assert.equal(N.checkSpoken(C, 'de', { kind: 'word', lex: lx.id }, [lx.lemma]).ok, true);
    assert.equal(N.checkSpoken(C, 'de', { kind: 'word', lex: lx.id }, []).ok, false);
    assert.equal(N.checkDictation(C, 'de', { kind: 'word', lex: lx.id }, lx.lemma).how, 'exact');
  });
});

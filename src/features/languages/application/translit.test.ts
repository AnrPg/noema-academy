/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { LANG, miniCourse, miniLearner } from './lang-test-kit.ts';
import { translitService } from './translit.ts';

const svc = translitService({ core: () => LANG });

describe('translit service: the line under a word (D23, D24)', () => {
  const C = miniCourse(),
    L = miniLearner(C);

  test('the switch: on unless turned off; toggling sets transliteration and pinyin together', () => {
    assert.equal(svc.on({}), true);
    assert.equal(svc.on(null), true);
    assert.equal(svc.on({ translit: false }), false);
    assert.deepEqual(svc.toggle(false), { translit: false, pinyin: false });
  });

  test('has: a studied language in a non-Latin script with a romanization', () => {
    assert.equal(svc.has(C, ['de']), false);
    assert.equal(svc.has(C, ['de', 'he']), true);
  });

  test('roman: the stored transliteration of the lemma (or its plain spelling), pinyin for Chinese, rules otherwise, none for Latin', () => {
    assert.equal(svc.roman(C, 'ar', 'مَرْحَبًا', 'ar:marhaban'), 'marḥaban');
    assert.equal(svc.roman(C, 'ar', LANG.stripMarks('ar', 'مَرْحَبًا'), 'ar:marhaban'), 'marḥaban');
    assert.equal(svc.roman(C, 'zh', '你好', 'zh:nihao'), 'nǐhǎo');
    assert.equal(svc.roman(C, 'he', 'שָׁלוֹם'), LANG.romanize('he', 'שָׁלוֹם'));
    assert.equal(svc.roman(C, 'de', 'hallo', 'de:hallo'), null);
  });

  test('help: shown while the letters are not known even when turned off; pinyin only on the lemma', () => {
    assert.equal(svc.needs(C, L, 'ar'), LANG.needsTranslit(C, L, 'ar'));
    assert.deepEqual(svc.help(C, L, {}, 'ar', 'مَرْحَبًا', 'ar:marhaban'), { text: 'marḥaban', lang: 'und-Latn' });
    const off = svc.help(C, L, { translit: false }, 'ar', 'مَرْحَبًا', 'ar:marhaban');
    assert.equal(off !== null, svc.needs(C, L, 'ar'));
    assert.deepEqual(svc.help(C, L, {}, 'zh', '你好', 'zh:nihao'), { text: 'nǐhǎo', lang: 'zh-Latn-pinyin' });
    assert.equal(svc.help(C, L, { pinyin: false }, 'zh', '你好', 'zh:nihao'), null);
    assert.equal(svc.help(C, L, {}, 'zh', '你', 'zh:nihao'), null);
    assert.equal(svc.help(C, L, {}, 'ar', 'مَرْحَبًا', null), null, 'no lexeme: no line');
  });

  test('needs never throws (a language the learner has no state for)', () => {
    assert.equal(svc.needs(C, { ...L, langs: {} }, 'xx'), false);
  });
});

describe('translit service: the vowel marks', () => {
  const C = miniCourse(),
    L = miniLearner(C);

  test('markPref: off everywhere, per language, full by default', () => {
    assert.equal(svc.markPref({}, 'ar'), 'full');
    assert.equal(svc.markPref({ markLevel: { ar: 'fading' } }, 'ar'), 'fading');
    assert.equal(svc.markPref({ marks: false, markLevel: { ar: 'full' } }, 'ar'), 'none');
    assert.equal(svc.markPref({ markLevel: { ar: 'odd' } }, 'ar'), 'full');
    assert.deepEqual(svc.setMarks({ markLevel: { he: 'none' } }, 'ar', 'fading'), { markLevel: { he: 'none', ar: 'fading' } });
  });

  test('shown: all marks, none, fading by how well the word is known; forced full for the drills about marks; Latin as is', () => {
    const w = 'مَرْحَبًا';
    assert.equal(svc.shown(C, L, {}, 'ar', w, 'ar:marhaban'), w);
    assert.equal(svc.shown(C, L, { marks: false }, 'ar', w, 'ar:marhaban'), LANG.stripMarks('ar', w));
    assert.equal(svc.shown(C, L, { marks: false }, 'ar', w, 'ar:marhaban', 'full'), w);
    const lv = LANG.markLevel(C, L, 'ar', 'ar:marhaban', 'fading');
    assert.equal(svc.shown(C, L, { markLevel: { ar: 'fading' } }, 'ar', w, 'ar:marhaban'), LANG.fadeMarks('ar', w, lv));
    assert.equal(svc.shown(C, L, { marks: false }, 'de', 'hallo'), 'hallo');
    assert.equal(svc.plain(C, { marks: false }, 'he', 'שָׁלוֹם'), LANG.stripMarks('he', 'שָׁלוֹם'));
    assert.equal(svc.plain(C, {}, 'he', 'שָׁלוֹם'), 'שָׁלוֹם');
  });
});

describe('needs: only "unknown language" means no stage (P1-R1-07)', () => {
  const C = miniCourse(),
    L = miniLearner(C);
  test('a language the course does not have: false; any other failure is not hidden', () => {
    const unknownLang = translitService({
      core: () => ({
        ...LANG,
        needsTranslit: () => {
          throw new TypeError('unknown language xx');
        },
      }),
    });
    assert.equal(unknownLang.needs(C, L, 'xx'), false);
    const broken = translitService({
      core: () => ({
        ...LANG,
        needsTranslit: () => {
          throw new Error('a bug');
        },
      }),
    });
    assert.throws(() => broken.needs(C, L, 'he'), /a bug/);
    const notLoaded = translitService({
      core: () => {
        throw new Error('the language runtime is not loaded (NoemaLang)');
      },
    });
    assert.throws(() => notLoaded.needs(C, L, 'he'), /not loaded/);
  });
});

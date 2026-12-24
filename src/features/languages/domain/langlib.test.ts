/* The shared helpers against the vectors the old engine/langcore.js passed too (tests/fixtures/lang-vectors.json). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, test } from 'node:test';
import { canon, cellErrors, joinTokens, pinyinMarksToNumbers, pinyinNumbersToMarks, pinyinSyllableErrors, stripMarks } from './langlib.ts';

interface Vectors {
  canon: [string, string][];
  strip: [string, string, string][];
  pinyinValid: [string, boolean][];
  pinyinNumbers: [string, string, string][];
  join: [unknown[], string, string][];
}
const V = JSON.parse(fs.readFileSync(new URL('../../../../tests/fixtures/lang-vectors.json', import.meta.url), 'utf8')) as Vectors;

describe('langlib: the shared vectors', () => {
  test('canon', () => {
    for (const [a, b] of V.canon) assert.equal(canon(a), b);
  });
  test('strip marks', () => {
    for (const [L, a, b] of V.strip) assert.equal(stripMarks(L, a), b.normalize('NFC'));
  });
  test('pinyin syllables', () => {
    for (const [s, valid] of V.pinyinValid) assert.equal(pinyinSyllableErrors(s).length === 0, valid, s);
  });
  test('pinyin numbers ↔ marks', () => {
    for (const [n, m, back] of V.pinyinNumbers) {
      assert.equal(pinyinNumbersToMarks(n), m);
      assert.equal(pinyinMarksToNumbers(m), back);
    }
  });
  test('join tokens', () => {
    for (const [toks, how, out] of V.join) assert.equal(joinTokens(toks, how), out);
  });
  test('cell errors name the unknown tag and the part of speech', () => {
    assert.deepEqual(cellErrors('V;PRSNT;1;SG'), ['unknown tag “PRSNT”']);
    assert.match(cellErrors('Q;SG')[0] ?? '', /^unknown part of speech “Q” \(one of ADJ, ADP/);
    assert.deepEqual(cellErrors('N;SG;SG'), ['repeated tag']);
  });
});

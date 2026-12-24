import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { PartsPoolEntry } from './drills.ts';
import { partsDistractors } from './parts-distractors.ts';
import type { LegacyLangRuntime } from './runtime.ts';

const rt = {
  LX: (c: string) => ({ lex: c === 'de' ? { w: { lemma: 'Hund' }, v: { lemma: 'machen' } } : { x: { lemma: 'kalb' } } }),
  shuffle: <T>(a: readonly T[]) => [...a],
} as unknown as Pick<LegacyLangRuntime, 'LX' | 'shuffle'>;
const entry = (id: string, parts: [string, string, string][] = []): PartsPoolEntry => ({ id, parts });

describe('legacy adapter · principal parts distractors', () => {
  test('German: der / die / das for the article, two wrong ones and nothing from the pool', () => {
    assert.deepEqual(partsDistractors(rt, 'de', entry('w'), 'article', 'der Hund', new Set(['die Katze'])), ['die Hund', 'das Hund']);
  });
  test('German: plural and verb forms built from the word itself first', () => {
    assert.deepEqual(partsDistractors(rt, 'de', entry('w'), 'plural', 'die Hunde', undefined), ['die Hund', 'die Hunden', 'die Hundn']);
    assert.deepEqual(partsDistractors(rt, 'de', entry('v'), 'er/sie/es', 'macht', undefined), ['machet', 'mächt', 'machen']);
  });
  test('another language: the word’s other forms, then the same part of other words, never the answer', () => {
    const p = entry('x', [
      ['plural', 'klavim', 'plural'],
      ['feminine', 'kalba', 'feminine'],
    ]);
    assert.deepEqual(partsDistractors(rt, 'he', p, 'plural', 'klavim', new Set(['klavim', 'sfarim', 'batim', 'yeladim'])), [
      'kalba',
      'sfarim',
      'batim',
    ]);
  });
});

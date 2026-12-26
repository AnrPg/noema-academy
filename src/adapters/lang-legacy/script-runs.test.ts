/* The runs of Hebrew, Arabic or Chinese script in a text of the explanation language: one rule for the whole course. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { scriptRuns } from './script-runs.ts';

describe('legacy adapter · the runs of a course script in a text', () => {
  test('plain text and runs, each with its language; the spaces inside a run stay in it', () => {
    assert.deepEqual(scriptRuns('say שָׁלוֹם עוֹלָם, then مرحبا and 你好!'), [
      'say ',
      { run: 'שָׁלוֹם עוֹלָם', lang: 'he' },
      ', then ',
      { run: 'مرحبا', lang: 'ar' },
      ' and ',
      { run: '你好', lang: 'zh' },
      '!',
    ]);
    assert.deepEqual(scriptRuns(42), ['42']);
    assert.deepEqual(scriptRuns(null), []);
  });
});

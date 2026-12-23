/* code@1: the constants the runtimes copy from the domain (a runtime may not import src/features/…/activities, so grade.ts and
   python.ts keep copies) still agree with it (review 2, S19). It lives in composition, the one layer that may import both. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CODE_LIM } from '../features/content/domain/activities/code.ts';
import { PY_BASE, PY_EXTRAS, PY_IMPORTS } from '../features/content/domain/activities/rules.ts';
import { OUT_MAX, ROWS_MAX, TIME_MS, clampTime } from '../runtimes/code/grade.ts';
import { importsOf } from '../runtimes/code/python.ts';

test('code@1 limits: the output cap and the rows cap are CODE_LIM’s', () => {
  assert.equal(OUT_MAX, CODE_LIM.outputChars);
  assert.equal(ROWS_MAX, CODE_LIM.rows);
});

test('code@1 limits: timeMs is clamped to CODE_LIM.time, its default CODE_LIM.timeDefault', () => {
  assert.deepEqual([TIME_MS.min, TIME_MS.max], [...CODE_LIM.time]);
  assert.equal(TIME_MS.default, CODE_LIM.timeDefault);
  assert.equal(clampTime(undefined), CODE_LIM.timeDefault);
  assert.equal(clampTime(Number.NaN), CODE_LIM.timeDefault);
  assert.equal(clampTime(1), CODE_LIM.time[0]);
  assert.equal(clampTime(60_000), CODE_LIM.time[1]);
  assert.equal(clampTime(2500), 2500);
});

test('code@1 limits: the Python runner imports every module PY_IMPORTS names for a package', () => {
  for (const p of [...PY_BASE, ...PY_EXTRAS]) {
    const got = importsOf([p]);
    for (const m of PY_IMPORTS[p] ?? [p]) assert.ok(got.includes(m), `${p}: python.ts imports ${got.join(', ')}, the domain says ${m}`);
  }
});

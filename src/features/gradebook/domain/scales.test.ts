import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILTIN_SCALES, builtinScale, passes, scaleProblem, toLabel, toScore } from './scales.ts';

const def = (id: string) => {
  const s = builtinScale(id);
  assert.ok(s, id);
  return s.def;
};

test('the built-in scales are well made', () => {
  assert.deepEqual(
    BUILTIN_SCALES.map(s => s.id),
    ['gr20', 'gr10', 'percent', 'letter_af', 'ects'],
  );
  for (const s of BUILTIN_SCALES) assert.equal(scaleProblem(s.def), null, s.id);
  assert.equal(builtinScale('gs_nothing'), null);
});

test('numbers: written with a dot, a comma or out of the maximum; out of range or another maximum is no grade', () => {
  assert.equal(toScore(def('gr20'), '17'), 8500);
  assert.equal(toScore(def('gr20'), '17,5'), 8750);
  assert.equal(toScore(def('gr20'), ' 17.5 '), 8750);
  assert.equal(toScore(def('gr20'), '17/20'), 8500);
  assert.equal(toScore(def('gr20'), '17/10'), null);
  assert.equal(toScore(def('gr20'), '21'), null);
  assert.equal(toScore(def('gr20'), 'B'), null);
  assert.equal(toScore(def('percent'), '85'), 8500);
  assert.equal(toLabel(def('gr10'), 8500), '8.5');
  assert.equal(toLabel(def('percent'), 8549), '85');
  assert.equal(toLabel(def('gr20'), 12_000), '20.0', 'clamped');
});

test('bands: a label stands for the middle of its band; basis points read as the band they fall in', () => {
  assert.equal(toScore(def('letter_af'), 'b'), 8500);
  assert.equal(toScore(def('letter_af'), 'A'), 9500);
  assert.equal(toScore(def('letter_af'), 'F'), 3000);
  assert.equal(toScore(def('letter_af'), 'E'), null);
  assert.equal(toLabel(def('letter_af'), 8500), 'B');
  assert.equal(toLabel(def('ects'), 4500), 'FX');
  assert.equal(toLabel(def('ects'), 0), 'F');
});

test('passing', () => {
  assert.equal(passes(def('gr20'), 5000), true);
  assert.equal(passes(def('gr20'), 4974), false, '9.9 out of 20');
  assert.equal(passes(def('letter_af'), 6000), true);
  assert.equal(passes(def('letter_af'), 5999), false);
  assert.equal(passes(def('ects'), 5000), true);
  assert.equal(passes(def('ects'), 4500), false);
});

test('a scale of one’s own: bands with different labels and lows, the lowest from 0, passing at one of them', () => {
  const bands = (b: [string, number][], pass: string) => ({
    kind: 'bands' as const,
    pass,
    bands: b.map(([label, min]) => ({ label, min })),
  });
  assert.equal(
    scaleProblem(
      bands(
        [
          ['Good', 5000],
          ['Fail', 0],
        ],
        'Good',
      ),
    ),
    null,
  );
  assert.equal(scaleProblem(bands([['Good', 5000]], 'Good')), 'bands');
  assert.equal(
    scaleProblem(
      bands(
        [
          ['Good', 5000],
          ['Fail', 100],
        ],
        'Good',
      ),
    ),
    'bands',
  );
  assert.equal(
    scaleProblem(
      bands(
        [
          ['Good', 5000],
          ['good', 0],
        ],
        'Good',
      ),
    ),
    'bands',
  );
  assert.equal(
    scaleProblem(
      bands(
        [
          ['Good', 0],
          ['Fail', 0],
        ],
        'Good',
      ),
    ),
    'bands',
  );
  assert.equal(
    scaleProblem(
      bands(
        [
          ['Good', 5000],
          ['Fail', 0],
        ],
        'Fine',
      ),
    ),
    'pass',
  );
  assert.equal(scaleProblem({ kind: 'numeric', min: 1, max: 1, pass: 1, decimals: 0 }), 'range');
  assert.equal(scaleProblem({ kind: 'numeric', min: 1, max: 6, pass: 7, decimals: 0 }), 'pass');
  const six = { kind: 'numeric' as const, min: 1, max: 6, pass: 4, decimals: 1 };
  assert.equal(toScore(six, '1'), 0);
  assert.equal(toScore(six, '6'), 10_000);
  assert.equal(toLabel(six, 5000), '3.5');
  assert.equal(passes(six, 6000), true);
});

test('the label and its verdict agree at the pass mark: both read the value rounded once (S2-10)', () => {
  for (const [id, score, label] of [
    ['gr20', 4999, '10.0'],
    ['gr20', 4976, '10.0'],
    ['percent', 4950, '50'],
    ['gr10', 4950, '5.0'],
  ] as const) {
    assert.equal(toLabel(def(id), score), label, `${id} ${score}`);
    assert.equal(passes(def(id), score), true, `${id} ${score} shows ${label}: it passes`);
  }
  assert.equal(toLabel(def('gr20'), 4974), '9.9');
  assert.equal(passes(def('gr20'), 4974), false, '9.9 does not pass');
  assert.equal(passes(def('percent'), 4949), false, '49 does not pass');
});

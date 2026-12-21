import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldWindows } from './registry.ts';

const spec = {
  format: 'noema.sim-spec/v1',
  engine: 'field@1',
  outputs: [
    { id: 'mid', kind: 'scalar', of: 'at', x: 0.5 },
    { id: 'peak', kind: 'scalar', of: 'final', stat: 'max' },
    { id: 'midExact', kind: 'scalar', of: 'exact', x: 0.5, expr: 'exp(-pi^2*D*t)*sin(pi*x)' },
    { id: 'r', kind: 'scalar', of: 'r' },
    { id: 'ok', kind: 'scalar', of: 'ok' },
  ],
};

test('field.window: a window on a grid value is refused; one decided with the analytic model passes', () => {
  const checks = [
    { expr: 'mid >= 0.36 && mid <= 0.38' }, // the sparse grid's value: refused
    { expr: 'abs(midExact - 0.37) < 0.01' }, // the analytic model
    { expr: 'abs(mid - midExact) < 0.01' }, // the grid against the analytic value (a "refine the grid" task)
    { expr: 'r <= 0.5 && ok == 1' }, // stability, analytic
    { expr: 'peak > 0.4' }, // a grid value again: refused
    { expr: 'peak' }, // no comparison: not a window
  ];
  assert.deepEqual(fieldWindows(spec, checks), [
    [0, ['mid']],
    [4, ['peak']],
  ]);
});

test('field.window: only field@1 outputs, in a spec or in its parts', () => {
  assert.deepEqual(fieldWindows({ engine: 'ode@1', outputs: [{ id: 'mid', of: 'at' }] }, [{ expr: 'mid > 1' }]), []);
  assert.deepEqual(fieldWindows({ parts: [{ id: 'f', engine: 'field@1', outputs: [{ id: 'mid', of: 'at' }] }] }, [{ expr: 'mid > 1' }]), [
    [0, ['mid']],
  ]);
  assert.deepEqual(fieldWindows(null, [{ expr: 'mid > 1' }]), []);
});

test('field.window: derived values are followed to the outputs they stand for', () => {
  const sp = {
    ...spec,
    derived: [
      { id: 'truth', expr: 'midExact' },
      { id: 'measured', expr: 'mid * 1' },
    ],
  };
  assert.deepEqual(fieldWindows(sp, [{ expr: 'abs(mid - truth) < 0.01' }, { expr: 'measured > 0.4' }]), [[1, ['mid']]]);
});

test('field.window: a part from activities/_parts gets its engine there', () => {
  const lib = { rod: { engine: 'field@1', model: {}, outputs: [{ id: 'other', of: 'at' }] } };
  const sp = { parts: [{ id: 'p', use: 'rod', outputs: [{ id: 'mid', kind: 'scalar', of: 'at', x: 0.5 }] }] };
  assert.deepEqual(fieldWindows(sp, [{ expr: 'mid > 0.4' }], lib), [[0, ['mid']]]);
  assert.deepEqual(fieldWindows(sp, [{ expr: 'mid > 0.4' }]), []);
});

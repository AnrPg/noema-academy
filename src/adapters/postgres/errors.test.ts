import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NoemaError } from '../../kernel/errors.ts';
import { toProblem } from '../../kernel/failure.ts';
import { fromPg, sqlstateOf } from './errors.ts';

const pg = (code: string, message = 'duplicate key value violates unique constraint "submissions_one"') =>
  Object.assign(new Error(message), { code, severity: 'ERROR' });

test('S2-06: a race or a refused constraint is a code the client can act on, never internal.unexpected', () => {
  const cases: [string, string, boolean][] = [
    ['23505', 'state.stale_revision', true],
    ['40001', 'state.stale_revision', true],
    ['40P01', 'state.stale_revision', true],
    ['23514', 'input.constraint', false],
    ['23502', 'input.constraint', false],
    ['23503', 'input.constraint', false],
    ['22001', 'input.constraint', false],
    ['42501', 'auth.forbidden', false],
    ['XX000', 'internal.unexpected', false],
  ];
  for (const [state, code, retryable] of cases) {
    const e = fromPg(pg(state));
    assert.equal(e.code, code, state);
    assert.equal(e.retryable, retryable, state);
    assert.equal(e.params['sqlstate'], state);
    assert.equal(toProblem(e).detail?.includes('submissions_one'), false, `${state}: no table or constraint name reaches the caller`);
  }
  assert.equal(fromPg(pg('23514')).params['rule'], 'check');
  assert.equal(fromPg(pg('42501')).params['action'], 'db');
});

test('a NoemaError and a plain error are left as they are; a SQLSTATE is five characters', () => {
  const n = new NoemaError('state.not_found', 'x', { params: { entity: 'e' } });
  assert.equal(fromPg(n), n);
  assert.equal(fromPg(new Error('boom')).code, 'internal.unexpected');
  assert.equal(sqlstateOf({ code: 'ECONNREFUSED' }), null);
  assert.equal(sqlstateOf({ code: '23505' }), '23505');
});

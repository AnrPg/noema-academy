import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NoemaError } from './errors.ts';
import { ALL_ERROR_CODES, BACKEND_DETAILS, UNEXPECTED_DETAIL, failureOf, failureRule, fromProblem, toProblem } from './failure.ts';

const STATUSES = new Set([202, 400, 401, 402, 403, 404, 409, 410, 412, 413, 422, 429, 499, 500, 501, 502, 503, 504, 507]);

test('every NoemaError code has a failure class, a retry class, an HTTP status and a client action (no fallback)', () => {
  for (const code of ALL_ERROR_CODES) {
    const r = failureRule(code);
    assert.ok(r, `no failure rule for ${code}`);
    assert.match(r.failureClass, /^[a-z]+(\.[a-z_]+)+$/, code);
    assert.ok(['transient', 'permanent', 'unknown'].includes(r.retryClass), code);
    assert.ok(STATUSES.has(r.status), `${code}: status ${r.status}`);
    assert.ok(r.action.length > 0, code);
  }
});

test('the catalogue of the contracts (C §5) holds for its codes', () => {
  assert.deepEqual(failureOf('input.invalid'), {
    failureClass: 'input.schema.invalid',
    retryClass: 'permanent',
    status: 400,
    action: 'fix_input',
  });
  assert.equal(failureOf('auth.forbidden').status, 403);
  assert.equal(failureOf('state.stale_revision').status, 412);
  assert.equal(failureOf('idempotency.key_conflict').status, 409);
  assert.equal(failureOf('rate.limited').retryClass, 'transient');
  assert.equal(failureOf('dependency.timeout').status, 504);
  assert.equal(failureOf('human.approval_required').status, 202);
  assert.equal(failureOf('internal.unexpected').action, 'report');
});

test('problem details (RFC 9457) go out and come back as the same NoemaError', () => {
  for (const code of ALL_ERROR_CODES) {
    const e = new NoemaError(code, 'message of ' + code, { params: { path: '/x', n: 2 } });
    const p = toProblem(e, { correlationId: 'c-1' });
    assert.equal(p.type.endsWith(code), true);
    assert.equal(p.status, failureOf(code).status);
    assert.equal(p.correlationId, 'c-1');
    const back = fromProblem(JSON.parse(JSON.stringify(p)) as typeof p);
    assert.equal(back.code, code);
    const backend = BACKEND_DETAILS[code];
    assert.equal(
      back.message,
      failureOf(code).failureClass.startsWith('internal.') ? UNEXPECTED_DETAIL : backend?.detail ? backend.detail : e.message,
    );
    assert.deepEqual(back.params, backend ? {} : e.params);
    assert.equal(back.retryable, p.retryable);
  }
  const limited = toProblem(new NoemaError('rate.limited', 'slow down', { params: { retryAfterMs: 2000 } }));
  assert.equal(limited.retryAfterMs, 2000);
  assert.equal(limited.retryable, true);
  assert.equal(fromProblem({ code: 'nope' as unknown as 'input.invalid' }).code, 'internal.unexpected');
});

test('an internal error never shows its message to the caller; the type is a URN of the code (S1-15, S1-23)', () => {
  const leak = 'duplicate key value violates unique constraint "submissions_pkey"';
  const p = toProblem(NoemaError.from(new Error(leak)), { correlationId: 'c-9' });
  assert.equal(p.code, 'internal.unexpected');
  assert.equal(p.detail, UNEXPECTED_DETAIL);
  assert.equal(JSON.stringify(p).includes('submissions_pkey'), false);
  assert.equal(p.type, 'urn:noema:problem:internal.unexpected');
  assert.equal(toProblem(new NoemaError('input.constraint', 'too long', { params: { rule: 'max' } })).detail, 'too long');
});

test('a backend’s own words never reach the caller: sandbox.failed and runner.unavailable (review R14)', () => {
  const k8s = new NoemaError(
    'sandbox.failed',
    'kubernetes pod: pods "noema-run-1" is forbidden: exceeded quota: runs, namespace tenant-m4',
    {
      params: { step: 'create', status: 403, reason: 'ErrImagePull', image: 'ghcr.io/x/noema-run-go:1' },
    },
  );
  const p = toProblem(k8s, { correlationId: 'c-1' });
  assert.equal(p.detail, BACKEND_DETAILS['sandbox.failed']?.detail);
  assert.deepEqual(p.params, { step: 'create' });
  assert.equal(/tenant-m4|quota|ghcr|ErrImagePull/.test(JSON.stringify(p)), false);
  const down = new NoemaError(
    'runner.unavailable',
    'Programs in go run on our code server, which cannot be reached right now. Try again in a moment.',
    {
      params: { language: 'go', detail: 'connect ECONNREFUSED 10.43.7.9:8080' },
    },
  );
  const q = toProblem(down);
  assert.equal(q.detail, down.message);
  assert.deepEqual(q.params, { language: 'go' });
  assert.equal(JSON.stringify(q).includes('10.43'), false);
});

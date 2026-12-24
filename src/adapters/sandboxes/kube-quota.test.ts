/// <reference types="node" />
/** A ResourceQuota's refusal is runner.busy, retryable, without the API's text (review R13). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quotaBusy, quotaExceeded } from './kube-quota.ts';

test('403 "exceeded quota" is the quota; other refusals are not', () => {
  const msg =
    'pods "noema-ws-abc" is forbidden: exceeded quota: noema, requested: requests.cpu=2, used: requests.cpu=11, limited: requests.cpu=12';
  assert.equal(quotaExceeded(403, msg), true);
  assert.equal(quotaExceeded(403, 'pods "x" is forbidden: User "system:serviceaccount:ns:noema-runner" cannot create resource'), false);
  assert.equal(quotaExceeded(422, msg), false, 'only a 403');
  const e = quotaBusy('pod');
  assert.equal(e.code, 'runner.busy');
  assert.equal(e.retryable, true);
  assert.deepEqual(e.params, { step: 'pod', reason: 'quota' });
  assert.ok(!e.message.includes('noema-ws') && !e.message.includes('requests.cpu'));
});

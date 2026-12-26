import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LRS_MAX_ATTEMPTS, LRS_STATEMENT_ID_PATTERN, statementKey, uuidOfHash } from '../../../../contracts/lrs.ts';
import { homePageProblem, keyHint, lrsEndpointProblem, outcomeOf, statementOf } from './statements.ts';

test('a statement: the actor an account of the school, the verb, the activity, the score scaled, the class as grouping', () => {
  const s = statementOf(
    { id: 'id-1', kind: 'scored', object: 'grade', objectId: 'ge_1', classId: 'cl_1', score: 7500, occurredAt: Date.UTC(2027, 0, 1) },
    'https://noema-academy.com/xapi/tn_1',
    'a1b2',
  );
  assert.deepEqual(s.actor, { objectType: 'Agent', account: { homePage: 'https://noema-academy.com/xapi/tn_1', name: 'a1b2' } });
  assert.equal(s.verb.id, 'http://adlnet.gov/expapi/verbs/scored');
  assert.equal(s.object.id, 'https://noema-academy.com/xapi/tn_1/activities/grade/ge_1');
  assert.deepEqual(s.result, { score: { scaled: 0.75 } });
  assert.equal(s.context?.contextActivities?.grouping[0]?.id, 'https://noema-academy.com/xapi/tn_1/activities/class/cl_1');
  assert.equal(s.timestamp, '2027-01-01T00:00:00.000Z');
  const plain = statementOf(
    { id: 'id-2', kind: 'submitted', object: 'assignment', objectId: 'as_1', classId: null, score: null, occurredAt: 0 },
    'https://x.org',
    'n',
  );
  assert.equal('result' in plain, false);
  assert.equal(plain.context?.contextActivities, undefined);
});

test('a statement id: a UUID of version 8 from what it says, the same each time', () => {
  const k = statementKey({ tenantId: 't', kind: 'attended', objectId: 'al_1', learnerId: 'l' });
  const id = uuidOfHash('0123456789abcdef0123456789abcdef');
  assert.match(id, new RegExp(LRS_STATEMENT_ID_PATTERN));
  assert.equal(id, '01234567-89ab-8def-8123-456789abcdef');
  assert.equal(k, 't|attended|al_1|l|1');
});

test('addresses: https and a public name; a home page https', () => {
  assert.equal(lrsEndpointProblem('https://lrs.example.org/xapi'), null);
  assert.equal(lrsEndpointProblem('http://lrs.example.org/xapi'), 'endpoint');
  assert.equal(lrsEndpointProblem('https://10.0.0.1/xapi'), 'endpoint');
  assert.equal(homePageProblem('https://school.example.org'), null);
  assert.equal(homePageProblem('https://u:p@school.example.org'), 'home_page');
  assert.equal(keyHint('abcdefgh'), 'abcd…');
});

test('the outcome of a try: sent, again later on 408/429/5xx or no answer, failed for good otherwise or when tries run out', () => {
  assert.equal(outcomeOf({ status: 200 }, 1, 0).status, 'sent');
  const again = outcomeOf({ status: 503 }, 1, 1000);
  assert.deepEqual([again.status, again.retry, again.error], ['pending', 61_000, 'http_503']);
  assert.equal(outcomeOf({ error: 'timeout' }, 2, 0).status, 'pending');
  assert.equal(outcomeOf({ status: 401 }, 1, 0).status, 'failed');
  assert.equal(outcomeOf({ error: 'private_address' }, 1, 0).status, 'failed');
  assert.equal(outcomeOf({ status: 500 }, LRS_MAX_ATTEMPTS, 0).status, 'failed');
});

/// <reference types="node" />
/**
 * The worker's sending of scores (phase-5 review S1-12): one platform that does not answer holds up no other, and its
 * scores not tried yet go back untried; a run claims a bounded share of each platform.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NoemaError } from '../../../../kernel/errors.ts';
import { err, ok } from '../../../../kernel/result.ts';
import { LTI_LIMITS, type LtiPlatform, type ScoreWork } from '../../../../contracts/lti.ts';
import type { LtiAdvantage, LtiScoreQueue, LtiServices, ScoreOutcome } from '../../../../ports/lti.ts';
import { deliverLtiScores } from './scores.ts';

const T0 = Date.UTC(2027, 1, 2, 9);

const platform = (id: string): LtiPlatform =>
  ({ id, tenantId: 'tn_lti001', issuer: `https://${id}.example`, clientId: 'c', status: 'active' }) as unknown as LtiPlatform;

const work = (id: string, p: LtiPlatform): ScoreWork =>
  ({
    score: { id, tenantId: 'tn_lti001', platformId: p.id, userSub: `u-${id}`, score: 5000, attempts: 1, createdAt: T0 },
    platform: p,
    lineItem: { id: `li_${id}`, lineItemUrl: `https://${p.id}.example/lineitems/1`, assignmentId: 'as_1', label: 'A', scoreMaximum: 10 },
    lineItemsUrl: null,
  }) as unknown as ScoreWork;

test('a platform that does not answer holds up no other; the rest of its share goes back untried', async () => {
  const slow = platform('lp_slow0001');
  const fast = platform('lp_fast0001');
  const claimed = [work('s1', slow), work('s2', slow), work('s3', slow), work('s4', slow), work('f1', fast), work('f2', fast)];
  const log: string[] = [];
  // the slow platform answers only once the other platform's scores are sent: a run that waited for it would never end
  let fastSent = (): void => undefined;
  const fastDone = new Promise<void>(r => (fastSent = r));
  const finished = new Map<string, ScoreOutcome>();
  const released: string[] = [];
  let perPlatform = 0;
  const queue: LtiScoreQueue = {
    claim: (_now, _limit, per) => {
      perPlatform = per;
      return Promise.resolve(claimed);
    },
    finish: (id, _attempt, o) => {
      finished.set(id, o);
      log.push(`${id} ${o.status}`);
      if (log.filter(x => x.startsWith('f')).length === 2) fastSent();
      return Promise.resolve(true);
    },
    release: id => {
      released.push(id);
      return Promise.resolve(true);
    },
  };
  const services = (p: LtiPlatform): LtiServices =>
    ({
      postScore: async () => {
        if (p.id === slow.id) {
          await fastDone;
          return err(new NoemaError('dependency.unavailable', 'the platform did not answer', { params: { status: 504 } }));
        }
        return ok(200);
      },
    }) as unknown as LtiServices;
  const advantage: LtiAdvantage = { forPlatform: services };
  const run = await deliverLtiScores({ queue, advantage, now: () => T0 }, 100);
  assert.equal(perPlatform, LTI_LIMITS.scoresPerPlatform, 'a bounded share of each platform');
  assert.deepEqual(log.slice(0, 2).sort(), ['f1 sent', 'f2 sent'], 'the other platform’s scores went first');
  assert.deepEqual(run, { sent: 2, retried: 2, failed: 0, deferred: 2 });
  assert.deepEqual([finished.get('s1')?.status, finished.get('s2')?.status], ['pending', 'pending'], 'tried at once (two at a time)');
  assert.deepEqual(released.sort(), ['s3', 's4'], 'the rest of the slow platform’s share waits, untried');
});

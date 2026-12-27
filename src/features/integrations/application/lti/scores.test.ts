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
    claim: (_now, _limit, per, only) => {
      if (only) return Promise.resolve([]);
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

test('S1-R2-08: a platform that answers is claimed again within the run, share after share, until the run’s time is up', async () => {
  const lms = platform('lp_univ0001');
  let backlog = 1500;
  let t = T0;
  let n = 0;
  const claims: (string | null)[] = [];
  const take = (k: number): ScoreWork[] => {
    const out: ScoreWork[] = [];
    while (out.length < k && backlog > 0) {
      backlog--;
      out.push(work(`g${String(++n)}`, lms));
    }
    return out;
  };
  const queue: LtiScoreQueue = {
    claim: (_now, limit, per, only) => {
      claims.push(only ?? null);
      return Promise.resolve(take(Math.min(limit, per)));
    },
    finish: () => Promise.resolve(true),
    release: () => Promise.resolve(true),
  };
  // each score takes 50 ms of the platform's time
  const advantage: LtiAdvantage = {
    forPlatform: () =>
      ({
        postScore: () => {
          t += 50;
          return Promise.resolve(ok(200));
        },
      }) as unknown as LtiServices,
  };
  const run = await deliverLtiScores({ queue, advantage, now: () => t }, 100);
  assert.ok(run.sent > LTI_LIMITS.scoresPerPlatform * 50, `far more than one share a run (${String(run.sent)})`);
  assert.equal(run.sent, 1500 - backlog);
  assert.ok(t - T0 < LTI_LIMITS.scoreRunMs + 60_000, 'the run stops soon after its time');
  assert.ok(backlog > 0, 'and leaves the rest for the next run');
  assert.ok(
    claims.slice(1).every(c => c === lms.id),
    'later claims are of that platform only',
  );
});

test('S1-R2-08: a platform drained before the time is up ends the run', async () => {
  const lms = platform('lp_small001');
  let left = 25;
  const queue: LtiScoreQueue = {
    claim: (_now, limit, per) => {
      const k = Math.min(limit, per, left);
      left -= k;
      return Promise.resolve(Array.from({ length: k }, (_, i) => work(`h${String(left)}_${String(i)}`, lms)));
    },
    finish: () => Promise.resolve(true),
    release: () => Promise.resolve(true),
  };
  const advantage: LtiAdvantage = { forPlatform: () => ({ postScore: () => Promise.resolve(ok(200)) }) as unknown as LtiServices };
  assert.deepEqual(await deliverLtiScores({ queue, advantage, now: () => T0 }, 100), { sent: 25, retried: 0, failed: 0, deferred: 0 });
});

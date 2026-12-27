/**
 * The worker's sending of queued scores (plan U1-LTI, docs/adr/092; AGS 2.0): each claimed score's line item is found
 * on the platform by its resource id or made there when the platform gave none, then the score is posted. A platform
 * that does not answer, or answers 5xx, 408 or 429, is tried again later (LTI_LIMITS.retryMs, up to maxAttempts); a
 * platform that refuses (any other 4xx) fails the score for good, with the status it answered.
 *
 * One slow platform holds up no other (phase-5 review S1-12): a claim takes at most LTI_LIMITS.scoresPerPlatform of one
 * platform, each platform's shares are sent apart (scoreConcurrency at a time, platformConcurrency platforms at a time),
 * and a platform that does not answer stops its run: its scores not tried yet go back untried, due again a minute later.
 * A platform that answers is not held to one share a run (phase-5 review 2 S1-R2-08): it is claimed again, share after
 * share, until it has none due or the run has gone on LTI_LIMITS.scoreRunMs.
 */
import { NoemaError } from '../../../../kernel/errors.ts';
import { LTI_LIMITS as L, type ScoreWork } from '../../../../contracts/lti.ts';
import type { LtiAdvantage, LtiScoreQueue, ScoreOutcome } from '../../../../ports/lti.ts';
import { agsScore, retryAt } from '../../domain/lti/messages.ts';

export interface ScoreDeliveryDeps {
  readonly queue: LtiScoreQueue;
  readonly advantage: LtiAdvantage;
  readonly now: () => number;
}

export interface ScoreRun {
  readonly sent: number;
  readonly retried: number;
  readonly failed: number;
}

async function sendOne(d: ScoreDeliveryDeps, w: ScoreWork): Promise<ScoreOutcome> {
  const services = d.advantage.forPlatform(w.platform);
  const attempt = w.score.attempts;
  const failed = (e: NoemaError): ScoreOutcome => {
    const status = typeof e.params['status'] === 'number' ? e.params['status'] : null;
    const again = e.code === 'dependency.unavailable' ? retryAt(attempt, d.now()) : null;
    return {
      status: again !== null ? 'pending' : 'failed',
      at: d.now(),
      retryAt: again,
      httpStatus: status,
      error: String(e.params['rule'] ?? e.code).slice(0, 200),
      lineItemUrl: null,
    };
  };
  let url = w.lineItem.lineItemUrl;
  let made: string | null = null;
  if (url === null) {
    if (w.lineItemsUrl === null)
      return { status: 'failed', at: d.now(), retryAt: null, httpStatus: null, error: 'no_line_item_service', lineItemUrl: null };
    const resourceId = w.lineItem.assignmentId;
    const found = await services.lineItems(w.lineItemsUrl, resourceId);
    if (!found.ok) return failed(found.error);
    const same = found.value.find(i => i.resourceId === resourceId);
    if (same) url = same.id;
    else {
      const created = await services.createLineItem(w.lineItemsUrl, {
        label: w.lineItem.label,
        scoreMaximum: w.lineItem.scoreMaximum,
        resourceId,
        tag: 'noema',
      });
      if (!created.ok) return failed(created.error);
      url = created.value.id;
    }
    made = url;
  }
  const posted = await services.postScore(
    url,
    agsScore({ userId: w.score.userSub, score: w.score.score, scoreMaximum: w.lineItem.scoreMaximum, at: w.score.createdAt }),
  );
  if (!posted.ok) return { ...failed(posted.error), lineItemUrl: made };
  return { status: 'sent', at: d.now(), retryAt: null, httpStatus: posted.value, error: null, lineItemUrl: made };
}

/** What became of a run: sent, waiting for a later try, failed for good, and put back untried (S1-12). */
export interface ScoreRunTotals extends ScoreRun {
  readonly deferred: number;
}

/** One try of one score, never thrown. */
async function tryOne(d: ScoreDeliveryDeps, w: ScoreWork): Promise<ScoreOutcome> {
  try {
    return await sendOne(d, w);
  } catch (e) {
    const n = NoemaError.from(e);
    const again = retryAt(w.score.attempts, d.now());
    return {
      status: again !== null ? 'pending' : 'failed',
      at: d.now(),
      retryAt: again,
      httpStatus: null,
      error: n.code,
      lineItemUrl: null,
    };
  }
}

/** `n` at a time over `items` */
async function pool<T>(items: readonly T[], n: number, each: (x: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(n, items.length)) }, async () => {
      while (next < items.length) {
        const x = items[next++] as T;
        await each(x);
      }
    }),
  );
}

/**
 * Send the due scores, each platform apart: the first claim takes up to `limit` (a share of each platform), then a
 * platform that answered is claimed again, share after share, until it has none due or the run has gone on
 * LTI_LIMITS.scoreRunMs (S1-R2-08); what became of them.
 */
export async function deliverLtiScores(d: ScoreDeliveryDeps, limit = 50): Promise<ScoreRunTotals> {
  const until = d.now() + L.scoreRunMs;
  const work = await d.queue.claim(d.now(), limit, L.scoresPerPlatform);
  const byPlatform = new Map<string, ScoreWork[]>();
  for (const w of work) byPlatform.set(w.platform.id, [...(byPlatform.get(w.platform.id) ?? []), w]);
  let sent = 0;
  let retried = 0;
  let failed = 0;
  let deferred = 0;
  /** one share of a platform; whether the platform still answers */
  const sendShare = async (share: readonly ScoreWork[]): Promise<boolean> => {
    // the platform's breaker: once it does not answer, the rest of its share waits (untried) for a later run
    let open = false;
    await pool(share, L.scoreConcurrency, async w => {
      if (open) {
        if (await d.queue.release(w.score.id, w.score.attempts, d.now(), d.now() + (L.retryMs[0] ?? 60_000))) deferred++;
        return;
      }
      const o = await tryOne(d, w);
      if (o.status === 'pending') open = true;
      await d.queue.finish(w.score.id, w.score.attempts, o);
      if (o.status === 'sent') sent++;
      else if (o.status === 'pending') retried++;
      else failed++;
    });
    return !open;
  };
  await pool([...byPlatform.entries()], L.platformConcurrency, async ([platformId, first]) => {
    let share: readonly ScoreWork[] = first;
    while (share.length && (await sendShare(share)) && d.now() < until)
      share = await d.queue.claim(d.now(), L.scoresPerPlatform, L.scoresPerPlatform, platformId);
  });
  return { sent, retried, failed, deferred };
}

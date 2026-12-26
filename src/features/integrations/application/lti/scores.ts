/**
 * The worker's sending of queued scores (plan U1-LTI, docs/adr/092; AGS 2.0): each claimed score's line item is found
 * on the platform by its resource id or made there when the platform gave none, then the score is posted. A platform
 * that does not answer, or answers 5xx, 408 or 429, is tried again later (LTI_LIMITS.retryMs, up to maxAttempts); a
 * platform that refuses (any other 4xx) fails the score for good, with the status it answered.
 */
import { NoemaError } from '../../../../kernel/errors.ts';
import type { ScoreWork } from '../../../../contracts/lti.ts';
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

/** Send up to `limit` due scores; what became of them. */
export async function deliverLtiScores(d: ScoreDeliveryDeps, limit = 50): Promise<ScoreRun> {
  const work = await d.queue.claim(d.now(), limit);
  let sent = 0;
  let retried = 0;
  let failed = 0;
  for (const w of work) {
    let o: ScoreOutcome;
    try {
      o = await sendOne(d, w);
    } catch (e) {
      const n = NoemaError.from(e);
      const again = retryAt(w.score.attempts, d.now());
      o = {
        status: again !== null ? 'pending' : 'failed',
        at: d.now(),
        retryAt: again,
        httpStatus: null,
        error: n.code,
        lineItemUrl: null,
      };
    }
    await d.queue.finish(w.score.id, w.score.attempts, o);
    if (o.status === 'sent') sent++;
    else if (o.status === 'pending') retried++;
    else failed++;
  }
  return { sent, retried, failed };
}

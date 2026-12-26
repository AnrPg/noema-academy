/**
 * The worker's side of a school's learning record store (plan S1-LRS, docs/adr/094).
 *
 *  · lrsConsumer: the subscriber of the learning events (LRS_EVENT_TYPES): each becomes the statements of the schools whose
 *    LRS is active and wants their kind (LrsQueue.enqueue decides, as the database does).
 *  · deliverLrs: claims what is due, school by school; opens the school's sealed credentials and pseudonym key, makes each
 *    statement (the actor a pseudonym — an HMAC of the learner's id under the school's key — or the roster's id), posts them
 *    in batches and records what became of each try: sent; tried again on 408, 429, 5xx or no answer on LRS_RETRY_MS's
 *    schedule; failed for good on any other answer. A school whose secrets cannot be opened (the server's key changed)
 *    fails its statements with `secrets` and its card says so. The statements are made here, never stored whole.
 */
import type { CloudEvent } from '../../../../contracts/events/cloudevents.ts';
import { LRS_EVENT_TYPES, LRS_LIMITS, type LrsBatch, type XapiStatement } from '../../../../contracts/lrs.ts';
import { eventName, type Subscriber } from '../../../platform/application/dispatch.ts';
import type { LrsQueue, LrsSender } from '../../../../ports/lrs.ts';
import type { SecretBox } from '../../../../ports/sso.ts';
import { outcomeOf, statementOf } from '../../domain/lrs/statements.ts';

/** The worker's subscriber of the learning events (its pgmq queue is made by 058_lrs_wellbeing.sql). */
export const LRS_SUBSCRIBER: Subscriber = { id: 'integrations_lrs', kind: 'context', events: LRS_EVENT_TYPES.map(eventName) };

export const lrsConsumer =
  (d: { readonly queue: LrsQueue; readonly now: () => number }) =>
  async (e: CloudEvent): Promise<void> => {
    await d.queue.enqueue(e, d.now());
  };

export interface LrsDeliverDeps {
  readonly queue: LrsQueue;
  readonly sender: LrsSender;
  readonly secrets: SecretBox;
  /** HMAC-SHA-256 of a message under a key given as hex, as hex */
  readonly hmac: (keyHex: string, message: string) => Promise<string>;
  readonly now: () => number;
}

export interface LrsPass {
  readonly sent: number;
  readonly retried: number;
  readonly failed: number;
}

/** One pass: up to `limit` due statements, school by school, in batches of LRS_LIMITS.batch. */
export async function deliverLrs(d: LrsDeliverDeps, limit = 200): Promise<LrsPass> {
  let sent = 0;
  let retried = 0;
  let failed = 0;
  const batches = await d.queue.claim(d.now(), limit);
  for (const b of batches) {
    const r = await deliverBatch(d, b);
    sent += r.sent;
    retried += r.retried;
    failed += r.failed;
  }
  return { sent, retried, failed };
}

async function deliverBatch(d: LrsDeliverDeps, b: LrsBatch): Promise<LrsPass> {
  let sent = 0;
  let retried = 0;
  let failed = 0;
  const [creds, key] = await Promise.all([d.secrets.open(b.credentials), d.secrets.open(b.pseudonymKey)]);
  const colon = creds?.indexOf(':') ?? -1;
  if (creds === null || key === null || colon <= 0) {
    const ids = b.statements.map(s => ({ id: s.id, attempt: s.attempts }));
    await d.queue.finish(b.tenantId, ids, 'failed', d.now(), null, null, 'secrets');
    return { sent: 0, retried: 0, failed: ids.length };
  }
  const user = creds.slice(0, colon);
  const secret = creds.slice(colon + 1);
  // a statement without an actor (the roster names no id for the learner) is not sent
  const ready: { id: string; attempt: number; statement: XapiStatement }[] = [];
  const nameless: { id: string; attempt: number }[] = [];
  for (const s of b.statements) {
    const name = b.actor === 'roster_id' ? s.rosterId : await d.hmac(key, s.learnerId);
    if (!name) nameless.push({ id: s.id, attempt: s.attempts });
    else ready.push({ id: s.id, attempt: s.attempts, statement: statementOf(s, b.homePage, name) });
  }
  if (nameless.length) {
    await d.queue.finish(b.tenantId, nameless, 'failed', d.now(), null, null, 'no_roster_id');
    failed += nameless.length;
  }
  for (let i = 0; i < ready.length; i += LRS_LIMITS.batch) {
    const part = ready.slice(i, i + LRS_LIMITS.batch);
    const answer = await d.sender.send(
      b.endpoint,
      b.version,
      user,
      secret,
      part.map(p => p.statement),
    );
    const at = d.now();
    // the tries of a batch go together: the most tried one decides when to stop
    const attempts = Math.max(...part.map(p => p.attempt));
    const o = outcomeOf(answer, attempts, at);
    await d.queue.finish(
      b.tenantId,
      part.map(p => ({ id: p.id, attempt: p.attempt })),
      o.status,
      at,
      o.retry,
      o.http,
      o.error,
    );
    if (o.status === 'sent') sent += part.length;
    else if (o.status === 'pending') retried += part.length;
    else failed += part.length;
  }
  return { sent, retried, failed };
}

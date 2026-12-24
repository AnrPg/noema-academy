/**
 * The results inbox of the open subject (domain/inbox.ts): read the rows, record this subject's as events, store and push
 * them, and only then delete the rows (a failure keeps them for the next check). One check at a time.
 */
import type { LocalDay } from '../../../kernel/day.ts';
import type { Clock } from '../../../ports/clock.ts';
import type { ErrorReporter } from '../../../ports/error-reporter.ts';
import { INBOX_PREFIX, readInbox } from '../domain/inbox.ts';
import type { InboxStore, SubjectLog } from './ports.ts';

export interface InboxDeps {
  readonly subject: string;
  readonly account: string;
  readonly log: SubjectLog;
  readonly store: InboxStore;
  readonly clock: Clock;
  readonly errors: ErrorReporter;
  readonly dayOf: (ms: number) => LocalDay;
  readonly has: {
    readonly section: (id: string) => boolean;
    readonly chapter: (id: string) => boolean;
    readonly exercise: (id: string) => boolean;
    readonly card: (key: string) => boolean;
  };
  /** tells the learner how many results came in */
  readonly applied: (n: number) => void;
}

export interface Inbox {
  /** reads the inbox once → how many items were applied */
  check(): Promise<number>;
}

export function createInbox(d: InboxDeps): Inbox {
  let busy = false;
  /** the items recorded by the check in progress (a failure after they were recorded still counts them) */
  let n = 0;
  async function run(): Promise<number> {
    const { drafts, done } = readInbox(await d.store.rows(INBOX_PREFIX), {
      subject: d.subject,
      account: d.account,
      hasSection: d.has.section,
      hasChapter: d.has.chapter,
      hasExercise: d.has.exercise,
      hasCard: d.has.card,
      idFor: (p, parts) => d.log.idFor(p, parts),
      dayOf: d.dayOf,
      cardRating: g => d.log.cardRating(g),
      now: d.clock.now(),
    });
    if (!done.length) return 0;
    n = (await d.log.recordOnce(drafts)).length;
    // the events are stored, and reach the cloud, BEFORE their rows leave the inbox
    if (!(await d.log.flush())) return n;
    if (n) await d.store.push();
    for (const k of done) await d.store.remove(k).catch(d.errors.catcher('engine.inbox.delete', { severity: 'info' }));
    if (n) d.applied(n);
    return n;
  }
  return {
    async check() {
      if (busy || !d.store.ready()) return 0;
      busy = true;
      n = 0;
      try {
        return await run();
      } catch (e) {
        d.errors.report(e, { where: 'engine.inbox', severity: 'warning' });
        return n;
      } finally {
        busy = false;
      }
    },
  };
}

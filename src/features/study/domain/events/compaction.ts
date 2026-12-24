/**
 * Compaction: what the log may forget. Only events whose type keeps "latest" (EVENT_INFO.retention) and that a later
 * event of the same key supersedes: an older saved state of an activity, an older "section opened", a setting changed
 * again, an attempt saved again (its last version has all of it). Answers, reviews, XP, restores and every other "history"
 * event are kept for ever (the card scheduler's optimiser and the xAPI export read them). The ids of forgotten events stay known to the store, so the
 * same event arriving again (another device) is still a duplicate.
 */
import { compareEvents, EVENT_INFO, isLanguageSubject, keyOf, type LearningEvent } from './types.ts';

/** Does a later event of its key supersede it? A language course's settings or prefs imported from its KV records (origin
    migration) never: the languages fold merges every import field by field, under what the learner set on the log
    (ADR 053, P1-R2-02), so forgetting one would bring an older import's — or the learner's overridden — fields back. */
const latestOnly = (e: LearningEvent): boolean =>
  EVENT_INFO[e.type].retention === 'latest' && !(e.type === 'setting.changed' && e.origin === 'migration' && isLanguageSubject(e.subject));

/** The ids `events` (any order) can forget; `keep(e)` may hold one back (e.g. an event not yet sent). */
export function compactable(events: readonly LearningEvent[], keep: (e: LearningEvent) => boolean = () => false): string[] {
  const latest = new Map<string, LearningEvent>();
  for (const e of events) {
    if (!latestOnly(e)) continue;
    const k = keyOf(e),
      had = latest.get(k);
    if (!had || compareEvents(had, e) < 0) latest.set(k, e);
  }
  const out: string[] = [];
  for (const e of events) {
    if (!latestOnly(e)) continue;
    if (latest.get(keyOf(e)) !== e && !keep(e)) out.push(e.id);
  }
  return out;
}

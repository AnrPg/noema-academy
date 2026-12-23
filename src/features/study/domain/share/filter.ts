/**
 * The device's filter of the learning log by a share contract (plan E1-SHARE, docs/adr/018, "filter at source"): only
 * events the contract covers leave the device, tagged with the contract. Raw: each event with its data. Aggregate: one
 * row per finished day, subject and type, with a count (and, for answers, how many were right); a day is sent once it
 * has passed, so its row never changes. Personal derived records never leave, whatever the terms (NEVER_SHARED).
 *
 * Pure: the log's events in, the batch and the cursor to keep out. The server checks every event again.
 */
import { compareEvents, type LearningEvent } from '../events/types.ts';
import { covers, MAX_SHARE_BATCH, type ShareTerms } from '../../../../contracts/share.ts';

/** An event as the device sends it (learn.share_events). */
export interface OutgoingEvent {
  readonly eventId: string;
  readonly type: string;
  readonly subject?: string;
  readonly item?: string;
  readonly day: string;
  readonly hlc: string;
  readonly data: Readonly<Record<string, unknown>>;
}

export interface ShareBatch {
  readonly events: readonly OutgoingEvent[];
  /** the stamp of the last event looked at: the next batch starts after it (null: nothing new) */
  readonly cursor: string | null;
}

/** The next batch for a contract: events after `cursor` (a stamp) that the contract covers. `today`: the device's local
 *  day (an aggregate row waits until its day is over). */
export function shareBatch(
  contract: ShareTerms,
  log: readonly LearningEvent[],
  cursor: string | null,
  today: string,
  max = MAX_SHARE_BATCH,
): ShareBatch {
  const after = [...log].filter(e => cursor === null || e.hlc > cursor).sort(compareEvents);
  if (contract.detail === 'raw') {
    const out: OutgoingEvent[] = [];
    let last: string | null = null;
    for (const e of after) {
      if (out.length >= max) break;
      last = e.hlc;
      if (!covers(contract, e)) continue;
      out.push({
        eventId: e.id,
        type: e.type,
        ...(e.subject !== undefined ? { subject: e.subject } : {}),
        ...(e.item !== undefined ? { item: e.item } : {}),
        day: e.day,
        hlc: e.hlc,
        data: e.data as unknown as Record<string, unknown>,
      });
    }
    return { events: out, cursor: last };
  }
  // aggregate: whole days only (the days before today), and a batch ends at a day's end
  const out: OutgoingEvent[] = [];
  let last: string | null = null;
  let i = 0;
  while (i < after.length) {
    const day = after[i]?.day;
    if (day === undefined || day >= today) break;
    const rows = new Map<string, { subject: string; type: string; hlc: string; count: number; correct: number }>();
    let end = i;
    for (; end < after.length && after[end]?.day === day; end++) {
      const e = after[end];
      if (!e || !covers(contract, e)) continue;
      const subject = e.subject ?? '';
      const key = `${subject}|${e.type}`;
      const r = rows.get(key) ?? { subject, type: e.type, hlc: e.hlc, count: 0, correct: 0 };
      r.count++;
      if (e.type === 'answer.given' && (e.data as { correct?: unknown }).correct === true) r.correct++;
      r.hlc = e.hlc;
      rows.set(key, r);
    }
    if (out.length > 0 && out.length + rows.size > max) break;
    for (const r of rows.values())
      out.push({
        eventId: `agg:${day}:${r.subject}:${r.type}`,
        type: r.type,
        ...(r.subject ? { subject: r.subject } : {}),
        day,
        hlc: r.hlc,
        data: r.type === 'answer.given' ? { count: r.count, correct: r.correct } : { count: r.count },
      });
    last = after[end - 1]?.hlc ?? last;
    i = end;
  }
  return { events: out, cursor: last };
}

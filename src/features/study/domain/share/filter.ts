/**
 * The device's filter of the learning log by a share contract (plan E1-SHARE, docs/adr/018, "filter at source"): only
 * events the contract covers leave the device, tagged with the contract. Raw: each event with its data. Aggregate: one
 * row per finished day, subject (or Roadmap) and type, with a count (and, for answers, how many were right), never a
 * day still running. A row is always the whole day's total, counted again from the log: an event added late to a day
 * (an inbox event dated back) sends that day's row again, and the server keeps the newer total. Personal derived
 * records never leave, whatever the terms (NEVER_SHARED).
 *
 * Pure: the log's events in, the batch and the cursor to keep out. The cursor is the place in the log's order (stamp,
 * then id: compareEvents) of the last event looked at, so events that share a stamp are never skipped. The server
 * checks every event again.
 */
import { compareEvents, type LearningEvent } from '../events/types.ts';
import { covers, MAX_SHARE_BATCH, scopeOf, type ShareTerms } from '../../../../contracts/share.ts';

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

/** A place in the log: the last event looked at. */
export interface ShareCursor {
  readonly hlc: string;
  readonly id: string;
}

export interface ShareBatch {
  readonly events: readonly OutgoingEvent[];
  /** the last event looked at: the next batch starts after it (the cursor given, when nothing new was looked at) */
  readonly cursor: ShareCursor | null;
}

const place = (e: LearningEvent): ShareCursor => ({ hlc: e.hlc, id: e.id });
const after = (e: LearningEvent, c: ShareCursor | null): boolean => c === null || e.hlc > c.hlc || (e.hlc === c.hlc && e.id > c.id);
const data = (e: LearningEvent): Readonly<Record<string, unknown>> => e.data as unknown as Readonly<Record<string, unknown>>;

/** The next batch for a contract: what it covers after `cursor`. `today`: the device's local day (an aggregate row
 *  waits until its day is over). At most `max` events or rows. */
export function shareBatch(
  contract: ShareTerms,
  log: readonly LearningEvent[],
  cursor: ShareCursor | null,
  today: string,
  max = MAX_SHARE_BATCH,
): ShareBatch {
  const next = log.filter(e => after(e, cursor)).sort(compareEvents);
  if (contract.detail === 'raw') {
    const out: OutgoingEvent[] = [];
    let last = cursor;
    for (const e of next) {
      const d = data(e);
      if (covers(contract, { ...e, data: d })) {
        if (out.length >= max) break;
        out.push({
          eventId: e.id,
          type: e.type,
          ...(e.subject !== undefined ? { subject: e.subject } : {}),
          ...(e.item !== undefined ? { item: e.item } : {}),
          day: e.day,
          hlc: e.hlc,
          data: d,
        });
      }
      last = place(e);
    }
    return { events: out, cursor: last };
  }
  // aggregate: the (day, subject, type) rows the new events touch, at most `max`; the walk stops before a covered event
  // of a day still running (it waits for tomorrow, and so does everything after it)
  const key = (day: string, scope: string, type: string): string => `${day}|${scope}|${type}`;
  const touched = new Set<string>();
  let last = cursor;
  for (const e of next) {
    if (covers(contract, { ...e, data: data(e) })) {
      if (e.day >= today) break;
      const k = key(e.day, scopeOf({ ...e, data: data(e) }) ?? '', e.type);
      if (!touched.has(k) && touched.size >= max) break;
      touched.add(k);
    }
    last = place(e);
  }
  if (touched.size === 0) return { events: [], cursor: last };
  // each touched row is the whole day's total, counted again from the whole log
  const rows = new Map<string, { day: string; scope: string; type: string; hlc: string; count: number; correct: number }>();
  for (const e of [...log].sort(compareEvents)) {
    const d = data(e);
    if (!covers(contract, { ...e, data: d })) continue;
    const scope = scopeOf({ ...e, data: d }) ?? '';
    const k = key(e.day, scope, e.type);
    if (!touched.has(k)) continue;
    const r = rows.get(k) ?? { day: e.day, scope, type: e.type, hlc: e.hlc, count: 0, correct: 0 };
    r.count++;
    if (e.type === 'answer.given' && d['ok'] === true) r.correct++;
    r.hlc = e.hlc;
    rows.set(k, r);
  }
  const events = [...rows.values()]
    .sort((a, b) => (a.day !== b.day ? (a.day < b.day ? -1 : 1) : a.hlc < b.hlc ? -1 : a.hlc > b.hlc ? 1 : 0))
    .map((r): OutgoingEvent => ({
      eventId: `agg:${r.day}:${r.scope}:${r.type}`,
      type: r.type,
      ...(r.scope && !r.type.startsWith('roadmap.') ? { subject: r.scope } : {}),
      day: r.day,
      hlc: r.hlc,
      data: r.type === 'answer.given' ? { count: r.count, correct: r.correct } : { count: r.count },
    }));
  return { events, cursor: last };
}

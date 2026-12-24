/* The learner's own learning log, read by the connector (plan task LX-MCP; Ξ32 "Claude as a mirror"): the events the app
   synced to noema_events (owner only, cloud/supabase.sql), folded by the same learner model as on the device, through the
   same operations (src/features/study/application), so Claude reads exactly what the learner's app concludes. Read-only:
   the bus here has no records of the agents' decisions (those stay on the device) and writes nothing. */
import { defaultRegistry } from '../../contracts/operations/index.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import { NoemaError } from '../../kernel/errors.ts';
import { parseDay } from '../../kernel/day.ts';
import { decodeHlc } from '../../kernel/hlc.ts';
import type { DecisionRecordStore } from '../../ports/records.ts';
import { createOperationBus, type OperationBus } from '../../features/platform/application/operation-bus.ts';
import { handleLearnerOperations, type DistractorTagProposal } from '../../features/study/application/learner-operations.ts';
import { handleLearnerLoopOperations } from '../../features/study/application/learner-loop-operations.ts';
import type { LearningEvent } from '../../features/study/domain/events/types.ts';
import { makeEvent } from '../../features/study/domain/events/event.ts';
import { contentIndexOf, EMPTY_CONTENT, type ContentIndex } from '../../features/study/domain/learner/index.ts';
import type { Storage } from './storage.ts';

/** Rows per read (the function's own cap) and the most pages read (200 000 events). */
const PAGE = 1000;
const MAX_PAGES = 200;

interface EventRow {
  readonly id: string;
  readonly type: string;
  readonly body: unknown;
  readonly cursor: string;
}

/** Every event of the signed-in learner, in the order the server keeps them (the body is the event itself). */
export async function learnerEvents(sb: {
  request(path: string, o?: { method?: string; body?: unknown }): Promise<unknown>;
}): Promise<LearningEvent[]> {
  const out: LearningEvent[] = [];
  let after: string | null = null;
  for (let i = 0; i < MAX_PAGES; i++) {
    const rows: EventRow[] =
      ((await sb.request('/rest/v1/rpc/noema_events_since', { method: 'POST', body: { after, max_rows: PAGE } })) as EventRow[] | null) ??
      [];
    for (const r of rows)
      if (r.body && typeof r.body === 'object' && (r.body as { id?: unknown }).id === r.id) out.push(r.body as LearningEvent);
    if (rows.length < PAGE) break;
    after = rows[rows.length - 1]?.cursor ?? null;
  }
  // the learner model reads the log in the order of its stamps
  return out.sort((a, b) => (a.hlc < b.hlc ? -1 : a.hlc > b.hlc ? 1 : 0));
}

/** The content index of one subject's pack (its chapters' maps and exercise tags): the learner's private pack, else the
    shared library's (`library` reads a library subject's pack.json, as noema_get_pack_url finds it); empty when neither
    is readable. */
export async function learnerContent(
  storage: Pick<Storage, 'text'>,
  uid: string,
  subject: string,
  library?: (subject: string) => Promise<string | null>,
): Promise<ContentIndex> {
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(subject)) return EMPTY_CONTENT;
  const t = (await storage.text(`${uid}/packs/${subject}.json`)) ?? (library ? await library(subject) : null);
  if (!t) return EMPTY_CONTENT;
  try {
    const p = JSON.parse(t) as { chapters?: unknown };
    return Array.isArray(p.chapters) ? contentIndexOf(p.chapters) : EMPTY_CONTENT;
  } catch {
    return EMPTY_CONTENT;
  }
}

/** A store that keeps nothing: the connector never proposes error tags (that is the app's Quality agent). */
const NO_PROPOSALS: DecisionRecordStore<DistractorTagProposal> = {
  insert: () => Promise.resolve(err(new NoemaError('dependency.unavailable', 'read-only', { params: { dependency: 'records' } }))),
  update: () => Promise.resolve(ok(undefined)),
  get: () => Promise.resolve(ok(undefined)),
  list: () => Promise.resolve(ok([])),
};

/** The learner's account settings as their log has them (setting.changed without a subject, in stamp order: the latest
    wins per key; removed takes a key away). */
export function settingsOf(events: readonly LearningEvent[]): ReadonlyMap<string, unknown> {
  const out = new Map<string, unknown>();
  for (const e of events) {
    if (e.type !== 'setting.changed' || e.subject !== undefined) continue;
    const d = e.data as { readonly key: string; readonly value?: unknown; readonly removed?: true };
    if (d.removed) out.delete(d.key);
    else out.set(d.key, d.value);
  }
  return out;
}

const MINUTE = 60_000,
  HOUR = 60 * MINUTE,
  DAY = 24 * HOUR;
/** How many of the newest events pin the learner's offset at most. */
const OFFSET_EVENTS = 500;

/** The learner's local day and minutes since local midnight, as the connector can know them (docs/adr/005, "On the
    connector"): it has no time zone of the learner (no setting, profile or request names one, and a Worker's own zone is
    UTC), so it reads the offset from UTC off the learner's own log. Every event the app wrote (origin app) carries the
    local day it happened on and its wall time (its HLC stamp): each one bounds the offset to the 24 hours that put that
    wall time on that day. The newest events are intersected, newest first, until one disagrees (a journey, a DST change:
    the older zone is not today's); the offset is the middle of what is left, to the quarter hour, inside UTC−12…UTC+14.
    A log with no such event: UTC. */
export function learnerLocal(events: readonly LearningEvent[]): (now: number) => { readonly day: string; readonly minutes: number } {
  let lo = -12 * HOUR,
    hi = 14 * HOUR,
    seen = 0;
  for (let i = events.length - 1; i >= 0 && seen < OFFSET_EVENTS; i--) {
    const e = events[i];
    if (!e || (e.origin !== undefined && e.origin !== 'app')) continue; // imports, restores, the inbox: not stamped as they happened
    const t = decodeHlc(e.hlc),
      d = parseDay(e.day);
    if (!t.ok || !d.ok) continue;
    const [y, m, dd] = d.value.split('-').map(Number) as [number, number, number];
    const start = Date.UTC(y, m - 1, dd);
    const a = Math.max(lo, start - t.value.wall),
      b = Math.min(hi, start + DAY - 1 - t.value.wall);
    if (a > b) break;
    lo = a;
    hi = b;
    seen++;
  }
  const offset = seen ? Math.round((lo + hi) / 2 / (15 * MINUTE)) * 15 * MINUTE : 0;
  return now => {
    const t = new Date(now + offset);
    return { day: t.toISOString().slice(0, 10), minutes: t.getUTCHours() * 60 + t.getUTCMinutes() };
  };
}

/** The learner operations over the learner's synced log, read-only (a write answers dependency.unavailable); the
    learner's own settings (the metacognition stage's minimum, the mastery threshold…) come from the same log, and so does
    the learner's local day (learnerLocal). */
export function learnerBus(
  events: readonly LearningEvent[],
  content: (subject: string) => Promise<ContentIndex>,
  now = Date.now(),
): OperationBus {
  let n = 0;
  const clock = { now: () => now };
  const newId = (): string => `mcp${String(++n)}`;
  const bus = createOperationBus({ registry: defaultRegistry(), clock, newId });
  const settings = settingsOf(events);
  const deps = {
    log: {
      events: (): AsyncResult<LearningEvent[]> => Promise.resolve(ok([...events])),
      record: () =>
        err(new NoemaError('dependency.unavailable', 'the connector only reads the learning log', { params: { dependency: 'log' } })),
    },
    content: async (subject: string): AsyncResult<ContentIndex> => ok(await content(subject)),
    proposals: NO_PROPOSALS,
    settings: {
      get: (key: string): AsyncResult<unknown> => Promise.resolve(ok(settings.get(key))),
      set: (): AsyncResult<{ readonly event: string }> =>
        Promise.resolve(err(new NoemaError('dependency.unavailable', 'read-only', { params: { dependency: 'settings' } }))),
    },
    clock,
    local: learnerLocal(events),
    newId,
  };
  handleLearnerOperations(bus, deps, id => id);
  handleLearnerLoopOperations(bus, deps);
  return bus;
}

/** A grade of the chat tutor as its noema_tutor_turn gives it. */
export interface TutorGrade {
  readonly exercise: string;
  readonly verdict: 'correct' | 'partial' | 'wrong' | 'skipped';
  readonly confidence?: 'sure' | 'unsure' | 'guessing';
}

const SCORE = { correct: 1, partial: 0.5, wrong: 0 } as const;
const CONF = { sure: 'sure', unsure: 'think', guessing: 'guess' } as const;

/** The tutor's grades as events of the learner's log (tutor.exercise_graded, subject `tutor.<session>`, item the
    exercise): one id per
    exercise, so a grade sent again is the same event; a skipped exercise was not answered, so it is not one. */
export function tutorGradeEvents(uid: string, session: string, grades: readonly TutorGrade[], now: number): LearningEvent[] {
  const out: LearningEvent[] = [];
  // the session is the subject of its exercises (the tutor's topic is no pack of the app)
  const subject = `tutor.${session}`.replace(/[^A-Za-z0-9._@:-]/g, '_').slice(0, 200);
  let n = 0;
  for (const g of grades) {
    if (g.verdict === 'skipped') continue;
    const r = makeEvent(
      {
        type: 'tutor.exercise_graded',
        subject,
        item: g.exercise.slice(0, 300),
        origin: 'inbox',
        data: { ok: g.verdict === 'correct', score: SCORE[g.verdict], ...(g.confidence ? { conf: CONF[g.confidence] } : {}) },
      },
      {
        id: `tutor-${session}-${g.exercise}`.replace(/[^A-Za-z0-9._:-]/g, '_').slice(0, 120),
        hlc: `${String(now).padStart(15, '0')}-${String(n++).padStart(5, '0')}-claude-tutor`,
        day: new Date(now).toISOString().slice(0, 10),
        device: 'claude-tutor',
        account: uid,
      },
    );
    if (r.ok) out.push(r.value);
  }
  return out;
}

/** Appends events to the learner's synced log (noema_events, owner only): an id already there is left as it is. */
export async function appendLearnerEvents(
  sb: { request(path: string, o?: { method?: string; body?: unknown; headers?: Record<string, string> }): Promise<unknown> },
  events: readonly LearningEvent[],
): Promise<void> {
  if (!events.length) return;
  await sb.request('/rest/v1/noema_events?on_conflict=user_id,id', {
    method: 'POST',
    body: events.map(e => ({ id: e.id, type: e.type, hlc: e.hlc, device: e.device, body: e })),
    headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
  });
}

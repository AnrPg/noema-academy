/* The learner's own learning log, read by the connector (plan task LX-MCP; Ξ32 "Claude as a mirror"): the events the app
   synced to noema_events (owner only, cloud/supabase.sql), folded by the same learner model as on the device, through the
   same operations (src/features/study/application), so Claude reads exactly what the learner's app concludes. Read-only:
   the bus here has no records of the agents' decisions (those stay on the device) and writes nothing. */
import { defaultRegistry } from '../../contracts/operations/index.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import { NoemaError } from '../../kernel/errors.ts';
import type { DecisionRecordStore } from '../../ports/records.ts';
import { createOperationBus, type OperationBus } from '../../features/platform/application/operation-bus.ts';
import { handleLearnerOperations, type DistractorTagProposal } from '../../features/study/application/learner-operations.ts';
import { handleLearnerLoopOperations } from '../../features/study/application/learner-loop-operations.ts';
import type { LearningEvent } from '../../features/study/domain/events/types.ts';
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

/** The learner operations over the learner's synced log, read-only (a write answers dependency.unavailable); the
    learner's own settings (the metacognition stage's minimum, the mastery threshold…) come from the same log. */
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
    newId,
  };
  handleLearnerOperations(bus, deps, id => id);
  handleLearnerLoopOperations(bus, deps);
  return bus;
}

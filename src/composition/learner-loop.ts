/**
 * The learning loop and the learning helpers on the device (plan tasks LX-SESS, LX-PROG, LX-META, LX-UI1): one operation
 * bus over the account's learning log, its decision records (the document store's `records`) and the content of its
 * packs, with the learner's operations (learn.*) and the helpers' (agents.*). It is the lazy piece build/learner.js
 * (src/composition/learner-piece.ts); the screens reach it through NoemaCore.learner (src/composition/learner-door.ts).
 * The learner's settings are the log's (setting.changed): what a person sets here is an event, synced like any other.
 */
import { documentRecordStore } from '../adapters/local/decision-records.ts';
import { learnerRegistry } from '../contracts/operations/learner-registry.ts';
import { handleAgentOperations } from '../features/agents/application/agent-operations.ts';
import { createDecisionRecords } from '../features/compliance/application/decision-records.ts';
import type { DecisionRecord } from '../features/compliance/domain/decision-record.ts';
import { createOperationBus, type OperationBus } from '../features/platform/application/operation-bus.ts';
import { handleLearnerOperations, type DistractorTagProposal } from '../features/study/application/learner-operations.ts';
import { handleLearnerLoopOperations } from '../features/study/application/learner-loop-operations.ts';
import type { LearningLog } from '../features/study/application/learning-log.ts';
import { contentIndexOf, EMPTY_CONTENT, type ContentIndex } from '../features/study/domain/learner/index.ts';
import { ok, type AsyncResult } from '../kernel/result.ts';
import type { Clock } from '../ports/clock.ts';
import type { DocumentStore } from '../ports/storage.ts';

/** A subject's pack as the helpers read it (its chapters), or null when this device has none. */
export type PackReader = (subject: string) => Promise<{ readonly chapters?: unknown } | null>;

export interface LearnerLoopDevice {
  readonly log: Pick<LearningLog, 'account' | 'events' | 'record' | 'settings'>;
  readonly docs: DocumentStore;
  readonly clock: Pick<Clock, 'now'>;
  readonly newId: () => string;
  /** the learner's local day and minutes since midnight */
  readonly local?: (now: number) => { readonly day: string; readonly minutes: number };
}

/** How long a subject's content index is kept (the reads of one screen share it). */
export const CONTENT_TTL_MS = 30_000;

const SUBJECT = /^[A-Za-z0-9][A-Za-z0-9._@:-]{0,199}$/;

/** The bus of the learning loop on this device; `pack` reads a subject's pack (the default: the account's stored one). */
export function learnerLoopBus(d: LearnerLoopDevice, pack: () => PackReader): OperationBus {
  const clock = { now: () => d.clock.now() };
  const bus = createOperationBus({ registry: learnerRegistry(), clock, newId: d.newId });
  const account = (): string => d.log.account ?? '';
  // one read of a subject's content for the calls of one screen (a pack is large): kept a short while, so a pack that
  // arrives or changes is read again on the next visit
  const cache = new Map<string, { readonly at: number; readonly c: Promise<ContentIndex> }>();
  const content = async (subject: string): AsyncResult<ContentIndex> => {
    if (!SUBJECT.test(subject)) return ok(EMPTY_CONTENT);
    const key = `${account()}|${subject}`;
    const now = d.clock.now();
    let x = cache.get(key);
    if (!x || now - x.at > CONTENT_TTL_MS) {
      x = {
        at: now,
        c: pack()(subject)
          .then(p => (p && Array.isArray(p.chapters) ? contentIndexOf(p.chapters) : EMPTY_CONTENT))
          .catch(() => EMPTY_CONTENT),
      };
      cache.delete(key);
      cache.set(key, x);
      if (cache.size > 24) cache.delete(cache.keys().next().value ?? key);
    }
    return ok(await x.c);
  };
  // the log as the operations read and write it (the learner's events of the account in use)
  const log = d.log;

  // the learner's settings: the log's fold, and a setting of theirs recorded as an event (synced like the rest)
  const settings = {
    get: (key: string): AsyncResult<unknown> => Promise.resolve(ok(d.log.settings()[key])),
    set: (key: string, value: unknown): AsyncResult<{ readonly event: string }> => {
      const r = d.log.record({ type: 'setting.changed', data: { key, value } });
      return Promise.resolve(r.ok ? ok({ event: r.value.id }) : r);
    },
  };
  const proposals = documentRecordStore<DistractorTagProposal>(d.docs);
  const records = createDecisionRecords(documentRecordStore<DecisionRecord>(d.docs));
  const deps = {
    log,
    content,
    settings,
    proposals,
    clock,
    newId: d.newId,
    ...(d.local ? { local: d.local } : {}),
  };
  handleLearnerOperations(bus, deps, () => account());
  handleLearnerLoopOperations(bus, deps);
  handleAgentOperations(bus, { ...deps, records }, () => account());
  return bus;
}

/** What build/learner.js hands over (src/composition/learner-piece.ts). */
export interface LearnerPiece {
  readonly learnerLoopBus: typeof learnerLoopBus;
}

/**
 * The conversation store (docs/CONVERSATIONS.md; formerly engine/convos.js): every LLM interaction of an account — tutor
 * chats in all modes and one-shot AI tasks — kept as canonical noema.conversation/v1 records (../domain/record.ts):
 *
 *   1. the device's document store, collection "convos", key "<account>|<id>" (IndexedDB in the browser, no 5 MB limit);
 *   2. the backup folder, when chosen: conversations/<subject>/<YYYY-MM>/<id>.json + .md and index.json (writeToFolder);
 *   3. the cloud and every backup follow onChange (src/composition/cloud.ts, the backup of src/composition/shell/core.ts).
 *
 * Records are never hard-deleted: a removal writes a tombstone (deleted, no messages), so it reaches the folder and the
 * cloud. A save merges the stored copy's turns this one lacks (another device's branch): nothing either side wrote is lost.
 * Saves of one record run one after the other (a pulled copy and the tutor's new turn at the same time), so each merges
 * with what the one before it wrote, never with a copy read before that write.
 */
import { err, ok, OK_VOID, type AsyncResult, type Result } from '../../../kernel/result.ts';
import { NoemaError } from '../../../kernel/errors.ts';
import type { Clock } from '../../../ports/clock.ts';
import type { Unsubscribe } from '../../../ports/common.ts';
import type { ConversationFolder } from '../../../ports/conversations.ts';
import type { I18n } from '../../../ports/i18n.ts';
import type { DocumentStore, KeyValueStore } from '../../../ports/storage.ts';
import {
  folderIndex,
  folderOf,
  mergeNodes,
  normalizeRecord,
  recordIds,
  recordMarkdown,
  type Json,
  type MarkdownOptions,
  type StoredRecord,
} from '../domain/record.ts';

export interface ConversationStorePorts {
  readonly docs: DocumentStore;
  /** the device's keys: noema1:<account>:meta:convoDirty (the records the folder has not got yet), meta:dirty, the old keys */
  readonly kv: KeyValueStore;
  readonly clock: Clock;
  readonly i18n: I18n;
  /** n random base36 characters (the end of an id) */
  readonly random: (n: number) => string;
  /** the app's name in a record's Markdown ("source") */
  readonly appName: () => string;
  /** a listener that failed (the others still run) */
  readonly listenerFailed: (e: unknown) => void;
}
export interface ListOptions {
  readonly subject?: string | null;
  readonly kinds?: readonly string[] | null;
  readonly includeDeleted?: boolean;
}
export interface PutOptions {
  /** no change event (a copy pulled from the cloud) */
  readonly silent?: boolean;
  /** keep the record's updatedAt (a restore, a pulled copy) */
  readonly keepUpdatedAt?: boolean;
}

const COLLECTION = 'convos';
const P = 'noema1:';

export function createConversationStore(p: ConversationStorePorts) {
  const ids = recordIds(n => p.random(n));
  const listeners = new Set<(account: string, rec: StoredRecord) => void>();
  const key = (acc: string, id: string): string => `${acc}|${id}`;
  const dirtyKey = (acc: string): string => `${P}${acc}:meta:convoDirty`;
  const jget = <T>(k: string, d: T): T => {
    const r = p.kv.get(k);
    if (!r.ok || r.value == null) return d;
    try {
      return JSON.parse(r.value) as T;
    } catch {
      return d; // a value that is not JSON (written by hand): the default, as for a missing key
    }
  };
  const jset = (k: string, v: unknown): Result<void> => p.kv.set(k, JSON.stringify(v));
  const normalize = (r: unknown, defaults?: Json): StoredRecord =>
    normalizeRecord(r, { now: p.clock.now(), ids, ...(defaults ? { defaults } : {}) });

  function markDirty(acc: string, id: string): Result<void> {
    const d = jget<string[]>(dirtyKey(acc), []);
    if (!d.includes(id)) {
      d.push(id);
      const w = jset(dirtyKey(acc), d);
      if (!w.ok) return w;
    }
    return jset(`${P}${acc}:meta:dirty`, p.clock.now());
  }
  async function get(acc: string, id: string): AsyncResult<StoredRecord | null> {
    const r = await p.docs.get<StoredRecord>(COLLECTION, key(acc, id));
    return r.ok ? ok(r.value ?? null) : r;
  }
  async function list(acc: string, o: ListOptions = {}): AsyncResult<StoredRecord[]> {
    const r = await p.docs.list<StoredRecord>(COLLECTION, { prefix: acc + '|' });
    if (!r.ok) return r;
    return ok(
      r.value
        .map(([, v]) => v)
        .filter(
          x =>
            (o.includeDeleted || !x.deleted) &&
            (!o.subject || (x['subject'] as { id?: unknown } | null)?.id === o.subject) &&
            (!o.kinds || o.kinds.includes(x.kind)),
        )
        .sort((a, b) => (a.id < b.id ? -1 : 1)),
    );
  }
  /** the save of each record that runs now (account|id → its end): the next save of that record waits for it */
  const saving = new Map<string, Promise<unknown>>();
  /** Saves (insert or update) → the record as stored. The folder and the cloud follow the change event. */
  async function put(acc: string, input: unknown, o: PutOptions = {}): AsyncResult<StoredRecord> {
    const r = normalize(input),
      k = key(acc, r.id);
    // a save that rejects (a document store that throws) does not stop the next one; its own caller gets the rejection
    const run = (saving.get(k) ?? Promise.resolve()).then(
      () => save(acc, r, o),
      () => save(acc, r, o),
    );
    saving.set(k, run);
    void run
      .finally(() => {
        if (saving.get(k) === run) saving.delete(k);
      })
      .catch(() => undefined); // the rejection is the caller's (returned below); this copy only clears the map
    return run;
  }
  async function save(acc: string, input: StoredRecord, o: PutOptions): AsyncResult<StoredRecord> {
    let r = input,
      silent = !!o.silent,
      keep = !!o.keepUpdatedAt;
    // the turns the stored copy has and this one lacks (another device's branch, pulled meanwhile) stay as branches
    const old = await get(acc, r.id);
    if (!old.ok) return old;
    const merged = mergeNodes(old.value, r);
    if (merged) {
      r = normalize(merged);
      silent = false; // the union goes back to the cloud
      keep = false;
    }
    if (!keep) r.updatedAt = new Date(p.clock.now()).toISOString();
    const w = await p.docs.put(COLLECTION, key(acc, r.id), r);
    if (!w.ok) return w;
    if (!silent) {
      const d = markDirty(acc, r.id);
      if (!d.ok) return d;
      for (const f of [...listeners])
        try {
          f(acc, r);
        } catch (e) {
          p.listenerFailed(e);
        }
    }
    return ok(r);
  }
  async function remove(acc: string, id: string): AsyncResult<StoredRecord | null> {
    const r = await get(acc, id);
    if (!r.ok || !r.value) return r;
    return put(acc, { ...r.value, deleted: true, messages: [] });
  }
  async function clear(acc: string): AsyncResult<void> {
    const r = await p.docs.list<unknown>(COLLECTION, { prefix: acc + '|' });
    if (!r.ok) return r;
    for (const [k] of r.value) {
      const d = await p.docs.delete(COLLECTION, k);
      if (!d.ok) return d;
    }
    return OK_VOID;
  }
  /** One-time import of the conversations older app versions kept in "noema1:<acc>:s:<subject>:convos" → how many. */
  async function migrateLegacy(acc: string, subjects: readonly { id: string; title?: string }[] = []): AsyncResult<number> {
    const flag = `${P}${acc}:meta:convosMigrated`,
      pre = `${P}${acc}:`;
    const done = jget<Record<string, number>>(flag, {});
    const keys = p.kv.keys(pre);
    if (!keys.ok) return keys;
    let n = 0;
    for (const k of keys.value) {
      const sid = /^s:([^:]+):convos$/.exec(k.slice(pre.length))?.[1];
      if (!sid || done[sid]) continue;
      const old = jget<unknown>(k, []);
      const meta = subjects.find(s => s.id === sid) ?? { id: sid, title: sid };
      for (const cv of Array.isArray(old) ? (old as Json[]) : []) {
        if (!Array.isArray(cv['msgs']) || !cv['msgs'].length) continue;
        const rec = normalize({ ...cv, kind: 'tutor' }, { account: { id: acc }, subject: { id: sid, title: meta.title } });
        const have = await get(acc, rec.id);
        if (!have.ok) return have;
        if (have.value) continue;
        const w = await put(acc, rec, { keepUpdatedAt: true });
        if (!w.ok) return w;
        n++;
      }
      done[sid] = p.clock.now();
      const w = jset(flag, done);
      if (!w.ok) return w;
    }
    return ok(n);
  }
  const toMarkdown = (rec: unknown, o?: MarkdownOptions): string => recordMarkdown(rec, p.i18n, o);
  /** Writes the changed (or all) records to <folder>/conversations/<subject>/<YYYY-MM>/<id>.json|.md and refreshes index.json → how many. */
  async function writeToFolder(acc: string, folder: ConversationFolder, o: { readonly all?: boolean } = {}): AsyncResult<number> {
    let wanted: string[];
    if (o.all) {
      const all = await list(acc, { includeDeleted: true });
      if (!all.ok) return all;
      wanted = all.value.map(r => r.id);
    } else wanted = jget<string[]>(dirtyKey(acc), []);
    if (!wanted.length) return ok(0);
    try {
      const root = await folder.dir('conversations');
      let n = 0;
      for (const id of wanted) {
        const r = await get(acc, id);
        if (!r.ok) return r;
        if (!r.value) continue;
        const rec = r.value,
          [subject, month] = folderOf(rec);
        const dir = await (await root.dir(subject)).dir(month);
        await dir.write(`${rec.id}.json`, JSON.stringify(rec, null, 1));
        if (rec.deleted) await dir.remove(`${rec.id}.md`);
        else await dir.write(`${rec.id}.md`, toMarkdown(rec, { appName: p.appName() }));
        n++;
      }
      const all = await list(acc, { includeDeleted: true });
      if (!all.ok) return all;
      await root.write('index.json', JSON.stringify(folderIndex(acc, all.value, p.clock.now()), null, 1));
      const w = jset(
        dirtyKey(acc),
        jget<string[]>(dirtyKey(acc), []).filter(x => !wanted.includes(x)),
      );
      return w.ok ? ok(n) : w;
    } catch (e) {
      return err(new NoemaError('storage.failed', 'the backup folder could not be written', { cause: e }));
    }
  }

  return {
    newId: (at: number = p.clock.now()): string => ids.conversation(at),
    msgId: (at: number = p.clock.now()): string => ids.message(at),
    normalize,
    toMarkdown,
    list,
    get,
    put,
    remove,
    clear,
    migrateLegacy,
    writeToFolder,
    onChange(f: (account: string, rec: StoredRecord) => void): Unsubscribe {
      listeners.add(f);
      return () => {
        listeners.delete(f);
      };
    },
  };
}
export type ConversationStoreService = ReturnType<typeof createConversationStore>;

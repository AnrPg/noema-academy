/**
 * The conversations channel (docs/CONVERSATIONS.md, docs/SYNC.md): the canonical conversation records, one cloud row each.
 * A record changed here is queued by its id and sent with the next push (the newest copy of the record at that time). The
 * queue is kept in the device's keys (noema1:<account>:meta:convoUnsent), so a change survives a reload or a closed tab; an
 * id leaves it only once the cloud took its batch and the record was not changed again meanwhile. Each id carries the mark of
 * its last change; a push clears an id only if its mark is still the one the push read, so neither a change during a send
 * nor a second push at the same time (the page hidden while the loop sends) loses it. Each write reads the stored queue
 * again and joins it, so two tabs of the device never erase each other's ids. A pull
 * (at the start of the app, `pullSince`) brings the records written elsewhere since this device's cursor, and keeps a copy
 * only when it is newer than this device's. The loop's own pulls leave conversations alone: the screens ask for them.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { fromPromise, ok, unwrap, type AsyncResult } from '../../../kernel/result.ts';
import type { ErrorReporter } from '../../../ports/error-reporter.ts';
import type { KeyValueStore } from '../../../ports/storage.ts';
import { deviceKey } from '../domain/kv-keys.ts';
import type { ConversationServer, ConversationStore, SyncChannel, SyncConversation } from './ports.ts';

export interface ConversationsChannelDeps {
  readonly kv: KeyValueStore;
  readonly server: ConversationServer;
  readonly store: ConversationStore;
  /** The clock (ms): a change's mark. */
  readonly now: () => number;
  /** Something waits to be sent (the loop's wait starts). */
  readonly changed: () => void;
  readonly errors: ErrorReporter;
}

export interface ConversationsChannel extends SyncChannel {
  /** A conversation of the account changed here. */
  note(account: string, id: string): void;
  /** Brings the records written elsewhere since this device's cursor → how many were kept here. */
  pullSince(account: string): AsyncResult<number>;
}

/** Records per request. */
const BATCH = 20;

export function createConversationsChannel(d: ConversationsChannelDeps): ConversationsChannel {
  /** the queue of an account whose last write to the device's keys failed (a full storage), id → its change mark: it
      stays here, joined to every read, until a write succeeds */
  const mine = new Map<string, Map<string, number>>();
  let seq = 0;
  const failure = (e: unknown): NoemaError => NoemaError.from(e, 'cloud.unknown');
  const cursorKey = (account: string): string => deviceKey(account, 'meta:convoPulledAt');
  const unsentKey = (account: string): string => deviceKey(account, 'meta:convoUnsent');
  /** A new mark for each change: never reused, so a push that read an older one never clears a newer change. */
  const newMark = (): number => d.now() * 1000 + (++seq % 1000);

  /** The queue in the device's keys, read again each time (another tab of this device writes it too). */
  function stored(account: string): Map<string, number> {
    const q = new Map<string, number>();
    const kept = d.kv.get(unsentKey(account));
    if (kept.ok && kept.value) {
      try {
        const v: unknown = JSON.parse(kept.value);
        if (Array.isArray(v)) {
          for (const id of v) if (typeof id === 'string') q.set(id, 0); // the older form: ids without a mark
        } else if (v && typeof v === 'object') {
          for (const [id, m] of Object.entries(v)) if (typeof m === 'number') q.set(id, m);
        }
      } catch (e) {
        d.errors.report(e, { where: 'sync.convos.queue', severity: 'info' }); // a queue that is not JSON: what this page notes from now on
      }
    } else if (!kept.ok) d.errors.report(kept.error, { where: 'sync.convos.queue', severity: 'warning' });
    return q;
  }
  /** The stored queue joined with this page's (the newer mark of an id wins). */
  function current(account: string): Map<string, number> {
    const q = stored(account);
    for (const [id, m] of mine.get(account) ?? []) if ((q.get(id) ?? -1) < m) q.set(id, m);
    return q;
  }
  /** Read, change, write: what another tab queued meanwhile stays in the stored queue. */
  function update(account: string, f: (q: Map<string, number>) => void): void {
    const q = current(account);
    f(q);
    const w = d.kv.set(unsentKey(account), JSON.stringify(Object.fromEntries(q)));
    if (w.ok) mine.delete(account);
    else {
      // a full storage: the ids stay queued in this page's memory and are sent by its next push
      mine.set(account, q);
      d.errors.report(w.error, { where: 'sync.convos.queue', severity: 'warning' });
    }
  }

  async function push(account: string, keepalive: boolean): Promise<number> {
    const read = current(account); // each id with the mark it had when this push read it
    if (!read.size) return 0;
    d.changed();
    let sent = 0;
    const records: SyncConversation[] = [];
    const gone: string[] = [];
    for (const id of read.keys()) {
      const r = await d.store.get(account, id); // a read that fails stops the push: every id stays queued
      if (r) records.push(r);
      else gone.push(id);
    }
    /** Each id leaves the queue only if it was not changed again since this push read it (by this tab, another tab, or
        while another push of this account ran). */
    const done = (list: readonly string[]): void => {
      update(account, q => {
        for (const id of list) if (q.get(id) === read.get(id)) q.delete(id);
      });
    };
    if (gone.length) done(gone); // nothing to send of a record this device no longer has
    for (let i = 0; i < records.length; i += BATCH) {
      const batch = records.slice(i, i + BATCH);
      unwrap(await d.server.put(batch, { keepalive }));
      done(batch.map(r => r.id));
      sent += batch.length;
    }
    return sent;
  }

  async function pullSince(account: string): Promise<number> {
    const kept = d.kv.get(cursorKey(account));
    let since: string | null = null;
    if (kept.ok && kept.value) {
      try {
        const v: unknown = JSON.parse(kept.value);
        since = typeof v === 'string' ? v : null;
      } catch {
        // a cursor that is not JSON: read everything again (a copy is kept only when it is newer)
        since = null;
      }
    }
    const page = unwrap(await d.server.since(since));
    let n = 0;
    for (const r of page.records) {
      const local = await d.store.get(account, r.id);
      if (!local || Date.parse(r.updatedAt) > Date.parse(local.updatedAt)) {
        await d.store.keep(account, r);
        n++;
      }
    }
    if (page.cursor) d.kv.set(cursorKey(account), JSON.stringify(page.cursor));
    return n;
  }

  return {
    name: 'conversations',
    pending: account => Promise.resolve(ok(current(account).size)),
    pull: () => Promise.resolve(ok([])),
    push: (account, { keepalive }) => fromPromise(push(account, keepalive), failure),
    note(account, id) {
      const mark = newMark();
      update(account, q => q.set(id, mark));
      d.changed();
    },
    pullSince: account => fromPromise(pullSince(account), failure),
  };
}

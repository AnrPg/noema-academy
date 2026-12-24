/**
 * The conversations channel (docs/CONVERSATIONS.md, docs/SYNC.md): the canonical conversation records, one cloud row each.
 * A record changed here is queued by its id and sent with the next push (the newest copy of the record at that time). The
 * queue is kept in the device's keys (noema1:<account>:meta:convoUnsent), so a change survives a reload or a closed tab; an
 * id leaves it only once the cloud took its batch and the record was not changed again meanwhile. A pull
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
  /** the queue of each account as this page knows it (a write of the device's keys that fails still leaves it here) */
  const queues = new Map<string, Set<string>>();
  /** account|id noted again while a push of that account runs: it stays queued (the copy sent may be older than the change) */
  const again = new Set<string>();
  const pushing = new Set<string>();
  const failure = (e: unknown): NoemaError => NoemaError.from(e, 'cloud.unknown');
  const cursorKey = (account: string): string => deviceKey(account, 'meta:convoPulledAt');
  const unsentKey = (account: string): string => deviceKey(account, 'meta:convoUnsent');

  function queue(account: string): Set<string> {
    let q = queues.get(account);
    if (!q) {
      q = new Set<string>();
      const kept = d.kv.get(unsentKey(account));
      if (kept.ok && kept.value) {
        try {
          const v: unknown = JSON.parse(kept.value);
          if (Array.isArray(v)) for (const id of v) if (typeof id === 'string') q.add(id);
        } catch (e) {
          d.errors.report(e, { where: 'sync.convos.queue', severity: 'info' }); // a queue that is not JSON: what this page notes from now on
        }
      } else if (!kept.ok) d.errors.report(kept.error, { where: 'sync.convos.queue', severity: 'warning' });
      queues.set(account, q);
    }
    return q;
  }
  function save(account: string, q: Set<string>): void {
    const w = d.kv.set(unsentKey(account), JSON.stringify([...q]));
    // a full storage: the ids stay queued in this page's memory and are sent by its next push
    if (!w.ok) d.errors.report(w.error, { where: 'sync.convos.queue', severity: 'warning' });
  }

  async function push(account: string, keepalive: boolean): Promise<number> {
    const q = queue(account),
      ids = [...q];
    if (!ids.length) return 0;
    pushing.add(account);
    d.changed();
    let sent = 0;
    try {
      const records: SyncConversation[] = [];
      const gone: string[] = [];
      for (const id of ids) {
        const r = await d.store.get(account, id); // a read that fails stops the push: every id stays queued
        if (r) records.push(r);
        else gone.push(id);
      }
      const done = (list: readonly string[]): void => {
        for (const id of list) if (!again.has(`${account}|${id}`)) q.delete(id);
        save(account, q);
      };
      if (gone.length) done(gone); // nothing to send of a record this device no longer has
      for (let i = 0; i < records.length; i += BATCH) {
        const batch = records.slice(i, i + BATCH);
        unwrap(await d.server.put(batch, { keepalive }));
        done(batch.map(r => r.id));
        sent += batch.length;
      }
      return sent;
    } finally {
      pushing.delete(account);
      for (const id of ids) again.delete(`${account}|${id}`);
    }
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
    pending: account => Promise.resolve(ok(queue(account).size)),
    pull: () => Promise.resolve(ok([])),
    push: (account, { keepalive }) => fromPromise(push(account, keepalive), failure),
    note(account, id) {
      const q = queue(account);
      if (pushing.has(account)) again.add(`${account}|${id}`);
      if (!q.has(id)) {
        q.add(id);
        save(account, q);
      }
      d.changed();
    },
    pullSince: account => fromPromise(pullSince(account), failure),
  };
}

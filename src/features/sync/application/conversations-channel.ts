/**
 * The conversations channel (docs/CONVERSATIONS.md, docs/SYNC.md): the canonical conversation records, one cloud row each.
 * A record changed here is queued by its id and sent with the next push (the newest copy of the record at that time); a pull
 * (at the start of the app, `pullSince`) brings the records written elsewhere since this device's cursor, and keeps a copy
 * only when it is newer than this device's. The loop's own pulls leave conversations alone: the screens ask for them.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { fromPromise, ok, unwrap, type AsyncResult } from '../../../kernel/result.ts';
import type { KeyValueStore } from '../../../ports/storage.ts';
import { deviceKey } from '../domain/kv-keys.ts';
import type { ConversationServer, ConversationStore, SyncChannel, SyncConversation } from './ports.ts';

export interface ConversationsChannelDeps {
  readonly kv: KeyValueStore;
  readonly server: ConversationServer;
  readonly store: ConversationStore;
  /** Something waits to be sent (the loop's wait starts). */
  readonly changed: () => void;
}

export interface ConversationsChannel extends SyncChannel {
  /** A conversation changed here. */
  note(id: string): void;
  /** Brings the records written elsewhere since this device's cursor → how many were kept here. */
  pullSince(account: string): AsyncResult<number>;
}

/** Records per request. */
const BATCH = 20;

export function createConversationsChannel(d: ConversationsChannelDeps): ConversationsChannel {
  const pending = new Set<string>();
  const failure = (e: unknown): NoemaError => NoemaError.from(e, 'cloud.unknown');
  const cursorKey = (account: string): string => deviceKey(account, 'meta:convoPulledAt');

  async function push(account: string, keepalive: boolean): Promise<number> {
    const ids = [...pending];
    if (!ids.length) return 0;
    pending.clear();
    d.changed();
    const records: SyncConversation[] = [];
    for (const id of ids) {
      const r = await d.store.get(account, id);
      if (r) records.push(r);
    }
    try {
      for (let i = 0; i < records.length; i += BATCH) unwrap(await d.server.put(records.slice(i, i + BATCH), { keepalive }));
      return records.length;
    } catch (e) {
      for (const id of ids) pending.add(id); // sent again next time
      throw e;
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
    pending: () => Promise.resolve(ok(pending.size)),
    pull: () => Promise.resolve(ok([])),
    push: (account, { keepalive }) => fromPromise(push(account, keepalive), failure),
    note(id) {
      pending.add(id);
      d.changed();
    },
    pullSince: account => fromPromise(pullSince(account), failure),
  };
}

/** The decision-record store over the document store (collection `records`, key `<account>|<id>`; ids sort by time). */
import { ok, type AsyncResult } from '../../kernel/result.ts';
import type { DecisionRecordStore, RecordQuery } from '../../ports/records.ts';
import type { DocumentStore } from '../../ports/storage.ts';

export const RECORDS_COLLECTION = 'records';

export function documentRecordStore<
  R extends { readonly id: string; readonly at: string; readonly account: string; readonly agent?: { readonly id: string } },
>(docs: DocumentStore): DecisionRecordStore<R> {
  return {
    insert: r =>
      docs.transaction([RECORDS_COLLECTION], 'readwrite', async tx => {
        const key = `${r.account}|${r.id}`;
        const had = await tx.get<R>(RECORDS_COLLECTION, key);
        if (had) return had;
        await tx.put(RECORDS_COLLECTION, key, r);
        return r;
      }),
    update: (account, id, change) =>
      docs.transaction([RECORDS_COLLECTION], 'readwrite', async tx => {
        const key = `${account}|${id}`;
        const had = await tx.get<R>(RECORDS_COLLECTION, key);
        if (!had) return undefined;
        const next = change(had);
        await tx.put(RECORDS_COLLECTION, key, next);
        return next;
      }),
    get: (account, id) => docs.get<R>(RECORDS_COLLECTION, `${account}|${id}`),
    async list(account: string, q: RecordQuery = {}): AsyncResult<readonly R[]> {
      const all = await docs.list<R>(RECORDS_COLLECTION, { prefix: `${account}|` });
      if (!all.ok) return all;
      const rows = all.value
        .map(([, r]) => r)
        .filter(r => (!q.agent || r.agent?.id === q.agent) && (!q.since || r.at >= q.since))
        .reverse();
      return ok(rows.slice(0, q.limit ?? rows.length));
    },
  };
}

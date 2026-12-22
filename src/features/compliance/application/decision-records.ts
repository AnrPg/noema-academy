/**
 * The decision records of the account in use (docs/adr/024): record (the governor writes one per decision), override (a
 * human changes a decision: the record keeps both), and the operation agents.get_decision_record.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../../kernel/result.ts';
import type { DecisionRecordStore } from '../../../ports/records.ts';
import { explain, makeRecord, withOverride, type DecisionRecord, type Override, type RecordDraft } from '../domain/decision-record.ts';

export interface DecisionRecords {
  record(draft: RecordDraft): AsyncResult<DecisionRecord>;
  get(account: string, id: string): AsyncResult<DecisionRecord>;
  override(account: string, id: string, o: Override): AsyncResult<DecisionRecord>;
  /** newest first; `since` keeps the records at or after an RFC 3339 time */
  list(account: string, agent?: string, limit?: number, since?: string): AsyncResult<readonly DecisionRecord[]>;
}

export function createDecisionRecords(store: DecisionRecordStore<DecisionRecord>): DecisionRecords {
  const get = async (account: string, id: string): AsyncResult<DecisionRecord> => {
    const r = await store.get(account, id);
    if (!r.ok) return r;
    return r.value ? ok(r.value) : err(new NoemaError('records.not_found', `no decision record ${id}`, { params: { id } }));
  };
  return {
    async record(draft) {
      // the record's id comes from its content: recording the same draft again returns the kept record, overrides included
      return store.insert(makeRecord(draft));
    },
    get,
    async override(account, id, o) {
      const r = await store.update(account, id, rec => withOverride(rec, o));
      if (!r.ok) return r;
      return r.value ? ok(r.value) : err(new NoemaError('records.not_found', `no decision record ${id}`, { params: { id } }));
    },
    list: (account, agent, limit, since) =>
      store.list(account, { ...(agent ? { agent } : {}), ...(limit ? { limit } : {}), ...(since ? { since } : {}) }),
  };
}

/** agents.get_decision_record on a bus: the record and its explanation lines (i18n keys) for the learner. */
export function handleRecordOperations(
  bus: {
    handle(
      name: string,
      h: (input: never, ctx: { readonly principal: { readonly id: string } }) => AsyncResult<{ readonly data: unknown }>,
    ): void;
  },
  records: DecisionRecords,
  accountOf: (principalId: string) => string,
): void {
  bus.handle('agents.get_decision_record', async (input: { id: string }, ctx) => {
    const r = await records.get(accountOf(ctx.principal.id), input.id);
    return r.ok ? ok({ data: { record: { ...r.value, explanation: explain(r.value) } } }) : r;
  });
}

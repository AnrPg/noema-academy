/**
 * ShareStore over cloud/sql/institutions/009_share.sql (plan E1-SHARE). It runs in the tenancy transaction, which names
 * the person; row-level security decides what that person reads and writes. Statements are parameterised.
 */
import {
  onceEach,
  type ShareableType,
  type ShareContract,
  type SharedEvent,
  type ShareDetail,
  type ShareStatus,
} from '../../contracts/share.ts';
import type { ShareStore, ShareTotals } from '../../ports/share.ts';
import type { SqlClient } from '../../ports/sql.ts';

interface ContractRow {
  id: string;
  tenant_id: string;
  enrolment_id: string;
  person_id: string;
  class_id: string | null;
  subjects: string[];
  types: ShareableType[];
  detail: ShareDetail;
  from_ms: number | string;
  until_ms: number | string | null;
  status: ShareStatus;
  proposed_by: string;
  proposed_at: number | string;
  accepted_at: number | string | null;
  ended_by: string | null;
  ended_at: number | string | null;
}
const num = (v: number | string | null): number | null => (v === null ? null : Number(v));
const contractOf = (r: ContractRow): ShareContract => ({
  id: r.id,
  tenantId: r.tenant_id,
  enrolmentId: r.enrolment_id,
  personId: r.person_id,
  classId: r.class_id,
  subjects: r.subjects,
  types: r.types,
  detail: r.detail,
  from: Number(r.from_ms),
  until: num(r.until_ms),
  status: r.status,
  proposedBy: r.proposed_by,
  proposedAt: Number(r.proposed_at),
  acceptedAt: num(r.accepted_at),
  endedBy: r.ended_by,
  endedAt: num(r.ended_at),
});
const CONTRACT =
  'id, tenant_id, enrolment_id, person_id, class_id, subjects, types, detail, from_ms, until_ms, status, proposed_by, proposed_at, accepted_at, ended_by, ended_at';

export interface EventRow {
  tenant_id: string;
  contract_id: string;
  enrolment_id: string;
  person_id: string;
  class_id: string | null;
  event_id: string;
  type: ShareableType;
  subject: string | null;
  item: string | null;
  day: string;
  hlc: string;
  detail: ShareDetail;
  data: Record<string, unknown>;
  received_at: number | string;
}
export const eventOf = (r: EventRow): SharedEvent => ({
  tenantId: r.tenant_id,
  contractId: r.contract_id,
  enrolmentId: r.enrolment_id,
  personId: r.person_id,
  classId: r.class_id,
  eventId: r.event_id,
  type: r.type,
  subject: r.subject,
  item: r.item,
  day: r.day,
  hlc: r.hlc,
  detail: r.detail,
  data: r.data,
  receivedAt: Number(r.received_at),
});
export const EVENT =
  'tenant_id, contract_id, enrolment_id, person_id, class_id, event_id, type, subject, item, day, hlc, detail, data, received_at';
/** the columns of EVENT with their types, for a batch read from JSON (jsonb_to_recordset) */
const RECORD =
  'tenant_id text, contract_id text, enrolment_id text, person_id text, class_id text, event_id text, type text, subject text, item text, day text, hlc text, detail text, data jsonb, received_at bigint';

export function pgShareStore(tx: SqlClient): ShareStore {
  return {
    async propose(c) {
      await tx.query(
        `insert into inst.share_contracts (id, tenant_id, enrolment_id, person_id, class_id, subjects, types, detail, from_ms,
                                           until_ms, status, proposed_by, proposed_at)
         values ($1, $2, $3, $4, $5, $6::text[], $7::text[], $8, $9, $10, 'proposed', $11, $12)`,
        [
          c.id,
          c.tenantId,
          c.enrolmentId,
          c.personId,
          c.classId,
          c.subjects,
          c.types,
          c.detail,
          c.from,
          c.until,
          c.proposedBy,
          c.proposedAt,
        ],
      );
    },
    async contract(id, lock = false) {
      const rows = await tx.query<ContractRow>(`select ${CONTRACT} from inst.share_contracts where id = $1${lock ? ' for share' : ''}`, [
        id,
      ]);
      return rows[0] ? contractOf(rows[0]) : null;
    },
    async contracts(tenantId, enrolmentId) {
      const rows = await tx.query<ContractRow>(
        `select ${CONTRACT} from inst.share_contracts where tenant_id = $1 and enrolment_id = $2 order by proposed_at desc, id desc`,
        [tenantId, enrolmentId],
      );
      return rows.map(contractOf);
    },
    async mine(tenantId) {
      const rows = await tx.query<ContractRow>(
        `select ${CONTRACT} from inst.share_contracts where tenant_id = $1 and person_id = inst.current_person()
          order by proposed_at desc, id desc`,
        [tenantId],
      );
      return rows.map(contractOf);
    },
    async setStatus(id, from, to, at) {
      const rows = await tx.query<{ id: string }>(
        `update inst.share_contracts
            set status = $3,
                accepted_at = case when $3 = 'accepted' then $4::bigint else accepted_at end,
                ended_at = case when $3 in ('declined', 'ended') then $4::bigint else ended_at end,
                ended_by = case when $3 in ('declined', 'ended') then inst.current_person() else ended_by end
          where id = $1 and status = $2 returning id`,
        [id, from, to, at],
      );
      return rows.length === 1;
    },
    async receive(events) {
      // one statement per kind of row, each for the whole batch (S2-16), never one per event; an event id twice in the
      // batch counts once (an insert … on conflict do update may touch a row only once)
      const once = onceEach(events);
      let kept = 0;
      for (const detail of ['raw', 'aggregate'] as const) {
        const rows = once.filter(e => e.detail === detail);
        if (rows.length === 0) continue;
        const out = await tx.query<{ event_id: string }>(
          `insert into inst.shared_events (${EVENT})
           select x.tenant_id, x.contract_id, x.enrolment_id, x.person_id, x.class_id, x.event_id, x.type, x.subject, x.item,
                  x.day, x.hlc, x.detail, x.data, x.received_at
             from jsonb_to_recordset(($1::text)::jsonb) as x(${RECORD})
           on conflict (contract_id, event_id) ${
             detail === 'aggregate'
               ? // a daily total: the newer total of its day; an older one delivered late changes nothing (S2-18)
                 `do update set data = excluded.data, hlc = excluded.hlc, received_at = excluded.received_at
                  where inst.shared_events.detail = 'aggregate' and inst.shared_events.data is distinct from excluded.data
                    and excluded.hlc >= inst.shared_events.hlc`
               : 'do nothing'
           }
           returning event_id`,
          [
            JSON.stringify(
              rows.map(e => ({
                tenant_id: e.tenantId,
                contract_id: e.contractId,
                enrolment_id: e.enrolmentId,
                person_id: e.personId,
                class_id: e.classId,
                event_id: e.eventId,
                type: e.type,
                subject: e.subject,
                item: e.item,
                day: e.day,
                hlc: e.hlc,
                detail: e.detail,
                data: e.data,
                received_at: e.receivedAt,
              })),
            ),
          ],
        );
        kept += out.length;
      }
      return kept;
    },
    async events(contractId, after, limit) {
      const rows = await tx.query<EventRow>(
        `select ${EVENT} from inst.shared_events
          where contract_id = $1 and ($2::text is null or (hlc, event_id) > ($2::text, $3::text))
          order by hlc, event_id limit $4`,
        [contractId, after?.hlc ?? null, after?.eventId ?? null, limit],
      );
      return rows.map(eventOf);
    },
    async totals(contractId) {
      const rows = await tx.query<{ type: string; n: number | string; last: number | string }>(
        `select type, count(*) as n, max(received_at) as last from inst.shared_events where contract_id = $1 group by type order by type`,
        [contractId],
      );
      return rows.map((r): ShareTotals => ({ type: r.type, count: Number(r.n), lastAt: Number(r.last) }));
    },
    async totalsOf(contractIds) {
      const out = new Map<string, ShareTotals[]>();
      if (contractIds.length === 0) return out;
      const rows = await tx.query<{ contract_id: string; type: string; n: number | string; last: number | string }>(
        `select contract_id, type, count(*) as n, max(received_at) as last from inst.shared_events
          where contract_id = any ($1::text[]) group by contract_id, type order by contract_id, type`,
        [[...new Set(contractIds)]],
      );
      for (const r of rows) {
        const list = out.get(r.contract_id) ?? [];
        list.push({ type: r.type, count: Number(r.n), lastAt: Number(r.last) });
        out.set(r.contract_id, list);
      }
      return out;
    },
    async writable(tenantId) {
      const rows = await tx.query<{ ok: boolean }>('select inst.class_write_allowed($1) as ok', [tenantId]);
      return rows[0]?.ok === true;
    },
  };
}

/**
 * ShareStore over cloud/sql/institutions/009_share.sql (plan E1-SHARE). It runs in the tenancy transaction, which names
 * the person; row-level security decides what that person reads and writes. Statements are parameterised.
 */
import type { ShareableType, ShareContract, SharedEvent, ShareDetail, ShareStatus } from '../../contracts/share.ts';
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
      let kept = 0;
      for (const e of events) {
        const rows = await tx.query<{ event_id: string }>(
          `insert into inst.shared_events (${EVENT})
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, ($13::text)::jsonb, $14)
           on conflict (contract_id, event_id) ${
             e.detail === 'aggregate'
               ? `do update set data = excluded.data, hlc = excluded.hlc, received_at = excluded.received_at
                  where inst.shared_events.detail = 'aggregate' and inst.shared_events.data is distinct from excluded.data`
               : 'do nothing'
           }
           returning event_id`,
          [
            e.tenantId,
            e.contractId,
            e.enrolmentId,
            e.personId,
            e.classId,
            e.eventId,
            e.type,
            e.subject,
            e.item,
            e.day,
            e.hlc,
            e.detail,
            JSON.stringify(e.data),
            e.receivedAt,
          ],
        );
        kept += rows.length;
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
    async writable(tenantId) {
      const rows = await tx.query<{ ok: boolean }>('select inst.class_write_allowed($1) as ok', [tenantId]);
      return rows[0]?.ok === true;
    },
  };
}

/**
 * ClassInsightStore over cloud/sql/institutions/024_class_insight.sql (plan LX-CLASS part 1, docs/adr/047), in the
 * tenancy transaction (row-level security names the person: the shared answers are read as the share contracts let them
 * be; the trigger keeps a plan's learners in its class). Statements are parameterised.
 */
import type { Reteach } from '../../contracts/insight.ts';
import type { ClassInsightStore } from '../../ports/insight.ts';
import type { SqlClient } from '../../ports/sql.ts';
import { EVENT, eventOf, type EventRow } from './share.ts';

interface ReteachRow {
  id: string;
  tenant_id: string;
  class_id: string;
  title: string;
  subject: string | null;
  item: string | null;
  choice: string | null;
  misconception: string | null;
  failure: string | null;
  learners: string[];
  planned_for: number | string | null;
  made_by: string;
  made_at: number | string;
}
const reteachOf = (r: ReteachRow): Reteach => ({
  id: r.id,
  tenantId: r.tenant_id,
  classId: r.class_id,
  title: r.title,
  subject: r.subject,
  item: r.item,
  choice: r.choice,
  misconception: r.misconception,
  failure: r.failure,
  learners: r.learners,
  plannedFor: r.planned_for === null ? null : Number(r.planned_for),
  madeBy: r.made_by,
  madeAt: Number(r.made_at),
});
const RETEACH = 'id, tenant_id, class_id, title, subject, item, choice, misconception, failure, learners, planned_for, made_by, made_at';

export function pgInsightStore(tx: SqlClient): ClassInsightStore {
  return {
    async answers(tenantId, classId, q) {
      // the newest rows first (the limit keeps them), handed back oldest first; a subject names itself or a Roadmap's
      // subjects by prefix (compared whole: "_" in a subject is no pattern)
      const rows = await tx.query<EventRow>(
        `select * from (
           select ${EVENT} from inst.shared_events
            where tenant_id = $1 and class_id = $2 and type = 'answer.given'
              and ($3::text is null or subject = $3 or left(subject, length($3) + 1) in ($3 || '-', $3 || ':'))
              and ($4::bigint is null or hlc >= lpad(($4::bigint)::text, 15, '0'))
              and ($6::bigint is null or hlc < lpad(($6::bigint)::text, 15, '0'))
            order by hlc desc, event_id desc limit $5
         ) x order by hlc, event_id`,
        [tenantId, classId, q.subject, q.from, q.limit, q.to ?? null],
      );
      return rows.map(eventOf);
    },
    async addReteach(r) {
      await tx.query(
        `insert into inst.class_reteach (${RETEACH})
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::text[], $11, $12, $13)`,
        [
          r.id,
          r.tenantId,
          r.classId,
          r.title,
          r.subject,
          r.item,
          r.choice,
          r.misconception,
          r.failure,
          r.learners,
          r.plannedFor,
          r.madeBy,
          r.madeAt,
        ],
      );
    },
    async reteaches(tenantId, classId, limit) {
      const rows = await tx.query<ReteachRow>(
        `select ${RETEACH} from inst.class_reteach where tenant_id = $1 and class_id = $2 order by made_at desc, id desc limit $3`,
        [tenantId, classId, limit],
      );
      return rows.map(reteachOf);
    },
  };
}

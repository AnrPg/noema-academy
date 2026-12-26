/**
 * WorkloadStore over cloud/sql/institutions/050_workload.sql (plan S1-ASG, docs/adr/086). It runs in the tenancy
 * transaction, which names the person; row-level security decides what that person reads and writes, the triggers
 * refuse a limit above one higher up (limit_raises), a check of work not handed in, a second open check and a state
 * that does not follow; the load across classes comes from inst.learner_load. Statements are parameterised.
 */
import type { WorkKind } from '../../contracts/assignments.ts';
import type {
  LimitScope,
  LoadEntry,
  LoadMeasure,
  LoadOverride,
  OralCheck,
  OralCheckState,
  OralOutcome,
  UnitLoadLimits,
} from '../../contracts/workload.ts';
import type { SqlClient } from '../../ports/sql.ts';
import type { WorkloadStore } from '../../ports/workload.ts';

type Ms = number | string;
const n = (v: Ms): number => Number(v);
const nn = (v: Ms | null): number | null => (v === null ? null : Number(v));

interface LimitRow {
  tenant_id: string;
  unit_id: string;
  scope: LimitScope;
  minutes_per_day: number | null;
  minutes_per_week: number | null;
  tests_per_day: number | null;
  tests_per_week: number | null;
  set_by: string;
  set_at: Ms;
}
const LIMIT = 'tenant_id, unit_id, scope, minutes_per_day, minutes_per_week, tests_per_day, tests_per_week, set_by, set_at';
const limitOf = (r: LimitRow): UnitLoadLimits => ({
  tenantId: r.tenant_id,
  unitId: r.unit_id,
  scope: r.scope,
  limits: {
    minutesPerDay: r.minutes_per_day,
    minutesPerWeek: r.minutes_per_week,
    testsPerDay: r.tests_per_day,
    testsPerWeek: r.tests_per_week,
  },
  setBy: r.set_by,
  setAt: n(r.set_at),
});

interface OverrideRow {
  assignment_id: string;
  tenant_id: string;
  class_id: string;
  published_by: string;
  published_at: Ms;
  learners: number;
  days: string[];
  measures: LoadMeasure[];
}
const OVERRIDE = 'assignment_id, tenant_id, class_id, published_by, published_at, learners, days, measures';

interface CheckRow {
  id: string;
  tenant_id: string;
  class_id: string;
  assignment_id: string;
  submission_id: string;
  learner_id: string;
  state: OralCheckState;
  reason: string;
  requested_by: string;
  requested_at: Ms;
  scheduled_at: Ms | null;
  minutes: number | null;
  place: string | null;
  scheduled_by: string | null;
  notes: string | null;
  outcome: OralOutcome | null;
  outcome_reason: string | null;
  recorded_by: string | null;
  recorded_at: Ms | null;
  cancelled_by: string | null;
  cancelled_at: Ms | null;
  revision: number;
}
const CHECK =
  'id, tenant_id, class_id, assignment_id, submission_id, learner_id, state, reason, requested_by, requested_at, scheduled_at, minutes, place, scheduled_by, notes, outcome, outcome_reason, recorded_by, recorded_at, cancelled_by, cancelled_at, revision';
const checkOf = (r: CheckRow): OralCheck => ({
  id: r.id,
  tenantId: r.tenant_id,
  classId: r.class_id,
  assignmentId: r.assignment_id,
  submissionId: r.submission_id,
  learnerId: r.learner_id,
  state: r.state,
  reason: r.reason,
  requestedBy: r.requested_by,
  requestedAt: n(r.requested_at),
  scheduledAt: nn(r.scheduled_at),
  minutes: r.minutes,
  place: r.place,
  scheduledBy: r.scheduled_by,
  notes: r.notes,
  outcome: r.outcome,
  outcomeReason: r.outcome_reason,
  recordedBy: r.recorded_by,
  recordedAt: nn(r.recorded_at),
  cancelledBy: r.cancelled_by,
  cancelledAt: nn(r.cancelled_at),
  revision: r.revision,
});

/** a JSON list as text[] */
const list = (i: number): string => `array(select jsonb_array_elements_text(($${String(i)}::text)::jsonb))`;

export function pgWorkloadStore(tx: SqlClient): WorkloadStore {
  return {
    async limits(tenantId) {
      const rows = await tx.query<LimitRow>(`select ${LIMIT} from inst.load_limits where tenant_id = $1 order by unit_id, scope`, [
        tenantId,
      ]);
      return rows.map(limitOf);
    },
    async saveLimits(l) {
      await tx.query(
        `insert into inst.load_limits (${LIMIT}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         on conflict (unit_id, scope) do update
           set minutes_per_day = excluded.minutes_per_day, minutes_per_week = excluded.minutes_per_week,
               tests_per_day = excluded.tests_per_day, tests_per_week = excluded.tests_per_week,
               set_by = excluded.set_by, set_at = excluded.set_at`,
        [
          l.tenantId,
          l.unitId,
          l.scope,
          l.limits.minutesPerDay,
          l.limits.minutesPerWeek,
          l.limits.testsPerDay,
          l.limits.testsPerWeek,
          l.setBy,
          l.setAt,
        ],
      );
    },
    async clearLimits(tenantId, unitId, scope) {
      const rows = await tx.query<{ unit_id: string }>(
        'delete from inst.load_limits where tenant_id = $1 and unit_id = $2 and scope = $3 returning unit_id',
        [tenantId, unitId, scope],
      );
      return rows.length === 1;
    },
    async loadOf(tenantId, learnerIds, from, to) {
      if (!learnerIds.length) return [];
      const rows = await tx.query<{
        learner_id: string;
        assignment_id: string;
        class_id: string;
        due_at: Ms;
        minutes: number | null;
        work_kind: WorkKind;
      }>(`select learner_id, assignment_id, class_id, due_at, minutes, work_kind from inst.learner_load($1, ${list(2)}, $3, $4)`, [
        tenantId,
        JSON.stringify(learnerIds),
        from,
        to,
      ]);
      return rows.map((r): LoadEntry => ({
        learnerId: r.learner_id,
        assignmentId: r.assignment_id,
        classId: r.class_id,
        dueAt: n(r.due_at),
        minutes: r.minutes,
        kind: r.work_kind,
      }));
    },
    async recordOverride(o) {
      await tx.query(`insert into inst.load_overrides (${OVERRIDE}) values ($1, $2, $3, $4, $5, $6, ${list(7)}, ${list(8)})`, [
        o.assignmentId,
        o.tenantId,
        o.classId,
        o.publishedBy,
        o.publishedAt,
        o.learners,
        JSON.stringify(o.days),
        JSON.stringify(o.measures),
      ]);
    },
    async overrides(tenantId, from, to) {
      const rows = await tx.query<OverrideRow>(
        `select ${OVERRIDE} from inst.load_overrides where tenant_id = $1 and published_at >= $2 and published_at < $3
          order by published_at, assignment_id`,
        [tenantId, from, to],
      );
      return rows.map((r): LoadOverride => ({
        tenantId: r.tenant_id,
        classId: r.class_id,
        assignmentId: r.assignment_id,
        publishedBy: r.published_by,
        publishedAt: n(r.published_at),
        learners: r.learners,
        days: r.days,
        measures: r.measures,
      }));
    },
    async addOralCheck(c) {
      await tx.query(
        `insert into inst.oral_checks (id, tenant_id, class_id, assignment_id, submission_id, learner_id, state, reason, requested_by, requested_at, revision)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          c.id,
          c.tenantId,
          c.classId,
          c.assignmentId,
          c.submissionId,
          c.learnerId,
          c.state,
          c.reason,
          c.requestedBy,
          c.requestedAt,
          c.revision,
        ],
      );
    },
    async oralCheck(tenantId, id) {
      const rows = await tx.query<CheckRow>(`select ${CHECK} from inst.oral_checks where tenant_id = $1 and id = $2`, [tenantId, id]);
      return rows[0] ? checkOf(rows[0]) : null;
    },
    async oralChecks(tenantId, q) {
      const rows = await tx.query<CheckRow>(
        `select ${CHECK} from inst.oral_checks
          where tenant_id = $1 and ($2::text is null or class_id = $2) and ($3::text is null or learner_id = $3)
            and ($4::text is null or state = any (${list(4)}))
          order by requested_at desc, id`,
        [tenantId, q.classId ?? null, q.learnerId ?? null, q.states ? JSON.stringify(q.states) : null],
      );
      return rows.map(checkOf);
    },
    async saveOralCheck(c, expected) {
      const rows = await tx.query<{ id: string }>(
        `update inst.oral_checks
            set state = $3, scheduled_at = $4, minutes = $5, place = $6, scheduled_by = $7, notes = $8, outcome = $9,
                outcome_reason = $10, recorded_by = $11, recorded_at = $12, cancelled_by = $13, cancelled_at = $14,
                revision = $15 + 1
          where tenant_id = $1 and id = $2 and revision = $15
          returning id`,
        [
          c.tenantId,
          c.id,
          c.state,
          c.scheduledAt,
          c.minutes,
          c.place,
          c.scheduledBy,
          c.notes,
          c.outcome,
          c.outcomeReason,
          c.recordedBy,
          c.recordedAt,
          c.cancelledBy,
          c.cancelledAt,
          expected,
        ],
      );
      return rows.length === 1;
    },
  };
}

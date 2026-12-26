/**
 * TeacherReflectionStore over cloud/sql/institutions/061_tdev_reflection.sql (plan TD1-SIM, docs/adr/099), in the tenancy
 * transaction (row-level security names the person: their own reflections and suggestions only; the triggers keep a
 * reflection's teacher, lesson and plan and a suggestion's proposal). Statements are parameterised.
 */
import type {
  AdvisorDecision,
  AdvisorSuggestion,
  Reflection,
  ReflectionNext,
  ReflectionWent,
  TrainingPattern,
} from '../../contracts/tdev-reflection.ts';
import type { TeacherReflectionStore } from '../../ports/tdev-reflection.ts';
import type { SqlClient } from '../../ports/sql.ts';

interface ReflectionRow {
  id: string;
  tenant_id: string;
  person_id: string;
  class_id: string | null;
  lesson_id: string | null;
  plan_id: string | null;
  taught_at: number | string;
  subject: string | null;
  terms: string[];
  went: string;
  next_time: string;
  note: string | null;
  created_at: number | string;
  updated_at: number | string;
  revision: number;
}
interface SuggestionRow {
  id: string;
  tenant_id: string;
  person_id: string;
  week: string;
  week_start: number | string;
  pattern: string;
  term: string;
  axis: string;
  scenario_id: string;
  evidence_size: number;
  evidence_classes: number;
  evidence_ids: string[];
  engine_version: string;
  decision: AdvisorDecision;
  outcome_value: number | null;
  outcome_at: number | string | null;
  created_at: number | string;
}

const REFLECTION =
  'id, tenant_id, person_id, class_id, lesson_id, plan_id, taught_at, subject, terms, went, next_time, note, created_at, updated_at, revision';
const SUGGESTION =
  'id, tenant_id, person_id, week, week_start, pattern, term, axis, scenario_id, evidence_size, evidence_classes, evidence_ids, engine_version, decision, outcome_value, outcome_at, created_at';

const reflectionOf = (r: ReflectionRow): Reflection => ({
  id: r.id,
  tenantId: r.tenant_id,
  personId: r.person_id,
  classId: r.class_id,
  lessonId: r.lesson_id,
  planId: r.plan_id,
  taughtAt: Number(r.taught_at),
  subject: r.subject,
  terms: r.terms,
  went: r.went as ReflectionWent,
  next: r.next_time as ReflectionNext,
  note: r.note,
  createdAt: Number(r.created_at),
  updatedAt: Number(r.updated_at),
  revision: r.revision,
});
const suggestionOf = (r: SuggestionRow): AdvisorSuggestion => ({
  id: r.id,
  tenantId: r.tenant_id,
  personId: r.person_id,
  week: r.week,
  weekStart: Number(r.week_start),
  pattern: r.pattern as TrainingPattern,
  term: r.term,
  axis: r.axis,
  scenarioId: r.scenario_id,
  evidence: { size: r.evidence_size, classes: r.evidence_classes },
  evidenceIds: r.evidence_ids,
  engineVersion: r.engine_version,
  decision: r.decision,
  outcome: r.outcome_value === null || r.outcome_at === null ? null : { value: r.outcome_value === 1 ? 1 : 0, at: Number(r.outcome_at) },
  createdAt: Number(r.created_at),
});

export function pgReflectionStore(tx: SqlClient): TeacherReflectionStore {
  return {
    async saveReflection(r, expected) {
      if (expected === 0) {
        const rows = await tx.query<{ id: string }>(
          `insert into inst.tdev_reflections (${REFLECTION})
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9::text[], $10, $11, $12, $13, $14, $15)
           on conflict do nothing returning id`,
          [
            r.id,
            r.tenantId,
            r.personId,
            r.classId,
            r.lessonId,
            r.planId,
            r.taughtAt,
            r.subject,
            r.terms,
            r.went,
            r.next,
            r.note,
            r.createdAt,
            r.updatedAt,
            r.revision,
          ],
        );
        return rows.length === 1;
      }
      // every kept column is written, so the trigger (061) refuses a reflection that would change its teacher or lesson
      const rows = await tx.query<{ id: string }>(
        `update inst.tdev_reflections
            set taught_at = $2, subject = $3, terms = $4::text[], went = $5, next_time = $6, note = $7, updated_at = $8,
                revision = $9, person_id = $11, class_id = $12, lesson_id = $13, plan_id = $14, created_at = $15
          where id = $1 and revision = $10 returning id`,
        [
          r.id,
          r.taughtAt,
          r.subject,
          r.terms,
          r.went,
          r.next,
          r.note,
          r.updatedAt,
          r.revision,
          expected,
          r.personId,
          r.classId,
          r.lessonId,
          r.planId,
          r.createdAt,
        ],
      );
      return rows.length === 1;
    },
    async reflection(id) {
      const rows = await tx.query<ReflectionRow>(`select ${REFLECTION} from inst.tdev_reflections where id = $1`, [id]);
      return rows[0] ? reflectionOf(rows[0]) : null;
    },
    async reflectionOn(tenantId, lessonId, planId) {
      const rows = await tx.query<ReflectionRow>(
        `select ${REFLECTION} from inst.tdev_reflections
          where tenant_id = $1 and person_id = inst.current_person()
            and (case when $2::text is not null then lesson_id = $2 else lesson_id is null and plan_id = $3 end)
          limit 1`,
        [tenantId, lessonId, planId],
      );
      return rows[0] ? reflectionOf(rows[0]) : null;
    },
    async reflections(tenantId, q) {
      const rows = await tx.query<ReflectionRow>(
        `select ${REFLECTION} from inst.tdev_reflections
          where tenant_id = $1 and ($2::bigint is null or taught_at >= $2) and ($3::bigint is null or taught_at < $3)
          order by taught_at desc, id desc limit $4`,
        [tenantId, q.from ?? null, q.to ?? null, q.limit],
      );
      return rows.map(reflectionOf);
    },
    async addSuggestion(s) {
      const rows = await tx.query<{ id: string }>(
        `insert into inst.tdev_advisor_suggestions (${SUGGESTION})
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::text[], $13, ($14::text)::jsonb, null, null, $15)
         on conflict (tenant_id, person_id, week) do nothing returning id`,
        [
          s.id,
          s.tenantId,
          s.personId,
          s.week,
          s.weekStart,
          s.pattern,
          s.term,
          s.axis,
          s.scenarioId,
          s.evidence.size,
          s.evidence.classes,
          s.evidenceIds,
          s.engineVersion,
          JSON.stringify(s.decision),
          s.createdAt,
        ],
      );
      return rows.length === 1;
    },
    async suggestion(tenantId, week) {
      const rows = await tx.query<SuggestionRow>(
        `select ${SUGGESTION} from inst.tdev_advisor_suggestions where tenant_id = $1 and week = $2 and person_id = inst.current_person()`,
        [tenantId, week],
      );
      return rows[0] ? suggestionOf(rows[0]) : null;
    },
    async suggestions(tenantId, limit) {
      const rows = await tx.query<SuggestionRow>(
        `select ${SUGGESTION} from inst.tdev_advisor_suggestions where tenant_id = $1 order by week_start desc, id desc limit $2`,
        [tenantId, limit],
      );
      return rows.map(suggestionOf);
    },
    async setOutcome(id, outcome) {
      const rows = await tx.query<{ id: string }>(
        `update inst.tdev_advisor_suggestions set outcome_value = $2, outcome_at = $3
          where id = $1 and outcome_value is null returning id`,
        [id, outcome.value, outcome.at],
      );
      return rows.length === 1;
    },
  };
}

/**
 * LessonPlanStore over cloud/sql/institutions/033_lesson_plans.sql (plan PD2-PLAN, docs/adr/060), in the tenancy
 * transaction (row-level security names the person; the trigger keeps a published plan as it is and names who published
 * it). Statements are parameterised.
 */
import type { PedagogyLang } from '../../contracts/pedagogy.ts';
import type {
  LearningOutcome,
  LessonPlan,
  OutcomeLevel,
  OutcomeFramework,
  OutcomeMap,
  OutcomeMapKind,
  PlanPedagogy,
  PlanPhase,
} from '../../contracts/planning.ts';
import type { LessonPlanStore } from '../../ports/planning.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
interface OutcomeRow {
  id: string;
  tenant_id: string;
  framework_id: string | null;
  code: string | null;
  text: string;
  lang: PedagogyLang | null;
  subject: string | null;
  taxonomy: string | null;
  levels: OutcomeLevel[];
  release: string | null;
  made_by: string;
  made_at: Num;
}
const OUTCOME = 'id, tenant_id, framework_id, code, text, lang, subject, taxonomy, levels, release, made_by, made_at';
const outcomeOf = (r: OutcomeRow): LearningOutcome => ({
  id: r.id,
  tenantId: r.tenant_id,
  frameworkId: r.framework_id,
  code: r.code,
  text: r.text,
  lang: r.lang,
  subject: r.subject,
  taxonomy: r.taxonomy,
  levels: r.levels,
  release: r.release,
  madeBy: r.made_by,
  madeAt: Number(r.made_at),
});
const outcomeArgs = (o: LearningOutcome): unknown[] => [
  o.id,
  o.tenantId,
  o.frameworkId,
  o.code,
  o.text,
  o.lang,
  o.subject,
  o.taxonomy,
  JSON.stringify(o.levels),
  o.release,
  o.madeBy,
  o.madeAt,
];
const INSERT_OUTCOME = `insert into inst.learning_outcomes (${OUTCOME}) values ($1, $2, $3, $4, $5, $6, $7, $8, ($9::text)::jsonb, $10, $11, $12)`;

interface FrameworkRow {
  id: string;
  tenant_id: string;
  name: string;
  version: string;
  source: string | null;
  hash: string;
  outcomes: Num;
  imported_by: string;
  imported_at: Num;
}
const frameworkOf = (r: FrameworkRow): OutcomeFramework => ({
  id: r.id,
  tenantId: r.tenant_id,
  name: r.name,
  version: r.version,
  source: r.source,
  hash: r.hash,
  outcomes: Number(r.outcomes),
  importedBy: r.imported_by,
  importedAt: Number(r.imported_at),
});

interface MapRow {
  id: string;
  tenant_id: string;
  outcome_id: string;
  kind: OutcomeMapKind;
  subject: string | null;
  item: string | null;
  target: string | null;
  made_by: string;
  made_at: Num;
}
const MAP = 'id, tenant_id, outcome_id, kind, subject, item, target, made_by, made_at';
const mapOf = (r: MapRow): OutcomeMap => ({
  id: r.id,
  tenantId: r.tenant_id,
  outcomeId: r.outcome_id,
  kind: r.kind,
  subject: r.subject,
  item: r.item,
  target: r.target,
  madeBy: r.made_by,
  madeAt: Number(r.made_at),
});

interface PlanRow {
  id: string;
  tenant_id: string;
  class_id: string | null;
  reteach_id: string | null;
  title: string;
  subject: string | null;
  release: string;
  minutes: Num;
  outcomes: string[];
  phases: PlanPhase[];
  pedagogy: PlanPedagogy;
  status: LessonPlan['status'];
  ai_ref: string | null;
  ai_rejected: boolean;
  made_by: string;
  made_at: Num;
  updated_at: Num;
  revision: Num;
  published_by: string | null;
  published_at: Num | null;
  archived_at: Num | null;
}
const PLAN =
  'id, tenant_id, class_id, reteach_id, title, subject, release, minutes, outcomes, phases, pedagogy, status, ai_ref, ai_rejected, made_by, made_at, updated_at, revision, published_by, published_at, archived_at';
const planOf = (r: PlanRow): LessonPlan => ({
  id: r.id,
  tenantId: r.tenant_id,
  classId: r.class_id,
  reteachId: r.reteach_id,
  title: r.title,
  subject: r.subject,
  release: r.release,
  minutes: Number(r.minutes),
  outcomes: r.outcomes,
  phases: r.phases,
  pedagogy: r.pedagogy,
  status: r.status,
  aiRef: r.ai_ref,
  aiRejected: r.ai_rejected,
  madeBy: r.made_by,
  madeAt: Number(r.made_at),
  updatedAt: Number(r.updated_at),
  revision: Number(r.revision),
  publishedBy: r.published_by,
  publishedAt: r.published_at === null ? null : Number(r.published_at),
  archivedAt: r.archived_at === null ? null : Number(r.archived_at),
});

export function pgPlanningStore(tx: SqlClient): LessonPlanStore {
  return {
    async addOutcome(o) {
      await tx.query(INSERT_OUTCOME, outcomeArgs(o));
    },
    async outcomesById(tenantId, ids) {
      if (!ids.length) return [];
      const rows = await tx.query<OutcomeRow>(
        `select ${OUTCOME} from inst.learning_outcomes where tenant_id = $1 and id = any ($2::text[])`,
        [tenantId, [...ids]],
      );
      return rows.map(outcomeOf);
    },
    async outcomes(tenantId, q) {
      const rows = await tx.query<OutcomeRow>(
        `select ${OUTCOME} from inst.learning_outcomes
          where tenant_id = $1 and ($2::text is null or framework_id = $2) and ($3::text is null or subject = $3)
            and ($5::text is null
              or (coalesce(framework_id, '') collate "C", coalesce(code, '') collate "C", made_at, id collate "C")
               > ($5::text collate "C", $6::text collate "C", $7::bigint, $8::text collate "C"))
          order by coalesce(framework_id, '') collate "C", coalesce(code, '') collate "C", made_at, id collate "C" limit $4`,
        [
          tenantId,
          q.frameworkId ?? null,
          q.subject ?? null,
          q.limit,
          q.after?.frameworkId ?? null,
          q.after?.code ?? null,
          q.after?.madeAt ?? null,
          q.after?.id ?? null,
        ],
      );
      return rows.map(outcomeOf);
    },
    async framework(tenantId, name, version) {
      const rows = await tx.query<FrameworkRow>(
        'select id, tenant_id, name, version, source, hash, outcomes, imported_by, imported_at from inst.outcome_frameworks where tenant_id = $1 and name = $2 and version = $3',
        [tenantId, name, version],
      );
      return rows[0] ? frameworkOf(rows[0]) : null;
    },
    async frameworks(tenantId) {
      const rows = await tx.query<FrameworkRow>(
        'select id, tenant_id, name, version, source, hash, outcomes, imported_by, imported_at from inst.outcome_frameworks where tenant_id = $1 order by imported_at desc, id desc',
        [tenantId],
      );
      return rows.map(frameworkOf);
    },
    async addFramework(f, outcomes) {
      await tx.query(
        `insert into inst.outcome_frameworks (id, tenant_id, name, version, source, hash, outcomes, imported_by, imported_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [f.id, f.tenantId, f.name, f.version, f.source, f.hash, f.outcomes, f.importedBy, f.importedAt],
      );
      if (!outcomes.length) return;
      // every outcome in one statement (up to MAX_FRAMEWORK_OUTCOMES rows; phase-3 review S1-13)
      const col = (i: number): unknown[] => outcomes.map(o => outcomeArgs(o)[i]);
      await tx.query(
        `insert into inst.learning_outcomes (${OUTCOME})
         select id, tenant_id, framework_id, code, text, lang, subject, taxonomy, levels::jsonb, release, made_by, made_at
           from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[],
                       $10::text[], $11::text[], $12::bigint[])
             as x(id, tenant_id, framework_id, code, text, lang, subject, taxonomy, levels, release, made_by, made_at)`,
        Array.from({ length: 12 }, (_, i) => col(i)),
      );
    },
    async addMap(m) {
      await tx.query(`insert into inst.outcome_maps (${MAP}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [
        m.id,
        m.tenantId,
        m.outcomeId,
        m.kind,
        m.subject,
        m.item,
        m.target,
        m.madeBy,
        m.madeAt,
      ]);
    },
    async maps(tenantId, outcomeIds) {
      if (!outcomeIds.length) return [];
      const rows = await tx.query<MapRow>(
        `select ${MAP} from inst.outcome_maps where tenant_id = $1 and (outcome_id = any ($2::text[]) or target = any ($2::text[]))
          order by made_at, id collate "C"`,
        [tenantId, [...outcomeIds]],
      );
      return rows.map(mapOf);
    },
    async createPlan(p) {
      await tx.query(
        `insert into inst.lesson_plans (${PLAN})
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9::text[], ($10::text)::jsonb, ($11::text)::jsonb, 'draft', $12, false, $13, $14, $15, 1, null, null, null)`,
        [
          p.id,
          p.tenantId,
          p.classId,
          p.reteachId,
          p.title,
          p.subject,
          p.release,
          p.minutes,
          [...p.outcomes],
          JSON.stringify(p.phases),
          JSON.stringify(p.pedagogy),
          p.aiRef,
          p.madeBy,
          p.madeAt,
          p.updatedAt,
        ],
      );
    },
    async plan(id) {
      const rows = await tx.query<PlanRow>(`select ${PLAN} from inst.lesson_plans where id = $1`, [id]);
      return rows[0] ? planOf(rows[0]) : null;
    },
    async plans(tenantId, q) {
      const rows = await tx.query<PlanRow>(
        `select ${PLAN} from inst.lesson_plans
          where tenant_id = $1 and ($2::text is null or class_id = $2)
            and (case when $3::text is null then status <> 'discarded' else status = $3 end)
            and ($7::boolean is null or (archived_at is not null) = $7::boolean)
            and ($8::text is null or made_by = $8)
            and ($5::bigint is null or updated_at < $5 or (updated_at = $5 and id collate "C" > $6::text collate "C"))
          order by updated_at desc, id collate "C" limit $4`,
        [
          tenantId,
          q.classId ?? null,
          q.status ?? null,
          q.limit,
          q.after?.updatedAt ?? null,
          q.after?.id ?? null,
          q.archived === null ? null : q.archived === true,
          q.madeBy ?? null,
        ],
      );
      return rows.map(planOf);
    },
    async coverage(tenantId, outcomeIds, q) {
      if (!outcomeIds.length) return [];
      const rows = await tx.query<{ outcome_id: string; published: string; drafts: string }>(
        `select o.id as outcome_id, count(*) filter (where p.status = 'published') as published,
                count(*) filter (where p.status = 'draft') as drafts
           from inst.lesson_plans p cross join lateral (select distinct x as id from unnest(p.outcomes) x) o
          where p.tenant_id = $1 and ($2::text is null or p.class_id = $2) and p.status <> 'discarded'
            and (p.archived_at is null or p.status = 'published') and o.id = any ($3::text[])
          group by o.id`,
        [tenantId, q.classId ?? null, [...outcomeIds]],
      );
      return rows.map(r => ({ outcomeId: r.outcome_id, published: Number(r.published), drafts: Number(r.drafts) }));
    },
    async placed(tenantId, items, q) {
      if (!items.length) return [];
      const rows = await tx.query<{ subject: string; item: string }>(
        `select distinct w.subject, w.item
           from unnest($3::text[], $4::text[]) as w(subject, item)
          where exists (
            select 1 from inst.lesson_plans p
              cross join lateral jsonb_array_elements(p.phases) ph
              cross join lateral jsonb_array_elements(ph->'items') i
             where p.tenant_id = $1 and p.status = 'published' and ($2::text is null or p.class_id = $2)
               and i->>'subject' = w.subject and i->>'item' = w.item)`,
        [tenantId, q.classId ?? null, items.map(i => i.subject), items.map(i => i.item)],
      );
      return rows.map(r => ({ subject: r.subject, item: r.item }));
    },
    async savePlan(p, expectedRevision) {
      const rows = await tx.query<{ id: string }>(
        `update inst.lesson_plans
            set title = $2, subject = $3, release = $4, minutes = $5, outcomes = $6::text[], phases = ($7::text)::jsonb,
                pedagogy = ($8::text)::jsonb, ai_ref = $9, updated_at = $10, revision = revision + 1
          where id = $1 and status = 'draft' and archived_at is null and revision = $11 returning id`,
        [
          p.id,
          p.title,
          p.subject,
          p.release,
          p.minutes,
          [...p.outcomes],
          JSON.stringify(p.phases),
          JSON.stringify(p.pedagogy),
          p.aiRef,
          p.updatedAt,
          expectedRevision,
        ],
      );
      return rows.length === 1;
    },
    async publishPlan(id, _at, expectedRevision) {
      // who and when are the database's (the session's person, its clock: 038_phase3_r1.sql), never the API's values
      const rows = await tx.query<{ id: string }>(
        `update inst.lesson_plans set status = 'published', revision = revision + 1
          where id = $1 and status = 'draft' and archived_at is null and revision = $2 returning id`,
        [id, expectedRevision],
      );
      return rows.length === 1;
    },
    async discardPlan(id, at, expectedRevision) {
      const rows = await tx.query<{ id: string }>(
        `update inst.lesson_plans set status = 'discarded', updated_at = $2, revision = revision + 1
          where id = $1 and status = 'draft' and archived_at is null and revision = $3 returning id`,
        [id, at, expectedRevision],
      );
      return rows.length === 1;
    },
    async setArchived(id, at) {
      // nothing else changes, the revision neither (033's guard; 041_plan_archive.sql, phase-3 review S3-05)
      const rows = await tx.query<{ id: string }>(
        `update inst.lesson_plans set archived_at = $2
          where id = $1 and status in ('draft', 'published') and (archived_at is null) = ($2::bigint is not null) returning id`,
        [id, at],
      );
      return rows.length === 1;
    },
    async deletePlan(id, _at, expectedRevision) {
      // the review item of an AI draft is settled by the database, at its own time (041_plan_archive.sql)
      const rows = await tx.query<{ id: string }>(
        `delete from inst.lesson_plans where id = $1 and status = 'draft' and revision = $2 returning id`,
        [id, expectedRevision],
      );
      return rows.length === 1;
    },
  };
}

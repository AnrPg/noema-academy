/**
 * PedagogyPolicyStore and PredictionStore over cloud/sql/institutions/035_pedagogy_runtime.sql (plan LX-PED,
 * docs/adr/064), in the tenancy transaction (row-level security names the person: every member reads the bindings and
 * policies, managers save and publish; a prediction is its teacher's alone). A binding's save is a compare-and-swap on
 * its revision: the first inserts (a second first save meets the primary key and inserts nothing), later ones update the
 * row still at the expected revision. Statements are parameterised; a policy's bindings and coverage travel as JSON.
 */
import type {
  ClassPrediction,
  CoverageCounts,
  PedagogyBinding,
  PublishedPolicy,
  RuntimeCoverage,
  SavedBinding,
} from '../../contracts/pedagogy-runtime.ts';
import type { PedagogyPolicyStore, PredictionStore } from '../../ports/pedagogy-runtime.ts';
import type { SqlClient } from '../../ports/sql.ts';

interface BindingRow {
  tenant_id: string;
  term: string;
  rules: string[];
  priority: number | string;
  coverage: RuntimeCoverage;
  pending_reason: string | null;
  saved_by: string;
  saved_at: number | string;
  revision: number | string;
}
const BINDING = 'tenant_id, term, rules, priority, coverage, pending_reason, saved_by, saved_at, revision';
const bindingOf = (r: BindingRow): SavedBinding =>
  Object.freeze({
    tenantId: r.tenant_id,
    term: r.term,
    rules: Object.freeze([...r.rules]),
    priority: Number(r.priority),
    coverage: r.coverage,
    ...(r.pending_reason !== null ? { pendingReason: r.pending_reason } : {}),
    savedBy: r.saved_by,
    savedAt: Number(r.saved_at),
    revision: Number(r.revision),
  });

interface PolicyRow {
  tenant_id: string;
  id: string;
  name: string;
  version: string;
  release: string;
  bindings: unknown;
  coverage: unknown;
  complete: boolean;
  published_by: string;
  published_at: number | string;
}
const POLICY = 'tenant_id, id, name, version, release, bindings, coverage, complete, published_by, published_at';
const json = (v: unknown): unknown => (typeof v === 'string' ? JSON.parse(v) : v);
const policyOf = (r: PolicyRow): PublishedPolicy =>
  Object.freeze({
    tenantId: r.tenant_id,
    id: r.id,
    name: r.name,
    version: r.version,
    release: r.release,
    bindings: json(r.bindings) as PedagogyBinding[],
    coverage: json(r.coverage) as CoverageCounts,
    complete: r.complete,
    publishedBy: r.published_by,
    publishedAt: Number(r.published_at),
  });

interface PredictionRow {
  id: string;
  tenant_id: string;
  class_id: string;
  made_by: string;
  lesson_ref: string | null;
  subject: string;
  item: string | null;
  predicted_bp: number | string;
  from_ms: number | string;
  to_ms: number | string;
  recorded_at: number | string;
}
const PREDICTION = 'id, tenant_id, class_id, made_by, lesson_ref, subject, item, predicted_bp, from_ms, to_ms, recorded_at';
const predictionOf = (r: PredictionRow): ClassPrediction =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    classId: r.class_id,
    madeBy: r.made_by,
    lessonRef: r.lesson_ref,
    subject: r.subject,
    item: r.item,
    predictedBp: Number(r.predicted_bp),
    from: Number(r.from_ms),
    to: Number(r.to_ms),
    recordedAt: Number(r.recorded_at),
  });

export function pgPolicyStore(tx: SqlClient): PedagogyPolicyStore {
  return {
    async bindings(tenantId) {
      const rows = await tx.query<BindingRow>(`select ${BINDING} from inst.pedagogy_bindings where tenant_id = $1 order by term`, [
        tenantId,
      ]);
      return rows.map(bindingOf);
    },
    async saveBinding(b, expected) {
      const values = [b.tenantId, b.term, [...b.rules], b.priority, b.coverage, b.pendingReason ?? null, b.savedBy, b.savedAt, b.revision];
      if (expected === 0) {
        const rows = await tx.query<{ term: string }>(
          `insert into inst.pedagogy_bindings (${BINDING}) values ($1, $2, $3::text[], $4, $5, $6, $7, $8, $9)
           on conflict (tenant_id, term) do nothing returning term`,
          values,
        );
        return rows.length === 1;
      }
      const rows = await tx.query<{ term: string }>(
        `update inst.pedagogy_bindings set rules = $3::text[], priority = $4, coverage = $5, pending_reason = $6, saved_by = $7,
                saved_at = $8, revision = $9
          where tenant_id = $1 and term = $2 and revision = $10 returning term`,
        [...values, expected],
      );
      return rows.length === 1;
    },
    async policies(tenantId) {
      const rows = await tx.query<PolicyRow>(
        `select ${POLICY} from inst.pedagogy_policies where tenant_id = $1 order by published_at, id`,
        [tenantId],
      );
      return rows.map(policyOf);
    },
    async publish(p) {
      const rows = await tx.query<{ id: string }>(
        `insert into inst.pedagogy_policies (${POLICY})
         values ($1, $2, $3, $4, $5, ($6::text)::jsonb, ($7::text)::jsonb, $8, $9, $10)
         on conflict (tenant_id, id) do nothing returning id`,
        [
          p.tenantId,
          p.id,
          p.name,
          p.version,
          p.release,
          JSON.stringify(p.bindings),
          JSON.stringify(p.coverage),
          p.complete,
          p.publishedBy,
          p.publishedAt,
        ],
      );
      return rows.length === 1;
    },
  };
}

export function pgPredictionStore(tx: SqlClient): PredictionStore {
  return {
    async record(p) {
      await tx.query(`insert into inst.class_predictions (${PREDICTION}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`, [
        p.id,
        p.tenantId,
        p.classId,
        p.madeBy,
        p.lessonRef,
        p.subject,
        p.item,
        p.predictedBp,
        p.from,
        p.to,
        // the database records its own time (038, phase-3 review S1R2-12): this value is replaced
        p.recordedAt,
      ]);
    },
    async mine(tenantId, classId, limit, lessonRef = null) {
      const rows = await tx.query<PredictionRow>(
        `select ${PREDICTION} from inst.class_predictions
          where tenant_id = $1 and made_by = inst.current_person() and ($2::text is null or class_id = $2)
            and ($4::text is null or lesson_ref = $4)
          order by recorded_at desc, id desc limit $3`,
        [tenantId, classId, limit, lessonRef],
      );
      return rows.map(predictionOf);
    },
  };
}

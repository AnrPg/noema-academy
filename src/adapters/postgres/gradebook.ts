/**
 * GradebookStore over cloud/sql/institutions/022_gradebook.sql (plan G1-BOOK, docs/adr/045), in the tenancy
 * transaction (row-level security names the person; the triggers keep corrections and locks). Statements are
 * parameterised; lists travel as JSON or text[].
 */
import type { Category, GradeEntry, Gradebook, Scale, ScaleDef } from '../../contracts/gradebook.ts';
import type { GradebookStore } from '../../ports/gradebook.ts';
import type { SqlClient } from '../../ports/sql.ts';

interface BookRow {
  tenant_id: string;
  class_id: string;
  categories: Category[];
  scale: string;
  mastery: number;
  locked_until: number | string | null;
  set_by: string;
  set_at: number | string;
}
const bookOf = (r: BookRow): Gradebook => ({
  tenantId: r.tenant_id,
  classId: r.class_id,
  categories: r.categories,
  scale: r.scale,
  mastery: r.mastery,
  lockedUntil: r.locked_until === null ? null : Number(r.locked_until),
  setBy: r.set_by,
  setAt: Number(r.set_at),
});

interface ScaleRow {
  id: string;
  tenant_id: string;
  name: string;
  def: ScaleDef;
  created_by: string;
  created_at: number | string;
}
const scaleOf = (r: ScaleRow): Scale => ({
  id: r.id,
  tenantId: r.tenant_id,
  name: r.name,
  def: r.def,
  createdBy: r.created_by,
  createdAt: Number(r.created_at),
});

interface EntryRow {
  id: string;
  tenant_id: string;
  class_id: string;
  learner_id: string;
  category: string;
  score: number;
  raw: string;
  outcomes: string[];
  assignment_id: string | null;
  taken_at: number | string;
  replaces: string | null;
  reason: string;
  recorded_by: string;
  recorded_at: number | string;
}
const entryOf = (r: EntryRow): GradeEntry => ({
  id: r.id,
  tenantId: r.tenant_id,
  classId: r.class_id,
  learnerId: r.learner_id,
  category: r.category,
  score: r.score,
  raw: r.raw,
  outcomes: r.outcomes,
  assignmentId: r.assignment_id,
  takenAt: Number(r.taken_at),
  replaces: r.replaces,
  reason: r.reason,
  recordedBy: r.recorded_by,
  recordedAt: Number(r.recorded_at),
});
const ENTRY =
  'id, tenant_id, class_id, learner_id, category, score, raw, outcomes, assignment_id, taken_at, replaces, reason, recorded_by, recorded_at';

export function pgGradebookStore(tx: SqlClient): GradebookStore {
  return {
    async setBook(b) {
      // insert, or update the row the person may change (row-level security answers a refused update with no row)
      const rows = await tx.query<{ n: number }>(
        `update inst.gradebooks set categories = ($3::text)::jsonb, scale = $4, mastery = $5, locked_until = $6, set_by = $7, set_at = $8
          where tenant_id = $1 and class_id = $2 returning 1 as n`,
        [b.tenantId, b.classId, JSON.stringify(b.categories), b.scale, b.mastery, b.lockedUntil, b.setBy, b.setAt],
      );
      if (rows.length) return;
      await tx.query(
        `insert into inst.gradebooks (tenant_id, class_id, categories, scale, mastery, locked_until, set_by, set_at)
         values ($1, $2, ($3::text)::jsonb, $4, $5, $6, $7, $8)`,
        [b.tenantId, b.classId, JSON.stringify(b.categories), b.scale, b.mastery, b.lockedUntil, b.setBy, b.setAt],
      );
    },
    async book(tenantId, classId) {
      const rows = await tx.query<BookRow>('select * from inst.gradebooks where tenant_id = $1 and class_id = $2', [tenantId, classId]);
      return rows[0] ? bookOf(rows[0]) : null;
    },
    async addScale(s) {
      await tx.query(
        'insert into inst.grade_scales (id, tenant_id, name, def, created_by, created_at) values ($1, $2, $3, ($4::text)::jsonb, $5, $6)',
        [s.id, s.tenantId, s.name, JSON.stringify(s.def), s.createdBy, s.createdAt],
      );
    },
    async scale(id) {
      const rows = await tx.query<ScaleRow>('select * from inst.grade_scales where id = $1', [id]);
      return rows[0] ? scaleOf(rows[0]) : null;
    },
    async scales(tenantId) {
      const rows = await tx.query<ScaleRow>('select * from inst.grade_scales where tenant_id = $1 order by created_at, id', [tenantId]);
      return rows.map(scaleOf);
    },
    async record(e) {
      await tx.query(
        `insert into inst.grade_entries (${ENTRY})
         values ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9, $10, $11, $12, $13, $14)`,
        [
          e.id,
          e.tenantId,
          e.classId,
          e.learnerId,
          e.category,
          e.score,
          e.raw,
          [...e.outcomes],
          e.assignmentId,
          e.takenAt,
          e.replaces,
          e.reason,
          e.recordedBy,
          e.recordedAt,
        ],
      );
    },
    async entriesOf(tenantId, learnerId) {
      const rows = await tx.query<EntryRow>(
        `select ${ENTRY} from inst.grade_entries where tenant_id = $1 and learner_id = $2 order by class_id, taken_at, recorded_at, id`,
        [tenantId, learnerId],
      );
      return rows.map(entryOf);
    },
    async recordEntries(tenantId, learnerId, classIds) {
      if (!classIds.length) return [];
      const rows = await tx.query<{ e: EntryRow }>('select e from inst.record_grades($1, $2, $3) as e', [
        tenantId,
        learnerId,
        [...new Set(classIds)],
      ]);
      return rows.map(r => entryOf(r.e));
    },
    async entries(classId, learnerId) {
      const rows = await tx.query<EntryRow>(
        `select ${ENTRY} from inst.grade_entries where class_id = $1 and ($2::text is null or learner_id = $2)
          order by taken_at, recorded_at, id`,
        [classId, learnerId],
      );
      return rows.map(entryOf);
    },
  };
}

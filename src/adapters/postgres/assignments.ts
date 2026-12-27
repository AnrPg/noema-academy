/**
 * AssignmentStore over cloud/sql/institutions/013_assignments.sql (plan A1-ASG). It runs in the tenancy transaction,
 * which names the person; row-level security decides what that person reads and writes, the column grants what may
 * change; publishing an agent's draft approves it and settles its review item (018_ai_draft.sql); groups (016_groups.sql) are replaced whole. Statements are parameterised; lists travel as JSON.
 */
import type { Assignment, AssignmentSource, AssignmentVariant, Extension, LatePolicy } from '../../contracts/assignments.ts';
import type { Group } from '../../contracts/groups.ts';
import type { AssignmentStore } from '../../ports/assignments.ts';
import type { SqlClient } from '../../ports/sql.ts';

interface GroupRow {
  id: string;
  tenant_id: string;
  class_id: string;
  assignment_id: string;
  number: number;
  name: string | null;
  members: string[];
  formed_by: string;
  formed_at: number | string;
}

interface AssignmentRow {
  id: string;
  tenant_id: string;
  class_id: string;
  title: string;
  instructions: string;
  source: AssignmentSource;
  learners: string[] | null;
  due_at: number | string;
  late_policy: LatePolicy;
  points: number | null;
  status: Assignment['status'];
  created_by: string;
  created_at: number | string;
  published_at: number | string | null;
  ai_draft_ref: string | null;
  approved_by: string | null;
  approved_at: number | string | null;
  estimated_minutes: number | null;
  work_kind: Assignment['workKind'];
}
const assignmentOf = (r: AssignmentRow): Assignment => ({
  id: r.id,
  tenantId: r.tenant_id,
  classId: r.class_id,
  title: r.title,
  instructions: r.instructions,
  source: r.source,
  learners: r.learners,
  dueAt: Number(r.due_at),
  latePolicy: r.late_policy,
  points: r.points,
  status: r.status,
  createdBy: r.created_by,
  createdAt: Number(r.created_at),
  publishedAt: r.published_at === null ? null : Number(r.published_at),
  aiDraft:
    r.ai_draft_ref === null
      ? null
      : { ref: r.ai_draft_ref, approvedBy: r.approved_by, approvedAt: r.approved_at === null ? null : Number(r.approved_at) },
  estimatedMinutes: r.estimated_minutes,
  workKind: r.work_kind,
});
const ASSIGNMENT =
  'id, tenant_id, class_id, title, instructions, source, learners, due_at, late_policy, points, status, created_by, created_at, published_at, ai_draft_ref, approved_by, approved_at, estimated_minutes, work_kind';

interface VariantRow {
  tenant_id: string;
  class_id: string;
  assignment_id: string;
  learner_id: string;
  items: string[] | null;
  extra_days: number;
  excused: boolean;
  set_by: string;
  set_at: number | string;
}
interface ExtensionRow {
  tenant_id: string;
  class_id: string;
  assignment_id: string;
  learner_id: string;
  due_at: number | string;
  granted_by: string;
  granted_at: number | string;
}

/** a JSON list (or null) as text[] */
const list = (n: number): string => `(select array_agg(v) from jsonb_array_elements_text(($${String(n)}::text)::jsonb) v)`;

const VARIANT = 'tenant_id, class_id, assignment_id, learner_id, items, extra_days, excused, set_by, set_at';
const variantOf = (r: VariantRow): AssignmentVariant => ({
  tenantId: r.tenant_id,
  classId: r.class_id,
  assignmentId: r.assignment_id,
  learnerId: r.learner_id,
  items: r.items,
  extraDays: r.extra_days,
  ...(r.excused ? { excused: true } : {}),
  setBy: r.set_by,
  setAt: Number(r.set_at),
});
const EXTENSION = 'tenant_id, class_id, assignment_id, learner_id, due_at, granted_by, granted_at';
const extensionOf = (r: ExtensionRow): Extension => ({
  tenantId: r.tenant_id,
  classId: r.class_id,
  assignmentId: r.assignment_id,
  learnerId: r.learner_id,
  dueAt: Number(r.due_at),
  grantedBy: r.granted_by,
  grantedAt: Number(r.granted_at),
});

export function pgAssignmentStore(tx: SqlClient): AssignmentStore {
  return {
    async create(a) {
      await tx.query(
        `insert into inst.assignments (${ASSIGNMENT})
         values ($1, $2, $3, $4, $5, ($6::text)::jsonb, ${list(7)}, $8, ($9::text)::jsonb, $10, $11, $12, $13, $14, $15, null, null, $16, $17)`,
        [
          a.id,
          a.tenantId,
          a.classId,
          a.title,
          a.instructions,
          JSON.stringify(a.source),
          a.learners === null ? null : JSON.stringify(a.learners),
          a.dueAt,
          JSON.stringify(a.latePolicy),
          a.points,
          a.status,
          a.createdBy,
          a.createdAt,
          a.publishedAt,
          a.aiDraft?.ref ?? null,
          a.estimatedMinutes,
          a.workKind,
        ],
      );
    },
    async get(id) {
      const rows = await tx.query<AssignmentRow>(`select ${ASSIGNMENT} from inst.assignments where id = $1`, [id]);
      return rows[0] ? assignmentOf(rows[0]) : null;
    },
    async forClass(classId) {
      const rows = await tx.query<AssignmentRow>(
        `select ${ASSIGNMENT} from inst.assignments where class_id = $1 order by due_at desc, id`,
        [classId],
      );
      return rows.map(assignmentOf);
    },
    async forTenant(tenantId) {
      const rows = await tx.query<AssignmentRow>(
        `select ${ASSIGNMENT} from inst.assignments where tenant_id = $1 order by due_at desc, id`,
        [tenantId],
      );
      return rows.map(assignmentOf);
    },
    async publish(id, at) {
      const rows = await tx.query<{ id: string }>(
        `update inst.assignments set status = 'published', published_at = $2 where id = $1 and status = 'draft' returning id`,
        [id, at],
      );
      return rows.length === 1;
    },
    async setLatePolicy(id, policy) {
      const rows = await tx.query<{ id: string }>(
        'update inst.assignments set late_policy = ($2::text)::jsonb where id = $1 returning id',
        [id, JSON.stringify(policy)],
      );
      if (rows.length !== 1) throw new Error(`assignment ${id} not changed`);
    },
    async setEstimate(id, minutes, kind) {
      const rows = await tx.query<{ id: string }>(
        'update inst.assignments set estimated_minutes = $2, work_kind = $3 where id = $1 returning id',
        [id, minutes, kind],
      );
      if (rows.length !== 1) throw new Error(`assignment ${id} not changed`);
    },
    async setVariant(v) {
      await tx.query(
        `insert into inst.assignment_variants (tenant_id, class_id, assignment_id, learner_id, items, extra_days, set_by, set_at, excused)
         values ($1, $2, $3, $4, ${list(5)}, $6, $7, $8, $9)
         on conflict (assignment_id, learner_id) do update
           set items = excluded.items, extra_days = excluded.extra_days, set_by = excluded.set_by, set_at = excluded.set_at,
               excused = excluded.excused`,
        [
          v.tenantId,
          v.classId,
          v.assignmentId,
          v.learnerId,
          v.items === null ? null : JSON.stringify(v.items),
          v.extraDays,
          v.setBy,
          v.setAt,
          v.excused === true,
        ],
      );
    },
    async grantExtension(x) {
      await tx.query(
        `insert into inst.assignment_extensions (tenant_id, class_id, assignment_id, learner_id, due_at, granted_by, granted_at)
         values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (assignment_id, learner_id) do update
           set due_at = excluded.due_at, granted_by = excluded.granted_by, granted_at = excluded.granted_at`,
        [x.tenantId, x.classId, x.assignmentId, x.learnerId, x.dueAt, x.grantedBy, x.grantedAt],
      );
    },
    async variants(assignmentId) {
      const rows = await tx.query<VariantRow>(
        `select ${VARIANT} from inst.assignment_variants where assignment_id = $1 order by learner_id`,
        [assignmentId],
      );
      return rows.map(variantOf);
    },
    async extensions(assignmentId) {
      const rows = await tx.query<ExtensionRow>(
        `select ${EXTENSION} from inst.assignment_extensions where assignment_id = $1 order by learner_id`,
        [assignmentId],
      );
      return rows.map(extensionOf);
    },
    async publishedFor(tenantId, learnerId, bound = {}) {
      // bounded by the learner's own due time (S2-16): the assignment's, a variant's extra days, an extension, or a
      // version asked for again and not handed in yet
      const rows = await tx.query<AssignmentRow>(
        `select ${ASSIGNMENT} from inst.assignments a
          where a.tenant_id = $1 and a.status = 'published' and (a.learners is null or $2 = any (a.learners))
            and ($3::bigint is null or a.due_at >= $3
                 or exists (select 1 from inst.assignment_variants v
                             where v.assignment_id = a.id and v.learner_id = $2 and inst.local_days(a.due_at, v.extra_days, inst.tenant_zone(a.tenant_id)) >= $3)
                 or exists (select 1 from inst.assignment_extensions x
                             where x.assignment_id = a.id and x.learner_id = $2 and x.due_at >= $3)
                 or exists (select 1 from inst.submissions s
                             where s.assignment_id = a.id and (s.learner_id = $2 or $2 = any (s.members))
                               and s.status <> 'submitted' and s.version > 1))
          order by a.due_at desc, a.id
          limit $4`,
        [tenantId, learnerId, bound.since ?? null, bound.limit ?? null],
      );
      return rows.map(assignmentOf);
    },
    async termsOf(tenantId, learnerId) {
      const [variants, extensions] = await Promise.all([
        tx.query<VariantRow>(
          `select ${VARIANT} from inst.assignment_variants where tenant_id = $1 and learner_id = $2 order by assignment_id`,
          [tenantId, learnerId],
        ),
        tx.query<ExtensionRow>(
          `select ${EXTENSION} from inst.assignment_extensions where tenant_id = $1 and learner_id = $2 order by assignment_id`,
          [tenantId, learnerId],
        ),
      ]);
      return { variants: variants.map(variantOf), extensions: extensions.map(extensionOf) };
    },
    async setGroups(assignmentId, groups) {
      // a group the person sees but may not remove is refused, not left (row-level security would skip it silently)
      const seen = await tx.query<{ id: string }>('select id from inst.assignment_groups where assignment_id = $1', [assignmentId]);
      const gone = await tx.query<{ id: string }>('delete from inst.assignment_groups where assignment_id = $1 returning id', [
        assignmentId,
      ]);
      if (gone.length !== seen.length) throw new Error('row-level security refuses removing these groups');
      for (const g of groups)
        await tx.query(
          `insert into inst.assignment_groups (id, tenant_id, class_id, assignment_id, number, name, members, formed_by, formed_at)
           values ($1, $2, $3, $4, $5, $6, ${list(7)}, $8, $9)`,
          [g.id, g.tenantId, g.classId, g.assignmentId, g.number, g.name, JSON.stringify(g.members), g.formedBy, g.formedAt],
        );
    },
    async groups(assignmentId) {
      const rows = await tx.query<GroupRow>(
        `select id, tenant_id, class_id, assignment_id, number, name, members, formed_by, formed_at
           from inst.assignment_groups where assignment_id = $1 order by number`,
        [assignmentId],
      );
      return rows.map((r): Group => ({
        id: r.id,
        tenantId: r.tenant_id,
        classId: r.class_id,
        assignmentId: r.assignment_id,
        number: r.number,
        name: r.name,
        members: r.members,
        formedBy: r.formed_by,
        formedAt: Number(r.formed_at),
      }));
    },
  };
}

/**
 * ClassroomStore over cloud/sql/institutions/008_classroom.sql (plan C4-SPACE). It runs in the tenancy transaction,
 * which names the person; row-level security (rule inClass = inst.person_in_class) decides what that person reads and
 * writes. Statements are parameterised.
 */
import type { ClassPost, ClassRoadmap, ClassSpace, PostAttachment } from '../../contracts/classroom.ts';
import type { Enrolment } from '../../contracts/enrolment.ts';
import type { ClassroomStore } from '../../ports/classroom.ts';
import type { SqlClient } from '../../ports/sql.ts';

interface SpaceRow {
  id: string;
  tenant_id: string;
  title: string;
  unit_id: string | null;
  created_by: string;
  created_at: number | string;
}
const spaceOf = (r: SpaceRow): ClassSpace => ({
  id: r.id,
  tenantId: r.tenant_id,
  title: r.title,
  unitId: r.unit_id,
  createdBy: r.created_by,
  createdAt: Number(r.created_at),
});
// the class's unit is the tree's (042_school.sql: the unit of kind class that names it; every member reads the tree)
const SPACE =
  'c.id, c.tenant_id, c.title, (select u.id from inst.org_units u where u.tenant_id = c.tenant_id and u.class_id = c.id) as unit_id, c.created_by, c.created_at';

interface PostRow {
  id: string;
  tenant_id: string;
  class_id: string;
  author_id: string;
  body: string;
  attachments: PostAttachment[];
  pinned: boolean;
  created_at: number | string;
  seq: number | string;
}
const postOf = (r: PostRow): ClassPost => ({
  id: r.id,
  tenantId: r.tenant_id,
  classId: r.class_id,
  authorId: r.author_id,
  body: r.body,
  attachments: r.attachments,
  pinned: r.pinned,
  createdAt: Number(r.created_at),
  seq: Number(r.seq),
});
const POST = 'id, tenant_id, class_id, author_id, body, attachments, pinned, created_at, seq';

interface RoadmapRow {
  tenant_id: string;
  class_id: string;
  roadmap_id: string;
  title: string;
  attached_by: string;
  attached_at: number | string;
}
const roadmapOf = (r: RoadmapRow): ClassRoadmap => ({
  tenantId: r.tenant_id,
  classId: r.class_id,
  roadmapId: r.roadmap_id,
  title: r.title,
  attachedBy: r.attached_by,
  attachedAt: Number(r.attached_at),
});

interface EnrolmentRow {
  id: string;
  tenant_id: string;
  person_id: string;
  invitation_id: string;
  role: Enrolment['role'];
  class_id: string | null;
  from_ms: number | string;
  until_ms: number | string | null;
}

export function pgClassroomStore(tx: SqlClient): ClassroomStore {
  return {
    async createSpace(s) {
      if (s.unitId !== null) throw new Error('a class is placed in the tree with SchoolStore.createUnit');
      await tx.query('insert into inst.class_spaces (id, tenant_id, title, created_by, created_at) values ($1, $2, $3, $4, $5)', [
        s.id,
        s.tenantId,
        s.title,
        s.createdBy,
        s.createdAt,
      ]);
    },
    async space(id) {
      const rows = await tx.query<SpaceRow>(`select ${SPACE} from inst.class_spaces c where c.id = $1`, [id]);
      return rows[0] ? spaceOf(rows[0]) : null;
    },
    async spaces(tenantId) {
      const rows = await tx.query<SpaceRow>(
        `select ${SPACE} from inst.class_spaces c where c.tenant_id = $1 order by c.created_at desc, c.id desc`,
        [tenantId],
      );
      return rows.map(spaceOf);
    },
    async standing(tenantId, classId) {
      const rows = await tx.query<{ teacher: boolean; member: boolean }>(
        'select inst.person_in_class($1, $2, true) as teacher, inst.person_in_class($1, $2, false) as member',
        [tenantId, classId],
      );
      return { teacher: rows[0]?.teacher === true, member: rows[0]?.member === true };
    },
    async standings(tenantId) {
      const rows = await tx.query<{ id: string; teacher: boolean; member: boolean }>(
        `select c.id, inst.person_in_class($1, c.id, true) as teacher, inst.person_in_class($1, c.id, false) as member
           from inst.class_spaces c where c.tenant_id = $1`,
        [tenantId],
      );
      return new Map(rows.map(r => [r.id, { teacher: r.teacher, member: r.member }]));
    },
    async writable(tenantId) {
      const rows = await tx.query<{ ok: boolean }>('select inst.class_write_allowed($1) as ok', [tenantId]);
      return rows[0]?.ok === true;
    },
    async post(p) {
      const rows = await tx.query<PostRow>(
        `insert into inst.class_posts (id, tenant_id, class_id, author_id, body, attachments, pinned, created_at)
         values ($1, $2, $3, $4, $5, ($6::text)::jsonb, $7, $8) returning ${POST}`,
        [p.id, p.tenantId, p.classId, p.authorId, p.body, JSON.stringify(p.attachments), p.pinned, p.createdAt],
      );
      const r = rows[0];
      if (!r) throw new Error(`post ${p.id} not written`);
      return postOf(r);
    },
    async stream(classId, before, limit) {
      const rows = await tx.query<PostRow>(
        `select ${POST} from inst.class_posts where class_id = $1 and ($2::bigint is null or seq < $2::bigint)
          order by seq desc limit $3`,
        [classId, before, limit],
      );
      return rows.map(postOf);
    },
    async pinned(classId) {
      const rows = await tx.query<PostRow>(`select ${POST} from inst.class_posts where class_id = $1 and pinned order by seq desc`, [
        classId,
      ]);
      return rows.map(postOf);
    },
    async attach(r) {
      const rows = await tx.query<{ roadmap_id: string }>(
        `insert into inst.class_roadmaps (tenant_id, class_id, roadmap_id, title, attached_by, attached_at)
         values ($1, $2, $3, $4, $5, $6) on conflict (class_id, roadmap_id) do nothing returning roadmap_id`,
        [r.tenantId, r.classId, r.roadmapId, r.title, r.attachedBy, r.attachedAt],
      );
      return rows.length === 1;
    },
    async roadmaps(classId) {
      const rows = await tx.query<RoadmapRow>(
        `select tenant_id, class_id, roadmap_id, title, attached_by, attached_at from inst.class_roadmaps
          where class_id = $1 order by attached_at, roadmap_id`,
        [classId],
      );
      return rows.map(roadmapOf);
    },
    async members(classId) {
      const rows = await tx.query<EnrolmentRow>(
        `select e.id, e.tenant_id, e.person_id, e.invitation_id, e.role, e.class_id, e.from_ms, e.until_ms
           from inst.enrolments e
          where e.class_id = $1 and e.until_ms is null and exists (select 1 from inst.class_spaces c where c.id = $1)
          order by e.from_ms, e.id`,
        [classId],
      );
      return rows.map(r => ({
        id: r.id,
        tenantId: r.tenant_id,
        personId: r.person_id,
        invitationId: r.invitation_id,
        role: r.role,
        classId: r.class_id,
        from: Number(r.from_ms),
        until: r.until_ms === null ? null : Number(r.until_ms),
      }));
    },
  };
}

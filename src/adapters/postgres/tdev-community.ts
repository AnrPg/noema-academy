/**
 * CommunityStore over cloud/sql/institutions/062_tdev_community.sql (plan TD1-SIM, docs/adr/100), in the tenancy
 * transaction: row-level security names the person (their own entries, records, head and badges; the observations they
 * are in; the tenant's groups for its teaching staff); the triggers keep an observation's facts and answer it once;
 * inst.tdev_colleagues answers the teaching staff's names. Statements are parameterised.
 */
import type {
  Colleague,
  CriterionNote,
  GroupMember,
  Observation,
  ObservationKind,
  ObservationStatus,
  PracticeGroup,
  ProgressHead,
  ProgressRecord,
  RecordSources,
  SourceStamp,
  StudyKind,
  TeacherBadge,
} from '../../contracts/tdev-community.ts';
import type { CommunityStore } from '../../ports/tdev-community.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
const n = (x: Num): number => Number(x);
const nn = (x: Num | null): number | null => (x === null ? null : Number(x));

interface StudyRow {
  id: string;
  tenant_id: string;
  person_id: string;
  unit: string;
  kind: StudyKind;
  at: Num;
}
interface RecordRow {
  id: string;
  tenant_id: string;
  person_id: string;
  unit: string;
  engine: string;
  computed_at: Num;
  through: Num;
  state: ProgressRecord['state'];
  sources: RecordSources;
}
interface BadgeRow {
  id: string;
  tenant_id: string;
  person_id: string;
  unit: string;
  criteria: string;
  issued_at: Num;
  record_id: string;
  credential: Record<string, unknown>;
}
interface ObservationRow {
  id: string;
  tenant_id: string;
  person_id: string;
  observer_id: string;
  kind: ObservationKind;
  class_id: string | null;
  lesson_at: Num | null;
  class_title: string | null;
  plan_id: string | null;
  plan_title: string | null;
  focus: string[];
  rubric: string;
  rubric_version: string;
  status: ObservationStatus;
  notes: CriterionNote[];
  comment: string | null;
  requested_at: Num;
  answered_at: Num | null;
  revision: number;
}
interface GroupRow {
  id: string;
  tenant_id: string;
  subject: string;
  subject_key: string;
  created_by: string;
  created_at: Num;
}

const RECORD = 'id, tenant_id, person_id, unit, engine, computed_at, through, state, sources';
const OBSERVATION =
  'id, tenant_id, person_id, observer_id, kind, class_id, lesson_at, class_title, plan_id, plan_title, focus, rubric, rubric_version, status, notes, comment, requested_at, answered_at, revision';

const recordOf = (r: RecordRow): ProgressRecord => ({
  id: r.id,
  tenantId: r.tenant_id,
  personId: r.person_id,
  unit: r.unit,
  engine: r.engine,
  computedAt: n(r.computed_at),
  through: n(r.through),
  state: r.state,
  sources: r.sources,
});
const observationOf = (r: ObservationRow): Observation => ({
  id: r.id,
  tenantId: r.tenant_id,
  personId: r.person_id,
  observerId: r.observer_id,
  kind: r.kind,
  classId: r.class_id,
  lessonAt: nn(r.lesson_at),
  classTitle: r.class_title,
  planId: r.plan_id,
  planTitle: r.plan_title,
  focus: r.focus,
  rubric: r.rubric,
  rubricVersion: r.rubric_version,
  status: r.status,
  notes: r.notes,
  comment: r.comment,
  requestedAt: n(r.requested_at),
  answeredAt: nn(r.answered_at),
  revision: r.revision,
});
const groupOf = (r: GroupRow): PracticeGroup => ({
  id: r.id,
  tenantId: r.tenant_id,
  subject: r.subject,
  subjectKey: r.subject_key,
  createdBy: r.created_by,
  createdAt: n(r.created_at),
});
const pair = (r: { n: Num; last: Num | null } | undefined): readonly [number, number] => [n(r?.n ?? 0), n(r?.last ?? 0)];

export function pgCommunityStore(tx: SqlClient): CommunityStore {
  return {
    async addStudy(e) {
      await tx.query('insert into inst.tdev_studies (id, tenant_id, person_id, unit, kind, at) values ($1, $2, $3, $4, $5, $6)', [
        e.id,
        e.tenantId,
        e.personId,
        e.unit,
        e.kind,
        e.at,
      ]);
    },
    async studies(tenantId) {
      const rows = await tx.query<StudyRow>(
        'select id, tenant_id, person_id, unit, kind, at from inst.tdev_studies where tenant_id = $1 and person_id = inst.current_person() order by at, id',
        [tenantId],
      );
      return rows.map(r => ({ id: r.id, tenantId: r.tenant_id, personId: r.person_id, unit: r.unit, kind: r.kind, at: n(r.at) }));
    },
    async progressStamp(tenantId, plans) {
      type Agg = { n: Num; last: Num | null };
      const [runs] = await tx.query<Agg>(
        'select count(*) as n, max(updated_at) as last from inst.tdev_simulations where tenant_id = $1 and person_id = inst.current_person()',
        [tenantId],
      );
      const [studies] = await tx.query<Agg>(
        'select count(*) as n, max(at) as last from inst.tdev_studies where tenant_id = $1 and person_id = inst.current_person()',
        [tenantId],
      );
      const out: SourceStamp = { runs: pair(runs), studies: pair(studies), plans: null };
      if (!plans) return out;
      const [p] = await tx.query<Agg>(
        `select count(*) as n, max(published_at) as last from inst.lesson_plans
          where tenant_id = $1 and made_by = inst.current_person() and status = 'published'`,
        [tenantId],
      );
      return { ...out, plans: pair(p) };
    },
    async lockProgress(tenantId) {
      await tx.query("select pg_advisory_xact_lock(hashtextextended('tdev_progress:' || $1 || ':' || inst.current_person(), 0))", [
        tenantId,
      ]);
    },
    async progressHead(tenantId) {
      const rows = await tx.query<{ tenant_id: string; person_id: string; engine: string; stamp: SourceStamp; refreshed_at: Num }>(
        'select tenant_id, person_id, engine, stamp, refreshed_at from inst.tdev_progress_heads where tenant_id = $1 and person_id = inst.current_person()',
        [tenantId],
      );
      const r = rows[0];
      return r ? { tenantId: r.tenant_id, personId: r.person_id, engine: r.engine, stamp: r.stamp, refreshedAt: n(r.refreshed_at) } : null;
    },
    async saveProgressHead(h: ProgressHead) {
      await tx.query(
        `insert into inst.tdev_progress_heads (tenant_id, person_id, engine, stamp, refreshed_at) values ($1, $2, $3, ($4::text)::jsonb, $5)
         on conflict (tenant_id, person_id) do update set engine = excluded.engine, stamp = excluded.stamp, refreshed_at = excluded.refreshed_at`,
        [h.tenantId, h.personId, h.engine, JSON.stringify(h.stamp), h.refreshedAt],
      );
    },
    async addProgressRecords(rs) {
      for (const r of rs)
        await tx.query(
          `insert into inst.tdev_progress (${RECORD}) values ($1, $2, $3, $4, $5, $6, $7, ($8::text)::jsonb, ($9::text)::jsonb)`,
          [r.id, r.tenantId, r.personId, r.unit, r.engine, r.computedAt, r.through, JSON.stringify(r.state), JSON.stringify(r.sources)],
        );
    },
    async progressRecords(tenantId) {
      const rows = await tx.query<RecordRow>(
        `select distinct on (unit) ${RECORD} from inst.tdev_progress
          where tenant_id = $1 and person_id = inst.current_person()
          order by unit, computed_at desc, id desc`,
        [tenantId],
      );
      return rows.map(recordOf);
    },
    async progressHistory(tenantId, unit, limit) {
      const rows = await tx.query<RecordRow>(
        `select ${RECORD} from inst.tdev_progress where tenant_id = $1 and person_id = inst.current_person() and unit = $2
          order by computed_at desc, id desc limit $3`,
        [tenantId, unit, limit],
      );
      return rows.map(recordOf);
    },
    async addBadge(b) {
      await tx.query(
        `insert into inst.tdev_badges (id, tenant_id, person_id, unit, criteria, issued_at, record_id, credential)
         values ($1, $2, $3, $4, $5, $6, $7, ($8::text)::jsonb)`,
        [b.id, b.tenantId, b.personId, b.unit, b.criteria, b.issuedAt, b.recordId, JSON.stringify(b.credential)],
      );
    },
    async badges(tenantId) {
      const rows = await tx.query<BadgeRow>(
        `select id, tenant_id, person_id, unit, criteria, issued_at, record_id, credential from inst.tdev_badges
          where tenant_id = $1 and person_id = inst.current_person() order by issued_at, id`,
        [tenantId],
      );
      return rows.map((r): TeacherBadge => ({
        id: r.id,
        tenantId: r.tenant_id,
        personId: r.person_id,
        unit: r.unit,
        criteria: r.criteria,
        issuedAt: n(r.issued_at),
        recordId: r.record_id,
        credential: r.credential,
      }));
    },
    async addObservation(o) {
      await tx.query(
        `insert into inst.tdev_observations (${OBSERVATION})
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::text[], $12, $13, $14, ($15::text)::jsonb, $16, $17, $18, $19)`,
        [
          o.id,
          o.tenantId,
          o.personId,
          o.observerId,
          o.kind,
          o.classId,
          o.lessonAt,
          o.classTitle,
          o.planId,
          o.planTitle,
          o.focus,
          o.rubric,
          o.rubricVersion,
          o.status,
          JSON.stringify(o.notes),
          o.comment,
          o.requestedAt,
          o.answeredAt,
          o.revision,
        ],
      );
    },
    async observation(id) {
      const rows = await tx.query<ObservationRow>(`select ${OBSERVATION} from inst.tdev_observations where id = $1`, [id]);
      return rows[0] ? observationOf(rows[0]) : null;
    },
    async answerObservation(o, expected) {
      // only the answer's columns are granted; the trigger moves the revision by one
      const rows = await tx.query<{ id: string }>(
        `update inst.tdev_observations set status = $2, notes = ($3::text)::jsonb, comment = $4, answered_at = $5, revision = $6
          where id = $1 and revision = $7 returning id`,
        [o.id, o.status, JSON.stringify(o.notes), o.comment, o.answeredAt, o.revision, expected],
      );
      return rows.length === 1;
    },
    async observations(tenantId, limit) {
      const rows = await tx.query<ObservationRow>(
        `select ${OBSERVATION} from inst.tdev_observations where tenant_id = $1 order by requested_at desc, id desc limit $2`,
        [tenantId, limit],
      );
      return rows.map(observationOf);
    },
    async colleagues(tenantId, ids) {
      const rows = await tx.query<{ person_id: string; display_name: string | null; roles: string[] }>(
        'select person_id, display_name, roles from inst.tdev_colleagues($1, $2::text[])',
        [tenantId, [...new Set(ids)]],
      );
      return rows.map((r): Colleague => ({ personId: r.person_id, displayName: r.display_name, roles: r.roles }));
    },
    async findColleagues(tenantId, q, limit) {
      const want = q.trim();
      if (!want) return [];
      const rows = await tx.query<{ person_id: string; display_name: string | null; roles: string[] }>(
        'select person_id, display_name, roles from inst.tdev_find_colleagues($1, $2, $3)',
        [tenantId, want, limit],
      );
      return rows.map((r): Colleague => ({ personId: r.person_id, displayName: r.display_name, roles: r.roles }));
    },
    async groups(tenantId) {
      const rows = await tx.query<GroupRow>(
        'select id, tenant_id, subject, subject_key, created_by, created_at from inst.tdev_practice_groups where tenant_id = $1 order by subject_key',
        [tenantId],
      );
      return rows.map(groupOf);
    },
    async addGroup(g) {
      const rows = await tx.query<{ id: string }>(
        `insert into inst.tdev_practice_groups (id, tenant_id, subject, subject_key, created_by, created_at) values ($1, $2, $3, $4, $5, $6)
         on conflict do nothing returning id`,
        [g.id, g.tenantId, g.subject, g.subjectKey, g.createdBy, g.createdAt],
      );
      return rows.length === 1;
    },
    async join(m: GroupMember) {
      const rows = await tx.query<{ person_id: string }>(
        `insert into inst.tdev_group_members (tenant_id, group_id, person_id, joined_at) values ($1, $2, $3, $4)
         on conflict (group_id, person_id) do nothing returning person_id`,
        [m.tenantId, m.groupId, m.personId, m.joinedAt],
      );
      return rows.length === 1;
    },
    async leave(tenantId, groupId) {
      const rows = await tx.query<{ person_id: string }>(
        'delete from inst.tdev_group_members where tenant_id = $1 and group_id = $2 and person_id = inst.current_person() returning person_id',
        [tenantId, groupId],
      );
      return rows.length === 1;
    },
    async members(tenantId, groupId) {
      const rows = await tx.query<{ tenant_id: string; group_id: string; person_id: string; joined_at: Num }>(
        `select tenant_id, group_id, person_id, joined_at from inst.tdev_group_members
          where tenant_id = $1 and ($2::text is null or group_id = $2) order by joined_at, person_id`,
        [tenantId, groupId ?? null],
      );
      return rows.map(r => ({ tenantId: r.tenant_id, groupId: r.group_id, personId: r.person_id, joinedAt: n(r.joined_at) }));
    },
  };
}

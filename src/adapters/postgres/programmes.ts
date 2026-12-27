/**
 * ProgrammeStore and CaseLinkStore over cloud/sql/institutions/057_programmes.sql (plan U1-PROG, docs/adr/093, 094). It
 * runs in the tenancy transaction, which names the person; row-level security decides what that person reads and
 * writes. Registering, waiting for a seat and dropping go through the file's security-definer functions, which lock the
 * section's row and count its seats under the lock. Statements are parameterised.
 */
import {
  earned,
  type Course,
  type CourseRecord,
  type CourseSection,
  type Programme,
  type ProgrammeCourse,
  type CourseComponent,
  type ElectiveGroup,
  type ProgrammeMember,
  type RegistrationSetting,
  type SectionOffering,
} from '../../contracts/programmes.ts';
import { ENROLMENT_COLUMNS, enrolmentOf, type EnrolmentRow } from './enrolment.ts';
import type { CaseLink, CaseLinkStore } from '../../ports/case-links.ts';
import type { CatalogueWrite, ProgrammeStore, RegisterResult } from '../../ports/programmes.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Ms = number | string;
const n = (v: Ms): number => Number(v);
const nn = (v: Ms | null): number | null => (v === null ? null : Number(v));

interface CourseRow {
  id: string;
  tenant_id: string;
  code: string;
  title: string;
  ects: string | number;
  prerequisites: string[];
  unit_id: string | null;
  components: CourseComponent[] | null;
  status: Course['status'];
  updated_by: string;
  updated_at: Ms;
  revision: number;
}
const COURSE = 'id, tenant_id, code, title, ects, prerequisites, unit_id, status, updated_by, updated_at, revision, components';
const courseOf = (r: CourseRow): Course => ({
  id: r.id,
  tenantId: r.tenant_id,
  code: r.code,
  title: r.title,
  ects: Number(r.ects),
  prerequisites: r.prerequisites,
  unitId: r.unit_id,
  components: r.components ?? [],
  status: r.status,
  updatedBy: r.updated_by,
  updatedAt: n(r.updated_at),
  revision: r.revision,
});

interface ProgrammeRow {
  id: string;
  tenant_id: string;
  code: string;
  name: string;
  unit_id: string | null;
  ects: string | number;
  max_term_ects: string | number;
  courses: ProgrammeCourse[];
  groups: ElectiveGroup[] | null;
  status: Programme['status'];
  updated_by: string;
  updated_at: Ms;
  revision: number;
}
const PROGRAMME = 'id, tenant_id, code, name, unit_id, ects, max_term_ects, courses, status, updated_by, updated_at, revision, groups';
const programmeOf = (r: ProgrammeRow): Programme => ({
  id: r.id,
  tenantId: r.tenant_id,
  code: r.code,
  name: r.name,
  unitId: r.unit_id,
  ects: Number(r.ects),
  maxTermEcts: Number(r.max_term_ects),
  courses: r.courses,
  groups: r.groups ?? [],
  status: r.status,
  updatedBy: r.updated_by,
  updatedAt: n(r.updated_at),
  revision: r.revision,
});

interface MemberRow {
  tenant_id: string;
  programme_id: string;
  person_id: string;
  from_ms: Ms;
  until_ms: Ms | null;
  admitted_by: string;
}
const memberOf = (r: MemberRow): ProgrammeMember => ({
  tenantId: r.tenant_id,
  programmeId: r.programme_id,
  personId: r.person_id,
  from: n(r.from_ms),
  until: nn(r.until_ms),
  admittedBy: r.admitted_by,
});

interface SectionRow {
  tenant_id: string;
  class_id: string;
  course_id: string;
  intake_id: string;
  term_id: string | null;
  offered_by: string;
  offered_at: Ms;
  revision: number;
}
const SECTION = 'tenant_id, class_id, course_id, intake_id, term_id, offered_by, offered_at, revision';
const sectionOf = (r: SectionRow): CourseSection => ({
  tenantId: r.tenant_id,
  classId: r.class_id,
  courseId: r.course_id,
  intakeId: r.intake_id,
  termId: r.term_id,
  offeredBy: r.offered_by,
  offeredAt: n(r.offered_at),
  revision: r.revision,
});

export function pgProgrammeStore(tx: SqlClient): ProgrammeStore {
  const codeTaken = async (table: 'courses' | 'programmes', tenantId: string, code: string, id: string): Promise<boolean> =>
    (await tx.query(`select 1 from inst.${table} where tenant_id = $1 and code = $2 and id <> $3`, [tenantId, code, id])).length > 0;
  return {
    async saveCourse(c, expected): Promise<CatalogueWrite> {
      if (await codeTaken('courses', c.tenantId, c.code, c.id)) return 'code_taken';
      const args = [
        c.id,
        c.tenantId,
        c.code,
        c.title,
        c.ects,
        [...c.prerequisites],
        c.unitId,
        c.status,
        c.updatedBy,
        c.updatedAt,
        c.revision,
        [...c.components],
      ];
      const rows =
        expected === 0
          ? await tx.query(
              `insert into inst.courses (${COURSE}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) on conflict (id) do nothing returning 1`,
              args,
            )
          : await tx.query(
              `update inst.courses set code = $3, title = $4, ects = $5, prerequisites = $6, unit_id = $7, status = $8, updated_by = $9,
                      updated_at = $10, revision = $11, components = $12
                where id = $1 and tenant_id = $2 and revision = $13 returning 1`,
              [...args, expected],
            );
      return rows.length === 1 ? 'ok' : 'stale';
    },
    async courses(tenantId, ids) {
      const rows = await tx.query<CourseRow>(
        `select ${COURSE} from inst.courses where tenant_id = $1 and ($2::text[] is null or id = any ($2)) order by code limit 5000`,
        [tenantId, ids ? [...ids] : null],
      );
      return rows.map(courseOf);
    },
    async saveProgramme(p, expected): Promise<CatalogueWrite> {
      if (await codeTaken('programmes', p.tenantId, p.code, p.id)) return 'code_taken';
      const args = [
        p.id,
        p.tenantId,
        p.code,
        p.name,
        p.unitId,
        p.ects,
        p.maxTermEcts,
        JSON.stringify(p.courses),
        p.status,
        p.updatedBy,
        p.updatedAt,
        p.revision,
        JSON.stringify(p.groups),
      ];
      const rows =
        expected === 0
          ? await tx.query(
              `insert into inst.programmes (${PROGRAMME}) values ($1, $2, $3, $4, $5, $6, $7, ($8::text)::jsonb, $9, $10, $11, $12, ($13::text)::jsonb) on conflict (id) do nothing returning 1`,
              args,
            )
          : await tx.query(
              `update inst.programmes set code = $3, name = $4, unit_id = $5, ects = $6, max_term_ects = $7, courses = ($8::text)::jsonb, status = $9,
                      updated_by = $10, updated_at = $11, revision = $12, groups = ($13::text)::jsonb
                where id = $1 and tenant_id = $2 and revision = $14 returning 1`,
              [...args, expected],
            );
      return rows.length === 1 ? 'ok' : 'stale';
    },
    async programmes(tenantId, ids) {
      const rows = await tx.query<ProgrammeRow>(
        `select ${PROGRAMME} from inst.programmes where tenant_id = $1 and ($2::text[] is null or id = any ($2)) order by code limit 1000`,
        [tenantId, ids ? [...ids] : null],
      );
      return rows.map(programmeOf);
    },
    async admit(m) {
      const rows = await tx.query(
        `insert into inst.programme_members (tenant_id, programme_id, person_id, from_ms, until_ms, admitted_by)
         values ($1, $2, $3, $4, $5, $6)
         on conflict (tenant_id, programme_id, person_id) where until_ms is null do nothing returning 1`,
        [m.tenantId, m.programmeId, m.personId, m.from, m.until, m.admittedBy],
      );
      return rows.length === 1 ? 'admitted' : 'already';
    },
    async members(tenantId, personId) {
      const rows = await tx.query<MemberRow>(
        `select tenant_id, programme_id, person_id, from_ms, until_ms, admitted_by from inst.programme_members
          where tenant_id = $1 and person_id = $2 order by from_ms, programme_id`,
        [tenantId, personId],
      );
      return rows.map(memberOf);
    },
    async membersOf(tenantId, personIds) {
      if (!personIds.length) return [];
      const rows = await tx.query<MemberRow>(
        `select tenant_id, programme_id, person_id, from_ms, until_ms, admitted_by from inst.programme_members
          where tenant_id = $1 and person_id = any ($2) order by person_id, from_ms, programme_id`,
        [tenantId, [...personIds]],
      );
      return rows.map(memberOf);
    },
    async cohort(tenantId, programmeId) {
      const rows = await tx.query<MemberRow>(
        `select tenant_id, programme_id, person_id, from_ms, until_ms, admitted_by from inst.programme_members
          where tenant_id = $1 and programme_id = $2 order by from_ms, person_id`,
        [tenantId, programmeId],
      );
      return rows.map(memberOf);
    },
    async saveSection(s, expected) {
      const args = [s.tenantId, s.classId, s.courseId, s.intakeId, s.termId, s.offeredBy, s.offeredAt, s.revision];
      const rows =
        expected === 0
          ? await tx.query(
              `insert into inst.course_sections (${SECTION}) values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (tenant_id, class_id) do nothing returning 1`,
              args,
            )
          : await tx.query(
              `update inst.course_sections set course_id = $3, intake_id = $4, term_id = $5, offered_by = $6, offered_at = $7, revision = $8
                where tenant_id = $1 and class_id = $2 and revision = $9 returning 1`,
              [...args, expected],
            );
      return rows.length === 1;
    },
    async sections(tenantId, filter = {}) {
      const rows = await tx.query<SectionRow>(
        `select ${SECTION} from inst.course_sections
          where tenant_id = $1 and ($2::text[] is null or class_id = any ($2)) and ($3::text is null or course_id = $3)
          order by class_id limit 5000`,
        [tenantId, filter.classIds ? [...filter.classIds] : null, filter.courseId ?? null],
      );
      return rows.map(sectionOf);
    },
    async settings(tenantId) {
      const rows = await tx.query<{
        tenant_id: string;
        key: RegistrationSetting['key'];
        level: RegistrationSetting['level'];
        target: string;
        value: unknown;
        lock: boolean;
        set_by: string;
        set_at: Ms;
      }>('select tenant_id, key, level, target, value, lock, set_by, set_at from inst.registration_settings where tenant_id = $1', [
        tenantId,
      ]);
      return rows.map(r => ({
        tenantId: r.tenant_id,
        key: r.key,
        level: r.level,
        target: r.target,
        value: r.value ?? null,
        lock: r.lock,
        setBy: r.set_by,
        setAt: n(r.set_at),
      }));
    },
    async putSetting(s) {
      await tx.query(
        `insert into inst.registration_settings (tenant_id, key, level, target, value, lock, set_by, set_at)
         values ($1, $2, $3, $4, ($5::text)::jsonb, $6, $7, $8)
         on conflict (tenant_id, key, level, target) do update set value = excluded.value, lock = excluded.lock, set_by = excluded.set_by,
           set_at = excluded.set_at`,
        [s.tenantId, s.key, s.level, s.target, s.value === null ? null : JSON.stringify(s.value), s.lock, s.setBy, s.setAt],
      );
    },
    async lockRegistrations(tenantId, personId) {
      await tx.query('select inst.lock_registrations($1, $2)', [tenantId, personId]);
    },
    async enrolInSection(e, capacity): Promise<RegisterResult> {
      const rows = await tx.query<{ r: RegisterResult }>('select inst.enrol_in_section($1, $2, $3, $4, $5, $6) as r', [
        e.id,
        e.tenantId,
        e.classId,
        e.personId,
        capacity,
        e.from,
      ]);
      const r = rows[0]?.r;
      return r ? { status: r.status, taken: r.taken } : { status: 'refused', taken: 0 };
    },
    async joinWaitlist(a) {
      const rows = await tx.query<{ r: 'waitlisted' | 'already' | 'refused' }>(
        'select inst.join_section_waitlist($1, $2, $3, $4, $5) as r',
        [a.id, a.tenantId, a.classId, a.detailsSealed, a.submittedAt],
      );
      return rows[0]?.r ?? 'refused';
    },
    async dropSection(e, expected, change) {
      const rows = await tx.query<{ r: boolean }>('select inst.drop_section($1, $2, $3, $4, $5) as r', [
        e.id,
        expected,
        e.until ?? change.changedAt,
        change.id,
        change.reasonSealed,
      ]);
      return rows[0]?.r === true;
    },
    async offerings(tenantId, classIds): Promise<readonly SectionOffering[]> {
      if (!classIds.length) return [];
      const rows = await tx.query<{
        class_id: string;
        title: string;
        slots: SectionOffering['slots'] | null;
        teacher_ids: string[] | null;
      }>(`select class_id, title, slots, teacher_ids from inst.section_offerings($1, $2)`, [tenantId, [...classIds]]);
      return rows.map(r => ({ classId: r.class_id, title: r.title, slots: r.slots ?? [], teacherIds: r.teacher_ids ?? [] }));
    },
    async registrations(tenantId, classIds) {
      if (!classIds.length) return [];
      const rows = await tx.query<EnrolmentRow>(
        `select ${ENROLMENT_COLUMNS} from inst.enrolments where tenant_id = $1 and role = 'learner' and class_id = any ($2) order by from_ms, id limit 20000`,
        [tenantId, [...classIds]],
      );
      return rows.map(enrolmentOf);
    },
    async progress(tenantId, personId) {
      const programmes = (
        await tx.query<MemberRow>(
          `select tenant_id, programme_id, person_id, from_ms, until_ms, admitted_by from inst.programme_members
            where tenant_id = $1 and person_id = $2 order by from_ms, programme_id`,
          [tenantId, personId],
        )
      ).map(memberOf);
      const rows = await tx.query<{
        course_id: string;
        code: string;
        ects: string | number;
        class_id: string;
        enrolment_id: string;
        term_id: string | null;
        state: string;
        graduated: boolean;
        from_ms: Ms;
        until_ms: Ms | null;
      }>(
        `select c.id as course_id, c.code, c.ects, e.class_id, e.id as enrolment_id, s.term_id, e.state,
                exists (select 1 from inst.enrolment_changes h where h.enrolment_id = e.id and h.action = 'graduate') as graduated,
                e.from_ms, e.until_ms
           from inst.enrolments e
           join inst.course_sections s on s.tenant_id = e.tenant_id and s.class_id = e.class_id
           join inst.courses c on c.tenant_id = s.tenant_id and c.id = s.course_id
          where e.tenant_id = $1 and e.person_id = $2 and e.role = 'learner'
          order by e.from_ms, e.id`,
        [tenantId, personId],
      );
      const courses: CourseRecord[] = rows.map(r => ({
        courseId: r.course_id,
        code: r.code,
        ects: Number(r.ects),
        classId: r.class_id,
        enrolmentId: r.enrolment_id,
        termId: r.term_id,
        state: r.state,
        completed: r.state === 'graduated' || (r.state === 'archived' && r.graduated),
        from: n(r.from_ms),
        until: nn(r.until_ms),
      }));
      const done = earned(courses);
      return { tenantId, personId, programmes, courses, completed: done.completed, ectsEarned: done.ects };
    },
  };
}

interface CaseRow {
  tenant_id: string;
  framework_id: string;
  case_id: string;
  kind: CaseLink['kind'];
  outcome_id: string | null;
  parent_case_id: string | null;
  type: string | null;
  origin_case_id: string | null;
  destination_case_id: string | null;
  changed_at: string | null;
}
const CASE = 'tenant_id, framework_id, case_id, kind, outcome_id, parent_case_id, type, origin_case_id, destination_case_id, changed_at';

export function pgCaseLinkStore(tx: SqlClient): CaseLinkStore {
  return {
    async caseLinks(tenantId, q) {
      const rows = await tx.query<CaseRow>(
        `select ${CASE} from inst.case_links
          where tenant_id = $1 and ($2::text[] is null or case_id = any ($2)) and ($3::text is null or framework_id = $3)
          order by framework_id, case_id`,
        [tenantId, q.caseIds ? [...q.caseIds] : null, q.frameworkId ?? null],
      );
      return rows.map(r => ({
        tenantId: r.tenant_id,
        frameworkId: r.framework_id,
        caseId: r.case_id,
        kind: r.kind,
        outcomeId: r.outcome_id,
        parentCaseId: r.parent_case_id,
        type: r.type,
        originCaseId: r.origin_case_id,
        destinationCaseId: r.destination_case_id,
        changedAt: r.changed_at,
      }));
    },
    async addCaseLinks(links) {
      if (!links.length) return;
      const col = <K extends keyof CaseLink>(k: K) => links.map(l => l[k]);
      await tx.query(
        `insert into inst.case_links (${CASE})
         select * from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[])`,
        [
          col('tenantId'),
          col('frameworkId'),
          col('caseId'),
          col('kind'),
          col('outcomeId'),
          col('parentCaseId'),
          col('type'),
          col('originCaseId'),
          col('destinationCaseId'),
          col('changedAt'),
        ],
      );
    },
  };
}

/**
 * ProgrammeStore and CaseLinkStore in memory, as cloud/sql/institutions/057_programmes.sql: the generated row rules
 * (policyOf), the unique codes, the unit a section or an admission counts in, and the security-definer functions
 * inst.enrol_in_section, inst.join_section_waitlist and inst.drop_section (the seats counted under the section's lock:
 * the memory tenancy runs one unit of work at a time, which is that lock). Its tables live in the memory tenancy's
 * (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import type { Application, Enrolment, EnrolmentChange, Intake } from '../../contracts/enrolment.ts';
import type { Course, CourseRecord, CourseSection, Programme, ProgrammeMember, RegistrationSetting } from '../../contracts/programmes.ts';
import { earned } from '../../contracts/programmes.ts';
import type { Membership } from '../../contracts/tenancy.ts';
import type { OrgUnit } from '../../contracts/school.ts';
import type { CaseLink, CaseLinkStore } from '../../ports/case-links.ts';
import type { ProgrammeStore } from '../../ports/programmes.ts';
import type { ClassSpace } from '../../contracts/classroom.ts';
import type { Timetable } from '../../contracts/schedule.ts';
import type { ClassStaff } from '../../contracts/school.ts';
import { classUnit } from './enrolment.ts';

export interface ProgrammeTables {
  courses: Map<string, Course>;
  programmes: Map<string, Programme>;
  programmeMembers: ProgrammeMember[];
  /** key: tenant|class */
  courseSections: Map<string, CourseSection>;
  /** key: tenant|key|level|target */
  registrationSettings: Map<string, RegistrationSetting>;
  caseLinks: CaseLink[];
}

export const emptyProgrammeTables = (): ProgrammeTables => ({
  courses: new Map(),
  programmes: new Map(),
  programmeMembers: [],
  courseSections: new Map(),
  registrationSettings: new Map(),
  caseLinks: [],
});

export const copyProgrammeTables = (t: ProgrammeTables): ProgrammeTables => ({
  courses: new Map(t.courses),
  programmes: new Map(t.programmes),
  programmeMembers: [...t.programmeMembers],
  courseSections: new Map(t.courseSections),
  registrationSettings: new Map(t.registrationSettings),
  caseLinks: [...t.caseLinks],
});

interface Db {
  t: ProgrammeTables & {
    members: Map<string, Membership>;
    orgUnits: Map<string, OrgUnit>;
    enrolments: Enrolment[];
    enrolmentChanges: EnrolmentChange[];
    applications: Map<string, Application>;
    intakes: Map<string, Intake>;
    spaces: Map<string, ClassSpace>;
    timetables: Map<string, Timetable>;
    classStaff: ClassStaff[];
  };
}

const k = (...parts: string[]): string => parts.join('|');
const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const running = (e: Enrolment): boolean => e.role === 'learner' && e.until === null;

/** inst.erase_step for these tables: the person's admissions go; their name on the catalogue's rows is anonymised. */
export function eraseProgrammes(
  db: Db,
  t: string,
  who: string,
  anon: string,
): { erased: Record<string, number>; anonymised: Record<string, number> } {
  const before = db.t.programmeMembers.length;
  db.t.programmeMembers = db.t.programmeMembers.filter(m => !(m.tenantId === t && m.personId === who));
  const gone = before - db.t.programmeMembers.length;
  const counts = { admitted_by: 0, courses: 0, programmes: 0, sections: 0, settings: 0 };
  db.t.programmeMembers = db.t.programmeMembers.map(m =>
    m.tenantId === t && m.admittedBy === who ? (counts.admitted_by++, { ...m, admittedBy: anon }) : m,
  );
  for (const [id, c] of db.t.courses)
    if (c.tenantId === t && c.updatedBy === who) {
      counts.courses++;
      db.t.courses.set(id, { ...c, updatedBy: anon });
    }
  for (const [id, p] of db.t.programmes)
    if (p.tenantId === t && p.updatedBy === who) {
      counts.programmes++;
      db.t.programmes.set(id, { ...p, updatedBy: anon });
    }
  for (const [id, s] of db.t.courseSections)
    if (s.tenantId === t && s.offeredBy === who) {
      counts.sections++;
      db.t.courseSections.set(id, { ...s, offeredBy: anon });
    }
  for (const [id, s] of db.t.registrationSettings)
    if (s.tenantId === t && s.setBy === who) {
      counts.settings++;
      db.t.registrationSettings.set(id, { ...s, setBy: anon });
    }
  return {
    erased: { programme_members: gone },
    anonymised: {
      programme_members_admitted_by: counts.admitted_by,
      courses_updated_by: counts.courses,
      programmes_updated_by: counts.programmes,
      course_sections_offered_by: counts.sections,
      registration_settings_set_by: counts.settings,
    },
  };
}

/** The export part of these tables: the person's admissions. */
export const exportProgrammes = (db: Db, tenantId: string, s: string): Record<'programme_members', Record<string, unknown>[]> => ({
  programme_members: db.t.programmeMembers
    .filter(m => m.tenantId === tenantId && m.personId === s)
    .map(m => ({
      tenant_id: m.tenantId,
      programme_id: m.programmeId,
      person_id: m.personId,
      from_ms: m.from,
      until_ms: m.until,
      admitted_by: m.admittedBy,
    })),
});

export function programmesFor(db: Db, f: RowFacts): ProgrammeStore {
  const P = {
    course: policyOf('courses'),
    prog: policyOf('programmes'),
    member: policyOf('programme_members'),
    section: policyOf('course_sections'),
    setting: policyOf('registration_settings'),
    enrol: policyOf('enrolments'),
    change: policyOf('enrolment_changes'),
  };
  const courseRow = (c: Course) => ({ tenant_id: c.tenantId, unit_id: c.unitId, updated_by: c.updatedBy });
  const progRow = (p: Programme) => ({ tenant_id: p.tenantId, unit_id: p.unitId, updated_by: p.updatedBy });
  const memberRow = (m: ProgrammeMember) => ({
    tenant_id: m.tenantId,
    person_id: m.personId,
    admitted_by: m.admittedBy,
    unit_id: db.t.programmes.get(m.programmeId)?.unitId ?? null,
  });
  const sectionRow = (s: CourseSection) => ({
    tenant_id: s.tenantId,
    unit_id: classUnit(db, s.tenantId, s.classId, null),
    offered_by: s.offeredBy,
  });
  const settingRow = (s: RegistrationSetting) => ({ tenant_id: s.tenantId, set_by: s.setBy });
  const enrolRow = (e: Enrolment) => ({
    tenant_id: e.tenantId,
    person_id: e.personId,
    class_id: e.classId,
    role: e.role,
    unit_id: classUnit(db, e.tenantId, e.classId, e.unitId),
  });
  const changeRow = (c: EnrolmentChange) => ({ tenant_id: c.tenantId, person_id: c.personId, unit_id: c.unitId, changed_by: c.changedBy });

  /** a catalogue write: unique code, the revision read, the row rules */
  function write<T extends { id: string; tenantId: string; code: string; revision: number }>(
    m: Map<string, T>,
    rule: (typeof P)['course'],
    row: (x: T) => Record<string, unknown>,
    x: T,
    expected: number,
  ): Promise<'ok' | 'stale' | 'code_taken'> {
    const was = m.get(x.id);
    if ([...m.values()].some(o => o.tenantId === x.tenantId && o.code === x.code && o.id !== x.id)) return Promise.resolve('code_taken');
    if (expected === 0) {
      if (was) return Promise.resolve('stale');
      if (!rowAllowed(rule.insert, row(x), f)) return refused('this row of the catalogue');
      m.set(x.id, x);
      return Promise.resolve('ok');
    }
    if (!was || was.tenantId !== x.tenantId || was.revision !== expected) return Promise.resolve('stale');
    if (!rule.update || !rowAllowed(rule.update, row(was), f)) return Promise.resolve('stale');
    if (!rowAllowed(rule.updateCheck ?? rule.update, row(x), f)) return refused('this change of the catalogue');
    m.set(x.id, x);
    return Promise.resolve('ok');
  }

  /** inst.section_writer */
  const sectionWriter = (s: CourseSection, person: string): boolean => {
    const me = f.person;
    const m = db.t.members.get(k(s.tenantId, person));
    if (!me || !m || m.status !== 'active' || !m.roles.includes('learner')) return false;
    const unit = classUnit(db, s.tenantId, s.classId, null);
    return (
      person === me ||
      f.holds(s.tenantId, ['owner', 'admin', 'staff']) ||
      (unit !== null && f.mayInUnit(s.tenantId, unit, 'enrolment.manage'))
    );
  };

  return {
    saveCourse: (c, expected) => write(db.t.courses, P.course, courseRow, c, expected),
    courses(tenantId, ids) {
      return Promise.resolve(
        [...db.t.courses.values()]
          .filter(c => c.tenantId === tenantId && (!ids || ids.includes(c.id)) && rowAllowed(P.course.select, courseRow(c), f))
          .sort((a, b) => a.code.localeCompare(b.code)),
      );
    },
    saveProgramme: (p, expected) => write(db.t.programmes, P.prog, progRow, p, expected),
    programmes(tenantId, ids) {
      return Promise.resolve(
        [...db.t.programmes.values()]
          .filter(p => p.tenantId === tenantId && (!ids || ids.includes(p.id)) && rowAllowed(P.prog.select, progRow(p), f))
          .sort((a, b) => a.code.localeCompare(b.code)),
      );
    },
    admit(m) {
      if (!db.t.programmes.get(m.programmeId) || db.t.programmes.get(m.programmeId)?.tenantId !== m.tenantId)
        return Promise.reject(new Error('programme_members: no programme'));
      if (!rowAllowed(P.member.insert, memberRow(m), f)) return refused('this admission');
      if (
        db.t.programmeMembers.some(
          x => x.tenantId === m.tenantId && x.programmeId === m.programmeId && x.personId === m.personId && x.until === null,
        )
      )
        return Promise.resolve('already');
      db.t.programmeMembers.push(m);
      return Promise.resolve('admitted');
    },
    members(tenantId, personId) {
      return Promise.resolve(
        db.t.programmeMembers
          .filter(m => m.tenantId === tenantId && m.personId === personId && rowAllowed(P.member.select, memberRow(m), f))
          .sort((a, b) => a.from - b.from || a.programmeId.localeCompare(b.programmeId)),
      );
    },
    membersOf(tenantId, personIds) {
      const want = new Set(personIds);
      return Promise.resolve(
        db.t.programmeMembers
          .filter(m => m.tenantId === tenantId && want.has(m.personId) && rowAllowed(P.member.select, memberRow(m), f))
          .sort((a, b) => a.personId.localeCompare(b.personId) || a.from - b.from || a.programmeId.localeCompare(b.programmeId)),
      );
    },
    cohort(tenantId, programmeId) {
      return Promise.resolve(
        db.t.programmeMembers
          .filter(m => m.tenantId === tenantId && m.programmeId === programmeId && rowAllowed(P.member.select, memberRow(m), f))
          .sort((a, b) => a.from - b.from || a.personId.localeCompare(b.personId)),
      );
    },
    saveSection(s, expected) {
      const key = k(s.tenantId, s.classId);
      const was = db.t.courseSections.get(key);
      if (!db.t.courses.has(s.courseId) || !db.t.intakes.has(s.intakeId))
        return Promise.reject(new Error('course_sections: no course or intake'));
      if ([...db.t.courseSections.values()].some(o => o.tenantId === s.tenantId && o.intakeId === s.intakeId && o.classId !== s.classId))
        return Promise.reject(new Error('course_sections: the intake is another section’s'));
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!rowAllowed(P.section.insert, sectionRow(s), f)) return refused('this section');
        db.t.courseSections.set(key, s);
        return Promise.resolve(true);
      }
      if (!was || was.revision !== expected) return Promise.resolve(false);
      if (!P.section.update || !rowAllowed(P.section.update, sectionRow(was), f)) return Promise.resolve(false);
      if (!rowAllowed(P.section.updateCheck ?? P.section.update, sectionRow(s), f)) return refused('this change of a section');
      db.t.courseSections.set(key, s);
      return Promise.resolve(true);
    },
    sections(tenantId, filter = {}) {
      return Promise.resolve(
        [...db.t.courseSections.values()]
          .filter(
            s =>
              s.tenantId === tenantId &&
              (!filter.classIds || filter.classIds.includes(s.classId)) &&
              (!filter.courseId || s.courseId === filter.courseId) &&
              rowAllowed(P.section.select, sectionRow(s), f),
          )
          .sort((a, b) => a.classId.localeCompare(b.classId)),
      );
    },
    settings(tenantId) {
      return Promise.resolve(
        [...db.t.registrationSettings.values()].filter(s => s.tenantId === tenantId && rowAllowed(P.setting.select, settingRow(s), f)),
      );
    },
    putSetting(s) {
      if (s.level === 'tenant' && s.target !== s.tenantId) return Promise.reject(new Error('registration_settings: a tenant’s own'));
      if (s.level === 'programme' && s.key !== 'enrolment.window') return Promise.reject(new Error('registration_settings: window only'));
      const key = k(s.tenantId, s.key, s.level, s.target);
      const was = db.t.registrationSettings.get(key);
      if (was ? !P.setting.update || !rowAllowed(P.setting.update, settingRow(was), f) : !rowAllowed(P.setting.insert, settingRow(s), f))
        return refused('this setting');
      if (!rowAllowed(P.setting.updateCheck ?? P.setting.insert, settingRow(s), f)) return refused('this setting');
      db.t.registrationSettings.set(key, s);
      return Promise.resolve();
    },
    offerings(tenantId, classIds) {
      // inst.section_offerings: any active member of the tenant, whatever the row rules of the class say
      const me = f.person ? db.t.members.get(k(tenantId, f.person)) : undefined;
      if (!me || me.status !== 'active') return Promise.resolve([]);
      return Promise.resolve(
        classIds
          .filter(id => db.t.courseSections.has(k(tenantId, id)))
          .map(id => {
            const space = db.t.spaces.get(id);
            const tt = db.t.timetables.get(`${tenantId}\u0000${id}`); // the schedule's key (memory/schedule.ts)
            const slots = (tt?.slots ?? []).map(x => ({ weekday: x.weekday, starts: x.starts, ends: x.ends }));
            const teachers = [
              ...(tt?.slots ?? []).map(x => x.teacherId),
              ...db.t.classStaff.filter(x => x.tenantId === tenantId && x.classId === id && x.role === 'coteacher').map(x => x.personId),
            ];
            if (!teachers.length && space) teachers.push(space.createdBy);
            return { classId: id, title: space?.title ?? '', slots, teacherIds: [...new Set(teachers)] };
          }),
      );
    },
    registrations(tenantId, classIds) {
      return Promise.resolve(
        db.t.enrolments.filter(
          e =>
            e.tenantId === tenantId &&
            e.role === 'learner' &&
            e.classId !== null &&
            classIds.includes(e.classId) &&
            rowAllowed(P.enrol.select, enrolRow(e), f),
        ),
      );
    },
    lockRegistrations() {
      // the units of work of the memory store run one at a time already
      return Promise.resolve();
    },
    enrolInSection(e, capacity) {
      const s = db.t.courseSections.get(k(e.tenantId, e.classId ?? ''));
      if (!s || !sectionWriter(s, e.personId)) return Promise.resolve({ status: 'refused', taken: 0 });
      if (db.t.enrolments.some(x => x.tenantId === e.tenantId && x.classId === s.classId && x.personId === e.personId && running(x)))
        return Promise.resolve({ status: 'already', taken: 0 });
      const taken =
        db.t.enrolments.filter(x => x.tenantId === e.tenantId && x.classId === s.classId && running(x)).length +
        [...db.t.applications.values()].filter(
          a =>
            a.tenantId === e.tenantId &&
            a.intakeId === s.intakeId &&
            a.status === 'offered' &&
            (a.offerExpiresAt === null || a.offerExpiresAt > e.from),
        ).length +
        // a seat someone else waits for is theirs (S1-08)
        [...db.t.applications.values()].filter(
          a =>
            a.tenantId === e.tenantId &&
            a.intakeId === s.intakeId &&
            a.kind === 'registration' &&
            (a.status === 'waitlisted' || a.status === 'submitted') &&
            a.applicantId !== e.personId,
        ).length;
      if (taken >= capacity) return Promise.resolve({ status: 'full', taken });
      db.t.enrolments.push({
        ...e,
        invitationId: null,
        role: 'learner',
        classId: s.classId,
        until: null,
        state: 'active',
        unitId: classUnit(db, e.tenantId, s.classId, null),
        applicationId: null,
        previousId: null,
        suspendedUntil: null,
        revision: 1,
        updatedAt: e.from,
      });
      return Promise.resolve({ status: 'enrolled', taken });
    },
    joinWaitlist(a) {
      const s = db.t.courseSections.get(k(a.tenantId, a.classId ?? ''));
      const me = f.person;
      if (!s || !me || !sectionWriter(s, me)) return Promise.resolve('refused');
      if (
        [...db.t.applications.values()].some(
          x =>
            x.tenantId === a.tenantId &&
            x.intakeId === s.intakeId &&
            x.applicantId === me &&
            x.kind === 'registration' &&
            (x.status === 'submitted' || x.status === 'waitlisted' || x.status === 'offered'),
        )
      )
        return Promise.resolve('already');
      if (db.t.applications.has(a.id)) return Promise.reject(new Error('duplicate application id'));
      db.t.applications.set(a.id, {
        ...a,
        intakeId: s.intakeId,
        kind: 'registration',
        applicantId: me,
        unitId: classUnit(db, a.tenantId, s.classId, null),
        classId: s.classId,
        status: 'waitlisted',
        waitlistedAt: a.submittedAt,
        updatedBy: me,
        updatedAt: a.submittedAt,
        revision: 1,
      });
      return Promise.resolve('waitlisted');
    },
    dropSection(e, expected, change) {
      const i = db.t.enrolments.findIndex(x => x.id === e.id);
      const was = db.t.enrolments[i];
      if (!was || was.revision !== expected || !running(was)) return Promise.resolve(false);
      const s = db.t.courseSections.get(k(was.tenantId, was.classId ?? ''));
      if (!s || !sectionWriter(s, was.personId)) return Promise.resolve(false);
      const at = e.until ?? change.changedAt;
      db.t.enrolments[i] = { ...was, state: 'dropped', until: at, suspendedUntil: null, revision: was.revision + 1, updatedAt: at };
      db.t.enrolmentChanges.push({
        ...change,
        tenantId: was.tenantId,
        enrolmentId: was.id,
        personId: was.personId,
        action: 'drop',
        fromState: was.state,
        toState: 'dropped',
        fromClassId: was.classId,
        toClassId: null,
        nextEnrolmentId: null,
        unitId: classUnit(db, was.tenantId, was.classId, was.unitId),
        destination: null,
        changedBy: f.person ?? change.changedBy,
        changedAt: at,
      });
      return Promise.resolve(true);
    },
    progress(tenantId, personId) {
      const programmes = db.t.programmeMembers
        .filter(m => m.tenantId === tenantId && m.personId === personId && rowAllowed(P.member.select, memberRow(m), f))
        .sort((a, b) => a.from - b.from || a.programmeId.localeCompare(b.programmeId));
      const graduated = new Set(
        db.t.enrolmentChanges
          .filter(
            c =>
              c.tenantId === tenantId && c.personId === personId && c.action === 'graduate' && rowAllowed(P.change.select, changeRow(c), f),
          )
          .map(c => c.enrolmentId),
      );
      const courses: CourseRecord[] = [];
      for (const e of db.t.enrolments) {
        if (e.tenantId !== tenantId || e.personId !== personId || e.role !== 'learner' || e.classId === null) continue;
        if (!rowAllowed(P.enrol.select, enrolRow(e), f)) continue;
        const s = db.t.courseSections.get(k(tenantId, e.classId));
        const c = s ? db.t.courses.get(s.courseId) : undefined;
        if (!s || !c) continue;
        courses.push({
          courseId: c.id,
          code: c.code,
          ects: c.ects,
          classId: e.classId,
          enrolmentId: e.id,
          termId: s.termId,
          state: e.state,
          completed: e.state === 'graduated' || (e.state === 'archived' && graduated.has(e.id)),
          from: e.from,
          until: e.until,
        });
      }
      courses.sort((a, b) => a.from - b.from || a.enrolmentId.localeCompare(b.enrolmentId));
      const done = earned(courses);
      return Promise.resolve({ tenantId, personId, programmes, courses, completed: done.completed, ectsEarned: done.ects });
    },
  };
}

export function caseLinksFor(db: { t: Pick<ProgrammeTables, 'caseLinks'> }, f: RowFacts): CaseLinkStore {
  const P = policyOf('case_links');
  const row = (l: CaseLink) => ({ tenant_id: l.tenantId });
  return {
    caseLinks(tenantId, q) {
      return Promise.resolve(
        db.t.caseLinks.filter(
          l =>
            l.tenantId === tenantId &&
            (!q.caseIds || q.caseIds.includes(l.caseId)) &&
            (!q.frameworkId || l.frameworkId === q.frameworkId) &&
            rowAllowed(P.select, row(l), f),
        ),
      );
    },
    addCaseLinks(links) {
      for (const l of links) {
        if (!rowAllowed(P.insert, row(l), f)) return refused('this CASE link');
        if (db.t.caseLinks.some(x => x.tenantId === l.tenantId && x.frameworkId === l.frameworkId && x.caseId === l.caseId))
          return Promise.reject(new Error('case_links: duplicate key'));
        if ((l.kind === 'item') !== (l.outcomeId !== null)) return Promise.reject(new Error('case_links: an item names its outcome'));
      }
      db.t.caseLinks.push(...links);
      return Promise.resolve();
    },
  };
}

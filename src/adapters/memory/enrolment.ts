/**
 * The lifecycle, applications and the student record of the EnrolmentStore in memory (plan S1-ENR), as
 * cloud/sql/institutions/043_enrolment_life.sql: the generated row rules (policyOf; learnerMay answered by
 * `mayForLearnerFor` as inst.person_may_for_learner does), its security-definer functions (learner_places, intake_taken,
 * submit_application), its triggers (an enrolment counts in its class's unit; one that comes from an offered place names
 * the application, which is then enrolled) and its checks. Its tables live in the memory tenancy's
 * (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts, type UnitAction } from '../../contracts/authz.ts';
import {
  isRunning,
  type Application,
  type Enrolment,
  type EnrolmentChange,
  type GuardianLink,
  type Intake,
  type RecordPart,
  type SealedPart,
  type SealedPlan,
} from '../../contracts/enrolment.ts';
import type { Membership, Tenant } from '../../contracts/tenancy.ts';
import type { OrgUnit } from '../../contracts/school.ts';
import type { EnrolmentStore } from '../../ports/enrolment.ts';
import { descendantsOf, mayInUnitFor } from './school.ts';
import type { SchoolTables } from './school.ts';

export const emptyEnrolmentTables = () => ({
  intakes: new Map<string, Intake>(),
  applications: new Map<string, Application>(),
  enrolmentChanges: [] as EnrolmentChange[],
  /** key: tenant|person */
  studentRecords: new Map<string, SealedPart>(),
  accommodations: new Map<string, SealedPart>(),
  individualPlans: new Map<string, SealedPlan>(),
  guardianLinks: new Map<string, GuardianLink>(),
});
export type EnrolmentTables = ReturnType<typeof emptyEnrolmentTables>;

export const copyEnrolmentTables = (t: EnrolmentTables): EnrolmentTables => ({
  intakes: new Map(t.intakes),
  applications: new Map(t.applications),
  enrolmentChanges: [...t.enrolmentChanges],
  studentRecords: new Map(t.studentRecords),
  accommodations: new Map(t.accommodations),
  individualPlans: new Map(t.individualPlans),
  guardianLinks: new Map(t.guardianLinks),
});

interface Db {
  t: EnrolmentTables &
    Pick<SchoolTables, 'orgUnits' | 'unitRoles' | 'customRoles' | 'members' | 'spaces' | 'classStaff'> & {
      tenants: Map<string, Tenant>;
      members: Map<string, Membership>;
      featureSwitches: Map<string, { readonly tenantId: string; readonly feature: string; readonly enabled: boolean }>;
      platformSettings: Map<string, unknown>;
      enrolments: Enrolment[];
    };
}

const k = (tenant: string, person: string): string => `${tenant}|${person}`;
const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));

/** The unit an enrolment, intake or application counts in: its class's unit, else its own (inst.class_unit_fill). */
export const classUnit = (
  db: { t: { orgUnits: Map<string, OrgUnit> } },
  tenantId: string,
  classId: string | null,
  own: string | null,
): string | null =>
  (classId !== null ? [...db.t.orgUnits.values()].find(u => u.tenantId === tenantId && u.classId === classId)?.id : undefined) ?? own;

/** An enrolment as the database holds it now (its unit follows its class's place in the tree). */
export const withUnit = (db: { t: { orgUnits: Map<string, OrgUnit> } }, e: Enrolment): Enrolment => {
  const unitId = classUnit(db, e.tenantId, e.classId, e.unitId);
  return unitId === e.unitId ? e : { ...e, unitId };
};

const running = (e: Enrolment): boolean => e.role === 'learner' && e.until === null;

/** inst.person_may_for_learner */
export function mayForLearnerFor(
  db: Db,
  person: string,
  inClass: (tenant: string, classId: string, teacher: boolean) => boolean,
): (tenant: string, learner: string, action: UnitAction, teachers: boolean) => boolean {
  const may = mayInUnitFor(db, person);
  return (tenant, learner, action, teachers) => {
    const m = db.t.members.get(k(tenant, person));
    if (!m || m.status !== 'active') return false;
    if (m.roles.includes('owner') || m.roles.includes('admin')) return true;
    return db.t.enrolments.some(e => {
      if (e.tenantId !== tenant || e.personId !== learner || !running(e)) return false;
      const unit = classUnit(db, tenant, e.classId, e.unitId);
      return (unit !== null && may(tenant, unit, action)) || (teachers && e.classId !== null && inClass(tenant, e.classId, true));
    });
  };
}

/** inst.enrolment_fill and inst.enrolment_from_offer, for an enrolment an invitation makes (accept in tenancy.ts). */
export function fromOffer(db: Db, e: Enrolment): Enrolment {
  const a = e.invitationId
    ? [...db.t.applications.values()].find(x => x.invitationId === e.invitationId && x.status === 'offered')
    : undefined;
  if (!a) return { ...e, unitId: classUnit(db, e.tenantId, e.classId, e.unitId) };
  db.t.applications.set(a.id, {
    ...a,
    status: 'enrolled',
    learnerId: e.personId,
    enrolmentId: e.id,
    updatedAt: e.from,
    revision: a.revision + 1,
  });
  return { ...e, applicationId: a.id, unitId: classUnit(db, e.tenantId, e.classId, e.unitId ?? a.unitId) };
}

/** inst.erase_step for these tables: what goes, what stays anonymised (counts, zeros too). */
export function eraseEnrolmentLife(
  db: Db,
  t: string,
  who: string,
  anon: string,
): { erased: Record<string, number>; anonymised: Record<string, number> } {
  const erased: Record<string, number> = {};
  const anonymised: Record<string, number> = {};
  const drop = <V>(m: Map<string, V>, gone: (v: V) => boolean, name: string): void => {
    let n = 0;
    for (const [key, v] of m)
      if (gone(v)) {
        m.delete(key);
        n++;
      }
    erased[name] = n;
  };
  const swap = <V extends { tenantId: string }>(m: Map<string, V>, col: keyof V, name: string): void => {
    let n = 0;
    for (const [key, v] of m)
      if (v.tenantId === t && v[col] === who) {
        m.set(key, { ...v, [col]: anon });
        n++;
      }
    anonymised[name] = n;
  };
  const before = db.t.enrolmentChanges.length;
  db.t.enrolmentChanges = db.t.enrolmentChanges.filter(c => !(c.tenantId === t && c.personId === who));
  erased['enrolment_changes'] = before - db.t.enrolmentChanges.length;
  drop(db.t.applications, a => a.tenantId === t && (a.applicantId === who || a.learnerId === who), 'applications');
  drop(db.t.studentRecords, r => r.tenantId === t && r.personId === who, 'student_records');
  drop(db.t.accommodations, r => r.tenantId === t && r.personId === who, 'accommodations');
  drop(db.t.individualPlans, r => r.tenantId === t && r.personId === who, 'individual_plans');
  drop(db.t.guardianLinks, l => l.tenantId === t && (l.learnerId === who || l.guardianId === who), 'guardian_links');
  let n = 0;
  db.t.enrolmentChanges = db.t.enrolmentChanges.map(c => (c.tenantId === t && c.changedBy === who ? (n++, { ...c, changedBy: anon }) : c));
  anonymised['enrolment_changes_changed_by'] = n;
  swap(db.t.applications, 'decidedBy', 'applications_decided_by');
  swap(db.t.applications, 'updatedBy', 'applications_updated_by');
  swap(db.t.intakes, 'updatedBy', 'intakes_updated_by');
  swap(db.t.studentRecords, 'updatedBy', 'student_records_updated_by');
  swap(db.t.accommodations, 'updatedBy', 'accommodations_updated_by');
  swap(db.t.individualPlans, 'updatedBy', 'individual_plans_updated_by');
  swap(db.t.guardianLinks, 'linkedBy', 'guardian_links_linked_by');
  return { erased, anonymised };
}

/** inst.export_parts for these tables. */
type LifePart = 'enrolment_changes' | 'applications' | 'student_records' | 'accommodations' | 'individual_plans' | 'guardian_links';
export function exportEnrolmentLife(db: Db, tenantId: string, s: string): Record<LifePart, Record<string, unknown>[]> {
  const rows = <T extends object>(list: Iterable<T>, keep: (x: T) => boolean): Record<string, unknown>[] =>
    [...list].filter(keep).map(x => ({ ...x }) as Record<string, unknown>);
  return {
    enrolment_changes: rows(db.t.enrolmentChanges, c => c.tenantId === tenantId && c.personId === s),
    applications: rows(db.t.applications.values(), a => a.tenantId === tenantId && (a.applicantId === s || a.learnerId === s)),
    student_records: rows(db.t.studentRecords.values(), r => r.tenantId === tenantId && r.personId === s),
    accommodations: rows(db.t.accommodations.values(), r => r.tenantId === tenantId && r.personId === s),
    individual_plans: rows(db.t.individualPlans.values(), r => r.tenantId === tenantId && r.personId === s),
    guardian_links: rows(db.t.guardianLinks.values(), l => l.tenantId === tenantId && (l.learnerId === s || l.guardianId === s)),
  };
}

type Life = Pick<
  EnrolmentStore,
  | 'enrolmentsOf'
  | 'learnerPlaces'
  | 'startEnrolment'
  | 'saveEnrolment'
  | 'addChange'
  | 'changes'
  | 'saveIntake'
  | 'intake'
  | 'intakes'
  | 'intakeTaken'
  | 'lockIntakes'
  | 'intakeSeats'
  | 'submitApplication'
  | 'application'
  | 'applications'
  | 'saveApplication'
  | 'recordPart'
  | 'saveRecordPart'
  | 'guardianLinks'
  | 'saveGuardianLink'
>;

export function enrolmentLifeFor(db: Db, f: RowFacts): Life {
  const person = f.person;
  const P = {
    enrol: policyOf('enrolments'),
    intake: policyOf('intakes'),
    app: policyOf('applications'),
    change: policyOf('enrolment_changes'),
    details: policyOf('student_records'),
    acc: policyOf('accommodations'),
    plan: policyOf('individual_plans'),
    link: policyOf('guardian_links'),
  };
  const enrolRow = (e: Enrolment) => ({
    tenant_id: e.tenantId,
    person_id: e.personId,
    class_id: e.classId,
    role: e.role,
    unit_id: classUnit(db, e.tenantId, e.classId, e.unitId),
  });
  const intakeRow = (i: Intake) => ({
    tenant_id: i.tenantId,
    unit_id: classUnit(db, i.tenantId, i.classId, i.unitId),
    open: i.open ? 'true' : 'false',
    updated_by: i.updatedBy,
  });
  const appRow = (a: Application) => ({
    tenant_id: a.tenantId,
    applicant_id: a.applicantId,
    unit_id: classUnit(db, a.tenantId, a.classId, a.unitId),
    updated_by: a.updatedBy,
  });
  const changeRow = (c: EnrolmentChange) => ({ tenant_id: c.tenantId, person_id: c.personId, unit_id: c.unitId, changed_by: c.changedBy });
  const partRow = (p: SealedPart | SealedPlan) => ({
    tenant_id: p.tenantId,
    person_id: p.personId,
    updated_by: p.updatedBy,
    audience: 'audience' in p ? p.audience : null,
  });
  const linkRow = (l: GuardianLink) => ({
    tenant_id: l.tenantId,
    learner_id: l.learnerId,
    guardian_id: l.guardianId,
    linked_by: l.linkedBy,
  });
  const tableOf = (part: RecordPart): { m: Map<string, SealedPart | SealedPlan>; p: (typeof P)['details'] } =>
    part === 'details'
      ? { m: db.t.studentRecords, p: P.details }
      : part === 'accommodations'
        ? { m: db.t.accommodations, p: P.acc }
        : { m: db.t.individualPlans, p: P.plan };
  const holds = (tenant: string): boolean => f.holds(tenant);
  const fresh = (e: Enrolment): Enrolment => withUnit(db, e);

  /** inst.intake_taken: running learner enrolments in the intake's class or unit, and offers still open at `now` */
  const takenOf = (tenantId: string, intakeId: string, now: number): number => {
    const i = db.t.intakes.get(intakeId);
    if (!holds(tenantId) || !i || i.tenantId !== tenantId) return 0;
    const unit = classUnit(db, tenantId, i.classId, i.unitId);
    const below = new Set(i.classId === null && unit ? descendantsOf(db, tenantId, unit).map(s => s.unitId) : []);
    const enrolled = db.t.enrolments.filter(
      e =>
        e.tenantId === tenantId &&
        running(e) &&
        (i.classId !== null ? e.classId === i.classId : below.has(classUnit(db, tenantId, e.classId, e.unitId) ?? '')),
    ).length;
    const offered = [...db.t.applications.values()].filter(
      a =>
        a.tenantId === tenantId &&
        a.intakeId === intakeId &&
        a.status === 'offered' &&
        (a.offerExpiresAt === null || a.offerExpiresAt > now),
    ).length;
    return enrolled + offered;
  };
  return {
    enrolmentsOf(tenantId, personId) {
      return Promise.resolve(
        db.t.enrolments
          .filter(e => e.tenantId === tenantId && e.personId === personId && rowAllowed(P.enrol.select, enrolRow(e), f))
          .map(fresh)
          .sort((a, b) => a.from - b.from || a.id.localeCompare(b.id)),
      );
    },
    learnerPlaces(tenantId, personId) {
      if (!holds(tenantId)) return Promise.resolve({ classIds: [], unitIds: [] });
      const mine = db.t.enrolments.filter(e => e.tenantId === tenantId && e.personId === personId && running(e));
      return Promise.resolve({
        classIds: [...new Set(mine.flatMap(e => (e.classId ? [e.classId] : [])))],
        unitIds: [...new Set(mine.flatMap(e => classUnit(db, tenantId, e.classId, e.unitId) ?? []))],
      });
    },
    startEnrolment(e) {
      const row = fresh(e);
      if (!rowAllowed(P.enrol.insert, enrolRow(row), f)) return refused('this enrolment');
      if (db.t.enrolments.some(x => x.id === e.id)) return Promise.reject(new Error('duplicate enrolment id'));
      if (isRunning(e.state) !== (e.until === null)) return Promise.reject(new Error('enrolments_running_check'));
      db.t.enrolments.push(row);
      return Promise.resolve();
    },
    saveEnrolment(e, expected) {
      const i = db.t.enrolments.findIndex(x => x.id === e.id);
      const was = db.t.enrolments[i];
      if (!was || was.tenantId !== e.tenantId || was.revision !== expected) return Promise.resolve(false);
      if (!P.enrol.update || !rowAllowed(P.enrol.update, enrolRow(was), f) || !rowAllowed(P.enrol.select, enrolRow(was), f))
        return Promise.resolve(false);
      if (isRunning(e.state) !== (e.until === null)) return Promise.reject(new Error('enrolments_running_check'));
      // only its state's columns change (the grant of 043)
      const next: Enrolment = {
        ...was,
        state: e.state,
        until: e.until,
        suspendedUntil: e.suspendedUntil,
        revision: e.revision,
        updatedAt: e.updatedAt,
      };
      if (!rowAllowed(P.enrol.updateCheck ?? P.enrol.update, enrolRow(next), f)) return refused('this change of an enrolment');
      db.t.enrolments[i] = next;
      return Promise.resolve(true);
    },
    addChange(c) {
      if (!rowAllowed(P.change.insert, changeRow(c), f)) return refused('this line of history');
      if (!db.t.enrolments.some(e => e.id === c.enrolmentId)) return Promise.reject(new Error('enrolment_changes: no enrolment'));
      db.t.enrolmentChanges.push(c);
      return Promise.resolve();
    },
    changes(tenantId, personId) {
      return Promise.resolve(
        db.t.enrolmentChanges
          .filter(c => c.tenantId === tenantId && c.personId === personId && rowAllowed(P.change.select, changeRow(c), f))
          .sort((a, b) => a.changedAt - b.changedAt || a.id.localeCompare(b.id)),
      );
    },

    saveIntake(i, expected) {
      const row = { ...i, unitId: classUnit(db, i.tenantId, i.classId, i.unitId) };
      const was = db.t.intakes.get(i.id);
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!rowAllowed(P.intake.insert, intakeRow(row), f)) return refused('this intake');
        db.t.intakes.set(i.id, row);
        return Promise.resolve(true);
      }
      if (!was || was.tenantId !== i.tenantId || was.revision !== expected) return Promise.resolve(false);
      if (!P.intake.update || !rowAllowed(P.intake.update, intakeRow(was), f)) return Promise.resolve(false);
      if (!rowAllowed(P.intake.updateCheck ?? P.intake.update, intakeRow(row), f)) return refused('this change of an intake');
      db.t.intakes.set(i.id, row);
      return Promise.resolve(true);
    },
    intake(tenantId, id) {
      const i = db.t.intakes.get(id);
      return Promise.resolve(
        i && i.tenantId === tenantId && rowAllowed(P.intake.select, intakeRow(i), f)
          ? { ...i, unitId: classUnit(db, tenantId, i.classId, i.unitId) }
          : null,
      );
    },
    intakes(tenantId, ids) {
      return Promise.resolve(
        [...db.t.intakes.values()]
          .filter(i => i.tenantId === tenantId && (!ids || ids.includes(i.id)) && rowAllowed(P.intake.select, intakeRow(i), f))
          .map(i => ({ ...i, unitId: classUnit(db, tenantId, i.classId, i.unitId) }))
          .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
      );
    },
    // a memory unit of work runs alone: nothing to wait for
    lockIntakes() {
      return Promise.resolve();
    },
    intakeSeats(tenantId, intakeIds, now) {
      return Promise.resolve(
        [...new Set(intakeIds)].sort().map(intakeId => ({
          intakeId,
          taken: takenOf(tenantId, intakeId, now),
          waiting: holds(tenantId)
            ? [...db.t.applications.values()].filter(
                a =>
                  a.tenantId === tenantId &&
                  a.intakeId === intakeId &&
                  a.kind === 'registration' &&
                  (a.status === 'waitlisted' || a.status === 'submitted'),
              ).length
            : 0,
        })),
      );
    },
    intakeTaken(tenantId, intakeId, now) {
      return Promise.resolve(takenOf(tenantId, intakeId, now));
    },
    submitApplication(a) {
      // inst.submit_application (security definer): anyone signed in, to an open intake of an active tenant
      const i = db.t.intakes.get(a.intakeId);
      const t = db.t.tenants.get(a.tenantId);
      if (!person || !i || i.tenantId !== a.tenantId || !t || !i.open || t.status !== 'active' || !t.enabled)
        return Promise.resolve('closed');
      // the switch `enrolment` off, the tenant's or the platform's: families cannot apply
      const sw = [...db.t.featureSwitches.values()].find(x => x.tenantId === a.tenantId && x.feature === 'enrolment');
      if (sw?.enabled === false || db.t.platformSettings.get('enrolment.enabled') === false) return Promise.resolve('closed');
      if (db.t.applications.has(a.id)) return Promise.reject(new Error('duplicate application id'));
      db.t.applications.set(a.id, {
        ...a,
        applicantId: person,
        unitId: classUnit(db, a.tenantId, i.classId, i.unitId),
        classId: i.classId,
        status: 'submitted',
        updatedBy: person,
        updatedAt: a.submittedAt,
        revision: 1,
      });
      return Promise.resolve('ok');
    },
    application(tenantId, id) {
      const a = db.t.applications.get(id);
      return Promise.resolve(a && a.tenantId === tenantId && rowAllowed(P.app.select, appRow(a), f) ? a : null);
    },
    applications(tenantId, filter) {
      return Promise.resolve(
        [...db.t.applications.values()]
          .filter(
            a =>
              a.tenantId === tenantId &&
              rowAllowed(P.app.select, appRow(a), f) &&
              (!filter.intakeId || a.intakeId === filter.intakeId) &&
              (!filter.intakeIds || filter.intakeIds.includes(a.intakeId)) &&
              (!filter.status || a.status === filter.status) &&
              (!filter.mine || a.applicantId === person),
          )
          .sort((a, b) => a.submittedAt - b.submittedAt || a.id.localeCompare(b.id)),
      );
    },
    saveApplication(a, expected) {
      const was = db.t.applications.get(a.id);
      if (!was || was.tenantId !== a.tenantId || was.revision !== expected) return Promise.resolve(false);
      if (!P.app.update || !rowAllowed(P.app.update, appRow(was), f) || !rowAllowed(P.app.select, appRow(was), f))
        return Promise.resolve(false);
      // only the decision's columns change (the grant of 043)
      const next: Application = {
        ...was,
        status: a.status,
        waitlistedAt: a.waitlistedAt,
        decidedBy: a.decidedBy,
        decidedAt: a.decidedAt,
        decisionSealed: a.decisionSealed,
        invitationId: a.invitationId,
        offerCode: a.offerCode,
        offerExpiresAt: a.offerExpiresAt,
        updatedBy: a.updatedBy,
        updatedAt: a.updatedAt,
        revision: a.revision,
      };
      if (!rowAllowed(P.app.updateCheck ?? P.app.update, appRow(next), f)) return refused('this decision');
      if (next.status === 'waitlisted' && next.waitlistedAt === null)
        return Promise.reject(new Error('applications: a waitlisted one has its time'));
      if (next.status === 'offered' && (next.invitationId === null || next.offerCode === null))
        return Promise.reject(new Error('applications: an offer has its invitation'));
      db.t.applications.set(a.id, next);
      return Promise.resolve(true);
    },

    recordPart(tenantId, personId, part) {
      const { m, p } = tableOf(part);
      const r = m.get(k(tenantId, personId));
      return Promise.resolve(r && rowAllowed(p.select, partRow(r), f) ? r : null);
    },
    saveRecordPart(part, r, expected) {
      const { m, p } = tableOf(part);
      const key = k(r.tenantId, r.personId);
      const was = m.get(key);
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!rowAllowed(p.insert, partRow(r), f)) return refused('this part of a record');
        m.set(key, r);
        return Promise.resolve(true);
      }
      if (!was || was.revision !== expected) return Promise.resolve(false);
      if (!p.update || !rowAllowed(p.update, partRow(was), f) || !rowAllowed(p.select, partRow(was), f)) return Promise.resolve(false);
      if (!rowAllowed(p.updateCheck ?? p.update, partRow(r), f)) return refused('this change of a record');
      m.set(key, r);
      return Promise.resolve(true);
    },
    guardianLinks(tenantId, learnerId) {
      return Promise.resolve(
        [...db.t.guardianLinks.values()]
          .filter(l => l.tenantId === tenantId && l.learnerId === learnerId && rowAllowed(P.link.select, linkRow(l), f))
          .sort((a, b) => a.priority - b.priority || a.linkedAt - b.linkedAt || a.id.localeCompare(b.id)),
      );
    },
    saveGuardianLink(l, expected) {
      const was = db.t.guardianLinks.get(l.id);
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!rowAllowed(P.link.insert, linkRow(l), f)) return refused('this guardian');
        if (
          l.guardianId !== null &&
          [...db.t.guardianLinks.values()].some(
            x => x.tenantId === l.tenantId && x.learnerId === l.learnerId && x.guardianId === l.guardianId,
          )
        )
          return Promise.resolve(false);
        db.t.guardianLinks.set(l.id, l);
        return Promise.resolve(true);
      }
      if (!was || was.tenantId !== l.tenantId || was.learnerId !== l.learnerId || was.revision !== expected) return Promise.resolve(false);
      if (!P.link.update || !rowAllowed(P.link.update, linkRow(was), f) || !rowAllowed(P.link.select, linkRow(was), f))
        return Promise.resolve(false);
      if (!rowAllowed(P.link.updateCheck ?? P.link.update, linkRow(l), f)) return refused('this change of a guardian');
      db.t.guardianLinks.set(l.id, l);
      return Promise.resolve(true);
    },
  };
}

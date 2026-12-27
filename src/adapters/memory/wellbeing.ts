/**
 * WellbeingStore in memory, as cloud/sql/institutions/060_lrs_wellbeing.sql: the generated row rules (policyOf, with
 * inst.person_wellbeing_for_learner answered by wellbeingForFor), the triggers (a review is of its alert's learner; an alert
 * keeps its learner and how it was raised) and the security-definer answers (inst.wellbeing_learners, wellbeing_facts,
 * wellbeing_counsellors, wellbeing_contacts), worked out from the tables. Its tables live in the memory tenancy's
 * (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, UNIT_BUILTIN_ROLES, type RowFacts } from '../../contracts/authz.ts';
import type { Membership } from '../../contracts/tenancy.ts';
import type { Enrolment, GuardianLink } from '../../contracts/enrolment.ts';
import type { AttendanceRecord, AbsenceExcuse } from '../../contracts/lessons.ts';
import type { ClassStaff, OrgUnit, UnitRole } from '../../contracts/school.ts';
import type { Submission } from '../../contracts/submissions.ts';
import type { ClassSpace } from '../../contracts/classroom.ts';
import type { AlertReview, WellbeingAlert, WellbeingFacts, WellbeingRules } from '../../contracts/wellbeing.ts';
import type { WellbeingStore } from '../../ports/wellbeing.ts';
import { ancestorsOf } from './school.ts';
import { classUnit } from './enrolment.ts';

export interface WellbeingTables {
  wellbeingRules: Map<string, WellbeingRules>;
  wellbeingAlerts: Map<string, WellbeingAlert>;
  wellbeingReviews: AlertReview[];
}

export const emptyWellbeingTables = (): WellbeingTables => ({
  wellbeingRules: new Map(),
  wellbeingAlerts: new Map(),
  wellbeingReviews: [],
});

export const copyWellbeingTables = (t: WellbeingTables): WellbeingTables => ({
  wellbeingRules: new Map(t.wellbeingRules),
  wellbeingAlerts: new Map(t.wellbeingAlerts),
  wellbeingReviews: [...t.wellbeingReviews],
});

/** What the answers read besides these tables (the memory tenancy's). */
export interface WellbeingWorld extends WellbeingTables {
  members: Map<string, Membership>;
  enrolments: Enrolment[];
  orgUnits: Map<string, OrgUnit>;
  unitRoles: UnitRole[];
  guardianLinks: Map<string, GuardianLink>;
  spaces: Map<string, ClassSpace>;
  classStaff: ClassStaff[];
  submissions: Map<string, Submission>;
  attendanceRecords: AttendanceRecord[];
  absenceExcuses: AbsenceExcuse[];
}

const WELLBEING_ROLES: readonly string[] = ['counsellor', 'wellbeing_reviewer'];
const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const active = (db: { t: WellbeingWorld }, tenant: string, person: string): boolean =>
  db.t.members.get(`${tenant}|${person}`)?.status === 'active';

/** the units a learner is enrolled in now (inst.wellbeing_learner_units) */
function learnerUnits(db: { t: WellbeingWorld }, tenant: string, learner: string): string[] {
  const out = new Set<string>();
  for (const e of db.t.enrolments)
    if (e.tenantId === tenant && e.personId === learner && e.role === 'learner' && e.until === null) {
      const u = classUnit(db, tenant, e.classId, e.unitId);
      if (u !== null) out.add(u);
    }
  return [...out];
}

/** who holds a live wellbeing role at or above one of the learner's units (with the role) */
function rolesOver(db: { t: WellbeingWorld }, tenant: string, learner: string): UnitRole[] {
  const above = new Set(learnerUnits(db, tenant, learner).flatMap(u => ancestorsOf(db, tenant, u).map(s => s.unitId)));
  return db.t.unitRoles.filter(
    r => r.tenantId === tenant && r.revokedAt === null && WELLBEING_ROLES.includes(r.role) && above.has(r.unitId),
  );
}

/** inst.person_wellbeing_for_learner: a wellbeing role of the person allowing the action reaches the learner */
export function wellbeingForFor(db: { t: WellbeingWorld }, person: string): (tenant: string, learner: string, action: string) => boolean {
  return (tenant, learner, action) =>
    active(db, tenant, person) &&
    rolesOver(db, tenant, learner).some(
      r => r.personId === person && ((UNIT_BUILTIN_ROLES as Readonly<Record<string, readonly string[]>>)[r.role] ?? []).includes(action),
    );
}

const rulesRow = (r: WellbeingRules) => ({ tenant_id: r.tenantId, unit_id: r.unitId, set_by: r.setBy });
const alertRow = (a: WellbeingAlert) => ({
  tenant_id: a.tenantId,
  learner_id: a.learnerId,
  raised_by: a.raisedBy,
  updated_by: a.updatedBy,
});
const reviewRow = (r: AlertReview) => ({ tenant_id: r.tenantId, learner_id: r.learnerId, reviewed_by: r.reviewedBy, action: r.action });

export function wellbeingFor(db: { t: WellbeingWorld }, f: RowFacts): WellbeingStore {
  const P = { rules: policyOf('wellbeing_rules'), alert: policyOf('wellbeing_alerts'), review: policyOf('wellbeing_reviews') };
  const may = (r: Parameters<typeof rowAllowed>[0] | undefined, row: Record<string, unknown>): boolean => !!r && rowAllowed(r, row, f);
  const reviewer = (tenant: string, learner: string): boolean => f.wellbeingFor?.(tenant, learner, 'wellbeing.review') ?? false;
  const seen = (a: WellbeingAlert): boolean => may(P.alert.select, alertRow(a));
  return {
    rules(tenantId) {
      const r = db.t.wellbeingRules.get(tenantId);
      return Promise.resolve(r && may(P.rules.select, rulesRow(r)) ? r : null);
    },
    saveRules(r, expected) {
      const was = db.t.wellbeingRules.get(r.tenantId);
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!may(P.rules.insert, rulesRow(r))) return refused('these wellbeing rules');
      } else {
        if (!was || was.revision !== expected || !may(P.rules.update, rulesRow(was))) return Promise.resolve(false);
        if (!may(P.rules.updateCheck ?? P.rules.update, rulesRow(r))) return refused('these wellbeing rules');
      }
      db.t.wellbeingRules.set(r.tenantId, r);
      return Promise.resolve(true);
    },
    reach(tenantId) {
      const out = new Set<string>();
      for (const e of db.t.enrolments)
        if (e.tenantId === tenantId && e.role === 'learner' && e.until === null && reviewer(tenantId, e.personId)) out.add(e.personId);
      return Promise.resolve([...out].sort(byText));
    },
    facts(tenantId, learnerIds, from, to) {
      const out: WellbeingFacts[] = [];
      for (const learnerId of [...new Set(learnerIds)].sort(byText)) {
        if (!reviewer(tenantId, learnerId)) continue;
        const handIns = [...db.t.submissions.values()]
          .filter(
            s =>
              s.tenantId === tenantId &&
              s.learnerId === learnerId &&
              s.status === 'submitted' &&
              s.submittedAt !== null &&
              s.submittedAt >= from &&
              s.submittedAt < to,
          )
          .map(s => ({ at: s.submittedAt ?? 0, ref: s.id }))
          .sort((a, b) => a.at - b.at);
        const lessons = db.t.attendanceRecords
          .filter(a => a.tenantId === tenantId && a.learnerId === learnerId && a.lessonAt >= from && a.lessonAt < to)
          .map(a => {
            const excused =
              a.mark === 'absent' &&
              db.t.absenceExcuses.some(
                x =>
                  x.tenantId === a.tenantId &&
                  x.classId === a.classId &&
                  x.learnerId === a.learnerId &&
                  x.from <= a.lessonAt &&
                  a.lessonAt < x.to,
              );
            return { at: a.lessonAt, status: excused ? ('excused' as const) : a.mark, ref: a.lessonId };
          })
          .sort((a, b) => a.at - b.at);
        out.push({ learnerId, handIns, lessons });
      }
      return Promise.resolve(out);
    },
    alert(tenantId, id) {
      const a = db.t.wellbeingAlerts.get(id);
      return Promise.resolve(a && a.tenantId === tenantId && seen(a) ? a : null);
    },
    alerts(tenantId, o) {
      const list = [...db.t.wellbeingAlerts.values()]
        .filter(a => a.tenantId === tenantId && seen(a))
        .filter(a => o.learnerId === undefined || a.learnerId === o.learnerId)
        .filter(a => !o.statuses || o.statuses.includes(a.status))
        .sort((a, b) => b.updatedAt - a.updatedAt || byText(a.id, b.id));
      return Promise.resolve(list.slice(0, o.limit));
    },
    saveAlert(a, expected) {
      const was = db.t.wellbeingAlerts.get(a.id);
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!may(P.alert.insert, alertRow(a))) return refused('this wellbeing alert');
      } else {
        if (!was || was.tenantId !== a.tenantId || was.revision !== expected || !may(P.alert.update, alertRow(was)))
          return Promise.resolve(false);
        if (!may(P.alert.updateCheck ?? P.alert.update, alertRow(a))) return refused('this wellbeing alert');
        if (a.learnerId !== was.learnerId || a.raisedBy !== was.raisedBy || a.raisedAt !== was.raisedAt || a.origin !== was.origin)
          return Promise.reject(new Error('an alert keeps its learner and how it was raised'));
      }
      db.t.wellbeingAlerts.set(a.id, a);
      return Promise.resolve(true);
    },
    reviews(tenantId, alertId) {
      return Promise.resolve(
        db.t.wellbeingReviews
          .filter(r => r.tenantId === tenantId && r.alertId === alertId && may(P.review.select, reviewRow(r)))
          .sort((a, b) => a.reviewedAt - b.reviewedAt || byText(a.id, b.id)),
      );
    },
    addReview(r) {
      if (!may(P.review.insert, reviewRow(r))) return refused('this review');
      const a = db.t.wellbeingAlerts.get(r.alertId);
      if (!a || a.tenantId !== r.tenantId || a.learnerId !== r.learnerId)
        return Promise.reject(new Error("a review is of the alert's learner"));
      if (db.t.wellbeingReviews.some(x => x.id === r.id)) return Promise.reject(new Error(`review ${r.id} exists`));
      db.t.wellbeingReviews.push(r);
      return Promise.resolve();
    },
    counsellors(tenantId, learnerId) {
      if (!reviewer(tenantId, learnerId)) return Promise.resolve([]);
      const out = new Set(
        rolesOver(db, tenantId, learnerId)
          .filter(r => r.role === 'counsellor' && active(db, tenantId, r.personId))
          .map(r => r.personId),
      );
      return Promise.resolve([...out].sort(byText));
    },
    contacts(tenantId, learnerId, who) {
      if (!(f.wellbeingFor?.(tenantId, learnerId, 'wellbeing.counsel') ?? false)) return Promise.resolve([]);
      const out = new Set<string>();
      if (who === 'learner') out.add(learnerId);
      if (who === 'guardians')
        for (const g of db.t.guardianLinks.values())
          if (g.tenantId === tenantId && g.learnerId === learnerId && g.guardianId !== null && g.responsibility) out.add(g.guardianId);
      if (who === 'teachers') {
        const classes = new Set(
          db.t.enrolments
            .filter(
              e => e.tenantId === tenantId && e.personId === learnerId && e.role === 'learner' && e.until === null && e.classId !== null,
            )
            .map(e => e.classId as string),
        );
        for (const c of classes) {
          const space = db.t.spaces.get(c);
          if (space && space.tenantId === tenantId) out.add(space.createdBy);
        }
        for (const e of db.t.enrolments)
          if (e.tenantId === tenantId && e.role === 'teacher' && e.until === null && e.classId !== null && classes.has(e.classId))
            out.add(e.personId);
        for (const s of db.t.classStaff)
          if (s.tenantId === tenantId && s.role === 'coteacher' && classes.has(s.classId)) out.add(s.personId);
      }
      return Promise.resolve([...out].filter(p => active(db, tenantId, p)).sort(byText));
    },
    roleWatchers(tenantId, unitId, personId) {
      if (!f.mayInUnit(tenantId, unitId, 'role.assign')) return Promise.resolve([]);
      const counsellors = new Set(
        db.t.unitRoles
          .filter(
            r =>
              r.tenantId === tenantId &&
              r.role === 'counsellor' &&
              r.revokedAt === null &&
              r.personId !== personId &&
              active(db, tenantId, r.personId),
          )
          .map(r => r.personId),
      );
      if (counsellors.size) return Promise.resolve([...counsellors].sort(byText));
      // else the owners and the admins (phase-4 review S1-R2-07)
      const managers = [...db.t.members.values()]
        .filter(
          m =>
            m.tenantId === tenantId &&
            m.status === 'active' &&
            (m.roles.includes('owner') || m.roles.includes('admin')) &&
            m.personId !== personId,
        )
        .map(m => m.personId);
      return Promise.resolve(managers.sort(byText));
    },
  };
}

/** inst.erase_step for these tables: the alerts about the learner go with their history; the person's name is anonymised. */
export function eraseWellbeing(
  db: { t: WellbeingTables },
  t: string,
  who: string,
  anon: string,
): { erased: Record<string, number>; anonymised: Record<string, number> } {
  const inT = (x: { tenantId: string }) => x.tenantId === t;
  let before = db.t.wellbeingReviews.length;
  db.t.wellbeingReviews = db.t.wellbeingReviews.filter(r => !(inT(r) && r.learnerId === who));
  const reviews = before - db.t.wellbeingReviews.length;
  before = db.t.wellbeingAlerts.size;
  for (const [id, a] of db.t.wellbeingAlerts) if (inT(a) && a.learnerId === who) db.t.wellbeingAlerts.delete(id);
  const alerts = before - db.t.wellbeingAlerts.size;
  const a = { rules: 0, raised: 0, updated: 0, reviewed: 0 };
  for (const [k, r] of db.t.wellbeingRules)
    if (inT(r) && r.setBy === who) {
      db.t.wellbeingRules.set(k, { ...r, setBy: anon });
      a.rules++;
    }
  for (const [k, x] of db.t.wellbeingAlerts) {
    if (!inT(x)) continue;
    let y = x;
    if (y.raisedBy === who) {
      y = { ...y, raisedBy: anon };
      a.raised++;
    }
    if (y.updatedBy === who) {
      y = { ...y, updatedBy: anon };
      a.updated++;
    }
    if (y !== x) db.t.wellbeingAlerts.set(k, y);
  }
  db.t.wellbeingReviews = db.t.wellbeingReviews.map(r => (inT(r) && r.reviewedBy === who ? (a.reviewed++, { ...r, reviewedBy: anon }) : r));
  return {
    erased: { wellbeing_reviews: reviews, wellbeing_alerts: alerts },
    anonymised: {
      wellbeing_rules_set_by: a.rules,
      wellbeing_alerts_raised_by: a.raised,
      wellbeing_alerts_updated_by: a.updated,
      wellbeing_reviews_reviewed_by: a.reviewed,
    },
  };
}

/** The sweep (category wellbeing_alerts): alerts counted from their last change, with their history. */
export function sweepWellbeing(t: WellbeingTables, old: (tenantId: string, at: number) => boolean): number {
  let n = 0;
  for (const [id, a] of t.wellbeingAlerts)
    if (old(a.tenantId, a.updatedAt)) {
      t.wellbeingAlerts.delete(id);
      n++;
    }
  t.wellbeingReviews = t.wellbeingReviews.filter(r => t.wellbeingAlerts.has(r.alertId));
  return n;
}

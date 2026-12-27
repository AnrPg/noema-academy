/**
 * WorkloadStore in memory, as cloud/sql/institutions/050_workload.sql: the generated row rules (policyOf), the trigger
 * that refuses a limit above one higher up (limit_raises), inst.learner_load (security definer: the learners the person
 * may weigh, every class they are in now), and the oral check's trigger (handed-in work, one open check per piece of
 * work, its states, each change in the name of whoever makes it). Its tables live in the memory tenancy's
 * (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import { laterOnCalendar, type Assignment, type AssignmentVariant, type Extension } from '../../contracts/assignments.ts';
import type { Enrolment } from '../../contracts/enrolment.ts';
import type { OrgUnit } from '../../contracts/school.ts';
import type { Submission } from '../../contracts/submissions.ts';
import {
  LOAD_MEASURES,
  type LoadEntry,
  type LoadOverride,
  type OralCheck,
  type UnitLoadLimits,
  type WorkloadRule,
} from '../../contracts/workload.ts';
import { NoemaError } from '../../kernel/errors.ts';
import type { WorkloadStore } from '../../ports/workload.ts';
import { ancestorsOf } from './school.ts';
import { tenantZone, type OrgTables } from './org.ts';

export interface WorkloadTables extends Pick<OrgTables, 'tenants' | 'orgSettings'> {
  orgUnits: Map<string, OrgUnit>;
  assignments: Map<string, Assignment>;
  variants: AssignmentVariant[];
  extensions: Extension[];
  enrolments: Enrolment[];
  submissions: Map<string, Submission>;
  /** key: unit \u0000 scope */
  loadLimits: Map<string, UnitLoadLimits>;
  loadOverrides: Map<string, LoadOverride>;
  oralChecks: Map<string, OralCheck>;
}

export const emptyWorkloadTables = () => ({
  loadLimits: new Map<string, UnitLoadLimits>(),
  loadOverrides: new Map<string, LoadOverride>(),
  oralChecks: new Map<string, OralCheck>(),
});

/** A copy of the workload's tables (a unit of work's rollback point). */
export const copyWorkloadTables = (t: ReturnType<typeof emptyWorkloadTables>) => ({
  loadLimits: new Map(t.loadLimits),
  loadOverrides: new Map(t.loadOverrides),
  oralChecks: new Map(t.oralChecks),
});

const refused = (what: string): Promise<never> =>
  Promise.reject(new NoemaError('auth.forbidden', `row-level security refuses ${what}`, { params: { action: 'db', reason: 'refused' } }));
const ruleOf = (r: WorkloadRule): Promise<never> =>
  Promise.reject(new NoemaError('input.constraint', 'a rule of the data refuses this change', { params: { rule: r } }));
const k = (unitId: string, scope: string): string => `${unitId}\u0000${scope}`;

export function workloadFor(db: { t: WorkloadTables }, f: RowFacts): WorkloadStore {
  const P = { lim: policyOf('load_limits'), ovr: policyOf('load_overrides'), oc: policyOf('oral_checks') };
  const limRow = (l: UnitLoadLimits) => ({ tenant_id: l.tenantId, unit_id: l.unitId, scope: l.scope, set_by: l.setBy });
  const ovrRow = (o: LoadOverride) => ({ tenant_id: o.tenantId, class_id: o.classId, published_by: o.publishedBy });
  const ocRow = (c: OralCheck) => ({
    tenant_id: c.tenantId,
    class_id: c.classId,
    learner_id: c.learnerId,
    state: c.state,
    requested_by: c.requestedBy,
  });
  const ok = (rule: Parameters<typeof rowAllowed>[0] | undefined, row: Record<string, unknown>): boolean =>
    rule !== undefined && rowAllowed(rule, row, f);
  const open = (c: OralCheck): boolean => c.state === 'flagged' || c.state === 'scheduled';

  return {
    limits(tenantId) {
      return Promise.resolve(
        [...db.t.loadLimits.values()]
          .filter(l => l.tenantId === tenantId && ok(P.lim.select, limRow(l)))
          .sort((a, b) => a.unitId.localeCompare(b.unitId) || a.scope.localeCompare(b.scope)),
      );
    },
    saveLimits(l) {
      const u = db.t.orgUnits.get(l.unitId);
      if (!u || u.tenantId !== l.tenantId) return Promise.reject(new Error('no such unit'));
      if (!LOAD_MEASURES.some(m => l.limits[m] !== null)) return Promise.reject(new Error('a limit is given'));
      const was = db.t.loadLimits.get(k(l.unitId, l.scope));
      if (was) {
        if (!ok(P.lim.update, limRow(was)) || !ok(P.lim.updateCheck ?? P.lim.update, limRow(l))) return refused('these limits');
      } else if (!ok(P.lim.insert, limRow(l))) return refused('these limits');
      // the trigger: never above a limit higher up (any scope), nor a unit's own above the school's on the same unit
      const changed = !was || LOAD_MEASURES.some(m => was.limits[m] !== l.limits[m]);
      if (changed) {
        const above = new Set(
          ancestorsOf(db, l.tenantId, l.unitId)
            .filter(s => s.depth >= 1)
            .map(s => s.unitId),
        );
        const caps = [...db.t.loadLimits.values()].filter(
          x => x.tenantId === l.tenantId && (above.has(x.unitId) || (l.scope === 'unit' && x.unitId === l.unitId && x.scope === 'school')),
        );
        for (const m of LOAD_MEASURES) {
          const v = l.limits[m];
          if (v !== null && caps.some(c => c.limits[m] !== null && v > (c.limits[m] ?? Infinity))) return ruleOf('limit_raises');
        }
      }
      db.t.loadLimits.set(k(l.unitId, l.scope), Object.freeze({ ...l, limits: Object.freeze({ ...l.limits }) }));
      return Promise.resolve();
    },
    clearLimits(tenantId, unitId, scope) {
      const was = db.t.loadLimits.get(k(unitId, scope));
      if (!was || was.tenantId !== tenantId || !ok(P.lim.select, limRow(was)) || !ok(P.lim.delete, limRow(was)))
        return Promise.resolve(false);
      db.t.loadLimits.delete(k(unitId, scope));
      return Promise.resolve(true);
    },
    loadOf(tenantId, learnerIds, from, to) {
      // inst.learner_load: the person themselves (an active member), or a learner they may learner.view
      const may = (l: string): boolean => (l === f.person && f.holds(tenantId)) || f.mayForLearner(tenantId, l, 'learner.view', true);
      const out: LoadEntry[] = [];
      for (const learner of [...new Set(learnerIds)].filter(may)) {
        const classes = new Set(
          db.t.enrolments
            .filter(e => e.tenantId === tenantId && e.personId === learner && e.role === 'learner' && e.until === null && e.classId)
            .map(e => e.classId),
        );
        for (const a of db.t.assignments.values()) {
          if (a.tenantId !== tenantId || a.status !== 'published' || !classes.has(a.classId)) continue;
          if (a.learners !== null && !a.learners.includes(learner)) continue;
          const v = db.t.variants.find(x => x.assignmentId === a.id && x.learnerId === learner);
          const x = db.t.extensions.find(y => y.assignmentId === a.id && y.learnerId === learner);
          if (v?.excused === true) continue;
          const due = x ? x.dueAt : laterOnCalendar(a.dueAt, v?.extraDays ?? 0, tenantZone(db.t, a.tenantId));
          if (due < from || due >= to) continue;
          out.push({
            learnerId: learner,
            assignmentId: a.id,
            classId: a.classId,
            dueAt: due,
            minutes: a.estimatedMinutes,
            kind: a.workKind,
          });
        }
      }
      out.sort((a, b) => a.learnerId.localeCompare(b.learnerId) || a.dueAt - b.dueAt || a.assignmentId.localeCompare(b.assignmentId));
      return Promise.resolve(out);
    },
    recordOverride(o) {
      const a = db.t.assignments.get(o.assignmentId);
      if (!a || a.tenantId !== o.tenantId || a.classId !== o.classId) return Promise.reject(new Error('no such assignment'));
      if (!ok(P.ovr.insert, ovrRow(o))) return refused('this record');
      if (db.t.loadOverrides.has(o.assignmentId)) return Promise.reject(new Error('recorded already'));
      db.t.loadOverrides.set(o.assignmentId, Object.freeze({ ...o }));
      return Promise.resolve();
    },
    overrides(tenantId, from, to) {
      return Promise.resolve(
        [...db.t.loadOverrides.values()]
          .filter(o => o.tenantId === tenantId && o.publishedAt >= from && o.publishedAt < to && ok(P.ovr.select, ovrRow(o)))
          .sort((a, b) => a.publishedAt - b.publishedAt || a.assignmentId.localeCompare(b.assignmentId)),
      );
    },
    addOralCheck(c) {
      if (!ok(P.oc.insert, ocRow(c))) return refused('this check');
      if (db.t.oralChecks.has(c.id)) return Promise.reject(new Error('duplicate check id'));
      if (c.revision !== 1) return ruleOf('oral_check_state');
      const s = db.t.submissions.get(c.submissionId);
      if (
        !s ||
        s.tenantId !== c.tenantId ||
        s.classId !== c.classId ||
        s.assignmentId !== c.assignmentId ||
        s.learnerId !== c.learnerId ||
        s.status !== 'submitted'
      )
        return ruleOf('not_handed_in');
      if ([...db.t.oralChecks.values()].some(x => x.submissionId === c.submissionId && open(x))) return ruleOf('oral_check_open');
      db.t.oralChecks.set(c.id, Object.freeze({ ...c }));
      return Promise.resolve();
    },
    oralCheck(tenantId, id) {
      const c = db.t.oralChecks.get(id);
      return Promise.resolve(c && c.tenantId === tenantId && ok(P.oc.select, ocRow(c)) ? c : null);
    },
    oralChecks(tenantId, q) {
      return Promise.resolve(
        [...db.t.oralChecks.values()]
          .filter(
            c =>
              c.tenantId === tenantId &&
              (q.classId === undefined || c.classId === q.classId) &&
              (q.learnerId === undefined || c.learnerId === q.learnerId) &&
              (q.states === undefined || q.states.includes(c.state)) &&
              ok(P.oc.select, ocRow(c)),
          )
          .sort((a, b) => b.requestedAt - a.requestedAt || a.id.localeCompare(b.id)),
      );
    },
    saveOralCheck(c, expected) {
      const was = db.t.oralChecks.get(c.id);
      if (!was || was.revision !== expected || !ok(P.oc.select, ocRow(was)) || !ok(P.oc.update, ocRow(was))) return Promise.resolve(false);
      if (!ok(P.oc.updateCheck ?? P.oc.update, ocRow(c))) return refused('this check');
      const moves =
        (open(was) && (c.state === 'scheduled' || c.state === 'cancelled')) || (was.state === 'scheduled' && c.state === 'done');
      if (!moves) return ruleOf('oral_check_state');
      const me = f.person;
      if (
        (c.state === 'scheduled' && c.scheduledBy !== me) ||
        (c.state === 'done' && (c.recordedBy !== me || c.scheduledAt !== was.scheduledAt)) ||
        (c.state === 'cancelled' && c.cancelledBy !== me)
      )
        return refused('a change in another’s name');
      // what it is about and why it was asked are never written (as the adapter's update, which sets only the rest)
      const { tenantId, classId, assignmentId, submissionId, learnerId, reason, requestedBy, requestedAt } = was;
      const kept = { tenantId, classId, assignmentId, submissionId, learnerId, reason, requestedBy, requestedAt };
      db.t.oralChecks.set(c.id, Object.freeze({ ...c, ...kept, revision: expected + 1 }));
      return Promise.resolve(true);
    },
  };
}

/** The erasure's part (006_retention.sql): the oral checks of the learner's work go; what the person did as staff stays,
    anonymised. Answers the counts per table as the database's step names them. */
export function eraseWorkload(
  t: ReturnType<typeof emptyWorkloadTables>,
  tenantId: string,
  who: string,
  anon: string,
): { erased: Record<string, number>; anonymised: Record<string, number> } {
  let gone = 0;
  for (const [id, c] of t.oralChecks)
    if (c.tenantId === tenantId && c.learnerId === who) {
      t.oralChecks.delete(id);
      gone++;
    }
  const a = { requested: 0, scheduled: 0, recorded: 0, cancelled: 0, limits: 0, overrides: 0 };
  const swap = (id: string | null, n: keyof typeof a): string | null => (id === who ? (a[n]++, anon) : id);
  for (const [id, c] of t.oralChecks)
    if (c.tenantId === tenantId)
      t.oralChecks.set(id, {
        ...c,
        requestedBy: swap(c.requestedBy, 'requested') ?? c.requestedBy,
        scheduledBy: swap(c.scheduledBy, 'scheduled'),
        recordedBy: swap(c.recordedBy, 'recorded'),
        cancelledBy: swap(c.cancelledBy, 'cancelled'),
      });
  for (const [id, l] of t.loadLimits)
    if (l.tenantId === tenantId && l.setBy === who) t.loadLimits.set(id, { ...l, setBy: swap(l.setBy, 'limits') ?? anon });
  for (const [id, o] of t.loadOverrides)
    if (o.tenantId === tenantId && o.publishedBy === who)
      t.loadOverrides.set(id, { ...o, publishedBy: swap(o.publishedBy, 'overrides') ?? anon });
  return {
    erased: { oral_checks: gone },
    anonymised: {
      oral_checks_requested_by: a.requested,
      oral_checks_scheduled_by: a.scheduled,
      oral_checks_recorded_by: a.recorded,
      oral_checks_cancelled_by: a.cancelled,
      load_limits_set_by: a.limits,
      load_overrides_published_by: a.overrides,
    },
  };
}

/** The foreign keys' cascade: a check goes with the work it is about, an over-limit record with its assignment. */
export function cascadeWorkload(t: WorkloadTables): void {
  for (const [id, c] of t.oralChecks) if (!t.submissions.has(c.submissionId)) t.oralChecks.delete(id);
  for (const [id, o] of t.loadOverrides) if (!t.assignments.has(o.assignmentId)) t.loadOverrides.delete(id);
}

/** The sweep (category oral_checks): closed checks, counted from the day they were closed. */
export function sweepOralChecks(t: ReturnType<typeof emptyWorkloadTables>, old: (tenantId: string, at: number) => boolean): number {
  let n = 0;
  for (const [id, c] of t.oralChecks)
    if ((c.state === 'done' || c.state === 'cancelled') && old(c.tenantId, c.recordedAt ?? c.cancelledAt ?? c.requestedAt)) {
      t.oralChecks.delete(id);
      n++;
    }
  return n;
}

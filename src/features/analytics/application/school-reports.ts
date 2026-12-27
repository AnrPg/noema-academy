/**
 * The school's reports and its staff's workload on the operation bus (plan S1-REP, docs/adr/095):
 * report.get_institution_report, report.get_teacher_workload and report.refresh. Every call runs as the signed-in person
 * in one unit of work, so row-level security applies and a refresh commits with its event and its audit entry.
 *
 *  · The tabs (the owner's choice for the screens: one tab per kind): attendance (S1-CLS), results (the gradebook's final
 *    grades over the term), homework load (S1-ASG), exam calendar coverage (S1-ASM) — per class, per unit and the top of
 *    the scope — and the staff's workload (hours taught from the timetable's meetings, D1-SYL; classes; marking waiting,
 *    S1-MARK; office hours and bookings, S1-OFF) as a fact sheet per person. Filtered by a unit's subtree and a term.
 *  · Who: reports about learners — a manager, or a role allowing `learner.view` in the unit or above; the workload — a
 *    manager, or a role allowing `unit.manage` there; a member of the staff reads their own row of it.
 *  · Numbers about fewer than five learners are suppressed (src/features/analytics/domain/k-anon.ts); the workload has no
 *    number about learners' results and is listed by person, never ranked.
 *  · The read model: report.refresh works a report out and keeps it (a snapshot, replacing the last of that kind, unit
 *    and term); report.get_* answer the snapshot when there is one (`fresh: true` works it out again, keeping nothing),
 *    else work it out. Exports are made from the snapshot, so they can be made again the same.
 *  · Switch `school_reports` (docs/adr/016): off, refused (switched_off); the snapshots stay.
 *
 * Extension point (LX-INST): a new kind adds its entry to REPORT_SOURCES below (a `compute` from the resolved scope and the
 * permission it needs) and to REPORT_KINDS; refresh, the snapshots and the exports then take it as they are.
 *  · `programme_learning` (LX-INST, docs/adr/096) is PROGRAMME_REPORT's tab: read from the worker's last run (the read
 *    model of report.get_programme_learning), for whoever may overview the unit's learning (learning.overview), behind the
 *    switches `school` and `programme_learning`; report.refresh of it keeps the snapshot and asks the worker for the next
 *    run (requestProgrammeRefresh).
 */
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { UnitAction } from '../../../contracts/authz.ts';
import type { FeatureId } from '../../../contracts/features.ts';
import { PROGRAMME_LIMITS, PROGRAMME_REPORT } from '../../../contracts/programme.ts';
import { MARKING_LIMITS } from '../../../contracts/marking.ts';
import {
  LEARNER_REPORT_KINDS,
  MIN_GROUP,
  type LearnerReportKind,
  type ReportKind,
  type ReportSnapshot,
  type ReportTable,
} from '../../../contracts/school-reports.ts';
import type { Enrolment } from '../../../contracts/enrolment.ts';
import type { TenancyTx } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { statusOf } from '../../classroom/domain/attendance.ts';
import { finalGrade } from '../../gradebook/domain/book.ts';
import { builtinScale, passes } from '../../gradebook/domain/scales.ts';
import { stateOf } from '../../assessment/domain/marks.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import {
  learnerReport,
  RESULT_KINDS,
  programmeReport,
  weeklyMinutes,
  workloadReport,
  type FactsOf,
  type ProgrammeUnitFacts,
  type StaffFacts,
} from '../domain/school-reports.ts';
import { requestProgrammeRefresh } from './programme.ts';
import { iso, mayInUnit, reportKit, reportScope, safeId, type ReportKit, type ReportsDeps, type ResolvedScope } from './report-access.ts';

/** The enrolments of each class now (one read per class, shared by its learners and its teachers). */
type Members = ReadonlyMap<string, readonly Enrolment[]>;
export const membersOf = async (tx: TenancyTx, classIds: readonly string[]): Promise<Members> =>
  new Map(await Promise.all(classIds.map(async c => [c, await tx.classroom.members(c)] as const)));

/** the learners of a class now */
const learnersIn = (members: Members, classId: string): string[] =>
  [...new Set((members.get(classId) ?? []).filter(e => e.role === 'learner').map(e => e.personId))].sort();

/** The facts of each class of a scope, for a kind about learners. */
export async function classFacts<K extends LearnerReportKind>(
  tx: TenancyTx,
  tenantId: string,
  kind: K,
  r: Pick<ResolvedScope, 'scope' | 'span' | 'from' | 'to' | 'weeks'>,
  members: Members,
): Promise<Map<string, FactsOf[K]>> {
  const out = new Map<string, FactsOf[LearnerReportKind]>();
  const classIds = r.scope.classes.map(c => c.id);
  if (kind === 'exams') {
    const exams = (await tx.exams.exams(tenantId, { termId: r.span.termId })).filter(e => e.status !== 'cancelled');
    for (const c of r.scope.classes) {
      // an exam of the class, or of every class below a unit the class is in
      const own = (await tx.classroom.space(c.id))?.unitId ?? null;
      const above = own === null ? new Set<string>() : new Set((await tx.school.ancestors(tenantId, own)).map(s => s.unitId));
      const mine = exams.filter(e => e.classId === c.id || (e.classId === null && e.unitId !== null && above.has(e.unitId)));
      out.set(c.id, { exams: mine.map(e => ({ id: e.id, day: e.day })) });
    }
    return out as Map<string, FactsOf[K]>;
  }
  const learners = new Map<string, string[]>();
  for (const c of classIds) learners.set(c, learnersIn(members, c));
  if (kind === 'attendance') {
    for (const c of classIds) {
      const [records, excuses, lessons] = await Promise.all([
        tx.lessons.records(c, r.from, r.to, null),
        tx.lessons.excuses(c, r.from, r.to, null),
        tx.lessons.lessons(c, r.from, r.to),
      ]);
      out.set(c, {
        learners: learners.get(c) ?? [],
        lessons: lessons.length,
        marks: records.map(x => ({ learnerId: x.learnerId, status: statusOf(x, excuses) })),
      });
    }
  } else if (kind === 'results') {
    for (const c of classIds) {
      const book = await tx.gradebook.book(tenantId, c);
      const entries = (await tx.gradebook.entries(c, null)).filter(e => e.takenAt >= r.from && e.takenAt < r.to);
      const def = book ? ((builtinScale(book.scale) ?? (await tx.gradebook.scale(book.scale)))?.def ?? null) : null;
      const who = [...new Set([...(learners.get(c) ?? []), ...entries.map(e => e.learnerId)])].sort();
      out.set(c, {
        learners: learners.get(c) ?? [],
        finals: who.map(learnerId => {
          const final = book
            ? finalGrade(
                book.categories,
                entries.filter(e => e.learnerId === learnerId),
              ).final
            : null;
          return { learnerId, final, passes: final === null || !def ? null : passes(def, final) };
        }),
      });
    }
  } else {
    const everyone = [...new Set([...learners.values()].flat())];
    const [load, overrides] = await Promise.all([
      everyone.length ? tx.workload.loadOf(tenantId, everyone, r.from, r.to) : Promise.resolve([]),
      tx.workload.overrides(tenantId, r.from, r.to),
    ]);
    for (const c of classIds) {
      const mine = load.filter(x => x.classId === c);
      const pieces = new Map(mine.map(x => [x.assignmentId, x.minutes ?? 0]));
      const per = new Map<string, number>();
      for (const x of mine) per.set(x.learnerId, (per.get(x.learnerId) ?? 0) + (x.minutes ?? 0));
      out.set(c, {
        learners: learners.get(c) ?? [],
        pieces: pieces.size,
        minutes: [...pieces.values()].reduce((s, m) => s + m, 0),
        perLearner: [...per].map(([learnerId, minutes]) => ({ learnerId, minutes })),
        overLimit: overrides.filter(o => o.classId === c).length,
        weeks: r.weeks,
      });
    }
  }
  return out as Map<string, FactsOf[K]>;
}

/**
 * The teachers of each class: its maker, its teachers' enrolments and its co-teachers (as inst.person_in_class) — read
 * for all the classes at once (review S2-R2-10), their enrolments from `members`.
 */
async function teachersIn(
  tx: TenancyTx,
  tenantId: string,
  classIds: readonly string[],
  members: Members,
): Promise<Map<string, Set<string>>> {
  const [spaces, staff] = await Promise.all([tx.classroom.spaces(tenantId), tx.school.classStaffIn(tenantId, classIds)]);
  const out = new Map<string, Set<string>>(classIds.map(c => [c, new Set<string>()]));
  const add = (c: string, p: string) => out.get(c)?.add(p);
  for (const s of spaces) add(s.id, s.createdBy);
  for (const c of classIds) for (const e of members.get(c) ?? []) if (e.role === 'teacher') add(c, e.personId);
  for (const s of staff) if (s.role === 'coteacher') add(s.classId, s.personId);
  return out;
}

/** The teachers of a class: its maker, its teachers' enrolments and its co-teachers (as inst.person_in_class). */
export async function teachersOf(tx: TenancyTx, tenantId: string, classId: string): Promise<string[]> {
  const [space, members, staff] = await Promise.all([
    tx.classroom.space(classId),
    tx.classroom.members(classId),
    tx.school.classStaff(tenantId, classId),
  ]);
  return [
    ...new Set([
      ...(space ? [space.createdBy] : []),
      ...members.filter(e => e.role === 'teacher').map(e => e.personId),
      ...staff.filter(s => s.role === 'coteacher').map(s => s.personId),
    ]),
  ].sort();
}

/** The staff's fact sheet over a scope (only `only`, when given). */
export async function staffFacts(
  tx: TenancyTx,
  tenantId: string,
  r: ResolvedScope,
  now: number,
  only: string | null,
): Promise<StaffFacts[]> {
  const classIds = r.scope.classes.map(c => c.id);
  const teaching = new Map<string, Set<string>>();
  for (const [c, ps] of await teachersIn(tx, tenantId, classIds, await membersOf(tx, classIds)))
    for (const p of [...ps].sort()) teaching.set(p, (teaching.get(p) ?? new Set()).add(c));
  const people = [...teaching.keys()].filter(p => only === null || p === only).sort();
  if (!people.length) return [];
  const meetings = classIds.length ? await tx.schedule.meetings(tenantId, { classIds }, r.from, r.to) : [];
  // the marking waiting: responses of the term's exams in the scope given to them and not marked by them yet
  const unitIds = new Set([...r.scope.units.map(u => u.id), ...(r.scope.unitId !== null ? [r.scope.unitId] : [])]);
  const exams = (await tx.exams.exams(tenantId, { termId: r.span.termId })).filter(
    e =>
      e.status !== 'cancelled' &&
      (e.classId !== null ? classIds.includes(e.classId) : r.scope.unitId === null || (e.unitId !== null && unitIds.has(e.unitId))),
  );
  const queue = new Map<string, number>();
  for (const e of exams) {
    const setup = await tx.marking.setup(tenantId, e.id);
    if (!setup || setup.status !== 'marking') continue;
    const [responses, scores] = await Promise.all([tx.marking.responses(tenantId, e.id), tx.marking.scores(tenantId, e.id)]);
    const threshold = setup.second?.threshold ?? MARKING_LIMITS.defaultThreshold;
    for (const resp of responses) {
      const own = scores.filter(s => s.code === resp.code && s.position === resp.position);
      const st = stateOf(resp, own, threshold);
      for (const p of resp.markers)
        if (st.state === 'unmarked' || (st.state === 'awaiting_second' && st.first?.markedBy !== p)) queue.set(p, (queue.get(p) ?? 0) + 1);
    }
  }
  const minutes = (a: number, b: number) => Math.round((b - a) / 60_000);
  return Promise.all(
    people.map(async personId => {
      const mine = meetings.filter(m => m.teacherId === personId);
      const [hours, bookings] = await Promise.all([
        tx.office.officeHours(tenantId, personId),
        tx.office.bookings(tenantId, { from: r.from, to: r.to, staffId: personId }),
      ]);
      return {
        personId,
        classes: teaching.get(personId)?.size ?? 0,
        taught: mine.filter(m => m.endsAt <= now).reduce((s, m) => s + minutes(m.startsAt, m.endsAt), 0),
        scheduled: mine.filter(m => m.endsAt > now).reduce((s, m) => s + minutes(m.startsAt, m.endsAt), 0),
        marking: queue.get(personId) ?? 0,
        officeWeekly: hours ? weeklyMinutes(hours.windows) : 0,
        bookings: bookings.length,
      };
    }),
  );
}

/** How each kind of report is worked out, and who may read it. */
export interface ReportSource {
  /** what the caller must be allowed in the unit or above */
  readonly action: UnitAction;
  /** switches it needs besides `school_reports` (off: switched_off) */
  readonly features?: readonly FeatureId[];
  compute(tx: TenancyTx, tenantId: string, r: ResolvedScope, now: number): Promise<ReportTable>;
}

const learnerSource = (kind: LearnerReportKind): ReportSource => ({
  action: 'learner.view',
  compute: async (tx, tenantId, r) => {
    // the facts of every class of the widest tree the caller may ask about: which rows are hidden is worked out over it,
    // the same for every scope under it (review S2-R2-02)
    const classIds = r.over.classes.map(c => c.id);
    const members = kind === 'exams' ? new Map() : await membersOf(tx, classIds);
    // each class's teachers: a row of one teacher's classes shows no learners' results (S2-05)
    const teachers = RESULT_KINDS.includes(kind)
      ? await teachersIn(tx, tenantId, classIds, members)
      : new Map<string, ReadonlySet<string>>();
    const facts = await classFacts(tx, tenantId, kind, { ...r, scope: r.over }, members);
    return learnerReport(kind, r.scope, r.span, facts, teachers, MIN_GROUP, r.over);
  },
});

export const REPORT_SOURCES: Readonly<Record<ReportKind, ReportSource>> = {
  attendance: learnerSource('attendance'),
  results: learnerSource('results'),
  homework: learnerSource('homework'),
  exams: learnerSource('exams'),
  workload: {
    action: 'unit.manage',
    compute: async (tx, tenantId, r, now) => workloadReport(r.scope, r.span, await staffFacts(tx, tenantId, r, now, null)),
  },
  [PROGRAMME_REPORT.id]: {
    action: 'learning.overview',
    features: ['school', 'programme_learning'],
    compute: async (tx, tenantId, r) => programmeTable(tx, tenantId, r),
  },
};

/** LX-INST's tab from the worker's last run (docs/adr/096): its coverage and its cells of every outcome together. */
async function programmeTable(tx: TenancyTx, tenantId: string, r: ResolvedScope): Promise<ReportTable> {
  const units = await tx.school.units(tenantId, { archived: false });
  const rootId = units.find(u => u.parentId === null && u.kind !== 'class')?.id ?? null;
  const run = await tx.programme.run(tenantId);
  if (!run) return programmeReport(r.scope, r.span, rootId, null, new Map());
  const ids = [...new Set([r.scope.unitId ?? rootId, ...r.scope.units.map(u => u.id)].filter((x): x is string => x !== null))];
  const outcomeIds = (await tx.plans.outcomes(tenantId, { limit: PROGRAMME_LIMITS.maxOutcomes })).map(o => o.id);
  const [coverage, cells] = await Promise.all([
    outcomeIds.length ? tx.programme.coverage(tenantId, ids, outcomeIds) : Promise.resolve([]),
    tx.programme.cells(tenantId, ids, [''], run.weeks),
  ]);
  const facts = new Map<string, ProgrammeUnitFacts>(
    ids.map(id => [id, { coverage: coverage.filter(c => c.unitId === id), all: cells.find(c => c.unitId === id) ?? null }]),
  );
  return programmeReport(r.scope, r.span, rootId, { outcomes: run.outcomes, computed: iso(run.computedAt).slice(0, 10) }, facts);
}

export interface ReportInput {
  readonly tenantId: string;
  readonly kind: ReportKind;
  readonly unitId?: string;
  readonly termId: string;
  readonly fresh?: boolean;
}

/**
 * A report the caller may read: its snapshot when one is kept (unless `fresh`), else worked out (kept nowhere). Shared by
 * the reports' and the exports' operations.
 */
export async function readReport(
  tx: TenancyTx,
  ctx: CallContext,
  k: ReportKit,
  op: string,
  input: ReportInput,
  now: number,
): Promise<Result<{ readonly table: ReportTable; readonly snapshot: ReportSnapshot | null }>> {
  const source = REPORT_SOURCES[input.kind];
  for (const f of source.features ?? [])
    if (!(await featureOn(tx, input.tenantId, f))) {
      await k.denied(tx, ctx, input.tenantId, op, null, 'switched_off');
      return err(switchedOff(op));
    }
  const r = await reportScope(tx, ctx, k, op, input, source.action);
  if (!r.ok) return r;
  if (!input.fresh) {
    const s = await tx.schoolReports.snapshot(input.tenantId, input.kind, input.unitId ?? null, input.termId);
    // a kept report about learners answers only a reader whose widest tree is the one it was suppressed over (review
    // S2-R2-02): another's rows hidden over a smaller tree could be differenced with this reader's
    const learners = (LEARNER_REPORT_KINDS as readonly string[]).includes(input.kind);
    if (s && (!learners || s.table.over === r.value.over.unitId)) return ok({ table: s.table, snapshot: s });
  }
  return ok({ table: await source.compute(tx, input.tenantId, r.value, now), snapshot: null });
}

export const snapshotView = (s: ReportSnapshot | null): Record<string, unknown> | null =>
  s ? { id: s.id, refreshedBy: s.refreshedBy, refreshedAt: iso(s.refreshedAt) } : null;

export function handleSchoolReportOperations(bus: OperationBus, d: ReportsDeps): void {
  const k = reportKit(d, '/noema/report');

  bus.handle(
    'report.get_institution_report',
    async (input: { tenantId: string; kind: LearnerReportKind; unitId?: string; termId: string; fresh?: boolean }, ctx) => {
      const op = 'report.get_institution_report';
      return d.transact(ctx.principal.id, async tx => {
        const g = await k.gate(tx, ctx, op, input.tenantId, 'school_reports');
        if (!g.ok) return g;
        const got = await readReport(tx, ctx, k, op, input, d.now());
        if (!got.ok) return got;
        return ok({ data: { report: got.value.table, snapshot: snapshotView(got.value.snapshot), at: iso(d.now()) } });
      });
    },
  );

  bus.handle(
    'report.get_teacher_workload',
    async (input: { tenantId: string; unitId?: string; termId: string; personId?: string; fresh?: boolean }, ctx) => {
      const op = 'report.get_teacher_workload';
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const g = await k.gate(tx, ctx, op, input.tenantId, 'school_reports');
        if (!g.ok) return g;
        const runs = await mayInUnit(tx, person, input.tenantId, input.unitId ?? null, 'unit.manage');
        if (!runs) {
          // a member of the staff reads their own row, nobody else's
          if (input.personId !== person) return k.notAllowed(tx, ctx, input.tenantId, op, input.unitId ?? null);
          const r = await reportScope(tx, ctx, k, op, input, null);
          if (!r.ok) return r;
          const table = workloadReport(r.value.scope, r.value.span, await staffFacts(tx, input.tenantId, r.value, now, person));
          return ok({ data: { report: table, snapshot: null, at: iso(now) } });
        }
        const got = await readReport(tx, ctx, k, op, { ...input, kind: 'workload' }, now);
        if (!got.ok) return got;
        const table = got.value.table;
        const pick =
          input.personId === undefined
            ? table
            : { ...table, rows: table.rows.filter(row => row.level !== 'staff' || row.id === input.personId) };
        return ok({ data: { report: pick, snapshot: snapshotView(got.value.snapshot), at: iso(now) } });
      });
    },
  );

  bus.handle('report.refresh', async (input: { tenantId: string; kind: ReportKind; unitId?: string; termId: string }, ctx) => {
    const op = 'report.refresh';
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'school_reports', { write: true });
      if (!g.ok) return g;
      const got = await readReport(tx, ctx, k, op, { ...input, fresh: true }, now);
      if (!got.ok) return got;
      const s: ReportSnapshot = {
        id: safeId('sn_', d.newId()),
        tenantId: input.tenantId,
        kind: input.kind,
        unitId: input.unitId ?? null,
        termId: input.termId,
        table: got.value.table,
        refreshedBy: person,
        refreshedAt: now,
      };
      await tx.schoolReports.saveSnapshot(s);
      // LX-INST's tab: the worker is asked for its next run too (within the hour); its kept numbers are this snapshot's
      if (input.kind === PROGRAMME_REPORT.id) await requestProgrammeRefresh(tx, input.tenantId, now);
      await audited(tx, ctx, now, input.tenantId, op, s.id, [input.kind]);
      const ids = await k.emit(tx, [
        k.event(ctx, 'noema.report.ReportRefreshed.v1', s.id, input.tenantId, {
          tenantId: input.tenantId,
          snapshotId: s.id,
          kind: input.kind,
          unitId: s.unitId,
          termId: s.termId,
        }),
      ]);
      return ok({ data: { report: s.table, snapshot: snapshotView(s) }, events: ids });
    });
  });
}

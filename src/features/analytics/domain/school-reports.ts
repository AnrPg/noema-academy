/**
 * The school's reports worked out (plan S1-REP, docs/adr/095). Pure.
 *
 *  · A report is a table over a part of the school's tree: its top row (the school, or the unit asked for), each unit
 *    below it and each class, in the tree's order (units and classes by name) — never ordered by a number.
 *  · Each kind (a tab) says its columns and how a row is worked out from the facts of the classes under it; a unit's row
 *    pools its classes' facts (a learner in two classes counts once among its learners).
 *  · Numbers about learners stand on at least MIN_GROUP of them (./k-anon.ts): smaller cells are suppressed, with
 *    complements at every level so that none can be worked out by differencing; distributions merge their small bins.
 *  · Teachers are never ranked by their learners' results (the owner's rule, review S2-05): in the kinds about what
 *    learners achieve (`RESULT_KINDS`: results, attendance) a row whose classes are all one teacher's — a class, or a
 *    unit of one teacher's classes — is not shown (`one_teacher`), as LX-INST's programme reports do.
 *  · The staff's workload is a fact sheet per person (hours taught and to teach, classes, marking waiting, office hours
 *    and their bookings), listed by person: no column about learners' results, no rank, no order by a number.
 */
import type { AttendanceStatus } from '../../../contracts/lessons.ts';
import type { Bin, LearnerReportKind, ReportColumn, ReportRow, ReportTable, RowLevel } from '../../../contracts/school-reports.ts';
import { MIN_GROUP, binnedBy, meanOf, mergeBins, shareOf, suppression, type Hidden, type LearnerBin } from './k-anon.ts';

export interface TreeUnit {
  readonly id: string;
  readonly parentId: string | null;
  readonly name: string;
}
export interface TreeClass {
  readonly id: string;
  readonly unitId: string | null;
  readonly title: string;
}
/** The part of the tree a report covers: its top (a unit, or the school), the units under it and their classes. */
export interface Scope {
  readonly unitId: string | null;
  readonly label: string;
  readonly units: readonly TreeUnit[];
  readonly classes: readonly TreeClass[];
}
export interface Span {
  readonly termId: string;
  readonly from: string;
  readonly to: string;
}

/* ── the facts of a class, per kind ─────────────────────────────────────────────────────────────────────────────────── */

export interface AttendanceFacts {
  readonly learners: readonly string[];
  readonly lessons: number;
  readonly marks: readonly { readonly learnerId: string; readonly status: AttendanceStatus }[];
}
export interface ResultsFacts {
  readonly learners: readonly string[];
  /** each learner's final grade over the term (basis points; null: none yet) and whether it passes the class's scale */
  readonly finals: readonly { readonly learnerId: string; readonly final: number | null; readonly passes: boolean | null }[];
}
export interface HomeworkFacts {
  readonly learners: readonly string[];
  /** the pieces of work due in the term */
  readonly pieces: number;
  /** their estimated minutes, as the teacher set them (a piece without an estimate counts 0) */
  readonly minutes: number;
  /** each learner's estimated minutes due in the term, over this class's work */
  readonly perLearner: readonly { readonly learnerId: string; readonly minutes: number }[];
  /** work published over a load limit, acknowledged by its teacher */
  readonly overLimit: number;
  readonly weeks: number;
}
export interface ExamFacts {
  readonly exams: readonly { readonly id: string; readonly day: string | null }[];
}
export interface FactsOf {
  attendance: AttendanceFacts;
  results: ResultsFacts;
  homework: HomeworkFacts;
  exams: ExamFacts;
}

interface Worked {
  readonly learners: number;
  readonly cells: Record<string, number | string | null>;
  readonly distribution?: readonly (Bin | LearnerBin)[];
}

interface KindSpec<K extends LearnerReportKind> {
  readonly columns: readonly ReportColumn[];
  /** a row from the facts of the classes under it (`classes`: how many classes they are) */
  row(facts: readonly FactsOf[K][]): Worked;
}

const col = (key: string, unit: ReportColumn['unit'], learners: boolean): ReportColumn => ({ key, unit, learners });
const unique = (xs: readonly (readonly string[])[]): Set<string> => new Set(xs.flat());

export const SPECS: { readonly [K in LearnerReportKind]: KindSpec<K> } = {
  attendance: {
    columns: [
      col('classes', 'count', false),
      col('learners', 'count', false),
      col('lessons', 'count', false),
      col('rate', 'bp', true),
      col('late', 'bp', true),
      col('absent', 'bp', true),
      col('excused', 'bp', true),
    ],
    row(fs) {
      const learners = unique(fs.map(f => f.learners));
      const marks = fs.flatMap(f => f.marks);
      const n = (s: AttendanceStatus) => marks.filter(m => m.status === s).length;
      const counted = n('present') + n('late') + n('absent');
      return {
        learners: learners.size,
        cells: {
          classes: fs.length,
          learners: learners.size,
          lessons: fs.reduce((s, f) => s + f.lessons, 0),
          rate: shareOf(n('present') + n('late'), counted),
          late: shareOf(n('late'), counted),
          absent: shareOf(n('absent'), counted),
          excused: shareOf(n('excused'), marks.length),
        },
      };
    },
  },
  results: {
    columns: [
      col('classes', 'count', false),
      col('learners', 'count', false),
      col('graded', 'count', false),
      col('mean', 'bp', true),
      col('passing', 'bp', true),
    ],
    row(fs) {
      const learners = unique(fs.map(f => f.learners));
      const finals = fs.flatMap(f => f.finals).filter(x => x.final !== null);
      const values = finals.map(x => x.final as number);
      const judged = finals.filter(x => x.passes !== null);
      // the group a grade's number stands on: the learners graded, each once — a learner in two classes has two grades
      // but is one person (review S2-R2-04); the distribution's bins are judged by their learners too
      const graded = new Set(finals.map(x => x.learnerId));
      return {
        learners: graded.size,
        cells: {
          classes: fs.length,
          learners: learners.size,
          graded: values.length,
          mean: meanOf(values),
          passing: shareOf(judged.filter(x => x.passes).length, judged.length),
        },
        distribution: binnedBy(finals.map(x => ({ learnerId: x.learnerId, value: x.final as number }))),
      };
    },
  },
  homework: {
    columns: [
      col('classes', 'count', false),
      col('learners', 'count', false),
      col('pieces', 'count', false),
      col('minutes', 'minutes', false),
      col('weekly', 'minutes', true),
      col('overLimit', 'count', false),
    ],
    row(fs) {
      const per = new Map<string, number>();
      for (const f of fs) for (const x of f.perLearner) per.set(x.learnerId, (per.get(x.learnerId) ?? 0) + x.minutes);
      for (const l of unique(fs.map(f => f.learners))) if (!per.has(l)) per.set(l, 0);
      const weeks = Math.max(1, ...fs.map(f => f.weeks));
      const mean = meanOf([...per.values()]);
      return {
        learners: per.size,
        cells: {
          classes: fs.length,
          learners: per.size,
          pieces: fs.reduce((s, f) => s + f.pieces, 0),
          minutes: fs.reduce((s, f) => s + f.minutes, 0),
          weekly: mean === null ? null : Math.round(mean / weeks),
          overLimit: fs.reduce((s, f) => s + f.overLimit, 0),
        },
      };
    },
  },
  exams: {
    columns: [
      col('classes', 'count', false),
      col('exams', 'count', false),
      col('scheduled', 'count', false),
      col('unscheduled', 'count', false),
      col('classesWithout', 'count', false),
      col('crowdedDays', 'count', false),
      col('first', 'day', false),
      col('last', 'day', false),
    ],
    row(fs) {
      const all = new Map<string, string | null>();
      for (const f of fs) for (const e of f.exams) all.set(e.id, e.day);
      const days = [...all.values()].filter((d): d is string => d !== null).sort();
      // a day a class sits two exams or more
      const crowded = new Set<string>();
      fs.forEach((f, i) => {
        const seen = new Map<string, number>();
        for (const e of f.exams) if (e.day !== null) seen.set(e.day, (seen.get(e.day) ?? 0) + 1);
        for (const [d, n] of seen) if (n >= 2) crowded.add(`${String(i)}|${d}`);
      });
      return {
        learners: 0,
        cells: {
          classes: fs.length,
          exams: all.size,
          scheduled: days.length,
          unscheduled: all.size - days.length,
          classesWithout: fs.filter(f => f.exams.length === 0).length,
          crowdedDays: crowded.size,
          first: days[0] ?? null,
          last: days.at(-1) ?? null,
        },
      };
    },
  },
};

const byName =
  <T>(name: (x: T) => string, id: (x: T) => string) =>
  (a: T, b: T) =>
    name(a).localeCompare(name(b)) || (id(a) < id(b) ? -1 : id(a) > id(b) ? 1 : 0);

/** The rows of a scope in the tree's order: the top, then each unit followed by its classes and its own units. */
export function treeRows(
  scope: Scope,
): { level: RowLevel; id: string | null; parentId: string | null; label: string; classIds: string[] }[] {
  const units = [...scope.units];
  const under = (u: string | null): string[] => {
    const out: string[] = [];
    for (const c of scope.classes) if (c.unitId === u) out.push(c.id);
    for (const k of units.filter(x => x.parentId === u)) out.push(...under(k.id));
    return out;
  };
  const rows: { level: RowLevel; id: string | null; parentId: string | null; label: string; classIds: string[] }[] = [];
  const walk = (u: string | null, top: boolean) => {
    const me = top ? scope.unitId : u;
    if (!top) {
      const unit = units.find(x => x.id === u);
      rows.push({ level: 'unit', id: u, parentId: unit?.parentId ?? null, label: unit?.name ?? '', classIds: under(u) });
    }
    for (const c of scope.classes
      .filter(x => x.unitId === me)
      .sort(
        byName(
          x => x.title,
          x => x.id,
        ),
      ))
      rows.push({ level: 'class', id: c.id, parentId: me, label: c.title, classIds: [c.id] });
    for (const k of units
      .filter(x => x.parentId === me && x.id !== scope.unitId)
      .sort(
        byName(
          x => x.name,
          x => x.id,
        ),
      ))
      walk(k.id, false);
  };
  rows.push({
    level: scope.unitId === null ? 'school' : 'unit',
    id: scope.unitId,
    parentId: null,
    label: scope.label,
    // the top holds every class of the scope (a class outside the tree, at the school's top, too)
    classIds: scope.classes.map(c => c.id),
  });
  walk(scope.unitId, true);
  return rows;
}

/** The kinds whose numbers say what learners achieve: never shown for one teacher's classes alone (S2-05). */
export const RESULT_KINDS: readonly LearnerReportKind[] = ['results', 'attendance'];

/** Whether some person teaches every one of these classes (none: false). */
export function oneTeacher(classIds: readonly string[], teachers: ReadonlyMap<string, ReadonlySet<string>>): boolean {
  if (!classIds.length) return false;
  let common: string[] = [...(teachers.get(classIds[0] as string) ?? [])];
  for (const c of classIds.slice(1)) common = common.filter(t => teachers.get(c)?.has(t));
  return common.length > 0;
}

/** A row's key in a report, the same in every scope's table: its level and id. */
const keyOf = (r: { level: RowLevel; id: string | null }): string => `${r.level}:${r.id ?? ''}`;
/** The classes a row pools, as one key: the top of a class's own unit pools what the class's row does. */
const poolOf = (classIds: readonly string[]): string => [...classIds].sort().join(',');

/**
 * The rows whose numbers about learners a report over `scope` hides, and why (./k-anon.ts `suppression`), worked out
 * from the facts of the scope's classes; `teachers` (each class's teachers) hides the rows of the result kinds that are
 * one teacher's. Keyed by the rows' keys, and by the classes they pool.
 */
export function hiddenRows<K extends LearnerReportKind>(
  kind: K,
  scope: Scope,
  facts: ReadonlyMap<string, FactsOf[K]>,
  teachers: ReadonlyMap<string, ReadonlySet<string>>,
  min = MIN_GROUP,
): {
  readonly keys: ReadonlySet<string>;
  readonly byKey: ReadonlyMap<string, Hidden>;
  readonly byPool: ReadonlyMap<string, Hidden | null>;
} {
  const spec = SPECS[kind] as KindSpec<K>;
  const rows = treeRows(scope).map(r => ({
    ...r,
    learners: spec.row(r.classIds.map(c => facts.get(c)).filter((f): f is FactsOf[K] => f !== undefined)).learners,
  }));
  const top = rows[0] as (typeof rows)[number];
  const parentKey = (r: { parentId: string | null }, i: number) =>
    i === 0 ? null : r.parentId === scope.unitId ? keyOf(top) : `unit:${r.parentId ?? ''}`;
  const results = RESULT_KINDS.includes(kind);
  const byKey = suppression(
    rows.map((r, i) => ({
      key: keyOf(r),
      parentKey: parentKey(r, i),
      learners: r.learners,
      oneTeacher: results && oneTeacher(r.classIds, teachers),
    })),
    min,
  );
  const byPool = new Map<string, Hidden | null>();
  for (const r of rows) if (!byPool.has(poolOf(r.classIds))) byPool.set(poolOf(r.classIds), byKey.get(keyOf(r)) ?? null);
  return { keys: new Set(rows.map(keyOf)), byKey, byPool };
}

/**
 * A report table of a kind about learners, its numbers past the minimum group; `teachers` (each class's teachers) hides
 * the rows of the result kinds that are one teacher's.
 *
 * Review S2-R2-02: which rows are hidden is worked out once over the whole tree a reader may ask about (`over`: the scope
 * at its top, the facts and teachers covering its classes) and applied to the rows of any scope under it, so a row hidden
 * as a complement in a report of the school stays hidden as the top of a report of its own unit, and no two reports one
 * person can ask for give a hidden row by their difference. `over` defaults to the scope itself.
 */
export function learnerReport<K extends LearnerReportKind>(
  kind: K,
  scope: Scope,
  span: Span,
  facts: ReadonlyMap<string, FactsOf[K]>,
  teachers: ReadonlyMap<string, ReadonlySet<string>>,
  min = MIN_GROUP,
  over: Scope = scope,
): ReportTable {
  const spec = SPECS[kind] as KindSpec<K>;
  const raw = treeRows(scope).map(r => ({
    ...r,
    worked: spec.row(r.classIds.map(c => facts.get(c)).filter((f): f is FactsOf[K] => f !== undefined)),
  }));
  const hidden = hiddenRows(kind, over, facts, teachers, min);
  const hide = new Map<string, Hidden>();
  for (const r of raw) {
    // a row of the wider tree has its own answer; the top of a class's own unit (no row of its own there) the class's
    const why = hidden.keys.has(keyOf(r)) ? hidden.byKey.get(keyOf(r)) : (hidden.byPool.get(poolOf(r.classIds)) ?? undefined);
    if (why) hide.set(keyOf(r), why);
  }
  const aboutLearners = spec.columns.filter(c => c.learners).map(c => c.key);
  const rows: ReportRow[] = raw.map(r => {
    const why = hide.get(keyOf(r));
    const off = why !== undefined;
    const cells = { ...r.worked.cells };
    if (off) for (const k of aboutLearners) cells[k] = null;
    const dist = r.worked.distribution;
    return {
      level: r.level,
      id: r.id,
      parentId: r.parentId,
      label: r.label,
      learners: r.worked.learners,
      cells,
      suppressed: off ? aboutLearners : [],
      ...(why !== undefined ? { hidden: why } : {}),
      ...(dist !== undefined && !off && r.worked.learners > 0 ? { distribution: mergeBins(dist, min) } : {}),
    };
  });
  return {
    kind,
    unitId: scope.unitId,
    termId: span.termId,
    from: span.from,
    to: span.to,
    minGroup: min,
    over: over.unitId,
    columns: spec.columns,
    rows,
  };
}

/* ── the staff's workload ───────────────────────────────────────────────────────────────────────────────────────────── */

export interface StaffFacts {
  readonly personId: string;
  /** the classes they teach in the scope */
  readonly classes: number;
  /** minutes of meetings held up to now, and still to come, in the term */
  readonly taught: number;
  readonly scheduled: number;
  /** responses of exams of the term waiting for their mark */
  readonly marking: number;
  /** minutes of office hours a week, and the bookings held in the term */
  readonly officeWeekly: number;
  readonly bookings: number;
}

export const WORKLOAD_COLUMNS: readonly ReportColumn[] = [
  col('classes', 'count', false),
  col('taught', 'minutes', false),
  col('scheduled', 'minutes', false),
  col('marking', 'count', false),
  col('officeWeekly', 'minutes', false),
  col('bookings', 'count', false),
];

/** The staff's fact sheet: the top row sums the scope, then one row per person, by their id (never by a number). */
export function workloadReport(scope: Pick<Scope, 'unitId' | 'label'>, span: Span, staff: readonly StaffFacts[]): ReportTable {
  const sum = (k: keyof Omit<StaffFacts, 'personId'>) => staff.reduce((s, x) => s + x[k], 0);
  const cellsOf = (x: Omit<StaffFacts, 'personId'>) => ({
    classes: x.classes,
    taught: x.taught,
    scheduled: x.scheduled,
    marking: x.marking,
    officeWeekly: x.officeWeekly,
    bookings: x.bookings,
  });
  const top: ReportRow = {
    level: scope.unitId === null ? 'school' : 'unit',
    id: scope.unitId,
    parentId: null,
    label: scope.label,
    learners: 0,
    cells: {
      ...cellsOf({
        classes: sum('classes'),
        taught: sum('taught'),
        scheduled: sum('scheduled'),
        marking: sum('marking'),
        officeWeekly: sum('officeWeekly'),
        bookings: sum('bookings'),
      }),
      staff: staff.length,
    },
    suppressed: [],
  };
  const rows = [...staff]
    .sort((a, b) => (a.personId < b.personId ? -1 : a.personId > b.personId ? 1 : 0))
    .map((x): ReportRow => ({
      level: 'staff',
      id: x.personId,
      parentId: scope.unitId,
      label: x.personId,
      learners: 0,
      cells: cellsOf(x),
      suppressed: [],
    }));
  return {
    kind: 'workload',
    unitId: scope.unitId,
    termId: span.termId,
    from: span.from,
    to: span.to,
    minGroup: MIN_GROUP,
    columns: [...WORKLOAD_COLUMNS, col('staff', 'count', false)],
    rows: [top, ...rows],
  };
}

/** The minutes of a weekly office-hours window list ("HH:MM" wall-clock times). */
export function weeklyMinutes(windows: readonly { readonly start: string; readonly end: string }[]): number {
  const m = (t: string) => {
    const [h, mm] = t.split(':').map(Number);
    return (h ?? 0) * 60 + (mm ?? 0);
  };
  return windows.reduce((s, w) => s + Math.max(0, m(w.end) - m(w.start)), 0);
}

/* ── the school's learning aggregates as a tab (LX-INST, docs/adr/096) ──────────────────────────────────────────────── */

/**
 * The tab of programme learning (PROGRAMME_REPORT): per unit of the scope (no class row: a class's results are never shown
 * on their own), how many outcomes its classes teach and examine, and where its learners stand on every outcome together at
 * the end of the run's window. The numbers come as the worker kept them: a result held back there (fewer than five
 * learners, one teacher, differencing) is suppressed here, so no new figure about learners is worked out.
 */
export const PROGRAMME_COLUMNS: readonly ReportColumn[] = [
  col('outcomes', 'count', false),
  col('outcomesTaught', 'count', false),
  col('outcomesExamined', 'count', false),
  col('learners', 'count', true),
  col('mastered', 'bp', true),
  col('developing', 'bp', true),
  col('notYet', 'bp', true),
  col('computed', 'day', false),
];

/** What the run kept for a unit: its coverage rows, and its cell of every outcome together at the window's last week. */
export interface ProgrammeUnitFacts {
  readonly coverage: readonly { readonly taught: number; readonly examined: number }[];
  readonly all: {
    readonly n: number;
    readonly counted: number;
    readonly mastered: number;
    readonly developing: number;
    readonly notYet: number;
    readonly hidden: string | null;
  } | null;
}

export function programmeReport(
  scope: Scope,
  span: Span,
  /** the school's root unit: the top row of the whole school */
  rootId: string | null,
  run: { readonly outcomes: number; readonly computed: string } | null,
  facts: ReadonlyMap<string, ProgrammeUnitFacts>,
): ReportTable {
  const whole = scope.unitId === null;
  const tree = treeRows({ ...scope, classes: [] })
    // the whole school's top row is its root unit's: the root's own row is not repeated
    .filter((r, i) => !(i > 0 && whole && r.id === rootId))
    .map(r => (whole && r.parentId === rootId ? { ...r, parentId: null } : r));
  const aboutLearners = PROGRAMME_COLUMNS.filter(c => c.learners).map(c => c.key);
  const rows: ReportRow[] = tree.map((r, i) => {
    const f = facts.get((i === 0 ? (scope.unitId ?? rootId) : r.id) ?? '');
    const all = f?.all ?? null;
    const off = all === null || all.hidden !== null;
    return {
      level: r.level,
      id: r.id,
      parentId: r.parentId,
      label: r.label,
      learners: off ? 0 : all.n,
      cells: {
        outcomes: run?.outcomes ?? 0,
        outcomesTaught: (f?.coverage ?? []).filter(c => c.taught > 0).length,
        outcomesExamined: (f?.coverage ?? []).filter(c => c.examined > 0).length,
        learners: off ? null : all.n,
        mastered: off ? null : shareOf(all.mastered, all.counted),
        developing: off ? null : shareOf(all.developing, all.counted),
        notYet: off ? null : shareOf(all.notYet, all.counted),
        computed: run?.computed ?? null,
      },
      suppressed: off ? aboutLearners : [],
    };
  });
  return {
    kind: 'programme_learning',
    unitId: scope.unitId,
    termId: span.termId,
    from: span.from,
    to: span.to,
    minGroup: MIN_GROUP,
    columns: PROGRAMME_COLUMNS,
    rows,
  };
}

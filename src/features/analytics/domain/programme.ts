/**
 * The school's learning aggregates, worked out (plan LX-INST, docs/adr/096). Pure: the worker hands in the school's
 * structure (ProgrammeSources) and the evidence of the window (ProgrammeEvidence) and keeps what comes out.
 *
 *  · The window: the term of the school's calendar that holds today (an open one first), else the last one that ended,
 *    else the last 16 weeks; cut into weeks from its first day, in the tenant's time zone.
 *  · Coverage per class and outcome (syllabus, plan, assignment, exam), added up per unit over the classes below it.
 *  · Results per unit above the classes (never per class: a class is its teacher's), per outcome and every outcome
 *    together ('' — pairs of a learner and an outcome), per week. A learner's evidence counts in a unit when it comes
 *    from one of the unit's classes. A learner's state on an outcome at a moment: the newest person-approved exam
 *    diagnosis with evidence on it, else their last answers on the items mapped to it (at least 2 items; mastered from
 *    80 % right, developing from 50 %, else not yet), else none. Voided exercises (docs/adr/048) count for nothing.
 *  · The trend's cohort is fixed: the learners with a state at the end of the window, counted every week (none while
 *    they had no evidence yet), so two weeks never differ by who is counted.
 *  · Held back (k-anonymity and no teacher ranked): fewer than K learners (`few_learners`); evidence only from classes
 *    one teacher teaches all of (`one_teacher`); and, against differencing, a cell whose removal leaves a small or
 *    one-teacher group: a unit minus a shown unit below it, a unit minus every shown unit below it, two units sharing
 *    1–4 learners (`differencing`: the smaller cell goes, until nothing more needs to). Held back at the end of the
 *    window, held back every week.
 */
import {
  PROGRAMME_K as K,
  PROGRAMME_LIMITS as L,
  type CoverageRow,
  type GapKind,
  type HiddenReason,
  MISCONCEPTIONS_PER_UNIT,
  type MisconceptionRow,
  type ProgrammeEvidence,
  type ProgrammeSources,
  type ProgrammeState,
  type ResultCell,
} from '../../../contracts/programme.ts';
import { subjectCovered } from '../../../contracts/share.ts';
import { addDays, daysBetween, instantOf } from '../../planning/domain/schedule/time.ts';

/* ── the window ─────────────────────────────────────────────────────────────────────────────────────────────────────── */

export interface ProgrammeWindow {
  readonly from: string;
  readonly to: string;
  readonly weeks: number;
  readonly term: boolean;
  /** the first instant of the window */
  readonly start: number;
  /** the end of each week (exclusive), the last one the end of the window */
  readonly ends: readonly number[];
}

/** The window of a run, from the school's terms and the tenant's today (both LocalDays of its zone). */
export function programmeWindow(terms: ProgrammeSources['terms'], today: string, timeZone: string, now: number): ProgrammeWindow {
  const holding = terms
    .filter(t => t.startsOn <= today && today <= t.endsOn)
    .sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || (a.startsOn < b.startsOn ? 1 : -1));
  const ended = terms.filter(t => t.endsOn < today).sort((a, b) => (a.endsOn < b.endsOn ? 1 : -1));
  const t = holding[0] ?? ended[0];
  let from = t ? t.startsOn : addDays(today, -(L.defaultWeeks * 7 - 1));
  const to = t ? (t.endsOn < today ? t.endsOn : today) : today;
  // the longest window: its last maxWeeks weeks
  if (daysBetween(from, to) + 1 > L.maxWeeks * 7) from = addDays(to, -(L.maxWeeks * 7 - 1));
  const weeks = Math.ceil((daysBetween(from, to) + 1) / 7);
  const start = instantOf(from, '00:00', timeZone);
  const last = Math.min(instantOf(addDays(to, 1), '00:00', timeZone), Math.max(now, start));
  const ends: number[] = [];
  for (let w = 1; w <= weeks; w++) ends.push(w === weeks ? last : Math.min(instantOf(addDays(from, 7 * w), '00:00', timeZone), last));
  return { from, to, weeks, term: !!t, start, ends };
}

/* ── the unit tree ──────────────────────────────────────────────────────────────────────────────────────────────────── */

interface Tree {
  /** each class's units above it that are not classes, nearest first */
  readonly unitsOfClass: ReadonlyMap<string, readonly string[]>;
  /** each unit's classes, its own and every one below it */
  readonly classesOf: ReadonlyMap<string, ReadonlySet<string>>;
  /** each unit's units above it, nearest first */
  readonly above: ReadonlyMap<string, readonly string[]>;
  /** the units that are not classes */
  readonly groups: readonly string[];
  /** each class unit's id */
  readonly classUnit: ReadonlyMap<string, string>;
}

function treeOf(s: ProgrammeSources): Tree {
  const byId = new Map(s.units.map(u => [u.id, u]));
  const above = new Map<string, string[]>();
  for (const u of s.units) {
    const up: string[] = [];
    const seen = new Set<string>([u.id]);
    let p = u.parentId !== null ? byId.get(u.parentId) : undefined;
    while (p && !seen.has(p.id)) {
      up.push(p.id);
      seen.add(p.id);
      p = p.parentId !== null ? byId.get(p.parentId) : undefined;
    }
    above.set(u.id, up);
  }
  const classesOf = new Map<string, Set<string>>(s.units.map(u => [u.id, new Set<string>()]));
  const unitsOfClass = new Map<string, string[]>();
  const classUnit = new Map<string, string>();
  for (const u of s.units) {
    if (u.kind !== 'class' || u.classId === null) continue;
    classUnit.set(u.classId, u.id);
    classesOf.get(u.id)?.add(u.classId);
    const up = (above.get(u.id) ?? []).filter(id => byId.get(id)?.kind !== 'class');
    unitsOfClass.set(u.classId, up);
    for (const a of up) classesOf.get(a)?.add(u.classId);
  }
  return { unitsOfClass, classesOf, above, groups: s.units.filter(u => u.kind !== 'class').map(u => u.id), classUnit };
}

/* ── coverage ───────────────────────────────────────────────────────────────────────────────────────────────────────── */

const key2 = (a: string, b: string): string => `${a}\u0000${b}`;

/**
 * How many classes of each unit cover each outcome, each way. Every unit above the classes has a row for every outcome;
 * a class unit only for the outcomes its class covers some way.
 */
export function programmeCoverage(s: ProgrammeSources, outcomeIds: readonly string[]): CoverageRow[] {
  const tree = treeOf(s);
  const wanted = new Set(outcomeIds);
  const mapsBySubject = new Map<string, { outcomeId: string; item: string }[]>();
  for (const m of s.maps) {
    if (!wanted.has(m.outcomeId)) continue;
    const xs = mapsBySubject.get(m.subject) ?? [];
    xs.push({ outcomeId: m.outcomeId, item: m.item });
    mapsBySubject.set(m.subject, xs);
  }
  /** per class: outcome → ways */
  const ways = new Map<string, Map<string, { syllabus: boolean; planned: boolean; assigned: boolean; examined: boolean }>>();
  const mark = (classId: string, outcomeId: string, way: 'syllabus' | 'planned' | 'assigned' | 'examined'): void => {
    if (!wanted.has(outcomeId) || !tree.classUnit.has(classId)) return;
    const per = ways.get(classId) ?? new Map<string, { syllabus: boolean; planned: boolean; assigned: boolean; examined: boolean }>();
    const w = per.get(outcomeId) ?? { syllabus: false, planned: false, assigned: false, examined: false };
    w[way] = true;
    per.set(outcomeId, w);
    ways.set(classId, per);
  };
  for (const st of s.syllabus)
    for (const [subject, ms] of mapsBySubject)
      if (subjectCovered({ subjects: [st.stepId] }, subject)) for (const m of ms) mark(st.classId, m.outcomeId, 'syllabus');
  for (const p of s.plans) for (const o of p.outcomes) mark(p.classId, o, 'planned');
  for (const a of s.assignments) {
    const chosen = new Set(a.items);
    for (const m of mapsBySubject.get(a.subject) ?? []) if (a.whole || chosen.has(m.item)) mark(a.classId, m.outcomeId, 'assigned');
  }
  for (const e of s.exams) {
    const classes = e.classId !== null ? [e.classId] : e.unitId !== null ? [...(tree.classesOf.get(e.unitId) ?? [])] : [];
    for (const c of classes) for (const o of e.outcomes) mark(c, o, 'examined');
  }
  const rows: CoverageRow[] = [];
  for (const u of tree.groups) {
    const classes = [...(tree.classesOf.get(u) ?? [])];
    for (const o of outcomeIds) {
      let syllabus = 0,
        planned = 0,
        taught = 0,
        assigned = 0,
        examined = 0;
      for (const c of classes) {
        const w = ways.get(c)?.get(o);
        if (!w) continue;
        syllabus += Number(w.syllabus);
        planned += Number(w.planned);
        taught += Number(w.syllabus || w.planned);
        assigned += Number(w.assigned);
        examined += Number(w.examined);
      }
      rows.push({ tenantId: s.tenantId, unitId: u, outcomeId: o, classes: classes.length, syllabus, planned, taught, assigned, examined });
    }
  }
  for (const [classId, per] of ways) {
    const unitId = tree.classUnit.get(classId);
    if (unitId === undefined) continue;
    for (const o of outcomeIds) {
      const w = per.get(o);
      if (!w) continue;
      rows.push({
        tenantId: s.tenantId,
        unitId,
        outcomeId: o,
        classes: 1,
        syllabus: Number(w.syllabus),
        planned: Number(w.planned),
        taught: Number(w.syllabus || w.planned),
        assigned: Number(w.assigned),
        examined: Number(w.examined),
      });
    }
  }
  return rows;
}

/* ── results ────────────────────────────────────────────────────────────────────────────────────────────────────────── */

interface Ev {
  readonly at: number;
  readonly classId: string;
  /** an exam's state, or a practice answer on an item */
  readonly state?: ProgrammeState;
  readonly item?: string;
  readonly ok?: boolean;
}

/** a learner's state over their evidence up to `end` (exclusive), and where it came from */
function stateAt(evs: readonly Ev[], end: number): { state: ProgrammeState; exam: boolean } | null {
  let exam: { at: number; state: ProgrammeState } | null = null;
  const last = new Map<string, boolean>();
  for (const e of evs) {
    if (e.at >= end) break;
    if (e.state !== undefined) {
      if (!exam || e.at >= exam.at) exam = { at: e.at, state: e.state };
    } else if (e.item !== undefined) last.set(e.item, e.ok === true);
  }
  if (exam) return { state: exam.state, exam: true };
  if (last.size < L.practiceMinItems) return null;
  const right = [...last.values()].filter(Boolean).length;
  const bp = Math.floor((right * 10_000) / last.size);
  return { state: bp >= L.masteredBp ? 'mastered' : bp >= L.developingBp ? 'developing' : 'not_yet', exam: false };
}

interface FinalCell {
  readonly unitId: string;
  readonly outcomeId: string;
  /** learner → the classes their evidence in the unit came from */
  readonly learners: ReadonlyMap<string, ReadonlySet<string>>;
  hidden: HiddenReason | null;
}

export interface ProgrammeResults {
  readonly cells: readonly ResultCell[];
  readonly shown: number;
  readonly hidden: number;
}

/** Whether evidence from these classes is one teacher's alone: some person teaches every one of them. */
function oneTeacher(classes: ReadonlySet<string>, teachersOf: ReadonlyMap<string, ReadonlySet<string>>): boolean {
  let common: readonly string[] | null = null;
  for (const c of classes) {
    const ts: ReadonlySet<string> = teachersOf.get(c) ?? new Set<string>();
    const was: readonly string[] = common ?? [...ts];
    common = was.filter(t => ts.has(t));
    if (common.length === 0) return false;
  }
  return common !== null && common.length > 0;
}

/** Whether a group of learners (each with their classes) may be told apart: empty, or K or more from more than one teacher. */
function safeGroup(
  learners: readonly string[],
  of: ReadonlyMap<string, ReadonlySet<string>>,
  teachersOf: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  if (learners.length === 0) return true;
  if (learners.length < K) return false;
  const classes = new Set<string>();
  for (const l of learners) for (const c of of.get(l) ?? []) classes.add(c);
  return !oneTeacher(classes, teachersOf);
}

/**
 * Hold back the cells of one outcome (or of '') across the units: first the cells too small or one teacher's, then, until
 * nothing changes, the smaller cell of every pair or residue that would give a small or one-teacher group away.
 */
export function suppress(
  cells: FinalCell[],
  above: ReadonlyMap<string, readonly string[]>,
  teachersOf: ReadonlyMap<string, ReadonlySet<string>>,
): void {
  for (const c of cells) {
    if (c.learners.size < K) c.hidden = 'few_learners';
    else if (!safeGroup([...c.learners.keys()], c.learners, teachersOf)) c.hidden = 'one_teacher';
  }
  const depth = (u: string): number => (above.get(u) ?? []).length;
  const smaller = (a: FinalCell, b: FinalCell): FinalCell =>
    a.learners.size !== b.learners.size
      ? a.learners.size < b.learners.size
        ? a
        : b
      : depth(a.unitId) !== depth(b.unitId)
        ? depth(a.unitId) > depth(b.unitId)
          ? a
          : b
        : a.unitId > b.unitId
          ? a
          : b;
  const minus = (a: FinalCell, bs: readonly FinalCell[]): string[] => [...a.learners.keys()].filter(l => !bs.some(b => b.learners.has(l)));
  for (;;) {
    const shown = cells.filter(c => c.hidden === null);
    let victim: FinalCell | null = null;
    outer: for (const a of shown) {
      const below = shown.filter(b => b !== a && (above.get(b.unitId) ?? []).includes(a.unitId));
      // a unit minus each shown unit below it
      for (const b of below)
        if (!safeGroup(minus(a, [b]), a.learners, teachersOf)) {
          victim = b;
          break outer;
        }
      // a unit minus every shown unit below it
      if (below.length > 1 && !safeGroup(minus(a, below), a.learners, teachersOf)) {
        victim = below.reduce((x, y) => smaller(x, y));
        break;
      }
      // two units beside each other sharing a few learners
      for (const b of shown) {
        if (b === a || below.includes(b) || (above.get(a.unitId) ?? []).includes(b.unitId) || a.unitId > b.unitId) continue;
        const shared = [...a.learners.keys()].filter(l => b.learners.has(l)).length;
        if (shared > 0 && shared < K) {
          victim = smaller(a, b);
          break outer;
        }
      }
    }
    if (!victim) return;
    victim.hidden = 'differencing';
  }
}

/** The result cells of every unit above the classes, for the outcomes named and every outcome together (''). */
export function programmeResults(
  s: ProgrammeSources,
  ev: ProgrammeEvidence,
  w: ProgrammeWindow,
  outcomeIds: readonly string[],
): ProgrammeResults {
  const tree = treeOf(s);
  const wanted = new Set(outcomeIds);
  const teachersOf = new Map<string, Set<string>>();
  for (const t of s.teachers) {
    const xs = teachersOf.get(t.classId) ?? new Set<string>();
    xs.add(t.personId);
    teachersOf.set(t.classId, xs);
  }
  const outcomesOfItem = new Map<string, string[]>();
  for (const m of s.maps) {
    if (!wanted.has(m.outcomeId)) continue;
    const k = key2(m.subject, m.item);
    outcomesOfItem.set(k, [...(outcomesOfItem.get(k) ?? []), m.outcomeId]);
  }
  const voidedHere = new Set(s.voided.filter(v => v.classId !== null).map(v => `${v.classId ?? ''}\u0000${key2(v.subject, v.item)}`));
  const voidedAll = new Set(s.voided.filter(v => v.classId === null).map(v => key2(v.subject, v.item)));
  /** unit → outcome → learner → evidence */
  const buckets = new Map<string, Map<string, Map<string, Ev[]>>>();
  const push = (classId: string, outcomeId: string, learner: string, e: Ev): void => {
    for (const u of tree.unitsOfClass.get(classId) ?? []) {
      const byO = buckets.get(u) ?? new Map<string, Map<string, Ev[]>>();
      buckets.set(u, byO);
      const byL = byO.get(outcomeId) ?? new Map<string, Ev[]>();
      byO.set(outcomeId, byL);
      const xs = byL.get(learner) ?? [];
      xs.push(e);
      byL.set(learner, xs);
    }
  };
  const last = w.ends[w.ends.length - 1] ?? w.start;
  for (const a of ev.answers) {
    if (a.at < w.start || a.at >= last) continue;
    const k = key2(a.subject, a.item);
    if (voidedAll.has(k) || voidedHere.has(`${a.classId}\u0000${k}`)) continue;
    for (const o of outcomesOfItem.get(k) ?? []) push(a.classId, o, a.personId, { at: a.at, classId: a.classId, item: k, ok: a.ok });
  }
  for (const d of ev.diagnoses) {
    if (d.at < w.start || d.at >= last) continue;
    for (const o of d.outcomes)
      if (o.state !== 'no_evidence' && wanted.has(o.outcomeId))
        push(d.classId, o.outcomeId, d.learnerId, { at: d.at, classId: d.classId, state: o.state });
  }

  /** per unit and outcome: each cohort learner's state per week */
  interface Series {
    readonly unitId: string;
    readonly outcomeId: string;
    readonly learners: Map<string, Set<string>>;
    readonly weekly: ({ state: ProgrammeState; exam: boolean } | null)[][];
  }
  const series: Series[] = [];
  for (const u of tree.groups) {
    const byO = buckets.get(u);
    if (!byO) continue;
    for (const o of outcomeIds) {
      const byL = byO.get(o);
      if (!byL) continue;
      const learners = new Map<string, Set<string>>();
      const weekly: ({ state: ProgrammeState; exam: boolean } | null)[][] = [];
      for (const [l, evs] of [...byL].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
        evs.sort((a, b) => a.at - b.at);
        const states = w.ends.map(end => stateAt(evs, end));
        if (states[states.length - 1] == null) continue;
        learners.set(l, new Set(evs.map(e => e.classId)));
        weekly.push(states);
      }
      if (learners.size) series.push({ unitId: u, outcomeId: o, learners, weekly });
    }
  }
  const cells: ResultCell[] = [];
  let shownN = 0,
    hiddenN = 0;
  const finals = (outcomeId: string, group: readonly { unitId: string; learners: Map<string, Set<string>> }[]): FinalCell[] => {
    const fs: FinalCell[] = group.map(g => ({ unitId: g.unitId, outcomeId, learners: g.learners, hidden: null }));
    suppress(fs, tree.above, teachersOf);
    return fs;
  };
  const empty = (unitId: string, outcomeId: string, week: number, hidden: HiddenReason): ResultCell => ({
    tenantId: s.tenantId,
    unitId,
    outcomeId,
    week,
    n: 0,
    counted: 0,
    mastered: 0,
    developing: 0,
    notYet: 0,
    none: 0,
    exams: 0,
    practice: 0,
    hidden,
  });
  // per outcome
  for (const o of outcomeIds) {
    const group = series.filter(x => x.outcomeId === o);
    const fs = finals(o, group);
    group.forEach((g, i) => {
      const hidden = fs[i]?.hidden ?? null;
      if (hidden) {
        hiddenN++;
        cells.push(empty(g.unitId, o, w.weeks, hidden));
        return;
      }
      shownN++;
      const fin = g.weekly.map(x => x[x.length - 1]);
      const exams = fin.filter(x => x?.exam).length;
      for (let wk = 1; wk <= w.weeks; wk++) {
        const at = g.weekly.map(x => x[wk - 1] ?? null);
        cells.push({
          tenantId: s.tenantId,
          unitId: g.unitId,
          outcomeId: o,
          week: wk,
          n: g.learners.size,
          counted: g.learners.size,
          mastered: at.filter(x => x?.state === 'mastered').length,
          developing: at.filter(x => x?.state === 'developing').length,
          notYet: at.filter(x => x?.state === 'not_yet').length,
          none: at.filter(x => x === null).length,
          exams: wk === w.weeks ? exams : 0,
          practice: wk === w.weeks ? fin.length - exams : 0,
          hidden: null,
        });
      }
    });
  }
  // every outcome together: the learners with a state on any outcome; pairs counted
  const units = [...new Set(series.map(x => x.unitId))];
  const together = units.map(u => {
    const learners = new Map<string, Set<string>>();
    for (const x of series)
      if (x.unitId === u) for (const [l, cs] of x.learners) learners.set(l, new Set([...(learners.get(l) ?? []), ...cs]));
    return { unitId: u, learners };
  });
  const fs = finals('', together);
  together.forEach((g, i) => {
    const hidden = fs[i]?.hidden ?? null;
    if (hidden) {
      hiddenN++;
      cells.push(empty(g.unitId, '', w.weeks, hidden));
      return;
    }
    shownN++;
    const mine = series.filter(x => x.unitId === g.unitId);
    for (let wk = 1; wk <= w.weeks; wk++) {
      let counted = 0,
        mastered = 0,
        developing = 0,
        notYet = 0,
        none = 0,
        exams = 0,
        practice = 0;
      for (const x of mine)
        for (const st of x.weekly) {
          counted++;
          const v = st[wk - 1] ?? null;
          if (v === null) none++;
          else if (v.state === 'mastered') mastered++;
          else if (v.state === 'developing') developing++;
          else notYet++;
          if (wk === w.weeks && v) {
            if (v.exam) exams++;
            else practice++;
          }
        }
      cells.push({
        tenantId: s.tenantId,
        unitId: g.unitId,
        outcomeId: '',
        week: wk,
        n: g.learners.size,
        counted,
        mastered,
        developing,
        notYet,
        none,
        exams,
        practice,
        hidden: null,
      });
    }
  });
  return { cells, shown: shownN, hidden: hiddenN };
}

/* ── misconceptions that persist (phase-4 review S3-04: the owner's B of "School-wide learning") ─────────────────────── */

/**
 * The misconceptions of every unit above the classes, from the person-approved diagnoses of the window (LX-EXAM: the codes
 * a staff member tagged the distractors chosen with). Per unit and code: the classes where it was seen of the unit's
 * classes with a diagnosis, the learners who showed it at some exam (`seen`) and those whose latest diagnosis still
 * shows it (`still`, after the teaching in between), over the unit's diagnosed learners (`counted`). Held back as the
 * result cells are (suppress): fewer than K learners seen, only one teacher's classes, or a difference with another
 * unit's row; a unit with fewer than K diagnosed learners shows none. The most widely seen first, at most `perUnit`.
 */
export function programmeMisconceptions(
  s: ProgrammeSources,
  ev: ProgrammeEvidence,
  w: ProgrammeWindow,
  perUnit: number = MISCONCEPTIONS_PER_UNIT,
): MisconceptionRow[] {
  const tree = treeOf(s);
  const teachersOf = new Map<string, Set<string>>();
  for (const t of s.teachers) {
    const xs = teachersOf.get(t.classId) ?? new Set<string>();
    xs.add(t.personId);
    teachersOf.set(t.classId, xs);
  }
  const last = w.ends[w.ends.length - 1] ?? w.start;
  const ds = ev.diagnoses.filter(d => d.at >= w.start && d.at < last).sort((a, b) => a.at - b.at);
  /** unit → learner → their diagnoses there (oldest first) */
  const byUnit = new Map<string, Map<string, ProgrammeEvidence['diagnoses'][number][]>>();
  for (const d of ds)
    for (const u of tree.unitsOfClass.get(d.classId) ?? []) {
      const byL = byUnit.get(u) ?? new Map<string, ProgrammeEvidence['diagnoses'][number][]>();
      byUnit.set(u, byL);
      byL.set(d.learnerId, [...(byL.get(d.learnerId) ?? []), d]);
    }
  interface Tally {
    readonly unitId: string;
    readonly code: string;
    readonly learners: Map<string, Set<string>>;
    still: number;
    readonly classes: Set<string>;
    readonly ofClasses: number;
    readonly counted: number;
  }
  const tallies: Tally[] = [];
  for (const u of tree.groups) {
    const byL = byUnit.get(u);
    if (!byL || byL.size < K) continue;
    const ofClasses = new Set<string>();
    const byCode = new Map<string, Tally>();
    for (const [learner, mine] of byL) {
      for (const d of mine) ofClasses.add(d.classId);
      const latest = mine[mine.length - 1];
      for (const d of mine)
        for (const code of d.misconceptions) {
          let t = byCode.get(code);
          if (!t)
            byCode.set(code, (t = { unitId: u, code, learners: new Map(), still: 0, classes: new Set(), ofClasses: 0, counted: byL.size }));
          const cs = t.learners.get(learner) ?? new Set<string>();
          cs.add(d.classId);
          t.learners.set(learner, cs);
          t.classes.add(d.classId);
        }
      for (const code of new Set(latest?.misconceptions ?? [])) {
        const t = byCode.get(code);
        if (t) t.still++;
      }
    }
    for (const t of byCode.values()) tallies.push({ ...t, ofClasses: ofClasses.size });
  }
  const rows: MisconceptionRow[] = [];
  for (const code of [...new Set(tallies.map(t => t.code))].sort()) {
    const group = tallies.filter(t => t.code === code);
    const fs: FinalCell[] = group.map(t => ({ unitId: t.unitId, outcomeId: code, learners: t.learners, hidden: null }));
    suppress(fs, tree.above, teachersOf);
    group.forEach((t, i) => {
      const hidden = fs[i]?.hidden ?? null;
      rows.push({
        tenantId: s.tenantId,
        unitId: t.unitId,
        code,
        classes: hidden === null ? t.classes.size : 0,
        ofClasses: hidden === null ? t.ofClasses : 0,
        counted: hidden === null ? t.counted : 0,
        seen: hidden === null ? t.learners.size : 0,
        still: hidden === null ? t.still : 0,
        hidden,
      });
    });
  }
  const out: MisconceptionRow[] = [];
  for (const u of tree.groups) {
    const mine = rows
      .filter(r => r.unitId === u)
      .sort((a, b) => b.classes - a.classes || b.still - a.still || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
    out.push(...mine.slice(0, perUnit));
  }
  return out;
}

/* ── the policies in force over the window (phase-4 review S3-04: the owner's C, "Policies that worked") ────────────── */

/** a pedagogy policy as the runtime published it (ADR 064): its id (name@version) and when it came into force */
export interface PolicyInForce {
  readonly id: string;
  readonly publishedAt: number;
}

/**
 * a policy's stretch of the window and the unit's mastery as it began (the end of the week before; the window's opening
 * for the first) and at the end of its last week (basis points; null: held back)
 */
export interface PolicyStretch {
  /** the policy's id, or 'catalogue-defaults' before the first published one */
  readonly policy: string;
  readonly fromWeek: number;
  readonly toWeek: number;
  readonly startBp: number | null;
  readonly endBp: number | null;
  readonly hidden: HiddenReason | null;
}

/**
 * Which policy was in force each week of the window (the last published before the week's end; ADR 064 "Where a published
 * policy applies") and, per stretch of weeks, the share mastered of the unit's fixed cohort (its '' cells: every outcome
 * together) as the stretch began (the end of the week before it) and at its last week's end. A change over the weeks a policy was in force, not a cause: the screen
 * says so. A held-back cell holds the stretch back with its reason. Stretches in the order of the weeks.
 */
export function policyStretches(
  policies: readonly PolicyInForce[],
  weekEnds: readonly number[],
  cells: readonly ResultCell[],
): PolicyStretch[] {
  const sorted = [...policies].sort((a, b) => a.publishedAt - b.publishedAt);
  const inForce = (end: number): string => {
    let id = 'catalogue-defaults';
    for (const p of sorted) if (p.publishedAt < end) id = p.id;
    return id;
  };
  const byWeek = new Map(cells.filter(c => c.outcomeId === '').map(c => [c.week, c]));
  const out: PolicyStretch[] = [];
  let cur: { policy: string; from: number; to: number } | null = null;
  const close = (): void => {
    if (!cur) return;
    // a week's cell is the cohort's state at the week's end, so a stretch starts from the week before it (review S2-R2-06):
    // the change of its first week is its own, and a one-week stretch shows that week's change. The first stretch starts
    // from the window's opening, when the series holds no state yet (every learner counted, none mastered)
    const before = cur.from > 1 ? byWeek.get(cur.from - 1) : undefined,
      first = byWeek.get(cur.from),
      b = byWeek.get(cur.to);
    const a: ResultCell | undefined =
      cur.from > 1 ? before : first && { ...first, mastered: 0, developing: 0, notYet: 0, none: first.counted };
    const held = [a, b].find(c => c && c.hidden !== null)?.hidden ?? null;
    const share = (c: ResultCell | undefined): number | null =>
      c && c.hidden === null && c.counted > 0 ? bp(c.mastered, c.counted) : null;
    out.push({
      policy: cur.policy,
      fromWeek: cur.from,
      toWeek: cur.to,
      startBp: held ? null : share(a),
      endBp: held ? null : share(b),
      hidden: held,
    });
  };
  weekEnds.forEach((end, i) => {
    const week = i + 1;
    const p = inForce(end);
    if (cur && cur.policy === p) cur.to = week;
    else {
      close();
      cur = { policy: p, from: week, to: week };
    }
  });
  close();
  return out;
}

/** Rows over the limit: the trend of single outcomes goes first (their last week stays), then single outcomes' cells. */
export function withinLimit(
  coverage: readonly CoverageRow[],
  cells: readonly ResultCell[],
  weeks: number,
  max: number,
): { cells: ResultCell[]; cut: boolean } {
  if (coverage.length + cells.length <= max) return { cells: [...cells], cut: false };
  const kept = cells.filter(c => c.outcomeId === '' || c.week === weeks);
  if (coverage.length + kept.length <= max) return { cells: kept, cut: true };
  return { cells: kept.filter(c => c.outcomeId === '').slice(0, Math.max(0, max - coverage.length)), cut: true };
}

/* ── what a reader is shown ─────────────────────────────────────────────────────────────────────────────────────────── */

/** a count as a share of `of`, basis points */
export const bp = (n: number, of: number): number => (of > 0 ? Math.round((n * 10_000) / of) : 0);

/** The gaps of an outcome in a unit, from its coverage row and its cell at the end of the window. */
export function gapsOf(c: CoverageRow | undefined, cell: ResultCell | undefined): GapKind[] {
  const gaps: GapKind[] = [];
  if (!c || c.taught === 0) gaps.push('not_taught');
  if (!c || c.assigned + c.examined === 0) gaps.push('not_assessed');
  if (!cell || cell.hidden !== null) gaps.push('no_evidence');
  else if (bp(cell.mastered, cell.counted) < L.lowMasteryBp) gaps.push('low_mastery');
  return gaps;
}

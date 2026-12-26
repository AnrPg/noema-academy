/**
 * The evaluator of graduation rules (plan U1-GRAD, docs/adr/101): an Interpreter over the rule tree. Pure and total:
 * the same tree and the same facts always give the same explanation tree.
 *
 *  · Versioned: a rule version keeps the evaluator it was published with (`evaluator`); EVALUATORS maps each to its
 *    code, which never changes once released (a change of meaning is a new evaluator).
 *  · Every node answers met or not, what it has and needs, its progress, the courses that count, and what is missing;
 *    a node is met exactly when it misses nothing, so "what am I missing" and the final check are the same answer.
 *  · A course counts once in each node, and may count in several nodes (an elective of a set and of a specialisation).
 *  · Grades are compared as the scale writes them (a numeric scale on the value shown, rounded to its decimals; a band
 *    from its lower bound), the way the gradebook decides a pass (docs/adr/045).
 */
import { FULL, type ScaleDef } from '../../../../contracts/gradebook.ts';
import type {
  Audit,
  CourseFact,
  CourseSet,
  Explained,
  GradFacts,
  Missing,
  RuleNode,
  RuleVersion,
} from '../../../../contracts/graduation.ts';
import { toLabel } from '../../../gradebook/domain/scales.ts';

const bp = (x: number): number => Math.max(0, Math.min(FULL, Math.round(x * FULL)));
const uniq = (xs: readonly string[]): string[] => [...new Set(xs)];

/** A grade written in a scale as the lowest score that reaches it (basis points); null: not a value of the scale. */
export function threshold(def: ScaleDef, min: string): number | null {
  const v = min.trim();
  if (def.kind === 'numeric') {
    const n = Number(v.replace(',', '.'));
    if (!/^-?\d+(?:[.,]\d+)?$/.test(v) || !Number.isFinite(n) || n < def.min || n > def.max) return null;
    return Math.max(0, Math.min(FULL, Math.ceil(((n - def.min) / (def.max - def.min)) * FULL)));
  }
  const band = def.bands.find(b => b.label.toLowerCase() === v.toLowerCase());
  return band ? band.min : null;
}

/** Whether a score reaches the grade `min` of the scale (null: `min` is not a value of the scale). */
export function reaches(def: ScaleDef, score: number, min: string): boolean | null {
  if (threshold(def, min) === null) return null;
  if (def.kind === 'numeric') return Number(toLabel(def, score)) >= Number(min.trim().replace(',', '.'));
  return score >= (threshold(def, min) ?? FULL + 1);
}

/** The first digit of the number in a course code (CS301 → 3; none: null). */
export const levelOf = (code: string): number | null => {
  const m = /\d/.exec(code);
  return m ? Number(m[0]) : null;
};

const inSet = (c: { courseId: string; code: string; unitId: string | null }, s: CourseSet | undefined, f: GradFacts): boolean => {
  if (!s) return true;
  if (s.courses && !s.courses.includes(c.courseId)) return false;
  if (s.programmeId !== undefined) {
    const of = f.catalogue[s.programmeId] ?? [];
    if (!of.some(p => p.courseId === c.courseId && (s.kind === undefined || p.kind === s.kind))) return false;
  }
  if (s.unitId !== undefined && c.unitId !== s.unitId) return false;
  if (s.codePrefixes && !s.codePrefixes.some(p => c.code.startsWith(p))) return false;
  if (s.level !== undefined && levelOf(c.code) !== s.level) return false;
  return true;
};

const byCode = <T extends { code: string; courseId: string }>(a: T, b: T): number =>
  a.code < b.code ? -1 : a.code > b.code ? 1 : a.courseId < b.courseId ? -1 : a.courseId > b.courseId ? 1 : 0;

/* ── evaluator 1 ──────────────────────────────────────────────────────────────────────────────────────────────────── */

function evaluate1(n: RuleNode, f: GradFacts): Explained {
  const done = f.courses.filter(c => c.completed).sort(byCode);
  const doneOf = (id: string): CourseFact | undefined => done.find(c => c.courseId === id);
  const base = { id: n.id, kind: n.kind, ...(n.label !== undefined ? { label: n.label } : {}) };
  switch (n.kind) {
    case 'all_of':
    case 'any_of':
    case 'at_least': {
      const children = n.children.map(c => evaluate1(c, f));
      const metN = children.filter(c => c.met).length;
      const need = n.kind === 'at_least' ? n.n : n.kind === 'any_of' ? 1 : children.length;
      const met = metN >= need;
      const best = children.map(c => c.progress).sort((a, b) => b - a);
      const progress =
        n.kind === 'all_of'
          ? Math.round(children.reduce((s, c) => s + c.progress, 0) / children.length)
          : Math.round(best.slice(0, need).reduce((s, x) => s + x, 0) / need);
      const missing: Missing[] = met
        ? []
        : n.kind === 'all_of'
          ? children.flatMap(c => c.missing)
          : [
              {
                kind: 'choose',
                node: n.id,
                n: need - metN,
                options: children.filter(c => !c.met).map(c => ({ node: c.id, missing: c.missing })),
              },
            ];
      return {
        ...base,
        met,
        measure: 'requirements',
        have: metN,
        need,
        progress: met ? FULL : Math.min(progress, FULL - 1),
        counted: uniq(children.flatMap(c => c.counted)),
        missing,
        children,
      };
    }
    case 'course_passed': {
      const c = doneOf(n.courseId);
      return {
        ...base,
        met: !!c,
        measure: 'courses',
        have: c ? 1 : 0,
        need: 1,
        progress: c ? FULL : 0,
        counted: c ? [c.courseId] : [],
        missing: c ? [] : [{ kind: 'course', node: n.id, courseId: n.courseId }],
      };
    }
    case 'course_grade': {
      const c = doneOf(n.courseId);
      const def = f.scales[n.scale];
      const score = c?.score ?? null;
      const met = !!def && score !== null && reaches(def, score, n.min) === true;
      const have = def && score !== null ? toLabel(def, score) : null;
      const thr = def ? threshold(def, n.min) : null;
      return {
        ...base,
        met,
        measure: 'grade',
        have: met ? 1 : 0,
        need: 1,
        progress: met ? FULL : score !== null && thr ? Math.min(FULL - 1, bp(score / thr)) : 0,
        shown: { have, need: n.min, scale: n.scale },
        counted: met && c ? [c.courseId] : [],
        missing: met ? [] : [{ kind: 'grade', node: n.id, courseId: n.courseId, need: n.min, have, scale: n.scale }],
      };
    }
    case 'all_passed': {
      const required = f.known.filter(c => inSet(c, n.from, f)).sort(byCode);
      const have = required.filter(c => doneOf(c.courseId));
      const met = have.length === required.length;
      return {
        ...base,
        met,
        measure: 'courses',
        have: have.length,
        need: required.length,
        progress: required.length ? (met ? FULL : Math.min(FULL - 1, bp(have.length / required.length))) : FULL,
        counted: have.map(c => c.courseId),
        missing: required.filter(c => !doneOf(c.courseId)).map(c => ({ kind: 'course' as const, node: n.id, courseId: c.courseId })),
      };
    }
    case 'min_ects': {
      const caps = (n.caps ?? []).map(c => ({ from: c.from, left: c.max }));
      let have = 0;
      const counted: string[] = [];
      for (const c of done) {
        if (!inSet(c, n.from, f)) continue;
        const mine = caps.filter(cap => inSet(c, cap.from, f));
        const part = Math.min(c.ects, ...mine.map(cap => cap.left));
        if (part <= 0) continue;
        for (const cap of mine) cap.left -= part;
        have += part;
        counted.push(c.courseId);
      }
      const met = have >= n.min;
      return {
        ...base,
        met,
        measure: 'ects',
        have,
        need: n.min,
        progress: met ? FULL : Math.min(FULL - 1, bp(have / n.min)),
        counted,
        missing: met ? [] : [{ kind: 'ects', node: n.id, ects: n.min - have }],
      };
    }
    case 'max_ects': {
      const inside = done.filter(c => inSet(c, n.from, f));
      const have = inside.reduce((s, c) => s + c.ects, 0);
      const met = have <= n.max;
      return {
        ...base,
        met,
        measure: 'ects',
        have,
        need: n.max,
        progress: met ? FULL : Math.min(FULL - 1, bp(n.max / have)),
        counted: inside.map(c => c.courseId),
        missing: met ? [] : [{ kind: 'over', node: n.id, ects: have - n.max }],
      };
    }
    case 'min_average': {
      const def = f.scales[n.scale];
      const graded = done.filter(c => c.score !== null && inSet(c, n.from, f));
      const weight = (c: CourseFact): number => (n.weighting === 'ects' ? c.ects : 1);
      const total = graded.reduce((s, c) => s + weight(c), 0);
      const avg = total > 0 ? Math.round(graded.reduce((s, c) => s + (c.score ?? 0) * weight(c), 0) / total) : null;
      const met = !!def && avg !== null && reaches(def, avg, n.min) === true;
      const have = def && avg !== null ? toLabel(def, avg) : null;
      const thr = def ? threshold(def, n.min) : null;
      return {
        ...base,
        met,
        measure: 'grade',
        have: met ? 1 : 0,
        need: 1,
        progress: met ? FULL : avg !== null && thr ? Math.min(FULL - 1, bp(avg / thr)) : 0,
        shown: { have, need: n.min, scale: n.scale },
        counted: graded.map(c => c.courseId),
        missing: met ? [] : [{ kind: 'average', node: n.id, need: n.min, have, scale: n.scale }],
      };
    }
    case 'in_programme': {
      const met = f.programmes.includes(n.programmeId);
      return {
        ...base,
        met,
        measure: 'programme',
        have: met ? 1 : 0,
        need: 1,
        progress: met ? FULL : 0,
        counted: [],
        missing: met ? [] : [{ kind: 'programme', node: n.id, programmeId: n.programmeId }],
      };
    }
  }
}

const EVALUATORS: Readonly<Record<number, (n: RuleNode, f: GradFacts) => Explained>> = Object.freeze({ 1: evaluate1 });

/** The audit of a tree under an evaluator (null: no such evaluator). */
export function evaluate(evaluator: number, tree: RuleNode, facts: GradFacts): Audit | null {
  const run = EVALUATORS[evaluator];
  if (!run) return null;
  const root = run(tree, facts);
  return { met: root.met, progress: root.progress, tree: root, missing: root.missing };
}

/** The version a learner of `intakeYear` is bound to: the latest published for that year or before (null: none). */
export function boundVersion<V extends Pick<RuleVersion, 'intakeYear' | 'version'>>(versions: readonly V[], intakeYear: number): V | null {
  let best: V | null = null;
  for (const v of versions)
    if (
      v.intakeYear <= intakeYear &&
      (!best || v.intakeYear > best.intakeYear || (v.intakeYear === best.intakeYear && v.version > best.version))
    )
      best = v;
  return best;
}

/**
 * Whether a version for `intakeYear` may be published without moving a learner already bound: after every published
 * year, or before every one (the intakes before had no rules).
 */
export function publishable(versions: readonly Pick<RuleVersion, 'intakeYear'>[], intakeYear: number): boolean {
  if (!versions.length) return true;
  const years = versions.map(v => v.intakeYear);
  return intakeYear > Math.max(...years) || intakeYear < Math.min(...years);
}

/** Every node's id with its explanation, depth first. */
export function flatten(e: Explained): Explained[] {
  return [e, ...(e.children ?? []).flatMap(flatten)];
}

/** Now and after, node by node (by id; a node in one tree only has the other side null). */
export function compareAudits(
  now: Audit,
  after: Audit,
): {
  id: string;
  now: Pick<Explained, 'met' | 'have' | 'need' | 'progress'> | null;
  after: Pick<Explained, 'met' | 'have' | 'need' | 'progress'> | null;
  changed: boolean;
}[] {
  const pick = (e: Explained) => ({ met: e.met, have: e.have, need: e.need, progress: e.progress });
  const a = new Map(flatten(now.tree).map(e => [e.id, e]));
  const b = new Map(flatten(after.tree).map(e => [e.id, e]));
  const ids = uniq([...b.keys(), ...a.keys()]);
  return ids.map(id => {
    const x = a.get(id);
    const y = b.get(id);
    const nx = x ? pick(x) : null;
    const ny = y ? pick(y) : null;
    return { id, now: nx, after: ny, changed: JSON.stringify(nx) !== JSON.stringify(ny) };
  });
}

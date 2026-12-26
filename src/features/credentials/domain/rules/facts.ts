/**
 * What the evaluator reads about a learner (plan U1-GRAD, docs/adr/101), and the same facts changed by a what-if. Pure.
 *
 *  · From U1-PROG's read port (ProgrammeStore.progress): the programmes the learner is admitted to now and the courses
 *    completed (an enrolment of a section ended graduated). A course taken twice counts once, with the grade of its last
 *    completion.
 *  · From the gradebook (docs/adr/045, S1-GRD): a completed course's grade is the final grade of its class's gradebook
 *    for the learner (the weighted mean of the entries that count), in basis points; none: a course without grades.
 *  · A what-if changes these facts in memory only: programmes added or removed, courses planned (completed, with a
 *    grade assumed or none), grades assumed for courses the learner has or plans. Nothing is written.
 */
import type { ScaleDef } from '../../../../contracts/gradebook.ts';
import type { CourseFact, GradFacts, WhatIfChanges } from '../../../../contracts/graduation.ts';
import type { Course, Programme, ProgrammeProgress } from '../../../../contracts/programmes.ts';
import { toScore } from '../../../gradebook/domain/scales.ts';

export interface FactsInput {
  readonly progress: ProgrammeProgress;
  /** the institution's courses */
  readonly courses: readonly Course[];
  /** the programmes the tree or the learner names */
  readonly programmes: readonly Programme[];
  /** a completed course's final grade by the class it was taken in (basis points; absent or null: none) */
  readonly scores: Readonly<Record<string, number | null>>;
  readonly scales: Readonly<Record<string, ScaleDef>>;
  readonly at: number;
}

export function factsOf(i: FactsInput): GradFacts {
  const known = new Map(i.courses.map(c => [c.id, c]));
  const latest = new Map<string, { classId: string; at: number }>();
  for (const r of i.progress.courses) {
    if (!r.completed) continue;
    const at = r.until ?? r.from;
    const was = latest.get(r.courseId);
    if (!was || at >= was.at) latest.set(r.courseId, { classId: r.classId, at });
  }
  const courses: CourseFact[] = [...latest].map(([courseId, l]) => {
    const c = known.get(courseId);
    const rec = i.progress.courses.find(r => r.courseId === courseId);
    return {
      courseId,
      code: c?.code ?? rec?.code ?? courseId,
      ects: c?.ects ?? rec?.ects ?? 0,
      unitId: c?.unitId ?? null,
      completed: true,
      score: i.scores[l.classId] ?? null,
      hypothetical: false,
    };
  });
  return {
    programmes: [...new Set(i.progress.programmes.filter(m => m.until === null || m.until > i.at).map(m => m.programmeId))].sort(),
    courses,
    known: i.courses
      .filter(c => c.status === 'active' || latest.has(c.id))
      .map(c => ({ courseId: c.id, code: c.code, ects: c.ects, unitId: c.unitId })),
    catalogue: Object.fromEntries(i.programmes.map(p => [p.id, p.courses.map(c => ({ courseId: c.courseId, kind: c.kind }))])),
    scales: i.scales,
  };
}

export type ChangeProblem =
  | { readonly rule: 'node_unknown_course'; readonly courseId: string }
  | { readonly rule: 'node_unknown_scale'; readonly scale: string }
  | { readonly rule: 'grade_not_in_scale'; readonly grade: string; readonly scale: string };

/** The facts as they would be after the changes (or the first problem with them). */
export function applyChanges(
  f: GradFacts,
  ch: WhatIfChanges,
  scales: Readonly<Record<string, ScaleDef>>,
): { readonly ok: true; readonly facts: GradFacts } | { readonly ok: false; readonly problem: ChangeProblem } {
  const known = new Map(f.known.map(c => [c.courseId, c]));
  const scoreOf = (grade: string, scale: string): number | ChangeProblem => {
    const def = scales[scale];
    if (!def) return { rule: 'node_unknown_scale', scale };
    const s = toScore(def, grade);
    return s === null ? { rule: 'grade_not_in_scale', grade, scale } : s;
  };
  const courses = new Map(f.courses.map(c => [c.courseId, c]));
  const put = (courseId: string, score: number | null | undefined): ChangeProblem | null => {
    const k = known.get(courseId);
    const was = courses.get(courseId);
    if (!k && !was) return { rule: 'node_unknown_course', courseId };
    courses.set(courseId, {
      courseId,
      code: was?.code ?? k?.code ?? courseId,
      ects: was?.ects ?? k?.ects ?? 0,
      unitId: was?.unitId ?? k?.unitId ?? null,
      completed: true,
      score: score === undefined ? (was?.score ?? null) : score,
      hypothetical: true,
    });
    return null;
  };
  for (const p of ch.planned ?? []) {
    let score: number | null | undefined;
    if (p.grade !== undefined) {
      const s = scoreOf(p.grade, p.scale ?? '');
      if (typeof s !== 'number') return { ok: false, problem: s };
      score = s;
    }
    const bad = put(p.courseId, score);
    if (bad) return { ok: false, problem: bad };
  }
  for (const g of ch.grades ?? []) {
    const s = scoreOf(g.grade, g.scale);
    if (typeof s !== 'number') return { ok: false, problem: s };
    const bad = put(g.courseId, s);
    if (bad) return { ok: false, problem: bad };
  }
  const remove = new Set(ch.removeProgrammes ?? []);
  const programmes = [...new Set([...f.programmes.filter(p => !remove.has(p)), ...(ch.addProgrammes ?? [])])].sort();
  return { ok: true, facts: { ...f, programmes, courses: [...courses.values()], scales: { ...f.scales, ...scales } } };
}

/**
 * The course catalogue and programmes (plan U1-PROG, docs/adr/093). Pure: the rules of a course (its credits, its
 * prerequisites, never a cycle among them) and of a programme (its credits, its term limit, each course once), and a
 * learner's progress worked out from their course enrolments (the read model U1-GRAD builds on).
 */
import {
  COURSE_COMPONENTS,
  GROUP_KEY_PATTERN,
  PROGRAMME_LIMITS as PL,
  isEcts,
  type CatalogueRule,
  type Course,
  type CourseComponent,
  type ElectiveGroup,
  type ProgrammeCourse,
} from '../../../contracts/programmes.ts';

export type Checked<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly rule: CatalogueRule; readonly message: string; readonly params?: Record<string, string | number> };
const no = (rule: CatalogueRule, message: string, params?: Record<string, string | number>): Checked<never> => ({
  ok: false,
  rule,
  message,
  ...(params ? { params } : {}),
});

/** A course's ECTS: 0.5 to 60, in halves. */
export const courseEctsProblem = (ects: number): Checked<never> | null =>
  isEcts(ects, PL.minCourseEcts, PL.maxCourseEcts)
    ? null
    : no('ects_invalid', `A course has from ${String(PL.minCourseEcts)} to ${String(PL.maxCourseEcts)} ECTS, in halves.`, {
        min: PL.minCourseEcts,
        max: PL.maxCourseEcts,
      });

/**
 * The prerequisites of course `id` as given, checked against the catalogue: each a known course, not the course itself,
 * none twice, and no cycle (a course that needs, through others, the course that needs it).
 */
export function checkPrerequisites(
  id: string,
  prerequisites: readonly string[],
  catalogue: ReadonlyMap<string, Course>,
): Checked<string[]> {
  const out = [...new Set(prerequisites)];
  if (out.includes(id)) return no('prerequisite_self', 'A course is not its own prerequisite.');
  const unknown = out.filter(p => !catalogue.has(p));
  if (unknown.length) return no('course_unknown', `No such course: ${unknown.join(', ')}.`, { courses: unknown.join(', ') });
  // a cycle: does any prerequisite lead back to `id` through the catalogue's prerequisites?
  const seen = new Set<string>();
  const stack = [...out];
  while (stack.length) {
    const c = stack.pop() as string;
    if (c === id) return no('prerequisite_cycle', 'These prerequisites would make a circle: a course would need itself.');
    if (seen.has(c)) continue;
    seen.add(c);
    stack.push(...(catalogue.get(c)?.prerequisites ?? []));
  }
  return { ok: true, value: out };
}

/** A course's kinds of work: each a known kind, once, in the catalogue's order. */
export const cleanComponents = (list: readonly string[] | undefined): CourseComponent[] =>
  COURSE_COMPONENTS.filter(c => (list ?? []).includes(c));

/** A programme's elective groups: each key once and well formed, its credits within the programme's, min ≤ max. */
export function checkGroups(groups: readonly ElectiveGroup[], programmeEcts: number): Checked<ElectiveGroup[]> {
  const keys = new Set<string>();
  const out: ElectiveGroup[] = [];
  if (groups.length > PL.maxGroups) return no('group_unknown', `A programme has at most ${String(PL.maxGroups)} elective groups.`);
  for (const g of groups) {
    const name = g.name.trim();
    if (!new RegExp(GROUP_KEY_PATTERN).test(g.key) || keys.has(g.key) || !name)
      return no('group_unknown', `An elective group needs a key of its own and a name: ${g.key}.`, { group: g.key });
    const bad = (x: number | undefined): boolean => x !== undefined && !isEcts(x, 0, programmeEcts);
    if (bad(g.minEcts) || bad(g.maxEcts) || (g.minEcts !== undefined && g.maxEcts !== undefined && g.minEcts > g.maxEcts))
      return no('ects_invalid', `The credits of the group ${name} are 0 to ${String(programmeEcts)}, in halves, the least first.`, {
        min: 0,
        max: programmeEcts,
      });
    keys.add(g.key);
    out.push({
      key: g.key,
      name,
      ...(g.minEcts !== undefined ? { minEcts: g.minEcts } : {}),
      ...(g.maxEcts !== undefined ? { maxEcts: g.maxEcts } : {}),
    });
  }
  return { ok: true, value: out };
}

/**
 * A programme's credits and term limit, and its courses: each a known course, once, in a semester 1 to PL.maxSemester,
 * an elective in a group the programme has (a compulsory course is in none).
 */
export function checkProgramme(
  p: {
    readonly ects: number;
    readonly maxTermEcts: number;
    readonly courses: readonly ProgrammeCourse[];
    readonly groups?: readonly ElectiveGroup[];
  },
  catalogue: ReadonlyMap<string, Course>,
): Checked<ProgrammeCourse[]> {
  if (!isEcts(p.ects, 1, PL.maxProgrammeEcts))
    return no('ects_invalid', `A programme asks for 1 to ${String(PL.maxProgrammeEcts)} ECTS, in halves.`, {
      min: 1,
      max: PL.maxProgrammeEcts,
    });
  if (!isEcts(p.maxTermEcts, 1, PL.maxTermEcts))
    return no('ects_invalid', `A term holds 1 to ${String(PL.maxTermEcts)} ECTS, in halves.`, { min: 1, max: PL.maxTermEcts });
  const ids = p.courses.map(c => c.courseId);
  const twice = ids.filter((c, i) => ids.indexOf(c) !== i);
  if (twice.length)
    return no('course_twice', `A course is in a programme once: ${[...new Set(twice)].join(', ')}.`, {
      courses: [...new Set(twice)].join(', '),
    });
  const unknown = ids.filter(c => !catalogue.has(c));
  if (unknown.length) return no('course_unknown', `No such course: ${unknown.join(', ')}.`, { courses: unknown.join(', ') });
  const groups = new Set((p.groups ?? []).map(g => g.key));
  const out: ProgrammeCourse[] = [];
  for (const c of p.courses) {
    if (c.semester !== undefined && !(Number.isInteger(c.semester) && c.semester >= 1 && c.semester <= PL.maxSemester))
      return no('ects_invalid', `A semester is 1 to ${String(PL.maxSemester)}.`, { min: 1, max: PL.maxSemester });
    if (c.group !== undefined && (c.kind !== 'elective' || !groups.has(c.group)))
      return no('group_unknown', `No such elective group: ${c.group}.`, { group: c.group });
    out.push({
      courseId: c.courseId,
      kind: c.kind,
      ...(c.semester !== undefined ? { semester: c.semester } : {}),
      ...(c.group !== undefined ? { group: c.group } : {}),
    });
  }
  return { ok: true, value: out };
}

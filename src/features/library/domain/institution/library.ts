/**
 * The institution's library (plan S1-LIB, docs/adr/078), pure: what a library version may hold, made from what the school
 * already has with nothing of its learners in it; the steps of a version's approval; and which items a class finds
 * (those of its unit and every unit above it).
 *
 *  · A lesson plan's body: its title, subject, release, minutes, outcomes, phases and pedagogy — never its class, its
 *    reteaching lesson (made from the class picture, docs/adr/047), its AI mark or its review. Claude's draft is taken only
 *    once a person published it (copyRefusal, docs/adr/061); a discarded plan is not taken.
 *  · An assignment's body: its title, instructions, source, late policy, points and rubric — never the learners it names,
 *    their variants, extensions, groups or submissions.
 */
import type { Assignment } from '../../../../contracts/assignments.ts';
import type { RubricCriterion } from '../../../../contracts/feedback.ts';
import type { LessonPlan } from '../../../../contracts/planning.ts';
import {
  LIBRARY_LIMITS,
  OPEN_VERSION_STATUSES,
  type AssignmentBody,
  type CourseBody,
  type LibraryContent,
  type LibraryItem,
  type LibraryRule,
  type LibraryVersion,
  type PlanBody,
  type TermDue,
} from '../../../../contracts/school-library.ts';
import { copyRefusal } from '../../../planning/domain/lesson/plan.ts';

/** Why a lesson plan is not taken into the library or a copy (null: it is). */
export function planSourceProblem(p: Pick<LessonPlan, 'aiRef' | 'aiRejected' | 'status' | 'reteachId'>): LibraryRule | null {
  if (p.status === 'discarded') return 'source_discarded';
  if (copyRefusal(p)) return 'source_ai_draft';
  if (p.reteachId !== null) return 'source_reteach';
  return null;
}

/** Why an assignment is not taken into the library or a copy (null: it is): an agent's draft no person has approved. */
export function assignmentSourceProblem(a: Pick<Assignment, 'aiDraft'>): LibraryRule | null {
  return a.aiDraft !== null && a.aiDraft.approvedBy === null ? 'source_ai_draft' : null;
}

/** A plan's body for the library: nothing of its class, its learners, its review or who wrote it. */
export const planBodyOf = (p: LessonPlan): PlanBody => ({
  title: p.title,
  subject: p.subject,
  release: p.release,
  minutes: p.minutes,
  outcomes: [...p.outcomes],
  phases: p.phases.map(ph => ({
    title: ph.title,
    minutes: ph.minutes,
    text: ph.text,
    outcomes: [...ph.outcomes],
    items: ph.items.map(i => ({ ...i, dims: i.dims.map(d => ({ ...d, values: [...d.values] })) })),
  })),
  pedagogy: {
    terms: { ...p.pedagogy.terms },
    template: p.pedagogy.template,
    variants: p.pedagogy.variants.map(v => ({ ...v, terms: [...v.terms] })),
  },
});

/** An assignment's body for the library: never the learners it names, nor anything of theirs. */
export const assignmentBodyOf = (a: Assignment, rubric: readonly RubricCriterion[] | null, due: TermDue | null): AssignmentBody => ({
  title: a.title,
  instructions: a.instructions,
  source: a.source.kind === 'pack' ? { ...a.source, items: [...a.source.items] } : { kind: 'bank', items: [...a.source.items] },
  latePolicy: { ...a.latePolicy },
  points: a.points,
  rubric: rubric ? rubric.map(c => ({ ...c, levels: c.levels.map(l => ({ ...l })) })) : null,
  due,
});

/** Why a course is too big for one copy or one item (null: it fits). */
export function courseProblem(c: CourseBody): LibraryRule | null {
  return c.plans.length > LIBRARY_LIMITS.maxCoursePlans ||
    c.assignments.length > LIBRARY_LIMITS.maxCourseAssignments ||
    c.roadmaps.length > LIBRARY_LIMITS.maxCourseRoadmaps
    ? 'too_many'
    : null;
}

/** What a content holds, counted (the answers of the library and a copy's preview). */
export function contentCounts(c: LibraryContent): { plans: number; assignments: number; roadmaps: number } {
  switch (c.kind) {
    case 'lesson_plan':
      return { plans: 1, assignments: 0, roadmaps: 0 };
    case 'assignment':
      return { plans: 0, assignments: 1, roadmaps: 0 };
    case 'roadmap':
      return { plans: 0, assignments: 0, roadmaps: 1 };
    case 'course':
      return { plans: c.course.plans.length, assignments: c.course.assignments.length, roadmaps: c.course.roadmaps.length };
  }
}

/** The version of an item still on its way (a draft, a sent or an approved one), if any. */
export const openVersion = (versions: readonly LibraryVersion[]): LibraryVersion | undefined =>
  versions.find(v => OPEN_VERSION_STATUSES.includes(v.status));

export type Step = 'save' | 'submit' | 'approve' | 'reject' | 'publish';

/**
 * Why a person may not take a step on a version (null: they may), the workflow's rules the database keeps too:
 * the maker changes and sends a draft; someone else who may approve decides on a sent one, returning it with a note;
 * an approved one is published by its maker or someone who may approve. `mayApprove`: whether the person holds
 * library.approve in the item's unit.
 */
export function stepProblem(
  v: Pick<LibraryVersion, 'status' | 'madeBy'>,
  step: Step,
  person: string,
  mayApprove: boolean,
  note?: string | null,
): LibraryRule | 'not_allowed' | null {
  switch (step) {
    case 'save':
    case 'submit':
      if (v.status !== 'draft') return 'not_draft';
      return v.madeBy === person ? null : 'not_maker';
    case 'approve':
    case 'reject':
      if (v.status !== 'submitted') return 'not_submitted';
      if (v.madeBy === person) return 'own_submission';
      if (!mayApprove) return 'not_allowed';
      return step === 'reject' && !note?.trim() ? 'note_required' : null;
    case 'publish':
      if (v.status !== 'approved') return 'not_approved';
      return v.madeBy === person || mayApprove ? null : 'not_allowed';
  }
}

/** The units whose items a class (or any unit) finds: itself and every unit above it, and the whole institution (null). */
export const reachOf = (above: readonly { readonly unitId: string }[]): (string | null)[] => [...above.map(a => a.unitId), null];

/** An item matches its kind (a version of a course item is a course). */
export const kindMatches = (item: Pick<LibraryItem, 'kind'>, c: LibraryContent): boolean => item.kind === c.kind;

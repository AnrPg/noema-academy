/**
 * An answer graded by the study domain, as the activities' sim exercises ask for it (src/composition/activities.ts
 * ActivitiesEnv.grade): in the study piece (build/study.js) with the study pages, which grade with the same domain.
 */
import { gradeExercise, type Answer, type Exercise } from '../features/study/domain/grading/grade.ts';
import type { Region } from '../features/study/domain/grading/regions.ts';

/** → { ok: true | false | null (incomplete), score, …detail }; an exercise the domain cannot grade throws its NoemaError */
export function gradeAnswer(ex: Exercise, answer: Answer, ctx: { regions?: readonly Region[] } = {}) {
  const g = gradeExercise(ex, answer, ctx.regions ? { regions: ctx.regions } : {});
  if (!g.ok) throw g.error;
  const v = g.value;
  return v.status === 'incomplete' ? { ok: null, score: 0 } : { ok: v.ok, score: v.score, ...v.detail };
}

/**
 * The anonymous course evaluation worked out (plan S1-REP, docs/adr/095). Pure.
 *
 *  · A questionnaire holds 1 to 30 questions: Likert (1 to 5), a choice among 2 to 10 options (one, or several), free text.
 *  · A learner's answers are checked against the questions they answer; free text goes apart from the rest.
 *  · Results: per question, how many answered it and how the answers spread (Likert: each point and the mean; a choice:
 *    each option), only over at least MIN_GROUP answers to that question; free text only as a person approved it. The
 *    results of several evaluations of one form pool their answers (a school's or a unit's aggregate), never set course
 *    beside course.
 */
import {
  LIKERT_POINTS,
  MIN_GROUP,
  QUESTION_ID_PATTERN,
  QUESTION_KINDS,
  SCHOOL_REPORT_LIMITS as L,
  type EvaluationAnswer,
  type Question,
} from '../../../contracts/school-reports.ts';

const QID = new RegExp(QUESTION_ID_PATTERN);
const textOk = (s: unknown, max: number): s is string => typeof s === 'string' && s.trim().length > 0 && s.length <= max;

/** Why a questionnaire's questions are wrong (null: they are good). */
export function questionsProblem(qs: readonly Question[]): string | null {
  if (qs.length < 1 || qs.length > L.maxQuestions) return 'count';
  const ids = new Set<string>();
  for (const q of qs) {
    if (!QID.test(q.id) || ids.has(q.id)) return 'id';
    ids.add(q.id);
    if (!QUESTION_KINDS.includes(q.kind)) return 'kind';
    if (!textOk(q.prompt, L.maxPrompt)) return 'prompt';
    if (q.kind === 'choice') {
      if (q.options.length < L.minOptions || q.options.length > L.maxOptions) return 'options';
      if (!q.options.every(o => textOk(o, L.maxOption)) || new Set(q.options.map(o => o.trim())).size !== q.options.length)
        return 'options';
    } else if (q.options.length || q.multiple) return 'options';
  }
  return null;
}

/** Questions as kept: trimmed words, choice options and `multiple` only where they belong. */
export const cleanQuestions = (qs: readonly Question[]): Question[] =>
  qs.map(q => ({
    id: q.id,
    kind: q.kind,
    prompt: q.prompt.trim(),
    options: q.kind === 'choice' ? q.options.map(o => o.trim()) : [],
    multiple: q.kind === 'choice' && q.multiple,
    required: q.required,
  }));

export interface CleanAnswers {
  readonly values: Record<string, number | number[]>;
  readonly texts: readonly { readonly questionId: string; readonly body: string }[];
}

/** A learner's answers checked against the questions: `answers` (a rule) when one is out of range, unknown or missing. */
export function cleanAnswers(qs: readonly Question[], given: Readonly<Record<string, unknown>>): CleanAnswers | 'answers' {
  const known = new Map(qs.map(q => [q.id, q]));
  if (Object.keys(given).some(k => !known.has(k))) return 'answers';
  const values: Record<string, number | number[]> = {};
  const texts: { questionId: string; body: string }[] = [];
  for (const q of qs) {
    const v = given[q.id];
    const empty = v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
    if (empty) {
      if (q.required) return 'answers';
      continue;
    }
    if (q.kind === 'likert') {
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > LIKERT_POINTS) return 'answers';
      values[q.id] = v;
    } else if (q.kind === 'choice') {
      const picks = Array.isArray(v) ? v : [v];
      if (!picks.every(p => typeof p === 'number' && Number.isInteger(p) && p >= 0 && p < q.options.length)) return 'answers';
      const set = [...new Set(picks as number[])].sort((a, b) => a - b);
      if (set.length !== picks.length || (!q.multiple && set.length !== 1)) return 'answers';
      values[q.id] = q.multiple ? set : (set[0] as number);
    } else {
      if (typeof v !== 'string' || v.length > L.maxText) return 'answers';
      texts.push({ questionId: q.id, body: v.trim() });
    }
  }
  return { values, texts };
}

export interface QuestionResult {
  readonly questionId: string;
  readonly kind: Question['kind'];
  /** how many answered it */
  readonly answered: number;
  /** too few answered it: no numbers */
  readonly suppressed: boolean;
  /** Likert: answers at each point 1..5; a choice: picks of each option */
  readonly counts?: readonly number[];
  /** Likert: the mean, in hundredths (e.g. 412 = 4.12) */
  readonly mean?: number;
  /** free text: the approved texts */
  readonly texts?: readonly string[];
}

/** The results of answers (of one evaluation, or pooled), question by question. */
export function resultsOf(
  qs: readonly Question[],
  answers: readonly Pick<EvaluationAnswer, 'values'>[],
  texts: readonly { readonly questionId: string; readonly body: string }[],
  min = MIN_GROUP,
): QuestionResult[] {
  return qs.map(q => {
    if (q.kind === 'text') {
      const mine = texts.filter(t => t.questionId === q.id).map(t => t.body);
      return { questionId: q.id, kind: q.kind, answered: mine.length, suppressed: false, texts: mine };
    }
    const vs = answers.map(a => a.values[q.id]).filter(v => v !== undefined);
    if (vs.length < min) return { questionId: q.id, kind: q.kind, answered: vs.length, suppressed: true };
    if (q.kind === 'likert') {
      const counts = Array.from({ length: LIKERT_POINTS }, (_, i) => vs.filter(v => v === i + 1).length);
      const sum = vs.reduce<number>((s, v) => s + (typeof v === 'number' ? v : 0), 0);
      return { questionId: q.id, kind: q.kind, answered: vs.length, suppressed: false, counts, mean: Math.round((sum * 100) / vs.length) };
    }
    const counts = q.options.map((_, i) => vs.filter(v => (Array.isArray(v) ? v.includes(i) : v === i)).length);
    return { questionId: q.id, kind: q.kind, answered: vs.length, suppressed: false, counts };
  });
}

/** Whether a window for an evaluation is good: it ends after it starts, after now, within the longest window. */
export const windowOk = (opensAt: number, closesAt: number, now: number): boolean =>
  closesAt > opensAt && closesAt > now && closesAt - opensAt <= L.maxWindowDays * 86_400_000;

/**
 * The data of the learning loop's parts of Today and Progress (src/ui/screens/shell/learning.ts) over NoemaCore.learner
 * (src/composition/learner-loop.ts): the next step and its reason, the person's alternatives, a prediction or a
 * reflection given in a few taps, quiet mode and what the helpers noticed; the skills by subject, open mistakes by kind,
 * memory, the week and the metacognition stage. Every text is a key of the catalogs (ui.*), drawn in the learner's language.
 */
import type { MessageParams } from '../../ports/i18n.ts';
import type {
  LearningProgressData,
  LearningProgressModel,
  Line,
  NextStepData,
  SkillStatus,
  StepRef,
} from '../../ui/screens/shell/learning.ts';
import { MICRO_LESSONS } from '../../features/study/domain/learner/l3/metacog.ts';
import type { Phase2Bridge } from './learning.ts';

interface Why {
  readonly code: string;
  readonly key: string;
  readonly params?: MessageParams;
}
interface NextOut {
  readonly step: (StepRef & { readonly record?: string }) | null;
  readonly why: Why;
  readonly alternatives: readonly (StepRef & { readonly why: Why })[];
  readonly done: number;
  readonly total: number;
}
interface ProgressOut {
  readonly skills: readonly { readonly subject: string; readonly status: SkillStatus }[];
  readonly mistakes: readonly { readonly kind: string; readonly open: number }[];
  readonly retention: { readonly learnt: number; readonly held: number };
  readonly week: LearningProgressModel['week'];
  readonly mastery: { readonly levelTest: boolean };
}

const line = (w: Why): Line => ({ key: w.key, ...(w.params ? { params: w.params } : {}) });

/** Where a step leads: the review (every subject's due cards), the Mistakes gym (its subject's, or every subject's), the
    subject a targeted step is in, else the next chapter; a pause or the end opens nothing. */
const REVIEW: ReadonlySet<string> = new Set(['due_cards', 'retention_overview']);
const GYM: ReadonlySet<string> = new Set(['mistakes_gym', 'remediate', 'hyper_correct']);
const REST: ReadonlySet<string> = new Set(['end_session', 'suggest_break']);
/** The micro-lessons of learning how to learn are the library subject of that name: lesson k is its chapter k (one section). */
export const LESSONS_SUBJECT = 'learn-how-to-learn';
export function lessonPlace(lesson: string | undefined): string | null {
  const k = MICRO_LESSONS.indexOf(lesson as (typeof MICRO_LESSONS)[number]);
  return k < 0 ? null : `#/s/ch${String(k + 1).padStart(2, '0')}-s01`;
}

export interface LearnerUiDeps {
  readonly core: Pick<Phase2Bridge, 'learner' | 'learning'>;
  /** the account's subjects, with those the app opens itself (the micro-lessons): id → title (a subject the app no
      longer has is left out) */
  titles(): Promise<ReadonlyMap<string, string>>;
  review(kind: 'review' | 'gym'): void;
  /** opens what Today's "continue" opens (null: nothing to continue) */
  continueOpen(): (() => void) | null;
  /** opens a subject on its home, its Mistakes gym ('gym') or a place of it (a hash such as '#/s/ch01-s01') */
  openSubject(subject: string, place?: string): void;
}

export function nextStepData(d: LearnerUiDeps): NextStepData {
  const L = d.core.learner;
  // the micro-lessons' subject is in this app (a page built with some subjects only may lack it): known at the last model
  let lessonsHere = false;
  const open = (s: StepRef): void => {
    if (REST.has(s.kind)) return;
    const lesson = s.kind === 'micro_lesson' && lessonsHere ? lessonPlace(s.target) : null;
    if (lesson) d.openSubject(LESSONS_SUBJECT, lesson);
    else if (REVIEW.has(s.kind) && !s.subject) d.review('review');
    else if (GYM.has(s.kind)) {
      if (s.subject) d.openSubject(s.subject, 'gym');
      else d.review('gym');
    } else if (s.subject) d.openSubject(s.subject);
    else d.continueOpen()?.();
  };
  return {
    async model() {
      // today's plan once a day (the helpers propose, the governor decides and records), then its next step
      await L.planToday().catch(() => undefined);
      const n = await L.call<NextOut>('agents.get_next_activity', {});
      const titles = await d.titles();
      lessonsHere = titles.has(LESSONS_SUBJECT);
      const where = n.step?.subject
        ? titles.get(n.step.subject)
        : n.step?.kind === 'micro_lesson'
          ? titles.get(LESSONS_SUBJECT)
          : undefined;
      return {
        step: n.step,
        why: line(n.why),
        done: n.done,
        total: n.total,
        alternatives: n.alternatives.map(a => ({ ...a, why: line(a.why) })),
        ...(where !== undefined ? { where } : {}),
      };
    },
    open,
    async choose(record, alt) {
      // a step without a record is no decision of a helper: there is nothing to override, the alternative just opens
      if (record)
        await L.call('agents.choose_alternative', { decision: record, chose: alt.kind, ...(alt.target ? { target: alt.target } : {}) });
      open(alt);
    },
    async explain(record) {
      const r = await L.call<{ lines: readonly Line[] }>('agents.explain_decision', { id: record });
      return r.lines;
    },
    async predict(percent) {
      await L.call('learn.record_prediction', { kind: 'score', value: percent });
    },
    async reflect(mood, tags) {
      await L.call('learn.record_reflection', { at: 'session_end', mood, tags });
    },
    async rateLesson(lesson, useful) {
      // the lesson's chapter is its end; no mood: how useful a lesson was says nothing of how the session went
      await L.call('learn.record_reflection', { at: 'chapter_end', subject: LESSONS_SUBJECT, tags: [lesson, 'useful_' + useful] });
    },
    quiet: () => Promise.resolve(d.core.learning.settings()['wellbeing.quiet_mode'] === true),
    async setQuiet(on) {
      await L.call('learn.set_quiet_mode', { on });
    },
    async noticed() {
      const r = await L.call<{ hypotheses: readonly { id: string }[] }>('learn.list_hypotheses', { open: true });
      const out: (readonly Line[])[] = [];
      for (const h of r.hypotheses.slice(0, 3)) {
        const x = await L.call<{ explanation: readonly Line[] }>('learn.explain_hypothesis', { id: h.id }).catch(() => null);
        if (x?.explanation.length) out.push(x.explanation);
      }
      return out;
    },
  };
}

export function learningProgressData(d: LearnerUiDeps): LearningProgressData {
  const L = d.core.learner;
  return {
    async model() {
      const [p, m, titles] = await Promise.all([
        L.call<ProgressOut>('learn.get_progress', {}),
        L.call<{ profile: { stage: number; stageFrom: 'auto' | 'learner' | 'minimum' } }>('learn.get_metacog_profile', {}),
        d.titles(),
      ]);
      const by = new Map<string, Record<SkillStatus, number>>();
      for (const s of p.skills) {
        if (!titles.has(s.subject)) continue;
        const c = by.get(s.subject) ?? { mastered: 0, learning: 0, needs_check: 0, not_started: 0 };
        c[s.status]++;
        by.set(s.subject, c);
      }
      return {
        subjects: [...by].map(([id, counts]) => ({ title: titles.get(id) ?? id, counts })),
        mistakes: p.mistakes,
        retention: p.retention,
        week: p.week,
        levelTest: p.mastery.levelTest,
        stage: m.profile.stage,
        stageFrom: m.profile.stageFrom,
      };
    },
    async setStage(stage) {
      await L.call('learn.set_metacog_stage', { stage });
    },
    gym: () => {
      d.review('gym');
    },
  };
}

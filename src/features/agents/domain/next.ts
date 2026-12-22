/**
 * The next activity of today's session (plan task LX-SESS; design doc D §4, Ξ10, Ξ11, Ξ34): the first step of the blueprint
 * not done yet, why it comes now, and two or three alternatives the learner may take instead ("↻ another angle" for a
 * repair). Before the blueprint, two cases the session begins with:
 *  · placement — a subject with content and no answer yet: a few questions first, so the plan rests on evidence;
 *  · return after an absence — 14 days or more since the last study: a short check of what was learnt comes first.
 * A step is done when the log shows it since the plan was made: an answer on its target (the exercise, or an exercise of the learnable),
 * a card reviewed for the due cards, a section read for the next chapter, a prediction or a reflection for theirs.
 * Deterministic: the same blackboard and blueprint give the same next activity.
 */
import { exerciseIn } from '../../study/domain/learner/l0/content.ts';
import type { Observation } from '../../study/domain/learner/l0/observations.ts';
import { MICRO_LESSONS } from '../../study/domain/learner/l3/metacog.ts';
import type { Blackboard, Proposal } from './blackboard.ts';
import { phaseOfAction, type Blueprint, type Phase, type Step } from './session.ts';

export const ABSENCE_DAYS = 14;
const DAY = 86_400_000;

export interface Alternative {
  readonly kind: string;
  readonly target?: string;
  readonly subject?: string;
  /** a reason code (ui.why.<code>) and its params */
  readonly why: string;
  readonly params?: Readonly<Record<string, string | number | boolean>>;
}

export interface NextActivity {
  readonly step: Step | null;
  readonly phase: Phase | null;
  /** the reason code of the step, or session_done when every step is done */
  readonly why: string;
  readonly alternatives: readonly Alternative[];
  readonly done: number;
  readonly total: number;
  readonly context: {
    readonly stage: number;
    readonly state: string;
    /** whole days since the last study before today, null when there was none */
    readonly absentDays: number | null;
    readonly placement: boolean;
  };
}

/** What may replace a step of each phase when no agent proposed something else (each with its reason). */
const FALLBACK: Readonly<Record<Phase, readonly Alternative[]>> = {
  opening: [{ kind: 'next_chapter', why: 'next_in_roadmap' }],
  warmup: [
    { kind: 'due_cards', why: 'due_today' },
    { kind: 'mistakes_gym', why: 'mistakes_waiting' },
    { kind: 'next_chapter', why: 'next_in_roadmap' },
  ],
  main: [
    { kind: 'easier_success', why: 'step_back' },
    { kind: 'mistakes_gym', why: 'mistakes_waiting' },
    { kind: 'next_chapter', why: 'next_in_roadmap' },
  ],
  diagnosis: [
    { kind: 'due_cards', why: 'due_today' },
    { kind: 'next_chapter', why: 'next_in_roadmap' },
  ],
  transfer: [
    { kind: 'self_explain', why: 'explain_in_own_words' },
    { kind: 'next_chapter', why: 'next_in_roadmap' },
  ],
  closing: [{ kind: 'end_session', why: 'enough_for_today' }],
};

const STUDY: ReadonlySet<string> = new Set(['answer', 'card', 'activity', 'tutor', 'section']);
const LESSONS: ReadonlySet<string> = new Set(MICRO_LESSONS);

/** A reflection on the session, the chapter or the week: not the one tap that says how useful a micro-lesson was (it
    carries the lesson's id), which closes that lesson and nothing else. */
export function sessionReflection(o: Observation): boolean {
  return o.kind === 'reflection' && !(o.tags ?? []).some(t => LESSONS.has(t));
}

function doneToday(step: Step, today: readonly Observation[], bb: Blackboard): boolean {
  const on = (o: Observation): boolean =>
    o.item !== undefined &&
    (step.subject === undefined || o.subject === step.subject) &&
    (o.item === step.target ||
      (o.subject !== undefined && step.target !== undefined && exerciseIn(bb.content, o.subject, o.item)?.lr === step.target));
  switch (step.kind) {
    case 'due_cards':
      return today.some(o => o.kind === 'card');
    case 'next_chapter':
      return today.some(o => o.kind === 'section');
    case 'goal':
    case 'prediction':
      return today.some(o => o.kind === 'prediction');
    case 'reflection':
    case 'what_do_you_keep':
      return today.some(sessionReflection);
    case 'micro_lesson':
      // a micro-lesson is done when its reflection carries its tag
      return today.some(o => o.kind === 'reflection' && step.target !== undefined && (o.tags ?? []).includes(step.target));
    case 'self_explain':
      return today.some(o => o.kind === 'self_explanation' && on(o));
    case 'calibration_mirror':
    case 'suggest_break':
      return today.some(sessionReflection);
    default:
      return step.target !== undefined && today.some(o => (o.kind === 'answer' || o.kind === 'activity') && on(o));
  }
}

/** `planned`: when today's plan was made (epoch ms); only what the learner did since then completes a step of it. */
export function nextActivity(bb: Blackboard, bp: Blueprint, proposals: readonly Proposal[] = [], planned = 0): NextActivity {
  const obs = bb.layers.observations;
  // the session's own observations without a subject (a prediction, a reflection) count on a subject's board too
  const today = [...obs, ...bb.sessionObservations.filter(o => o.subject === undefined)].filter(o => o.day === bb.day);
  const before = obs.filter(o => o.day < bb.day && STUDY.has(o.kind));
  const last = before.length ? Math.max(...before.map(o => o.at)) : null;
  const absentDays = last === null ? null : Math.floor((bb.now - last) / DAY);
  const answered = obs.some(o => o.kind === 'answer' && (bb.subject === undefined || o.subject === bb.subject));
  const hasContent = Object.keys(bb.content?.learnables ?? {}).length > 0;
  const placement = bb.subject !== undefined && hasContent && !answered;
  const context = { stage: bb.metacog.stage, state: bb.state.state, absentDays, placement };
  const studiedToday = today.some(o => STUDY.has(o.kind));

  const steps = bp.phases.flatMap(p => p.steps.map(s => ({ phase: p.phase, step: s })));
  const since = today.filter(o => o.at >= planned);
  const done = steps.filter(x => doneToday(x.step, since, bb)).length;
  const alternativesFor = (phase: Phase, kind: string): Alternative[] => {
    const out: Alternative[] = [];
    const seen = new Set([kind]);
    // first what the agents proposed for the same phase (a repair's other angle), then the plain choices
    for (const p of proposals) {
      if (seen.has(p.action) || phaseOfAction(p.action) !== phase) continue;
      seen.add(p.action);
      out.push({
        kind: p.action,
        ...(p.target !== undefined ? { target: p.target } : {}),
        ...(p.subject !== undefined ? { subject: p.subject } : {}),
        why: p.reasons[0]?.code ?? 'another_angle',
        ...(p.reasons[0]?.params !== undefined ? { params: p.reasons[0].params } : {}),
      });
    }
    for (const f of FALLBACK[phase]) {
      if (seen.has(f.kind)) continue;
      seen.add(f.kind);
      out.push(f);
    }
    return out.slice(0, 3);
  };

  if (!studiedToday && (placement || (absentDays !== null && absentDays >= ABSENCE_DAYS))) {
    const kind = placement ? 'placement' : 'return_check';
    const step: Step = {
      kind,
      ...(bb.subject !== undefined ? { subject: bb.subject } : {}),
      why: placement ? 'placement_first' : 'welcome_back',
      term: placement ? 'formative_assessment' : 'spacing',
    };
    return { step, phase: 'warmup', why: step.why, alternatives: alternativesFor('warmup', kind), done, total: steps.length, context };
  }
  const next = steps.find(x => !doneToday(x.step, since, bb));
  if (!next) return { step: null, phase: null, why: 'session_done', alternatives: [], done, total: steps.length, context };
  return {
    step: next.step,
    phase: next.phase,
    why: next.step.why,
    alternatives: alternativesFor(next.phase, next.step.kind),
    done,
    total: steps.length,
    context,
  };
}

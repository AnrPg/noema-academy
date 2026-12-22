/**
 * L3 of the learner model, metacognition (plan task LX-META; ADR 028; design doc D §5): the measures of how well the
 * learner knows what they know, the stage of the programme (0–5) with its gates and fading prompts, the micro-lessons worth
 * proposing, and the metacognitive timeline. All read from the log: the existing confidence buttons (answer.given.conf),
 * predictions, study methods, hints and reflections.
 */
import type { Observation } from '../l0/observations.ts';
import type { Evidence } from '../l2/evidence.ts';
import type { Hypothesis } from './diagnosis.ts';

export const METACOG_VERSION = 1;

/** The confidence buttons as probabilities (sure, think, guess). */
export const CONF_P: Readonly<Record<'sure' | 'think' | 'guess', number>> = Object.freeze({ sure: 0.9, think: 0.65, guess: 0.35 });

export interface Calibration {
  readonly n: number;
  /** mean squared error of the confidence (0 best) */
  readonly brier: number | null;
  /** expected calibration error over the three buttons */
  readonly ece: number | null;
  /** mean confidence − accuracy: > 0 over-confident, < 0 under-confident */
  readonly bias: number | null;
  /** Goodman–Kruskal gamma between confidence and being right: does the learner know WHICH they know? (−1…1) */
  readonly resolution: number | null;
}

const r3 = (x: number): number => Math.round(x * 1000) / 1000;

/** Calibration from the answers given with a confidence button (independent conditions only: help changes the question). */
export function calibrationOf(obs: readonly Observation[], evidence: readonly Evidence[]): Calibration {
  const cond = new Map(evidence.map(e => [e.id, e.condition]));
  const xs = obs.filter(
    o =>
      o.kind === 'answer' &&
      o.conf !== undefined &&
      o.ok !== undefined &&
      cond.get(o.id) !== 'supported' &&
      cond.get(o.id) !== 'after_reveal' &&
      cond.get(o.id) !== 'invalid',
  );
  const n = xs.length;
  if (!n) return { n, brier: null, ece: null, bias: null, resolution: null };
  let brier = 0,
    meanP = 0,
    acc = 0;
  const bins = new Map<string, { p: number; ok: number; n: number }>();
  for (const o of xs) {
    const p = CONF_P[o.conf ?? 'think'];
    const y = o.ok ? 1 : 0;
    brier += (p - y) ** 2;
    meanP += p;
    acc += y;
    const b = bins.get(o.conf ?? '') ?? { p, ok: 0, n: 0 };
    b.ok += y;
    b.n++;
    bins.set(o.conf ?? '', b);
  }
  let ece = 0;
  for (const b of bins.values()) ece += (b.n / n) * Math.abs(b.p - b.ok / b.n);
  // gamma: concordant − discordant pairs over (confidence level, right), counted from the three bins (linear in the answers)
  const levels = [...bins.values()].sort((x, y) => x.p - y.p);
  let c = 0,
    d = 0;
  for (let i = 0; i < levels.length; i++)
    for (let j = i + 1; j < levels.length; j++) {
      const lo = levels[i],
        hi = levels[j];
      if (!lo || !hi) continue;
      // a pair is concordant when the surer answer is the right one, discordant when it is the wrong one
      c += hi.ok * (lo.n - lo.ok);
      d += (hi.n - hi.ok) * lo.ok;
    }
  return {
    n,
    brier: r3(brier / n),
    ece: r3(ece),
    bias: r3(meanP / n - acc / n),
    resolution: c + d ? r3((c - d) / (c + d)) : null,
  };
}

/** A session: the answers between two pauses of 30 minutes or more. */
export const SESSION_GAP_MS = 30 * 60_000;

export interface SessionSummary {
  readonly start: number;
  readonly day: string;
  readonly answers: number;
  readonly accuracy: number | null;
  readonly brier: number | null;
  /** the learner's prediction of their score (prediction.recorded kind score), 0–1 */
  readonly predicted?: number;
  readonly method?: string;
}

export function sessionsOfAnswers(obs: readonly Observation[], evidence: readonly Evidence[]): SessionSummary[] {
  const out: { start: number; last: number; day: string; xs: Observation[]; predicted?: number; method?: string }[] = [];
  for (const o of obs) {
    if (o.kind !== 'answer' && o.kind !== 'prediction' && o.kind !== 'study_method') continue;
    const cur = out[out.length - 1];
    const s = cur && o.at - cur.last < SESSION_GAP_MS ? cur : { start: o.at, last: o.at, day: o.day, xs: [] as Observation[] };
    if (s !== cur) out.push(s);
    s.last = o.at;
    if (o.kind === 'answer') s.xs.push(o);
    // a score prediction is a percentage (learn.record_prediction): as a share, like the accuracy
    else if (o.kind === 'prediction' && o.label === 'score' && typeof o.value === 'number') s.predicted = Math.min(1, o.value / 100);
    else if (o.kind === 'study_method' && o.label) s.method = o.label;
  }
  return out.map(s => {
    const c = calibrationOf(s.xs, evidence);
    const okN = s.xs.filter(o => o.ok).length;
    return {
      start: s.start,
      day: s.day,
      answers: s.xs.length,
      accuracy: s.xs.length ? r3(okN / s.xs.length) : null,
      brier: c.brier,
      ...(s.predicted !== undefined ? { predicted: s.predicted } : {}),
      ...(s.method !== undefined ? { method: s.method } : {}),
    };
  });
}

export interface MetacogProfile {
  readonly stage: number;
  /** where the stage comes from: the learner's choice, the teacher's minimum, or the start rule (0, then 1 after 20 answers) */
  readonly stageFrom: 'auto' | 'learner' | 'minimum';
  readonly calibration: Calibration;
  /** mean |predicted − actual| of the sessions with a score prediction (JOL) */
  readonly jol: number | null;
  /** hints used when they were needed (after a try, on something not yet known) */
  readonly helpSeeking: { readonly n: number; readonly appropriate: number; readonly gaming: number };
  /** per study method: its sessions and the mean accuracy they reached */
  readonly methods: Readonly<Record<string, { readonly sessions: number; readonly accuracy: number | null }>>;
  /** the learner's “what happened?” matched the diagnosis */
  readonly selfDiagnosis: { readonly n: number; readonly agree: number };
  /** the prompts as they are now: asked every time, on a sample (faded), or off */
  readonly prompts: {
    readonly confidence: 'every' | 'sample';
    readonly prediction: 'off' | 'every' | 'sample';
    readonly method: 'off' | 'every' | 'sample';
  };
}

/** The confidence answers it takes to reach stage 1. */
export const STAGE1_ANSWERS = 20;

const DIDNT_KNOW_KIND: Readonly<Record<string, string>> = {
  didnt_know: 'gap',
  confused: 'interference',
  thought_other: 'misconception',
  not_noticed: 'slip',
};

export function metacogProfile(
  obs: readonly Observation[],
  evidence: readonly Evidence[],
  hypotheses: readonly Hypothesis[],
  o: { readonly minStage?: number; readonly minThinkSeconds?: number } = {},
): MetacogProfile {
  const calibration = calibrationOf(obs, evidence);
  const chosen = [...obs].reverse().find(x => x.kind === 'stage');
  const confN = obs.filter(x => x.kind === 'answer' && x.conf !== undefined).length;
  const auto = confN >= STAGE1_ANSWERS ? 1 : 0;
  const learner = typeof chosen?.value === 'number' ? chosen.value : undefined;
  const base = learner ?? auto;
  const min = o.minStage ?? 0;
  const stage = Math.max(base, min);
  const stageFrom = min > base ? 'minimum' : learner !== undefined ? 'learner' : 'auto';

  const sessions = sessionsOfAnswers(obs, evidence);
  const predicted = sessions.filter(s => s.predicted !== undefined && s.accuracy !== null);
  const jol = predicted.length
    ? r3(predicted.reduce((s, x) => s + Math.abs((x.predicted ?? 0) - (x.accuracy ?? 0)), 0) / predicted.length)
    : null;

  // help seeking: a hint after a wrong try or on an exercise never answered right is appropriate; a high hint taken before
  // the minimum time to think is gaming
  const minMs = (o.minThinkSeconds ?? 8) * 1000;
  const seenOk = new Set<string>();
  let hn = 0,
    happ = 0,
    hgame = 0;
  const lastWrong = new Set<string>();
  for (const x of obs) {
    if (x.kind !== 'answer') continue;
    const k = `${x.subject ?? ''}|${x.item ?? ''}`;
    if ((x.hints ?? 0) > 0) {
      hn++;
      if (lastWrong.has(k) || !seenOk.has(k)) happ++;
      if ((x.hints ?? 0) >= 3 && x.ms !== undefined && x.ms < minMs) hgame++;
    }
    if (x.ok) {
      seenOk.add(k);
      lastWrong.delete(k);
    } else lastWrong.add(k);
  }

  const methods: Record<string, { sessions: number; sum: number; n: number }> = {};
  for (const s of sessions) {
    if (!s.method) continue;
    const m = (methods[s.method] ??= { sessions: 0, sum: 0, n: 0 });
    m.sessions++;
    if (s.accuracy !== null) {
      m.sum += s.accuracy;
      m.n++;
    }
  }

  // self-diagnosis: each “what happened?” against the open hypothesis of its learnable
  const evById = new Map(evidence.map(e => [e.id, e]));
  let sn = 0,
    sagree = 0;
  for (const x of obs) {
    if (x.kind !== 'cause' || !x.ref || !x.label) continue;
    const e = evById.get(x.ref);
    const kind = DIDNT_KNOW_KIND[x.label];
    if (!e || !kind) continue;
    const h = hypotheses.find(y => y.subject === e.subject && y.learnable === e.learnable && y.support !== 'weak');
    if (!h) continue;
    sn++;
    if (h.kind === kind) sagree++;
  }

  // fading: the confidence prompt goes to a sample once the last three sessions have Brier < 0.2; the prediction prompt once
  // the last three predictions were within 10 %; the method prompt after five sessions with a method chosen
  const last3 = sessions.filter(s => s.brier !== null).slice(-3);
  const calibrated = last3.length === 3 && last3.every(s => (s.brier ?? 1) < 0.2);
  const lastPred = predicted.slice(-3);
  const predicts = lastPred.length === 3 && lastPred.every(s => Math.abs((s.predicted ?? 0) - (s.accuracy ?? 0)) < 0.1);
  const methodSessions = sessions.filter(s => s.method).length;
  return {
    stage,
    stageFrom,
    calibration,
    jol,
    helpSeeking: { n: hn, appropriate: happ, gaming: hgame },
    methods: Object.fromEntries(
      Object.entries(methods)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, v]) => [k, { sessions: v.sessions, accuracy: v.n ? r3(v.sum / v.n) : null }]),
    ),
    selfDiagnosis: { n: sn, agree: sagree },
    prompts: {
      confidence: stage >= 1 && calibrated ? 'sample' : 'every',
      prediction: stage < 2 ? 'off' : predicts ? 'sample' : 'every',
      method: stage < 3 ? 'off' : methodSessions >= 5 ? 'sample' : 'every',
    },
  };
}

// ---------------------------------------------------------------------------------------------------- micro-lessons (D §5.3)

export const MICRO_LESSONS = [
  'm1_confidence_is_not_knowledge',
  'm2_illusion_of_knowing',
  'm3_recall_vs_recognition',
  'm4_spacing',
  'm5_interleaving',
  'm6_self_explanation',
  'm7_check_before_submit',
  'm8_when_to_ask_for_help',
  'm9_errors_are_information',
  'm10_plan_a_session',
  'm11_estimate_time',
  'm12_reflect',
] as const;
export type MicroLesson = (typeof MICRO_LESSONS)[number];

export interface LessonSuggestion {
  readonly lesson: MicroLesson;
  /** the reason code (an i18n key ui.why.<code>) */
  readonly why: string;
}

/** The micro-lessons the learner's own data points at (each at most once; the caller drops those already done). */
export function microLessonsFor(
  p: MetacogProfile,
  obs: readonly Observation[],
  hypotheses: readonly Hypothesis[],
  readingsFamilies: readonly string[],
): LessonSuggestion[] {
  const out: LessonSuggestion[] = [];
  const answers = obs.filter(o => o.kind === 'answer');
  const sureWrong = answers.filter(o => o.conf === 'sure' && o.ok === false).length;
  if ((p.stage >= 1 && p.calibration.n >= STAGE1_ANSWERS) || sureWrong >= 3)
    out.push({ lesson: 'm1_confidence_is_not_knowledge', why: 'sure_but_wrong' });
  const sections = obs.filter(o => o.kind === 'section').length;
  if (sections >= 10 && answers.length < sections) out.push({ lesson: 'm2_illusion_of_knowing', why: 'reading_more_than_recall' });
  if (hypotheses.some(h => h.kind === 'interference' && h.support !== 'weak'))
    out.push({ lesson: 'm5_interleaving', why: 'confusion_between_neighbours' });
  if (answers.filter(o => o.ok && (o.conf === 'guess' || o.conf === 'think')).length >= 5)
    out.push({ lesson: 'm6_self_explanation', why: 'right_but_unsure' });
  if (readingsFamilies.some(f => f === 'task_reading' || f === 'attention' || f === 'monitoring' || f === 'commitment'))
    out.push({ lesson: 'm7_check_before_submit', why: 'hasty_errors' });
  if (p.helpSeeking.gaming >= 2 || (p.helpSeeking.n >= 5 && p.helpSeeking.appropriate / p.helpSeeking.n < 0.5))
    out.push({ lesson: 'm8_when_to_ask_for_help', why: 'hints_too_early' });
  if (readingsFamilies.includes('attribution')) out.push({ lesson: 'm9_errors_are_information', why: 'errors_as_identity' });
  if (p.stage >= 3) out.push({ lesson: 'm10_plan_a_session', why: 'stage_gate' });
  return out;
}

// ---------------------------------------------------------------------------------------------------- timeline (Ξ17)

export interface TimelineWeek {
  /** the Monday of the week */
  readonly week: string;
  readonly answers: number;
  readonly brier: number | null;
  readonly stage?: number;
  readonly methods: readonly string[];
  readonly resolved: readonly string[];
  readonly reflections: number;
}

const mondayOf = (day: string): string => {
  const t = Date.parse(`${day}T00:00:00Z`);
  const dow = (new Date(t).getUTCDay() + 6) % 7;
  return new Date(t - dow * 86_400_000).toISOString().slice(0, 10);
};

/** The learner's metacognitive timeline, one row per week with activity. */
export function metacogTimeline(
  obs: readonly Observation[],
  evidence: readonly Evidence[],
  hypotheses: readonly Hypothesis[],
): TimelineWeek[] {
  const weeks = new Map<string, { obs: Observation[]; stage?: number; methods: Set<string>; reflections: number }>();
  for (const o of obs) {
    const w = mondayOf(o.day);
    const x = weeks.get(w) ?? { obs: [], methods: new Set<string>(), reflections: 0 };
    weeks.set(w, x);
    if (o.kind === 'answer') x.obs.push(o);
    else if (o.kind === 'stage' && typeof o.value === 'number') x.stage = o.value;
    else if (o.kind === 'study_method' && o.label) x.methods.add(o.label);
    else if (o.kind === 'reflection') x.reflections++;
  }
  return [...weeks.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([week, x]) => ({
      week,
      answers: x.obs.length,
      brier: calibrationOf(x.obs, evidence).brier,
      ...(x.stage !== undefined ? { stage: x.stage } : {}),
      methods: [...x.methods].sort(),
      resolved: hypotheses.filter(h => h.state === 'resolved' && h.kind !== 'slip' && mondayOf(h.last) === week).map(h => h.id),
      reflections: x.reflections,
    }));
}

/**
 * A subject's observations with the stages the learner chose: the stage is the account's (metacog.stage_set has no
 * subject), so a subject's own log does not hold it.
 */
export function withAccountStage(subjectObs: readonly Observation[], allObs: readonly Observation[]): readonly Observation[] {
  const stages = allObs.filter(o => o.kind === 'stage');
  if (!stages.length || stages.every(o => subjectObs.includes(o))) return subjectObs;
  return [...subjectObs.filter(o => o.kind !== 'stage'), ...stages].sort((x, y) => (x.hlc < y.hlc ? -1 : x.hlc > y.hlc ? 1 : 0));
}

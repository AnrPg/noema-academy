/**
 * L3 of the learner model, the learner's state in the session (plan task LX-WELL; design doc D §4.7): fatigue, boredom,
 * frustration or overload, read ONLY from behaviour (answers, times, hints, reflection tags), never from a camera or a
 * voice (AI Act art. 5(1)(f)). It is a safety limit for the agents, not a diagnosis of the person: it stays in the session
 * and on the device. Also the retention index and the milestones the progress view shows (no guilt, no urgency).
 */
import type { Observation } from '../l0/observations.ts';
import type { LearnableState } from '../l2/mastery.ts';
import { SESSION_GAP_MS } from './metacog.ts';

export const WELLBEING_VERSION = 1;

export type CognitiveState = 'steady' | 'fatigue' | 'boredom' | 'frustration' | 'overload';

export interface StateReading {
  readonly state: CognitiveState;
  /** the behaviour it rests on (codes; i18n ui.why.<code>) */
  readonly indicators: readonly string[];
  /** the answers of the session it read */
  readonly n: number;
}

const COMPOSITE = new Set(['case', 'scenario', 'tree', 'inquiry', 'debate']);
const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length ? (s.length % 2 ? (s[m] ?? 0) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2) : 0;
};

/** The answers of the last session (up to `now`, when given). */
export function lastSession(obs: readonly Observation[]): Observation[] {
  const xs = obs.filter(o => o.kind === 'answer' || o.kind === 'reflection');
  const out: Observation[] = [];
  for (let i = xs.length - 1; i >= 0; i--) {
    const o = xs[i];
    if (!o) continue;
    const next = out[0];
    if (next && next.at - o.at >= SESSION_GAP_MS) break;
    out.unshift(o);
  }
  return out;
}

/**
 * The state of the last session, the first that fits in this order (frustration before fatigue: the response to it is the
 * most urgent; a reflection tag "too_easy" or "too_long" the learner chose counts as behaviour).
 */
export function cognitiveState(
  session: readonly Observation[],
  types: (item: string) => string | undefined = () => undefined,
  /** the learnable of an exercise (the parts of a composite task are the exercises of its learnable) */
  learnable: (subject: string, item: string) => string | undefined = (_s, item) => item,
): StateReading {
  const answers = session.filter(o => o.kind === 'answer');
  const tags = new Set(session.flatMap(o => o.tags ?? []));
  const n = answers.length;
  const ind: string[] = [];
  // frustration: four wrong in a row, or three quick wrong clicks in a row, at the end
  const tail = answers.slice(-4);
  const quickWrong = answers.slice(-3);
  if (
    (tail.length === 4 && tail.every(o => o.ok === false)) ||
    (quickWrong.length === 3 && quickWrong.every(o => o.ok === false && (o.ms ?? Infinity) < 2500))
  ) {
    ind.push(tail.every(o => o.ok === false) ? 'wrong_in_a_row' : 'quick_wrong_clicks');
    return { state: 'frustration', indicators: ind, n };
  }
  // fatigue: in a session of 16 answers or more, the second half clearly worse and slower than the first
  if (n >= 16 || tags.has('too_long') || tags.has('tired')) {
    const half = Math.floor(n / 2);
    const a = answers.slice(0, half),
      b = answers.slice(half);
    const acc = (xs: readonly Observation[]): number => (xs.length ? xs.filter(o => o.ok).length / xs.length : 0);
    const msA = median(a.flatMap(o => (o.ms !== undefined ? [o.ms] : []))),
      msB = median(b.flatMap(o => (o.ms !== undefined ? [o.ms] : [])));
    if (n >= 16 && acc(b) <= acc(a) - 0.25 && msA > 0 && msB >= 1.3 * msA) ind.push('accuracy_drops', 'slower');
    if (tags.has('too_long') || tags.has('tired')) ind.push('said_tired');
    if (ind.length) return { state: 'fatigue', indicators: ind, n };
  }
  // overload: composite exercises fail while the parts (other exercises of the same learnable) are right
  const composite = answers.filter(o => COMPOSITE.has(types(o.item ?? '') ?? ''));
  const lr = (o: Observation): string => `${o.subject ?? ''}|${learnable(o.subject ?? '', o.item ?? '') ?? o.item ?? ''}`;
  const failedTopics = new Set(composite.map(lr));
  const partsRight = answers.some(o => !composite.includes(o) && o.ok === true && failedTopics.has(lr(o)));
  if (composite.length >= 2 && composite.every(o => o.ok === false) && partsRight) {
    return { state: 'overload', indicators: ['composite_fails_parts_right'], n };
  }
  // boredom: six right answers in a row, much faster than the learner's earlier pace in the session, or "too easy"
  // the learner's own earlier pace in the session is the baseline
  const six = answers.slice(-6);
  const before = answers.slice(0, -6).flatMap(o => (o.ms !== undefined ? [o.ms] : []));
  const ms = before.length >= 3 ? median(before) : 0;
  if (tags.has('too_easy')) ind.push('said_too_easy');
  if (six.length === 6 && six.every(o => o.ok && o.ms !== undefined && ms > 0 && o.ms < 0.6 * ms)) ind.push('fast_right_in_a_row');
  if (ind.length) return { state: 'boredom', indicators: ind, n };
  return { state: 'steady', indicators: [], n };
}

/** How much of what the learner has learnt they still hold: learnables that reached "applies" and are not due a check. */
export function retentionIndex(states: readonly LearnableState[]): {
  readonly learnt: number;
  readonly held: number;
  readonly share: number | null;
} {
  const learnt = states.filter(s => s.reached.applies !== undefined);
  const held = learnt.filter(s => !s.labels.includes('needs_check') && s.labels.includes('applies'));
  return {
    learnt: learnt.length,
    held: held.length,
    share: learnt.length ? Math.round((held.length / learnt.length) * 1000) / 1000 : null,
  };
}

/** Ipsative milestones: the learner against their own past (first independent application, first retention, helped → alone). */
export function milestones(
  states: readonly LearnableState[],
): { readonly learnable: string; readonly subject: string; readonly kind: string; readonly day: string }[] {
  const out: { learnable: string; subject: string; kind: string; day: string }[] = [];
  for (const s of states) {
    if (s.reached.applies)
      out.push({
        learnable: s.learnable,
        subject: s.subject,
        kind: s.reached.applies_with_help ? 'helped_to_alone' : 'applies',
        day: s.reached.applies,
      });
    if (s.reached.retains) out.push({ learnable: s.learnable, subject: s.subject, kind: 'retains', day: s.reached.retains });
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.learnable < b.learnable ? -1 : 1));
}

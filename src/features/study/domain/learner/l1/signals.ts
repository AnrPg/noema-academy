/**
 * L1 of the learner model: signals (ADR 019; the settings signals.<id>.enabled). A signal detector is a Strategy over the
 * observations of L0; the seven built-in ones are below and a signal-detector plugin adds its own the same way. A signal is
 * a versioned derived record: the same observations and the same detector versions give the same records, byte for byte,
 * so they are rebuilt from the log whenever a detector changes. Behaviour only: no detector infers emotions, and none
 * reads a camera or a microphone (AI Act art. 5(1)(f)).
 */
import type { SIGNAL_IDS } from '../../../../../contracts/settings/index.ts';
import { sessionsOf, type Observation } from '../l0/observations.ts';

export type SignalId = (typeof SIGNAL_IDS)[number] | (string & { readonly __plugin?: never });
export type SignalLevel = 'low' | 'typical' | 'high' | 'unknown';

export interface SignalRecord {
  readonly signal: string;
  readonly version: number;
  /** '' for all the learner's subjects, else a subject id */
  readonly scope: string;
  /** the measure, rounded to 3 decimals (its meaning: the detector's doc) */
  readonly value: number;
  readonly level: SignalLevel;
  /** how many observations it rests on */
  readonly n: number;
  /** the stamp of the latest observation it read */
  readonly through: string;
}

export interface SignalDetector {
  readonly id: SignalId;
  readonly version: number;
  /** what it measures, for the decision records and the docs */
  readonly measures: string;
  detect(obs: readonly Observation[]): { readonly value: number; readonly level: SignalLevel; readonly n: number };
}

const r3 = (x: number): number => Math.round(x * 1000) / 1000;
const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length === 0 ? 0 : s.length % 2 ? (s[m] ?? 0) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
};
const answers = (obs: readonly Observation[]): Observation[] =>
  obs.filter(o => o.kind === 'answer' || o.kind === 'activity' || o.kind === 'tutor');
const unknown = (n: number): { value: number; level: SignalLevel; n: number } => ({ value: 0, level: 'unknown', n });
const DAY = 86_400_000;

/** retention: the share of re-tests remembered — a card review, or an answer to an exercise answered before, a day or more later. */
const retention: SignalDetector = {
  id: 'retention',
  version: 1,
  measures: 'share of delayed re-tests (≥ 1 day) answered right',
  detect(obs) {
    const last = new Map<string, number>();
    let n = 0,
      ok = 0;
    for (const o of obs) {
      if (!(o.kind === 'card' || o.kind === 'answer') || o.item === undefined || o.ok === undefined) continue;
      const k = `${o.kind}|${o.subject ?? ''}|${o.item}`;
      const before = last.get(k);
      if (before !== undefined && o.at - before >= DAY) {
        n++;
        if (o.ok) ok++;
      }
      last.set(k, o.at);
    }
    if (n < 5) return unknown(n);
    const v = ok / n;
    return { value: r3(v), level: v < 0.7 ? 'low' : v > 0.9 ? 'high' : 'typical', n };
  },
};

/** pace: the median time of the last 20 timed answers against the learner's own median (> 1: slower than usual). */
const pace: SignalDetector = {
  id: 'pace',
  version: 1,
  measures: 'recent median answer time ÷ own median answer time',
  detect(obs) {
    const ms = answers(obs)
      .map(o => o.ms)
      .filter((x): x is number => typeof x === 'number' && x > 0);
    if (ms.length < 10) return unknown(ms.length);
    const all = median(ms),
      recent = median(ms.slice(-20));
    const v = all > 0 ? recent / all : 1;
    return { value: r3(v), level: v > 1.5 ? 'high' : v < 0.67 ? 'low' : 'typical', n: ms.length };
  },
};

/** error_kind: of the wrong answers given with a confidence, the share given “sure” (confident errors point at a wrong model). */
const errorKind: SignalDetector = {
  id: 'error_kind',
  version: 1,
  measures: 'share of wrong answers given with “sure”',
  detect(obs) {
    const wrong = answers(obs).filter(o => o.ok === false && o.conf !== undefined);
    if (wrong.length < 5) return unknown(wrong.length);
    const v = wrong.filter(o => o.conf === 'sure').length / wrong.length;
    return { value: r3(v), level: v > 0.4 ? 'high' : v < 0.1 ? 'low' : 'typical', n: wrong.length };
  },
};

/** gaps: the exercises answered wrong at least twice and never right (value: how many; high when any). */
const gaps: SignalDetector = {
  id: 'gaps',
  version: 1,
  measures: 'exercises answered wrong ≥ 2 times and never right',
  detect(obs) {
    const per = new Map<string, { wrong: number; right: number }>();
    for (const o of answers(obs)) {
      if (o.item === undefined || o.ok === undefined) continue;
      const k = `${o.subject ?? ''}|${o.item}`;
      const c = per.get(k) ?? { wrong: 0, right: 0 };
      if (o.ok) c.right++;
      else c.wrong++;
      per.set(k, c);
    }
    if (per.size < 5) return unknown(per.size);
    const v = [...per.values()].filter(c => c.wrong >= 2 && c.right === 0).length;
    return { value: v, level: v >= 3 ? 'high' : v === 0 ? 'low' : 'typical', n: per.size };
  },
};

const CONF_P: Readonly<Record<string, number>> = { sure: 0.9, think: 0.65, guess: 0.35 };
/** metacog: calibration, 1 − the mean gap between the confidence said (sure .9, think .65, guess .35) and the result. */
const metacog: SignalDetector = {
  id: 'metacog',
  version: 1,
  measures: '1 − mean |confidence − result| over answers with a confidence',
  detect(obs) {
    const xs = answers(obs).filter(o => o.conf !== undefined && o.ok !== undefined);
    if (xs.length < 10) return unknown(xs.length);
    const gap = xs.reduce((a, o) => a + Math.abs((CONF_P[o.conf ?? 'think'] ?? 0.65) - (o.ok ? 1 : 0)), 0) / xs.length;
    const v = 1 - gap;
    return { value: r3(v), level: v < 0.6 ? 'low' : v > 0.8 ? 'high' : 'typical', n: xs.length };
  },
};

/** fatigue: in the latest session, how much the share right fell from its first half to its second (high: ≥ .25 over ≥ 12
    answers), or an energy of 1–2 said in that session. */
const fatigue: SignalDetector = {
  id: 'fatigue',
  version: 1,
  measures: 'drop of the share right from the first to the second half of the latest session',
  detect(obs) {
    const sessions = sessionsOf(obs.filter(o => o.kind !== 'flag' && o.kind !== 'unflag'));
    const last = sessions[sessions.length - 1] ?? [];
    const tired = last.some(o => o.kind === 'reflection' && o.energy !== undefined && o.energy <= 2);
    const xs = answers(last).filter(o => o.ok !== undefined);
    if (xs.length < 12) return tired ? { value: 1, level: 'high', n: xs.length } : unknown(xs.length);
    const h = xs.length >> 1;
    const share = (ys: readonly Observation[]): number => ys.filter(o => o.ok).length / Math.max(1, ys.length);
    const v = Math.max(0, share(xs.slice(0, h)) - share(xs.slice(h)));
    return { value: r3(v), level: tired || v >= 0.25 ? 'high' : v <= 0.05 ? 'low' : 'typical', n: xs.length };
  },
};

/** boredom: over the last 30 timed answers, the larger of the share rushed (wrong in under 2 s) and, when ≥ 95 % are right,
    the share answered in under 3 s (too easy). */
const boredom: SignalDetector = {
  id: 'boredom',
  version: 1,
  measures: 'max(share rushed and wrong, share fast when nearly all right) over the last 30 timed answers',
  detect(obs) {
    const xs = answers(obs)
      .filter(o => typeof o.ms === 'number' && o.ok !== undefined)
      .slice(-30);
    if (xs.length < 10) return unknown(xs.length);
    const rushed = xs.filter(o => !o.ok && (o.ms ?? 0) < 2000).length / xs.length;
    const right = xs.filter(o => o.ok).length / xs.length;
    const easy = right >= 0.95 ? xs.filter(o => (o.ms ?? 0) < 3000).length / xs.length : 0;
    const v = Math.max(rushed, easy);
    return { value: r3(v), level: v >= 0.5 ? 'high' : v < 0.15 ? 'low' : 'typical', n: xs.length };
  },
};

/** The seven built-in detectors, in the order of SIGNAL_IDS. */
export const BUILTIN_DETECTORS: readonly SignalDetector[] = Object.freeze([retention, pace, errorKind, gaps, metacog, fatigue, boredom]);

export interface SignalOptions {
  /** the detectors to run (default: the built-in ones; a plugin's are appended by the caller) */
  readonly detectors?: readonly SignalDetector[];
  /** the signals switched off (settings signals.<id>.enabled = false) */
  readonly disabled?: readonly string[];
}

/** Every signal for the account ('') and for each subject, sorted by signal then scope. */
export function computeSignals(obs: readonly Observation[], o: SignalOptions = {}): SignalRecord[] {
  const off = new Set(o.disabled ?? []);
  const detectors = (o.detectors ?? BUILTIN_DETECTORS).filter(d => !off.has(d.id));
  const subjects = [...new Set(obs.map(x => x.subject).filter((s): s is string => s !== undefined))].sort();
  const scopes: Array<[string, readonly Observation[]]> = [
    ['', obs],
    ...subjects.map(s => [s, obs.filter(x => x.subject === s)] as [string, Observation[]]),
  ];
  const out: SignalRecord[] = [];
  for (const d of detectors)
    for (const [scope, xs] of scopes) {
      const r = d.detect(xs);
      out.push(
        Object.freeze({
          signal: d.id,
          version: d.version,
          scope,
          value: r.value,
          level: r.level,
          n: r.n,
          through: xs[xs.length - 1]?.hlc ?? '',
        }),
      );
    }
  return out.sort((a, b) => (a.signal < b.signal ? -1 : a.signal > b.signal ? 1 : a.scope < b.scope ? -1 : a.scope > b.scope ? 1 : 0));
}

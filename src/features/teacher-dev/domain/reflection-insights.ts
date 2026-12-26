/**
 * Insights from a teacher's reflections (plan TD1-SIM, code Τ4, docs/adr/099): the pedagogy choices of the lessons they
 * reflected on (the terms of the plans taught) set against what happened afterwards in the class, from the answers the
 * class's learners share with it (docs/adr/018, 047). Worked out every time the teacher asks, for them alone; nothing of
 * it is stored. Pure and deterministic.
 *
 * Per lesson (a reflection with its class, its time and its plan's terms and subject):
 *  · the lesson's items: those the class's learners answered on the lesson's day [t, t + 1 day);
 *  · errors: of each learner's first answer to each of those items that day, the share wrong (and, with the pack's option
 *    tags, the failure subtypes of the error ontology behind the wrong ones, docs/adr/026);
 *  · retention at 7 days: of each learner's first answer to the same items about a week later [t + 5 d, t + 10 d), the
 *    share right;
 *  · engagement: the share of the class's learners who answered anything in the class in the week after [t, t + 7 d).
 * A lesson's cell counts only over at least K_MIN learners (k-anonymity, docs/adr/047); a smaller one is held back.
 *
 * An indication compares, for one catalogue term, the lessons with it against those without it (pooled), each side with
 * its sample (lessons, learner-lessons, answers) and its 95 % Wilson interval, and the difference with Newcombe's
 * interval. It is shown only when each side has at least MIN_INSIGHT_LESSONS lessons whose cells count; otherwise it is
 * held back with the reason. Answers of one learner are not independent and the lessons were not assigned at random:
 * every indication is an indication, not a cause (the words NOT_A_CAUSE_KEY carries), and its interval is a floor of the
 * uncertainty, not its whole.
 */
import { K_MIN, type OptionTag } from '../../../contracts/insight.ts';
import { stampTime, subjectCovered, type SharedEvent } from '../../../contracts/share.ts';
import { subtypeOf } from '../../../contracts/errors/index.ts';
import {
  INSIGHT_MEASURES,
  MIN_INSIGHT_LESSONS,
  REFLECTION_NEXT,
  REFLECTION_WENT,
  type HeldBackReason,
  type InsightMeasure,
  type Reflection,
  type ReflectionNext,
  type ReflectionWent,
} from '../../../contracts/tdev-reflection.ts';
import { wilson } from '../../analytics/domain/insight.ts';

const DAY = 86_400_000;
/** the window "about 7 days later" */
export const RETENTION_FROM_MS = 5 * DAY;
export const RETENTION_TO_MS = 10 * DAY;
export const ENGAGEMENT_MS = 7 * DAY;
/** how far after a lesson its class's answers are read */
export const INSIGHT_AFTER_MS = RETENTION_TO_MS;

/** One lesson as the insights read it: the reflection, the class's enrolled learners and its shared answers. */
export interface LessonInput {
  readonly reflection: Reflection;
  readonly learners: readonly string[];
  readonly events: readonly SharedEvent[];
}

interface Trials {
  /** learners counted */
  readonly learners: number;
  /** trials and successes (retention: right; errors: wrong; engagement: active) */
  readonly n: number;
  readonly k: number;
}
export interface LessonCell {
  readonly reflectionId: string;
  readonly measures: Readonly<Record<InsightMeasure, Trials | null>>;
  /** the failure subtype of each wrong first answer on the lesson's day, with its learner (never leaves this module) */
  readonly wrong: readonly { readonly learner: string; readonly failure: string }[];
}

interface Answer {
  readonly learner: string;
  readonly key: string;
  readonly subject: string;
  readonly item: string;
  readonly at: number;
  readonly id: string;
  readonly ok: boolean;
  readonly choice: string | null;
}

const choiceOf = (v: unknown): string | null =>
  typeof v === 'number' && Number.isSafeInteger(v) ? String(v) : typeof v === 'string' && v.length > 0 ? v : null;

/** each learner's first answer to each item in [from, to) */
function firsts(answers: readonly Answer[], from: number, to: number, keep: (a: Answer) => boolean = () => true): Answer[] {
  const seen = new Set<string>();
  const out: Answer[] = [];
  for (const a of answers) {
    if (a.at < from || a.at >= to || !keep(a)) continue;
    const k = `${a.learner}\u0000${a.key}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(a);
  }
  return out;
}

const trials = (xs: readonly Answer[], success: (a: Answer) => boolean): Trials | null => {
  const learners = new Set(xs.map(a => a.learner)).size;
  return learners >= K_MIN ? { learners, n: xs.length, k: xs.filter(success).length } : null;
};

/** A lesson's cells (each null when it counts fewer than K_MIN learners). */
export function lessonCell(l: LessonInput, tags: readonly OptionTag[] = []): LessonCell {
  const r = l.reflection;
  const t = r.taughtAt;
  const enrolled = new Set(l.learners);
  const answers: Answer[] = [];
  const active = new Set<string>();
  for (const e of l.events) {
    if (e.type !== 'answer.given' || !e.subject || !enrolled.has(e.personId)) continue;
    if (r.subject !== null && !subjectCovered({ subjects: [r.subject] }, e.subject)) continue;
    const at = stampTime(e.hlc);
    if (!Number.isFinite(at)) continue;
    if (at >= t && at < t + ENGAGEMENT_MS) active.add(e.personId);
    if (e.detail === 'aggregate' || !e.item || typeof e.data['ok'] !== 'boolean') continue;
    answers.push({
      learner: e.personId,
      key: `${e.subject}\u0000${e.item}`,
      subject: e.subject,
      item: e.item,
      at,
      id: e.eventId,
      ok: e.data['ok'],
      choice: choiceOf(e.data['choice']),
    });
  }
  answers.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const day = firsts(answers, t, t + DAY);
  const items = new Set(day.map(a => a.key));
  const later = firsts(answers, t + RETENTION_FROM_MS, t + RETENTION_TO_MS, a => items.has(a.key));
  const tagOf = (a: Answer): OptionTag | undefined =>
    a.choice === null
      ? undefined
      : (tags.find(x => x.item === a.item && x.choice === a.choice && x.subject === a.subject) ??
        tags.find(x => x.item === a.item && x.choice === a.choice && x.subject === undefined));
  const wrong = day
    .filter(a => !a.ok)
    .flatMap(a => {
      const f = tagOf(a)?.failure;
      return f ? [{ learner: a.learner, failure: f }] : [];
    });
  return {
    reflectionId: r.id,
    measures: {
      errors: trials(day, a => !a.ok),
      retention_7d: trials(later, a => a.ok),
      engagement: enrolled.size >= K_MIN ? { learners: enrolled.size, n: enrolled.size, k: active.size } : null,
    },
    wrong,
  };
}

/* ── the indications ──────────────────────────────────────────────────────────────────────────────────────────────── */

export interface Side {
  /** the lessons on this side, and those whose cell counts */
  readonly lessons: number;
  readonly counted: number;
  /** learner-lessons counted, the trials and the share (basis points) with its 95 % Wilson interval */
  readonly learners: number;
  readonly n: number;
  readonly rate: number | null;
  readonly range: readonly [number, number] | null;
}
export interface Indication {
  readonly term: string;
  readonly measure: InsightMeasure;
  readonly comparison: 'with_vs_without';
  readonly with: Side;
  readonly without: Side;
  /** shown: the difference (with − without, basis points) and its 95 % interval (Newcombe) */
  readonly difference: number | null;
  readonly differenceRange: readonly [number, number] | null;
  /** held back: why (nothing else is shown) */
  readonly heldBack: HeldBackReason | null;
}

/** The difference of two proportions and its 95 % interval from their Wilson intervals (Newcombe 1998, method 10). */
export function newcombe(
  k1: number,
  n1: number,
  k2: number,
  n2: number,
): { readonly d: number; readonly range: readonly [number, number] } {
  const p1 = k1 / n1;
  const p2 = k2 / n2;
  const [l1, u1] = wilson(k1, n1).map(x => x / 10_000) as [number, number];
  const [l2, u2] = wilson(k2, n2).map(x => x / 10_000) as [number, number];
  const d = p1 - p2;
  const lo = d - Math.sqrt((p1 - l1) ** 2 + (u2 - p2) ** 2);
  const hi = d + Math.sqrt((u1 - p1) ** 2 + (p2 - l2) ** 2);
  const bp = (x: number) => Math.round(x * 10_000);
  return { d: bp(d), range: [Math.max(-10_000, bp(lo)), Math.min(10_000, bp(hi))] };
}

function side(cells: readonly LessonCell[], measure: InsightMeasure): Side & { readonly k: number } {
  const xs = cells.map(c => c.measures[measure]).filter((x): x is Trials => x !== null);
  const n = xs.reduce((a, x) => a + x.n, 0);
  const k = xs.reduce((a, x) => a + x.k, 0);
  return {
    lessons: cells.length,
    counted: xs.length,
    learners: xs.reduce((a, x) => a + x.learners, 0),
    n,
    k,
    rate: n > 0 ? Math.round((k * 10_000) / n) : null,
    range: n > 0 ? wilson(k, n) : null,
  };
}

const hide = (s: Side): Side => ({ lessons: s.lessons, counted: s.counted, learners: 0, n: 0, rate: null, range: null });

export function indications(cells: readonly LessonCell[], terms: ReadonlyMap<string, readonly string[]>): Indication[] {
  const all = [...new Set([...terms.values()].flat())].sort();
  const out: Indication[] = [];
  for (const term of all)
    for (const measure of INSIGHT_MEASURES) {
      const yes = cells.filter(c => terms.get(c.reflectionId)?.includes(term));
      const no = cells.filter(c => !terms.get(c.reflectionId)?.includes(term));
      const a = side(yes, measure);
      const b = side(no, measure);
      let heldBack: HeldBackReason | null = null;
      if (!a.lessons || !b.lessons) heldBack = 'no_comparison';
      else if (a.lessons < MIN_INSIGHT_LESSONS || b.lessons < MIN_INSIGHT_LESSONS) heldBack = 'too_few_lessons';
      else if (a.counted < MIN_INSIGHT_LESSONS || b.counted < MIN_INSIGHT_LESSONS || !a.n || !b.n) heldBack = 'too_few_learners';
      const { k: ka, ...sa } = a;
      const { k: kb, ...sb } = b;
      const diff = heldBack === null ? newcombe(ka, a.n, kb, b.n) : null;
      out.push({
        term,
        measure,
        comparison: 'with_vs_without',
        with: heldBack === null ? sa : hide(sa),
        without: heldBack === null ? sb : hide(sb),
        difference: diff?.d ?? null,
        differenceRange: diff?.range ?? null,
        heldBack,
      });
    }
  return out;
}

/** The failure subtypes behind the wrong first answers of the lessons counted, each over at least K_MIN learners. */
export function errorTags(cells: readonly LessonCell[]): {
  readonly tags: readonly {
    readonly failure: string;
    readonly family: string | null;
    readonly learners: number;
    readonly answers: number;
  }[];
  readonly hidden: number;
} {
  const by = new Map<string, { learners: Set<string>; answers: number }>();
  for (const c of cells) {
    if (c.measures.errors === null) continue;
    for (const w of c.wrong) {
      const g = by.get(w.failure) ?? { learners: new Set<string>(), answers: 0 };
      g.learners.add(`${c.reflectionId}\u0000${w.learner}`);
      g.answers++;
      by.set(w.failure, g);
    }
  }
  let hidden = 0;
  const tags = [];
  for (const [failure, g] of [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const learners = new Set([...g.learners].map(k => k.slice(k.indexOf('\u0000') + 1))).size;
    if (learners < K_MIN) {
      hidden++;
      continue;
    }
    tags.push({ failure, family: subtypeOf(failure)?.family ?? null, learners, answers: g.answers });
  }
  tags.sort((a, b) => b.learners - a.learners || b.answers - a.answers || (a.failure < b.failure ? -1 : 1));
  return { tags, hidden };
}

/* ── the teacher's own taps ───────────────────────────────────────────────────────────────────────────────────────── */

export interface Taps {
  readonly lessons: number;
  readonly went: Readonly<Record<ReflectionWent, number>>;
  readonly next: Readonly<Record<ReflectionNext, number>>;
}
export function tapsOf(rs: readonly Reflection[]): Taps {
  const went = Object.fromEntries(REFLECTION_WENT.map(w => [w, rs.filter(r => r.went === w).length])) as Record<ReflectionWent, number>;
  const next = Object.fromEntries(REFLECTION_NEXT.map(w => [w, rs.filter(r => r.next === w).length])) as Record<ReflectionNext, number>;
  return { lessons: rs.length, went, next };
}
/** Per term of the lessons reflected on: the taps of the lessons with it. */
export function tapsByTerm(rs: readonly Reflection[]): readonly ({ readonly term: string } & Taps)[] {
  const terms = [...new Set(rs.flatMap(r => r.terms))].sort();
  return terms.map(term => ({ term, ...tapsOf(rs.filter(r => r.terms.includes(term))) }));
}

/**
 * Content quality from mistakes (plan LX-QUAL, feature Ξ27, docs/adr/048): classical item analysis of the answers a class
 * shares, so a person can find the exercises and options that mislead. Pure: the worker reads the answers and keeps the
 * result (src/features/content/application/quality.ts).
 *
 *  · Only each learner's first answer to an exercise counts (later ones are practice).
 *  · A learner's strength on an exercise is their share right on the OTHER exercises of the subject that still count
 *    (the corrected item–rest score), so an exercise never ranks learners by itself.
 *  · The stronger and the weaker group are the top and bottom 27 % of the learners who answered it (at least one each,
 *    never overlapping).
 *  · Flags (design doc D §9):
 *      unused                   a wrong option chosen by under 5 % of 20 or more learners (or by nobody of 10 or more,
 *                               when the number of options is known)
 *      chosen_by_best           a wrong option the stronger group chooses at least as often as the key, or clearly
 *                               more often than the weaker group (≥ 25 % of them, 10 points more): an ambiguity or a
 *                               wrong key. The exercise's answers stop counting as evidence (voided) …
 *      negative_discrimination  the weaker group is right more often, by 10 points or more: it measures something else
 *      leak_suspect             95 % or more right, of 10 or more, in a median of 5 s or less: too easy, or it leaks
 *      help_first               60 % or more answered after a hint: what it needs comes too late (Q0)
 *  · … and the evidence is worked out again: the clearest such exercise is voided, every learner's strength computed
 *    again without it and every exercise analysed again; then the next, one at a time, until no other is flagged (at
 *    most MAX_ROUNDS rounds; a flag raised only by the exercises voided since is gone then). A voided exercise stays
 *    voided within the analysis.
 *  · An exercise answered by fewer than MIN_LEARNERS learners is left out (counted as hidden): too few to read, and too
 *    few to keep anyone unseen.
 */
import {
  BP,
  GROUP_SHARE,
  MAX_ROUNDS,
  MIN_LEARNERS,
  type ItemStat,
  type OptionStat,
  type QualityFlag,
  type RaisedFlag,
  type SharedAnswer,
} from '../../../contracts/quality.ts';

/** Thresholds, in basis points or counts (one place, so the ADR and the tests name the same numbers). */
export const THRESHOLDS = Object.freeze({
  /** unused: a wrong option chosen by under this share … */
  unusedShare: 500,
  /** … of at least this many learners */
  unusedLearners: 20,
  /** unused, when the number of options is known: chosen by nobody of at least this many */
  unchosenLearners: 10,
  /** chosen_by_best: a wrong option chosen by at least this share of the stronger group … */
  bestShare: 2500,
  /** … and by this many points more than the weaker group (or at least as often as the key) */
  bestMargin: 1000,
  /** negative_discrimination: D at or below this */
  negativeD: -1000,
  /** leak_suspect: p at or above this … */
  leakP: 9500,
  /** … of at least this many learners … */
  leakLearners: 10,
  /** … with right answers in a median of at most this many ms */
  leakMs: 5000,
  /** help_first: at least this share answered after a hint */
  helpShare: 6000,
});

export interface AnalysisOptions {
  /** the fewest learners an exercise is shown for (default MIN_LEARNERS) */
  readonly minLearners?: number;
  /** exercises already voided (they stay voided) */
  readonly voided?: ReadonlySet<string>;
  /** how many options an exercise has, when known (its options are 0 … k-1): options nobody chose show then */
  readonly optionCount?: (item: string) => number | undefined;
}

export interface Analysis {
  readonly learners: number;
  readonly answers: number;
  readonly items: readonly ItemStat[];
  readonly hidden: number;
  readonly voided: readonly string[];
  readonly rounds: number;
}

interface First {
  readonly person: string;
  readonly ok: boolean;
  readonly choice: string | null;
  readonly ms: number | null;
  readonly helped: boolean;
}

const bp = (part: number, whole: number): number => (whole > 0 ? Math.round((part * BP) / whole) : 0);
const median = (xs: readonly number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] ?? null) : Math.round(((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2);
};

/** Each learner's first answer to each exercise, by exercise (the log's order: HLC, then the answer's own order). */
export function firstAnswers(answers: readonly SharedAnswer[]): Map<string, First[]> {
  const sorted = [...answers].sort((a, b) => (a.hlc < b.hlc ? -1 : a.hlc > b.hlc ? 1 : 0));
  const seen = new Set<string>();
  const out = new Map<string, First[]>();
  for (const a of sorted) {
    const k = `${a.person}\u0000${a.item}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const list = out.get(a.item) ?? [];
    list.push({ person: a.person, ok: a.ok, choice: a.choice, ms: a.ms, helped: a.hints > 0 });
    out.set(a.item, list);
  }
  return out;
}

/** One round: every exercise analysed with the strengths worked out without the voided ones. */
function round(
  firsts: ReadonlyMap<string, readonly First[]>,
  voided: ReadonlySet<string>,
  minLearners: number,
  optionCount: AnalysisOptions['optionCount'],
): { items: ItemStat[]; hidden: number } {
  // per learner: right and answered over the exercises that count
  const right = new Map<string, number>();
  const total = new Map<string, number>();
  for (const [item, list] of firsts) {
    if (voided.has(item)) continue;
    for (const f of list) {
      total.set(f.person, (total.get(f.person) ?? 0) + 1);
      if (f.ok) right.set(f.person, (right.get(f.person) ?? 0) + 1);
    }
  }
  const items: ItemStat[] = [];
  let hidden = 0;
  for (const [item, list] of [...firsts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (list.length < minLearners) {
      hidden++;
      continue;
    }
    const counts = !voided.has(item);
    // the rest score: the learner's share right on the other exercises that count
    const ranked = list
      .map(f => {
        const t = (total.get(f.person) ?? 0) - (counts ? 1 : 0);
        const r = (right.get(f.person) ?? 0) - (counts && f.ok ? 1 : 0);
        return { f, t, rest: t > 0 ? r / t : -1 };
      })
      .filter(x => x.t > 0)
      .sort((a, b) => b.rest - a.rest || (a.f.person < b.f.person ? -1 : a.f.person > b.f.person ? 1 : 0));
    const g = Math.min(Math.ceil(GROUP_SHARE * ranked.length), Math.floor(ranked.length / 2));
    const upper = ranked.slice(0, g).map(x => x.f);
    const lower = g > 0 ? ranked.slice(ranked.length - g).map(x => x.f) : [];
    const n = list.length;
    const p = bp(list.filter(f => f.ok).length, n);
    const pu = bp(upper.filter(f => f.ok).length, upper.length);
    const pl = bp(lower.filter(f => f.ok).length, lower.length);
    const d = g > 0 ? pu - pl : 0;
    const medianMs = median(list.filter(f => f.ok && f.ms !== null).map(f => f.ms ?? 0));
    const helped = bp(list.filter(f => f.helped).length, n);

    // options: those chosen, and those nobody chose when the number is known
    const byOption = new Map<string, First[]>();
    for (const f of list) if (f.choice !== null) byOption.set(f.choice, [...(byOption.get(f.choice) ?? []), f]);
    const k = optionCount?.(item);
    if (byOption.size && k !== undefined) for (let i = 0; i < k; i++) if (!byOption.has(String(i))) byOption.set(String(i), []);
    const keyUpper = Math.max(
      0,
      ...[...byOption.values()]
        .filter(fs => fs.length && fs.filter(f => f.ok).length * 2 > fs.length)
        .map(fs => bp(fs.filter(f => upper.includes(f)).length, upper.length)),
    );
    const options: OptionStat[] = [...byOption]
      .map(([option, fs]) => {
        const key = fs.length > 0 && fs.filter(f => f.ok).length * 2 > fs.length;
        const share = bp(fs.length, n);
        const ou = bp(fs.filter(f => upper.includes(f)).length, upper.length);
        const ol = bp(fs.filter(f => lower.includes(f)).length, lower.length);
        const flags: QualityFlag[] = [];
        if (!key) {
          if ((n >= THRESHOLDS.unusedLearners && share < THRESHOLDS.unusedShare) || (fs.length === 0 && n >= THRESHOLDS.unchosenLearners))
            flags.push('unused');
          const upperN = fs.filter(f => upper.includes(f)).length;
          if (
            upper.length >= 2 &&
            upperN >= 1 &&
            ((ou >= keyUpper && upperN >= 2) || (ou >= THRESHOLDS.bestShare && ou - ol >= THRESHOLDS.bestMargin))
          )
            flags.push('chosen_by_best');
        }
        return { option, key, n: fs.length, share, upper: ou, lower: ol, flags };
      })
      .sort((a, b) => b.n - a.n || (a.option < b.option ? -1 : a.option > b.option ? 1 : 0));

    const flags = new Set<QualityFlag>();
    for (const o of options) for (const f of o.flags) flags.add(f);
    if (g >= 2 && d <= THRESHOLDS.negativeD) flags.add('negative_discrimination');
    if (n >= THRESHOLDS.leakLearners && p >= THRESHOLDS.leakP && medianMs !== null && medianMs <= THRESHOLDS.leakMs)
      flags.add('leak_suspect');
    if (helped >= THRESHOLDS.helpShare) flags.add('help_first');
    items.push({
      item,
      n,
      p,
      d,
      medianMs,
      helped,
      options,
      flags: [...flags].sort(),
      voided: voided.has(item) || flags.has('chosen_by_best'),
    });
  }
  return { items, hidden };
}

/** Analyse a scope's shared answers: rounds until no new exercise is voided. */
export function analyse(answers: readonly SharedAnswer[], o: AnalysisOptions = {}): Analysis {
  const firsts = firstAnswers(answers);
  const minLearners = Math.max(1, o.minLearners ?? MIN_LEARNERS);
  const voided = new Set(o.voided ?? []);
  let rounds = 0;
  let r: ReturnType<typeof round>;
  for (;;) {
    rounds++;
    r = round(firsts, voided, minLearners, o.optionCount);
    // one at a time, the clearest first: the others are judged again on scores without it
    const worst = r.items
      .filter(i => i.voided && !voided.has(i.item))
      .map(i => ({
        item: i.item,
        d: i.d,
        margin: Math.max(...i.options.filter(o => o.flags.includes('chosen_by_best')).map(o => o.upper - o.lower)),
      }))
      .sort((a, b) => b.margin - a.margin || a.d - b.d || (a.item < b.item ? -1 : 1))[0];
    if (!worst || rounds >= MAX_ROUNDS) break;
    voided.add(worst.item);
  }
  const learners = new Set(answers.map(a => a.person)).size;
  let firstCount = 0;
  for (const l of firsts.values()) firstCount += l.length;
  return {
    learners,
    answers: firstCount,
    items: r.items,
    hidden: r.hidden,
    // an exercise voided earlier stays in the list even when hidden now (too few learners after an erasure)
    voided: [...new Set([...voided, ...r.items.filter(i => i.voided).map(i => i.item)])].sort(),
    rounds,
  };
}

/** The flags raised since the previous analysis of the scope (each exercise's and option's), to be told once. */
export function raisedSince(before: readonly ItemStat[], now: readonly ItemStat[]): RaisedFlag[] {
  const had = new Set<string>();
  for (const i of before) {
    for (const f of i.flags) had.add(`${i.item}\u0000\u0000${f}`);
    for (const o of i.options) for (const f of o.flags) had.add(`${i.item}\u0000${o.option}\u0000${f}`);
  }
  const out: RaisedFlag[] = [];
  for (const i of now) {
    const optionFlags = new Set<QualityFlag>();
    for (const o of i.options)
      for (const f of o.flags) {
        optionFlags.add(f);
        if (!had.has(`${i.item}\u0000${o.option}\u0000${f}`)) out.push({ item: i.item, option: o.option, flag: f });
      }
    for (const f of i.flags)
      if (!optionFlags.has(f) && !had.has(`${i.item}\u0000\u0000${f}`)) out.push({ item: i.item, option: null, flag: f });
  }
  return out;
}

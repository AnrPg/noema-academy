/**
 * Marks of a school's exams (plan S1-MARK, docs/adr/089). Pure: no store, no clock.
 *
 *  · Anonymous codes for scripts (from random bytes: a code says nothing about its learner, and the exam's seed does not
 *    give it back).
 *  · A response's state from its scores (State machine): a score names the one it replaces, so the history stays and the
 *    effective marks are those no later one replaced. unmarked → marked; in the sample marked twice, awaiting_second →
 *    marked (the two within the threshold: the first stands) or disagreement → marked by a moderator's agreed mark; an
 *    appeal's regrade comes last and wins.
 *  · Automatic marks (by the key, never by an AI): a choice item is right only with exactly its right options; a short
 *    answer is right when it reads as one of its key's answers (separated by |), with case and spaces aside. Anything else
 *    waits for a person, but a choice item can be wrong by itself and an unanswered item is worth nothing.
 *  · Who marks what: by question (a cell's markers, else the pool) or by paper (the scripts dealt in turns), and the
 *    sample marked twice.
 */
import type { ItemContent } from '../../../contracts/exams.ts';
import { CODE_ALPHABET, type Answer, type MarkingSetup, type Response, type Round, type Score } from '../../../contracts/marking.ts';
import type { RubricCriterion } from '../../../contracts/feedback.ts';
import { rankOf } from './seed.ts';
import { withValues } from './items.ts';

/** A new anonymous code (XXXX-XXXX) from random bytes, outside `taken`. */
export function newCode(random: (n: number) => Uint8Array, taken: ReadonlySet<string>): string {
  for (;;) {
    // 30 letters: a byte below 240 maps evenly (240 = 8 × 30); the others are drawn again
    const chars: string[] = [];
    while (chars.length < 8)
      for (const b of random(16)) if (b < 240 && chars.length < 8) chars.push(CODE_ALPHABET[b % CODE_ALPHABET.length] as string);
    const code = `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
    if (!taken.has(code)) return code;
  }
}

/** points in halves from 0 to max */
export const validPoints = (p: number, max: number): boolean => Number.isFinite(p) && Number.isInteger(p * 2) && p >= 0 && p <= max;

/** The points a rubric gives for the levels named (null: a criterion missing, or a level it does not have). */
export function rubricPoints(criteria: readonly RubricCriterion[], levels: Readonly<Record<string, string>>): number | null {
  if (Object.keys(levels).some(k => !criteria.some(c => c.id === k))) return null;
  let sum = 0;
  for (const c of criteria) {
    const l = c.levels.find(x => x.id === levels[c.id]);
    if (!l) return null;
    sum += l.points;
  }
  return sum;
}

export type ResponseState = 'unmarked' | 'awaiting_second' | 'disagreement' | 'marked';

export interface MarkState {
  readonly state: ResponseState;
  /** the points that stand (null: none yet) */
  readonly points: number | null;
  /** the score that stands */
  readonly current: Score | null;
  readonly first: Score | null;
  readonly second: Score | null;
  /** an agreed or appealed mark replaced the markers' */
  readonly settledBy: Round | null;
}

const order = (a: Score, b: Score): number => a.markedAt - b.markedAt || a.id.localeCompare(b.id);
const latest = (xs: readonly Score[]): Score | null => [...xs].sort(order).at(-1) ?? null;

/** The scores no later one replaced, oldest first. */
export function effective(scores: readonly Score[]): Score[] {
  const replaced = new Set(scores.map(s => s.replaces).filter((x): x is string => x !== null));
  return scores.filter(s => !replaced.has(s.id)).sort(order);
}

/** A response's state from its scores (and the threshold of the second marking, in points). */
export function stateOf(r: Pick<Response, 'second'>, scores: readonly Score[], threshold: number): MarkState {
  const live = effective(scores);
  const settled = latest(live.filter(s => s.round === 'appeal')) ?? latest(live.filter(s => s.round === 'moderation'));
  const first = latest(live.filter(s => s.round === 'first' || s.round === 'auto'));
  const second = latest(live.filter(s => s.round === 'second'));
  if (settled) return { state: 'marked', points: settled.points, current: settled, first, second, settledBy: settled.round };
  if (!first) return { state: 'unmarked', points: null, current: null, first, second, settledBy: null };
  // an automatic mark is the key's: the sample's second marking is for a person's judgement
  if (!r.second || first.round === 'auto') return { state: 'marked', points: first.points, current: first, first, second, settledBy: null };
  if (!second) return { state: 'awaiting_second', points: first.points, current: first, first, second, settledBy: null };
  if (Math.abs(first.points - second.points) > threshold)
    return { state: 'disagreement', points: null, current: null, first, second, settledBy: null };
  return { state: 'marked', points: first.points, current: first, first, second, settledBy: null };
}

/** The round a marker's new mark of a response is: the first, or the sample's second by another marker. */
export function roundFor(r: Pick<Response, 'second'>, scores: readonly Score[], marker: string): Round | 'done' {
  const live = effective(scores);
  const first = latest(live.filter(s => s.round === 'first' || s.round === 'auto'));
  const second = latest(live.filter(s => s.round === 'second'));
  if (!first || first.markedBy === marker) return 'first';
  if (!r.second || first.round === 'auto') return 'first';
  if (second && second.markedBy !== marker) return 'done';
  return 'second';
}

const norm = (s: string): string => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();

/**
 * The automatic mark of a response by its key, or null when a person must mark it: choice items (exactly the right
 * options: full points, else none), short answers that read as one of the key's answers (full points), and anything
 * left unanswered (none).
 */
export function autoMark(r: Pick<Response, 'kind' | 'answer' | 'order' | 'values' | 'max'>, c: Pick<ItemContent, 'key'>): number | null {
  const a = r.answer;
  if (a === null || (a.choices === undefined && (a.text ?? '').trim() === '')) return 0;
  if (r.kind === 'choice') {
    const right = new Set(
      c.key
        .split(',')
        .map(s => Number(s.trim()))
        .filter(n => Number.isInteger(n)),
    );
    const chosen = new Set((a.choices ?? []).map(p => r.order[p] ?? -1));
    return chosen.size === right.size && [...chosen].every(x => right.has(x)) ? r.max : 0;
  }
  if (r.kind === 'short' && a.text !== undefined) {
    const answers = withValues(c.key, r.values).split('|').map(norm).filter(Boolean);
    return answers.includes(norm(a.text)) ? r.max : null;
  }
  return null;
}

/** An answer as kept, or null when it does not fit the item (a choice's positions, or a text). */
export function cleanAnswer(kind: Response['kind'], options: number, a: Answer | null, maxText: number): Answer | null | 'invalid' {
  if (a === null) return null;
  if (kind === 'choice') {
    if (a.text !== undefined || a.choices === undefined) return 'invalid';
    const set = [...new Set(a.choices)].sort((x, y) => x - y);
    if (set.some(p => !Number.isInteger(p) || p < 0 || p >= options)) return 'invalid';
    return { choices: set };
  }
  if (a.choices !== undefined || a.text === undefined || a.text.length > maxText) return 'invalid';
  return { text: a.text };
}

/** Who marks a response: by question, the cell's markers (else the pool); by paper, the script's marker. */
export function markersFor(
  setup: Pick<MarkingSetup, 'allocation' | 'markers' | 'rules'>,
  cell: { readonly outcomeId: string; readonly level: string },
  paperMarker: string | null,
): string[] {
  if (setup.allocation === 'paper') return paperMarker !== null ? [paperMarker] : [...setup.markers];
  const rule = setup.rules.find(x => x.outcomeId === cell.outcomeId && x.level === cell.level);
  return [...(rule?.markers ?? setup.markers)];
}

/** By paper: each script's marker, dealt in turns in the seed's order of the codes. */
export function dealPapers(seed: string, codes: readonly string[], markers: readonly string[]): Map<string, string> {
  const out = new Map<string, string>();
  if (!markers.length) return out;
  const ordered = [...codes].sort((a, b) => rankOf(seed, `paper|${a}`) - rankOf(seed, `paper|${b}`) || a.localeCompare(b));
  ordered.forEach((c, k) => out.set(c, markers[k % markers.length] as string));
  return out;
}

/** The scripts marked twice: so many in a hundred (at least one when the share is not 0), in the seed's order. */
export function secondSample(seed: string, codes: readonly string[], percent: number): Set<string> {
  if (percent <= 0 || !codes.length) return new Set();
  const n = Math.min(codes.length, Math.max(1, Math.round((codes.length * percent) / 100)));
  return new Set([...codes].sort((a, b) => rankOf(seed, `second|${a}`) - rankOf(seed, `second|${b}`) || a.localeCompare(b)).slice(0, n));
}

/**
 * The small shared helpers of the language runtime (engine/langcore.js, its first sections). The helpers it shares with the
 * validator and tools/langlib.py — NFC text, feature cells (UniMorph tags joined by ";"), Arabic and Hebrew vowel marks,
 * Chinese pinyin, joining tokens — have ONE source, langlib.ts (checked against tests/fixtures/lang-vectors.json), and are
 * re-exported here for the runtime's modules; this file adds what only the runtime needs: code points, shuffling, lists.
 */
import type { Rng } from './lang-types.ts';

export {
  canon,
  capFirst,
  cellHas,
  cellParts,
  hasMarks,
  isHan,
  joinTokens,
  nfc,
  pinyinMarksToNumbers,
  pinyinNumbersToMarks,
  pinyinSplit,
  pinyinSyllableErrors,
  pinyinTone,
  stripMarks,
} from './langlib.ts';

/** The characters of a text as Unicode code points (what a learner reads as letters and characters). */
export const codePoints = (s: string): string[] => Array.from(s);

export const decapFirst = (s: string): string => s.slice(0, 1).toLowerCase() + s.slice(1);

/* ---------- lists ---------- */
export function shuffled<T>(a0: readonly T[], rng: Rng): T[] {
  const a = a0.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}
export const uniqStr = <T>(a: Iterable<T>): T[] => [...new Set(a)];

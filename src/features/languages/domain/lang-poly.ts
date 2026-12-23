/**
 * P6 — the polyglot layer (engine/langcore.js §P6, lines ~2836–3315; docs/LANGUAGES.md §6.6, §7.5, §9): parallel sentences,
 * bridges, comparison statements, polyglot exercises, interleaved sessions. The section is ported here piece by piece; the
 * core already needs the meaning key of a sentence (facades keep it) and the seeded random source.
 */
import { nfc } from './lang-basics.ts';
import type { Rng } from './lang-types.ts';

/** A small seeded random generator: the plan of a day stays the same when the home is drawn again. */
export function seeded(n: number): Rng {
  let a = n >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The marks a bracket note of a gloss carries: G gender of the person, N number of “you”, R formality. */
export interface GlossMarks {
  G?: 'F' | 'M';
  N?: 'PL' | 'DU' | 'SG';
  R?: 'INF' | 'FORM';
}

// ---- the same meaning in several languages: same frame + same gloss (bracket notes set aside, but never contradicting) ----
const CONTRACT: readonly [RegExp, string][] = [
  [/\bcan't\b/g, 'can not'],
  [/\bwon't\b/g, 'will not'],
  [/\bcannot\b/g, 'can not'],
  [/n't\b/g, ' not'],
  [/'m\b/g, ' am'],
  [/'re\b/g, ' are'],
  [/'ve\b/g, ' have'],
  [/'ll\b/g, ' will'],
  [/'d\b/g, ' would'],
  [/'s\b/g, ' is'],
];
function noteMarks(s0: string, m: GlossMarks): GlossMarks {
  const s = s0.toLowerCase();
  if (/\b(wom[ae]n|female|feminine|fem|f|girls?)\b/.test(s)) m.G = 'F';
  else if (/\b(m[ae]n|male|masculine|masc|m|boys?)\b/.test(s)) m.G = 'M';
  if (/\b(pl|plural|you all|all of you|several people|a group)\b/.test(s)) m.N = 'PL';
  else if (/\b(two|dual|both)\b/.test(s)) m.N = 'DU';
  else if (/\b(sg|singular|one person)\b/.test(s)) m.N = 'SG';
  if (/\b(informal|familiar|casual)\b/.test(s)) m.R = 'INF';
  else if (/\b(formal|polite|respectful)\b/.test(s)) m.R = 'FORM';
  return m;
}
/** A gloss → {key: the meaning folded, marks: {G: gender of the person, N: number of “you”, R: formality}} */
export function glossKey(g: unknown): { key: string; marks: GlossMarks } {
  const marks: GlossMarks = {};
  let t = nfc(g)
    .replace(/[’‘`´]/g, "'")
    .replace(/[([]([^)\]]*)[)\]]/g, (_x, inner: string) => {
      noteMarks(inner, marks);
      return ' ';
    })
    .toLowerCase();
  for (const [re, to] of CONTRACT) t = t.replace(re, to);
  return {
    key: t
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
    marks,
  };
}
/** A short stable hash of a text (cyrb53, base 36). */
export function hash36(str: string): string {
  let h1 = 0xdeadbeef,
    h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
/** The meaning key of a sentence (D19 §3: computed from the master gloss, stored as s.mk at build, kept by a facade):
 *  {k: hash of the folded gloss, G?, N?, R?: the bracket marks}. A sentence without s.mk gets it from its gloss (the master). */
export function meaningKeyOf(s: { mk?: unknown; gloss?: unknown } | null | undefined): unknown {
  if (s && s.mk && typeof s.mk === 'object') return s.mk;
  if (!s || !s.gloss) return null;
  const g = glossKey(s.gloss);
  return { k: hash36(g.key), ...g.marks };
}

/**
 * P5 — the grammar lane (engine/langcore.js §P5 and P5v, lines ~1910–2835; docs/LANGUAGES.md §6.2–§6.4, §7.3, §7.5): paradigm
 * tables, analysis, morphemes, roots and patterns, agreement, contrasts, roles, glosses, proofreading, joining, vocabulary depth.
 * Every answer comes from the course files. The section is ported here piece by piece; the core already needs which generator
 * types draw on the sentence bank and the types a function gets on top of its listed generators (§6.7).
 */
import { cellParts } from './lang-basics.ts';
import { lcX } from './lang-text.ts';
import type { Course, Generator, Lexeme } from './lang-types.ts';

/* i18n-ignore-start — tags */
export const POS_OF_TAG: Readonly<Record<string, string>> = {
  N: 'NOUN',
  V: 'VERB',
  ADJ: 'ADJ',
  DET: 'DET',
  PRON: 'PRON',
  NUM: 'NUM',
  ADP: 'ADP',
  PART: 'PART',
  ADV: 'ADV',
  CLF: 'CLF',
};
/* i18n-ignore-end */
/** The generator types that draw on the sentence bank. */
export const BANK_TYPES: ReadonlySet<string> = new Set([
  'sentence_meaning',
  'build_sentence',
  'word_order',
  'transform',
  'agree',
  'contrast',
  'parse',
  'gloss',
  'proofread',
  'combine',
  'morph_build',
]);
export const P5_TYPES = [
  'paradigm',
  'analyze',
  'morph_build',
  'root_pattern',
  'agree',
  'contrast',
  'parse',
  'gloss',
  'proofread',
  'combine',
];

/* root_pattern: root × pattern → word; word → root; word → pattern (Arabic and Hebrew; verbs: the verb form / binyan) */
export const rootOf = (x: Lexeme): string | null => (typeof x.root === 'string' && x.root.trim() ? x.root : null);
export const patternOf = (x: Lexeme): string | null =>
  typeof x.pattern === 'string' && x.pattern.trim()
    ? x.pattern
    : typeof x.verbForm === 'string'
      ? lcX('lc.expl.verbFormN', { form: x.verbForm })
      : typeof x.binyan === 'string'
        ? x.binyan
        : null;

/** The P5 types a function gets on top of its listed generators where its data allows (§6.7 “offered automatically”). */
export function autoGenerators(C: Course, code: string, fid: string, have: readonly Generator[] = []): Generator[] {
  const X = C.lang[code],
    g = X?.grammar[fid],
    fn = C.functions[fid] || { id: fid };
  if (!X || !g || g.status === 'absent' || fn.category === 'overview') return [];
  const types = new Set(have.map(x => x.type)),
    out: Generator[] = [];
  const byPos: Record<string, string[]> = {};
  for (const c of g.paradigmCells || []) {
    const pos = POS_OF_TAG[String(cellParts(c)[0])];
    if (pos) (byPos[pos] = byPos[pos] || []).push(c);
  }
  for (const [pos, cells] of Object.entries(byPos)) {
    if (!types.has('paradigm')) out.push({ type: 'paradigm', pos, cells, auto: true });
    if (!types.has('analyze')) out.push({ type: 'analyze', pos, cells, auto: true });
  }
  if (X.sentences.some(s => (s.functions || []).includes(fid)))
    for (const t of ['agree', 'contrast', 'parse', 'gloss', 'proofread', 'combine', 'morph_build'])
      if (!types.has(t)) out.push({ type: t, auto: true });
  if (
    /root|pattern|derivation|word\.formation/.test(fid) &&
    !types.has('root_pattern') &&
    Object.values(X.lex).some(x => rootOf(x) && patternOf(x))
  )
    out.push({ type: 'root_pattern', auto: true });
  return out;
}

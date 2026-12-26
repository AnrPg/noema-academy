/**
 * The runs of Hebrew, Arabic or Chinese script inside a text of the explanation language (formerly engine/lang/45_grammar.js
 * wordsIn): one rule for every part of the course that draws such a text (exercises.ts richIn, polyprod-text.ts mixed,
 * words-notes.ts rich).
 */
const HE = '\u0590-\u05FF\uFB1D-\uFB4F',
  AR = '\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF',
  ZH = '\u3400-\u9FFF\uF900-\uFAFF\u3000-\u303F\uFF00-\uFFEF';
/** a run: letters of one script, with the spaces between them (Chinese has none) */
const RUNS = new RegExp(`([${HE}]+(?:[\\s${HE}]*[${HE}])?|[${AR}]+(?:[\\s${AR}]*[${AR}])?|[${ZH}]+)`, 'g');
const IS_HE = new RegExp(`[${HE}]`),
  IS_AR = new RegExp(`[${AR}]`);

/** The language of a run's script. */
export type RunLang = 'he' | 'ar' | 'zh';
/** A piece of a mixed text: plain text, or a run of a course script with its language. */
export type ScriptPiece = string | { readonly run: string; readonly lang: RunLang };

/** A text cut into its plain parts and its runs of Hebrew, Arabic or Chinese script. */
export function scriptRuns(text: unknown): ScriptPiece[] {
  const s = typeof text === 'string' ? text : typeof text === 'number' ? String(text) : '',
    out: ScriptPiece[] = [];
  let last = 0;
  for (const m of s.matchAll(RUNS)) {
    const run = m[0],
      at = m.index;
    if (at > last) out.push(s.slice(last, at));
    out.push({ run, lang: IS_HE.test(run) ? 'he' : IS_AR.test(run) ? 'ar' : 'zh' });
    last = at + run.length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

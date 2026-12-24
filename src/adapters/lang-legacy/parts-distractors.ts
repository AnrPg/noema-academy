/**
 * 🔁 principal parts: wrong options that do not give the answer away (formerly engine/lang/99_qa.js qaPartsDistractors).
 * German forms built from the same word first (der / die / das + noun, the plural and genitive patterns, du / er forms),
 * then the word's other principal parts, then the same part of other words.
 */
import type { PartsPoolEntry } from './drills.ts';
import type { LegacyLangRuntime } from './runtime.ts';

/** parts (ids) whose values are forms of the word itself (langcore principalParts' ids, compared) */
// i18n-ignore-start (langcore's part ids, compared)
const FORM = ['plural', 'feminine', 'feminine plural', 'with the article', 'counted plural', 'one (unit noun)', 'collective'];
const UML: Readonly<Record<string, string>> = { au: 'äu', a: 'ä', o: 'ö', u: 'ü', Au: 'Äu', A: 'Ä', O: 'Ö', U: 'Ü' };
// i18n-ignore-end

/** The last a / o / u / au of a German word with its umlaut. */
const umlaut = (w: string): string => w.replace(/(au|a|o|u)(?=[^aou]*$)/i, x => UML[x] ?? x);

/** Forms a German learner might mistake for this part (none for another language). */
function madeUp(c: string, lem: string, label: string, val: string): string[] {
  if (c !== 'de') return [];
  const noun = val.replace(/^(der|die|das|des|dem|den) /, ''),
    stem = lem.replace(/e?n$/, '');
  // i18n-ignore-start (German forms)
  if (label === 'article') return ['der', 'die', 'das'].map(a => a + ' ' + noun);
  if (label === 'plural')
    return [lem, lem + 'e', lem + 'en', lem + 'n', lem + 'er', lem + 's', umlaut(lem) + 'e', umlaut(lem) + 'er', umlaut(lem)].map(
      x => 'die ' + x,
    );
  if (label === 'genitive') return ['des ' + lem + 's', 'des ' + lem + 'es', 'des ' + lem + 'en', 'des ' + lem, 'der ' + lem];
  if (label === 'er/sie/es') return [stem + 't', stem + 'et', umlaut(stem) + 't', lem];
  if (label === 'du') return [stem + 'st', stem + 'est', umlaut(stem) + 'st', lem];
  // i18n-ignore-end
  return [];
}

/** Up to three wrong answers for a principal part: label = the part's stable id, val = the right value, pool = the values
    the same part takes among the words met. */
export function partsDistractors(
  rt: Pick<LegacyLangRuntime, 'LX' | 'shuffle'>,
  c: string,
  p: PartsPoolEntry,
  label: string,
  val: string,
  pool: ReadonlySet<string> | undefined,
): string[] {
  const lem = rt.LX(c).lex[p.id]?.lemma ?? '';
  const made = madeUp(c, lem, label, val);
  const own = FORM.includes(label)
    ? p.parts
        .filter(q => q[2] !== label && FORM.includes(q[2]))
        .map(([, x]) => x)
        .filter(x => x !== lem)
    : [];
  const closed = c === 'de' && label === 'article'; // der / die / das: two wrong ones, nothing else
  const seen = new Set([val]),
    out: string[] = [];
  for (const x of [...rt.shuffle(made), ...(closed ? [] : [...rt.shuffle(own), ...rt.shuffle([...(pool ?? [])])])])
    if (x && !seen.has(x) && out.length < 3) {
      seen.add(x);
      out.push(x);
    }
  return out;
}

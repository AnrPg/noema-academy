/**
 * The institution's own words inside the area's sentences (docs/adr/073), the parts that need no Lit (unit tests).
 */

/** two forms of one noun: the same word, or the same stem in another case ("подразделения", "подразделение") */
function sameNoun(a: string, b: string): boolean {
  const x = a.toLocaleLowerCase();
  const y = b.toLocaleLowerCase();
  if (x === y) return true;
  const short = Math.min(x.length, y.length);
  if (short < 4 || Math.abs(x.length - y.length) > 3) return false;
  let i = 0;
  while (i < short && x[i] === y[i]) i++;
  return i >= short - 1;
}

/**
 * Phase-4 review round 2 S3-R2-10: a message names a generic noun with the institution's word for it in brackets
 * ("jede andere Einheit ({unitWord})"), which reads "Einheit (Einheit)" while the institution keeps the default word.
 * The bracket goes when it only repeats the noun before it; a word of the institution's own stays.
 */
export function undouble(text: string): string {
  return text.replace(/(\p{L}[\p{L}\p{M}'’-]*)\s\((\p{L}[\p{L}\p{M}'’-]*)\)/gu, (all, a: string, b: string) => (sameNoun(a, b) ? a : all));
}

/** the word with its first letter capitalised, for the start of a sentence (S3-R2-10: "Classe sans nom", not "classe …") */
export function initialCap(word: string, locale?: string): string {
  const first = word.charAt(0);
  return first ? first.toLocaleUpperCase(locale) + word.slice(1) : word;
}

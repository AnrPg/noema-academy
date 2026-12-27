/**
 * Children's sign-in cards (plan S1-SSO, docs/adr/079), pure: a class's sign-in code, a picture code, a QR card's secret
 * and the name on a card, each from random bytes the caller gives (so tests are reproducible).
 *
 *  · A class's code: 8 characters of the invitation's alphabet (no look-alike characters), unbiased.
 *  · A picture code: `n` pictures of PICTURES in order (repeats allowed: 16^4 = 65 536 codes of four); a guess is
 *    worth little because each address may try only four codes on a card, and wrong codes from three addresses lock it
 *    and many addresses' tries pause the class's page (CHILD_LIMITS).
 *  · A QR card's secret: 16 random bytes as base64url (22 characters, 128 bits): it alone signs the child in.
 *  · The name on a card: a first name and the family name's initial ("Lena K."), never more than CHILD_LIMITS.maxCardName.
 */
import { toBase64 } from '../../../kernel/bytes.ts';
import { CHILD_LIMITS, PICTURES, type Picture } from '../../../contracts/sso.ts';
import { INVITE_ALPHABET } from '../../../contracts/enrolment.ts';

export type Random = (n: number) => Uint8Array;

/** A class's sign-in code. */
export function newClassCode(random: Random): string {
  const limit = 256 - (256 % INVITE_ALPHABET.length);
  let out = '';
  while (out.length < 8)
    for (const b of random(16)) {
      if (b >= limit) continue;
      out += INVITE_ALPHABET[b % INVITE_ALPHABET.length] ?? '';
      if (out.length === 8) break;
    }
  return out;
}

/** A picture code of `n` pictures (indexes into PICTURES). */
export function newPictures(random: Random, n: number = CHILD_LIMITS.defaultPictures): number[] {
  const count = Math.min(CHILD_LIMITS.maxPictures, Math.max(CHILD_LIMITS.minPictures, Math.trunc(n)));
  return [...random(count)].map(b => b % PICTURES.length);
}

/** A QR card's secret: base64url of 16 random bytes. */
export const newQrSecret = (random: Random): string => toBase64(random(16)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** The pictures' names of a code, in order. */
export const pictureNames = (code: readonly number[]): Picture[] => code.map(i => PICTURES[i] ?? PICTURES[0]);

/** A code given by the pictures' names (null: a name that is not a picture). */
export function picturesOf(names: readonly string[]): number[] | null {
  const out: number[] = [];
  for (const n of names) {
    const i = (PICTURES as readonly string[]).indexOf(n);
    if (i < 0) return null;
    out.push(i);
  }
  return out;
}

/** A text's letters as a reader sees them (grapheme clusters: an accented letter or an emoji is one). */
const letters = (s: string): string[] => Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s), x => x.segment);

/** The name on a card from a given and a family name: "Lena K." (null: no name at all). */
export function cardNameOf(given: string, family: string): string | null {
  const g = given.replace(/\s+/g, ' ').trim();
  const f = family.replace(/\s+/g, ' ').trim();
  const name = g ? (f ? `${g} ${letters(f)[0] ?? ''}.` : g) : f;
  if (!name) return null;
  return letters(name).slice(0, CHILD_LIMITS.maxCardName).join('').trim() || null;
}

/** A name given for a card, cleaned (null: empty or too long). */
export function cleanCardName(raw: string): string | null {
  const n = raw.replace(/\s+/g, ' ').trim();
  return n && letters(n).length <= CHILD_LIMITS.maxCardName ? n : null;
}

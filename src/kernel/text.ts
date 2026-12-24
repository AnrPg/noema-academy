/** Text of values whose type is not known (thrown things, JSON from outside, a message's parameters). */

/**
 * Any value as text, exactly as `String(x)` renders it: a string as it is, numbers and booleans in their usual form, an
 * array joined by commas, an object by its own `toString` (an Error's "Name: message", a URL's address, a plain object's
 * "[object Object]"). For the places that must show an unknown value whatever it is.
 */
export function textOf(x: unknown): string {
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- the value's kind is unknown by design: String()'s own rendering (an object's toString included) is the text wanted
  return String(x);
}

/** A value as text, as the older code read it: '' for null or undefined, JSON for an object (the Roadmaps' records and the
    older scripts' answers). */
export const asText = (x: unknown): string => {
  if (typeof x === 'string') return x;
  if (x == null) return '';
  if (typeof x === 'number' || typeof x === 'boolean' || typeof x === 'bigint') return x.toString();
  return typeof x === 'object' ? JSON.stringify(x) : ''; // a function or a symbol: no text
};

/** Lower-case latin letters and digits joined by "-", at most 30 (accents dropped; may be empty): ids of profiles and packs. */
export const slugify = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30);

/* noema-academy — the learner's words of the Roadmaps' services (jobs, sharing, import, From your sources): a key of
   i18n/roadmaps (docs/i18n.md) and its parameters. The app hands its I18n port's `t`; without one (the connector, a node
   tool) a service falls back to its own English table, else the key — nothing the connector says to Claude needs these
   words: the tasks, their checks and their errors for Claude are English in the code. */

export type TextParams = Readonly<Record<string, string | number | boolean | null | undefined>>;
/** The words for a key of i18n/roadmaps. */
export type Translate = (key: string, params?: TextParams) => string;

const show = (v: string | number | boolean | null | undefined): string => (v == null ? '' : String(v));

/** The English table's text with its parameters put in: `{x}`, `{x, number}` and `{x, plural, one {# a} other {# b}}` (the only
    forms the fallback tables use). A key the table lacks is the key itself. */
export function fallbackText(table: Readonly<Record<string, string>>): Translate {
  return (key, p = {}) =>
    (table[key] ?? key)
      .replace(/\{(\w+), plural, one \{# ([^}]*)\} other \{# ([^}]*)\}\}/g, (_m, x: string, one: string, other: string) => {
        const v = p[x];
        return `${show(v)} ${Number(v) === 1 ? one : other}`;
      })
      .replace(/\{(\w+)(?:, number)?\}/g, (m, x: string) => {
        const v = p[x];
        return v != null ? String(v) : m;
      });
}

/** The given translator, else the fallback table. */
export const textsOr = (t: Translate | undefined, table: Readonly<Record<string, string>> = {}): Translate => t ?? fallbackText(table);

/** A value as text, as the older code read it: '' for null or undefined, JSON for an object. */
export const asText = (x: unknown): string => {
  if (typeof x === 'string') return x;
  if (x == null) return '';
  if (typeof x === 'number' || typeof x === 'boolean' || typeof x === 'bigint') return x.toString();
  return typeof x === 'object' ? JSON.stringify(x) : ''; // a function or a symbol: no text
};
/** A copy of a record without some of its keys. */
export function without<T extends object, K extends keyof T>(o: T, ...keys: readonly K[]): Omit<T, K> {
  const drop = new Set<PropertyKey>(keys);
  return Object.fromEntries(Object.entries(o).filter(([k]) => !drop.has(k))) as Omit<T, K>;
}

/**
 * The catalogue's names of the pedagogy terms the training screens cite (UI-6): pedagogy.get_term, read once per term
 * and client for every screen (the home's, the advisor's, the insights' and the simulations' debriefs alike), in the
 * interface's language, else English; until a name is read, or when the catalogue has none, the id's words stand in.
 *  · termNames / termsNamed — a term's names, or many terms' at once, for a screen that reads them with its data;
 *  · TermNames — the names of the terms a screen cites as it draws, asked as they appear and drawn when they arrive,
 *    with the terms as links to the catalogue.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { InstScreen } from '../../../ui/screens/inst/kit.ts';

/** a name in the catalogue's languages */
export type Names = Readonly<Record<string, string | undefined>> & { readonly en: string };

/** a name in the interface language, else English, else `fallback` (the term's id) */
export const nameIn = (n: Names | null | undefined, locale: string, fallback: string): string => {
  if (!n) return fallback;
  return n[locale.slice(0, 2)] ?? n.en;
};

const TERMS = new WeakMap<object, Map<string, Promise<Names | null>>>();

/** the catalogue's names of a term (null: not there, or not read: the screen shows its id) */
export function termNames(ctx: Pick<InstContext, 'ops'>, term: string): Promise<Names | null> {
  let m = TERMS.get(ctx.ops);
  if (!m) TERMS.set(ctx.ops, (m = new Map<string, Promise<Names | null>>()));
  let p = m.get(term);
  if (!p) {
    const mine = m;
    p = ctx.ops.pedagogyGetTerm({ term }).then(
      r => r.term.name as Names,
      () => {
        mine.delete(term);
        return null;
      },
    );
    m.set(term, p);
  }
  return p;
}

/** the names of many terms at once, by id */
export async function termsNamed(ctx: Pick<InstContext, 'ops'>, terms: Iterable<string>): Promise<ReadonlyMap<string, Names | null>> {
  const ids = [...new Set(terms)];
  const names = await Promise.all(ids.map(t => termNames(ctx, t)));
  return new Map(ids.map((t, i) => [t, names[i] ?? null]));
}

/** the words of a catalogue term's id, while its name is not read (error-analysis → error analysis) */
const idWords = (id: string): string => id.replace(/-/g, ' ');

/** the names of the catalogue's terms a screen cites, read once each (termNames) and drawn when they arrive */
export class TermNames {
  #names = new Map<string, string>();
  #asked = new Set<string>();
  #host: InstScreen;
  constructor(host: InstScreen) {
    this.#host = host;
  }
  /** reads the names not read yet, in the interface's language */
  load(c: InstContext, ids: readonly string[], locale: string): void {
    const todo = [...new Set(ids)].filter(id => !this.#asked.has(id));
    if (!todo.length) return;
    for (const id of todo) this.#asked.add(id);
    void termsNamed(c, todo).then(names => {
      for (const [id, n] of names) if (n) this.#names.set(id, nameIn(n, locale, idWords(id)));
      this.#host.requestUpdate();
    });
  }
  name(id: string): string {
    return this.#names.get(id) ?? idWords(id);
  }
  /** the terms as links to the catalogue */
  links(c: InstContext, ids: readonly string[]): TemplateResult | typeof nothing {
    if (!ids.length) return nothing;
    return html`<span class="t6-terms"
      >${[...new Set(ids)].map(id => html`<a href=${c.href('catalog.term', { term: id })} class="t6-term">${this.name(id)}</a>`)}</span
    >`;
  }
}

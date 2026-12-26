/**
 * What the screens of phase 6's training home, advisor, reflection, insights, progress and badges share (UI-6, docs/adr/099,
 * 100): the catalogue's names of terms (pedagogy.get_term, read once per term and client), a small "View" switch between
 * two layouts of one screen (no memory: no other screen keeps one), and their sheet (./inst-home-css.ts), adopted once.
 */
import { html, type TemplateResult } from 'lit';
import { adoptInstCss } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { TrainScreen } from './inst-base.ts';
import type { LaterStore } from './model.ts';
import { HOME6_CSS } from './inst-home-css.ts';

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

/** a "View" switch: one button per layout, the one shown pressed */
export function viewSwitch<V extends string>(
  label: string,
  views: readonly (readonly [V, string])[],
  current: V,
  choose: (v: V) => void,
): TemplateResult {
  return html`<div class="it6-views" role="group" aria-label=${label}>
    <span class="ia-muted" aria-hidden="true">${label}</span>
    ${views.map(
      ([v, words]) =>
        html`<button
          type="button"
          class="ia-btn it-sm"
          data-view=${v}
          aria-pressed=${v === current ? 'true' : 'false'}
          @click=${() => {
            choose(v);
          }}
        >
          ${words}
        </button>`,
    )}
  </div>`;
}

/** a training screen of phase 6: the training sheet and this one */
export class Train6Screen extends TrainScreen {
  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-training-6home', HOME6_CSS);
  }

  /** a date in the interface language ("26 Dec"), with the time when asked */
  protected day(iso: string, time = false): string {
    return this.i18n.format.date(
      iso,
      time ? { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' } : { day: 'numeric', month: 'short' },
    );
  }
}

/**
 * The advisor's card put off for its week ("Not now", docs/adr/099): kept on this device only, per person and tenant, as
 * the week's id; a new week brings a new card.
 */
const offKey = (person: string, tenant: string): string => `noema-inst:tdev-advisor-off:${person}:${tenant}`;
export function advisorOff(store: LaterStore | null, person: string, tenant: string, week: string): boolean {
  try {
    return store?.getItem(offKey(person, tenant)) === week;
  } catch {
    return false;
  }
}
/** false when the device could not keep it (the card shows again) */
export function putAdvisorOff(store: LaterStore | null, person: string, tenant: string, week: string | null): boolean {
  try {
    if (week === null) store?.removeItem?.(offKey(person, tenant));
    else store?.setItem(offKey(person, tenant), week);
    return !!store;
  } catch {
    return false;
  }
}

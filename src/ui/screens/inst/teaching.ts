/**
 * THE TEACHING PAGE'S TILES (docs/adr/054 §Teaching, 073): the Teaching section of a workspace opens on its overview,
 * #/inst/teaching (src/features/planning/ui/inst-teaching.ts), whose tiles each say what waits in lesson plans, the
 * pedagogy catalogue and teacher training and open their screen. A feature lists its tiles in its own module and the
 * page's list (src/features/planning/ui/inst-teaching-tiles.ts) names that module once:
 *
 *   export const CATALOG_TILES: readonly TeachingTile[] = [
 *     { id: 'catalog.terms', screen: 'catalog.home', label: 'inst.pedagogy.tile.terms', icon: 'book', order: 20, always: true,
 *       count: async ctx => (await ctx.ops.pedagogySearchTerms({ q: '' })).total },
 *   ];
 *
 * A tile shows its number (count) big and its words (label, an i18n key with {n}: its plural, never the number again —
 * phase-3 review S3-11) below; without a number, or with 0, its icon. A tile marked `always` is a section's way in and
 * stays when its number is 0 or cannot be read; any other tile of nothing is left out (as the overview's), but a tile whose
 * count failed stays, with its icon and its name, and the page says the counts could not be read, with Try again
 * (phase-3 review S3R3-05). A count is of
 * what the screen it opens shows (its query says how it opens). The server still checks every operation the screen
 * behind it calls.
 */
import type { Role } from '../../../contracts/tenancy.ts';
import type { Query } from '../../router/routes.ts';
import type { IconName } from '../../kit/icons.ts';
import type { InstContext } from './registry.ts';

export interface TeachingTile {
  /** unique, '<area>.<name>' (the area of the screen it opens) */
  readonly id: string;
  /** the screen it opens: an id of the registry (e.g. 'teach.plans'), with these parameters and query */
  readonly screen: string;
  readonly params?: Readonly<Record<string, string>>;
  readonly query?: Query;
  /** the i18n key of its words, with {n} (the number when there is one, else 0) */
  readonly label: string;
  /** a tile shown only when something waits: the i18n key of its name without a number, for when its count cannot be read (S3R3-05) */
  readonly name?: string;
  readonly icon: IconName;
  /** its place on the page: lesson plans 10–19, the catalogue 20–29, training 30–39 */
  readonly order: number;
  /** who sees it (absent: whoever opens the page) */
  readonly roles?: readonly Role[];
  /** the number on the tile; null: no number (the tile shows its icon). A failed read is no number. */
  count?(ctx: InstContext): Promise<number | null>;
  /** a section's way in: shown even when its number is 0 or unknown */
  readonly always?: true;
}

/** the tiles a person with these roles sees, in order (a tile without roles: everyone who opens the page) */
export const teachingTiles = (tiles: readonly TeachingTile[], roles: readonly Role[]): readonly TeachingTile[] =>
  tiles.filter(t => !t.roles || t.roles.some(r => roles.includes(r))).sort((a, b) => a.order - b.order);

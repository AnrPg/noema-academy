/**
 * The editor's unsaved phases, kept for the tab while the person is elsewhere in the app (round 3 S3R3-02, round 4 R4-02).
 * Two records, each `{ revision, phases }` (the revision the phases were edited on):
 *
 *  · live — the unsaved phases of the page now. Written on every edit; removed on a successful save, on Discard and on
 *    any save of the plan that took them along (never kept past them).
 *  · aside — unsaved phases made on an older revision (the plan was saved elsewhere since: the draft review, a manager,
 *    another tab), or on a plan that is no longer a draft. Set aside, never dropped silently: the person is asked once
 *    (Keep mine · Copy · Take the saved ones) and the record is removed after their choice. Edits made meanwhile are live
 *    ones and never overwrite it.
 *
 * Opening the plan: a live record of the revision read on a draft comes back as unsaved phases; any other live record
 * moves aside (replacing an older aside record: the newer work wins). A record that cannot be read is removed.
 * No DOM and no Lit here, so the state machine is unit-tested (kept-phases.test.ts).
 */

/** the storage the records live in (sessionStorage in the browser) */
export interface KeptStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** unsaved phases with the revision they were edited on */
export interface Kept<P> {
  readonly revision: number;
  readonly phases: P[];
}

/** what opening a plan finds: unsaved phases that come back as they were, and phases set aside with a question */
export interface Opened<P> {
  readonly restored: P[] | null;
  readonly aside: Kept<P> | null;
}

/** the key of the set-aside record, next to the live one */
export const asideKey = (liveKey: string): string => `${liveKey}:aside`;

/** a phase's minutes as stored (JSON keeps NaN as null): a number, or NaN for a value still being typed */
const minutesOf = <P extends { minutes: number }>(ph: P): P => ({ ...ph, minutes: typeof ph.minutes === 'number' ? ph.minutes : NaN });

/** a record read back, or null (absent); throws on one that cannot be read */
function parse<P extends { minutes: number }>(raw: string | null): Kept<P> | null {
  if (!raw) return null;
  const v = JSON.parse(raw) as { revision?: unknown; phases?: unknown };
  if (typeof v.revision !== 'number' || !Array.isArray(v.phases)) throw new Error('not kept phases');
  return { revision: v.revision, phases: (v.phases as P[]).map(minutesOf) };
}

function read<P extends { minutes: number }>(store: KeptStore, key: string): Kept<P> | null {
  try {
    return parse<P>(store.getItem(key));
  } catch {
    store.removeItem(key);
    return null;
  }
}

/** opens the plan (`revision`, `draft`): the live record comes back, or moves aside; the aside record is offered */
export function openKept<P extends { minutes: number }>(
  store: KeptStore,
  key: string,
  plan: { readonly revision: number; readonly draft: boolean },
): Opened<P> {
  const live = read<P>(store, key);
  let aside = read<P>(store, asideKey(key));
  let restored: P[] | null = null;
  if (live) {
    if (live.revision === plan.revision && plan.draft) restored = live.phases;
    else {
      aside = live;
      store.setItem(asideKey(key), JSON.stringify(live));
      store.removeItem(key);
    }
  }
  return { restored, aside };
}

/** keeps the live unsaved phases (edited on `revision`), or with null forgets them; the aside record is not touched */
export function keepLive(store: KeptStore, key: string, revision: number, phases: readonly unknown[] | null): void {
  if (phases) store.setItem(key, JSON.stringify({ revision, phases }));
  else store.removeItem(key);
}

/** the person answered the question about the phases set aside (Keep mine, Copy, Take the saved ones): asked once */
export function forgetAside(store: KeptStore, key: string): void {
  store.removeItem(asideKey(key));
}

/**
 * #/playground, the code workshop (docs/INTERACTIVE_CODE.md "The code workshop", docs/UI_MAP.md "Code workshop"): a page of the frame and its
 * Workshop tab (the rail and the bottom bar, before Progress) for the learners it makes sense for, and "Open in workshop" from a
 * code@1 activity (NoemaShell.workshop.open, which the activity core's RuntimeHost.openWorkshop calls). Its code is the lazy piece
 * build/workshop.js (src/composition/workshop-piece.ts), run on the first visit. The projects live in the account's store, one
 * key per project (noema1:<account>:a:workshop.p.<id>, src/composition/workshop-store.ts), so the backups and the sync carry them.
 *
 * Who sees the tab (src/features/workshop/domain/projects.ts workshopEligible): Settings › What I learn › Code workshop forces it
 * on or off; otherwise a learner who studies a subject with a code@1 activity (the activity core notes each subject whose pack
 * has one: NoemaShell.workshop.noteCode) or a subject of a programming, computer-science or data field (noted when it is the open
 * subject or a recent place), for as long as that subject is not hidden or removed; or who already has projects. The noted
 * subjects are one record, { id: why } (a:workshop.met), which the sync merges entry by entry.
 */
import {
  isCodeField,
  parseMet,
  workshopEligible,
  type ActivityFiles,
  type EligibleWhy,
  type MetWhy,
} from '../../features/workshop/domain/projects.ts';
import { pieceLoader } from '../pieces.ts';
import type { WorkshopPiece } from '../workshop-piece.ts';
import type { WorkshopScreen } from '../workshop-screen.ts';
import { projectIds, type WorkshopKv } from '../workshop-store.ts';
import { h, type MenuEntry } from './dom.ts';
import type { Chrome, Recent } from './host.ts';

/** what the page needs of the frame */
export interface WorkshopShell {
  registerPage(key: string, fn: (args: readonly string[]) => unknown): void;
  registerTab(f: () => { key: string; href: string; icon: string; label: string; title: string } | null): void;
  page(c: Chrome, ...kids: Node[]): HTMLElement;
  drawTabs(): void;
  recent(): Recent[];
  go(hash: string): void;
  menuButton(items: () => readonly MenuEntry[], o: { label?: string; cls?: string }): HTMLElement;
}
/** what the page needs of the app */
export interface WorkshopApp {
  /** the account's store (Noema.kv) */
  readonly kv: {
    get(key: string): string | null;
    set(key: string, value: unknown): boolean;
    del(key: string): void;
    accountKey(name: string): string;
    /** a write to this key would be refused: the account is in use on another device, or was just restored (AccountKv) */
    paused?(key: string): boolean;
  };
  readonly config: Readonly<Record<string, unknown>>;
  readonly registry: { readonly subjects?: readonly unknown[] };
  readonly subject?: unknown;
  readonly account?: { readonly id?: string } | null;
  /** the account's settings (Settings › What I learn › Code workshop is settings.workshop: 'on' · 'off' · missing = automatic) */
  settings(): Readonly<Record<string, unknown>>;
}
/** NoemaShell.workshop: what the activity core and the settings use */
export interface WorkshopDoor {
  /** the workshop is in this app (the frame; not the classic screens) */
  available(): boolean;
  /** "Open in workshop" from a code@1 activity: its project (made from its files the first time), and the way back */
  open(a: Omit<ActivityFiles, 'back' | 'subjectId'> & { back?: string; subjectId?: string | null }): void;
  /** a subject whose pack has a code@1 activity (the activity core tells it when the pack loads) */
  noteCode(subjectId: string | null | undefined): void;
  /** why the tab shows now, or null */
  eligible(): EligibleWhy | null;
  /** the tab again (after Settings changed the switch) */
  redraw(): void;
}

interface PageWindow {
  /** the device's store (src/adapters/browser/storage.ts): the keys of an account, and this device's own values */
  NoemaCore?: {
    i18nRuntime?: {
      t(key: string, vars?: Record<string, unknown>): string;
      fmt?: { number(n: number, o?: Intl.NumberFormatOptions): string };
    };
    storage?: {
      kv?: { get(k: string): string | null; set(k: string, v: string): boolean; delete(k: string): void; keys(p?: string): string[] };
      /** the keys another tab changed (the device store's mirror, src/composition/bridge.ts) */
      onChange?(f: (keys: readonly string[]) => void): () => void;
    };
  };
  /** the learner's subjects now (engine/app/library.js subjectsFor: the hidden ones flagged) */
  Noema?: { subjectsFor?(acc: string): Promise<readonly unknown[]> };
}
const W = (): PageWindow => globalThis as unknown as PageWindow;
const tE = (k: string, v?: Record<string, unknown>): string => W().NoemaCore?.i18nRuntime?.t(k, v) ?? k.split('.').pop() ?? k;
type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => v != null && typeof v === 'object' && !Array.isArray(v);
const onPlayground = (): boolean => /^#\/playground(?:[/?]|$)/.test(location.hash);

/** the account's store as the workshop uses it: Noema.kv for what syncs, the device's store for the keys and this device's own
    values (meta:…, never synced) */
function workshopKv(kv: WorkshopApp['kv']): WorkshopKv {
  const dev = (): NonNullable<NonNullable<PageWindow['NoemaCore']>['storage']>['kv'] => W().NoemaCore?.storage?.kv;
  const meta = (name: string): string => kv.accountKey('').replace(/:a:$/, ':meta:') + name;
  return {
    get: key => kv.get(key),
    set: (key, v) => kv.set(key, v),
    del: key => {
      kv.del(key);
    },
    accountKey: name => kv.accountKey(name),
    keys: prefix => dev()?.keys(prefix) ?? [],
    local(name, value) {
      const d = dev();
      if (value === null) d?.delete(meta(name));
      else if (value !== undefined) d?.set(meta(name), value);
      return d?.get(meta(name)) ?? null;
    },
    paused: key => kv.paused?.(key) ?? false,
    // what changed elsewhere: a pull of the sync (src/composition/sync.ts noema:remote, full device keys), another tab (the store's
    // mirror; localStorage's storage event where the account's keys live there)
    watch(f) {
      const remote = (e: Event): void => {
        const keys = (e as CustomEvent<{ keys?: unknown } | null>).detail?.keys;
        if (Array.isArray(keys)) f(keys.filter((x): x is string => typeof x === 'string'));
      };
      const storage = (e: StorageEvent): void => {
        if (e.key) f([e.key]);
      };
      addEventListener('noema:remote', remote);
      addEventListener('storage', storage);
      const off = W().NoemaCore?.storage?.onChange?.(keys => {
        f(keys);
      });
      return () => {
        removeEventListener('noema:remote', remote);
        removeEventListener('storage', storage);
        off?.();
      };
    },
  };
}

/** #/playground in the frame, its tab, and NoemaShell.workshop */
export function registerWorkshopPage(shell: WorkshopShell, app: WorkshopApp, script: string | undefined): WorkshopDoor {
  const loadPiece = pieceLoader<WorkshopPiece>(script, 'workshop', '__noemaWorkshopPiece');
  // build/workshop.js reads the code@1 runners from build/runtimes.js (RUNTIMES_SHARED), so that piece loads first
  const load = async (): Promise<WorkshopPiece> => {
    const rt = (globalThis as { NoemaCore?: { runtimes?: { load(id: string): Promise<unknown> } } }).NoemaCore?.runtimes;
    if (rt) await rt.load('code@1');
    return loadPiece();
  };
  const wkv = workshopKv(app.kv);
  const metKey = (): string => app.kv.accountKey('workshop.met');
  const OLD_CODE = 'workshop.code'; // an older version's list of subjects with a code@1 activity
  const met = (): Record<string, MetWhy> => {
    const read = (key: string): unknown => {
      try {
        return JSON.parse(app.kv.get(key) ?? 'null') as unknown;
      } catch {
        return null;
      }
    };
    return { ...parseMet(read(app.kv.accountKey(OLD_CODE))), ...parseMet(read(metKey())) };
  };
  /** notes a subject (a record: the sync keeps the entries of both devices) */
  const note = (id: string, why: MetWhy): void => {
    const have = met();
    if (have[id] === 'activity' || have[id] === why) return;
    const next = Object.fromEntries(Object.entries({ ...have, [id]: why }).slice(-200));
    if (app.kv.set(metKey(), JSON.stringify(next))) app.kv.del(app.kv.accountKey(OLD_CODE));
  };
  /** the learner's subjects now (not hidden, not removed), as engine/app/library.js last told; null until it has */
  let mine: Set<string> | null = null,
    mineOf = '',
    asking = false,
    askedAt = 0;
  const refreshMine = (): void => {
    const acc = app.account?.id;
    if (acc !== mineOf) {
      mine = null; // another account: its own subjects
      mineOf = acc ?? '';
      askedAt = 0;
    }
    const ask = acc && !asking && Date.now() - askedAt > 15_000 ? W().Noema?.subjectsFor?.(acc) : undefined;
    if (!ask) return;
    asking = true;
    askedAt = Date.now();
    ask
      .then(list => {
        if (acc !== mineOf) return;
        const ids = new Set(list.filter((s): s is Obj => isObj(s) && s.hidden !== true).map(s => String(s.id)));
        const changed = !mine || ids.size !== mine.size || [...ids].some(id => !mine?.has(id));
        mine = ids;
        if (changed) recheck();
      })
      .catch(() => undefined)
      .finally(() => {
        asking = false;
      });
  };
  const hiddenNow = (): Set<string> => {
    const h = app.settings()['hiddenSubjects'];
    return new Set(Array.isArray(h) ? h.filter((x): x is string => typeof x === 'string') : []);
  };
  const info = (id: string): { group?: string | null; code?: boolean } | null => {
    const fromReg = (app.registry.subjects ?? []).find((s): s is Obj => isObj(s) && s.id === id);
    const open = isObj(app.subject) && app.subject.id === id ? app.subject : null;
    const s = fromReg ?? open;
    if (!s) return null;
    const f = isObj(s.features) ? s.features : {};
    return { group: typeof s.group === 'string' ? s.group : null, code: f.code === true };
  };
  /** the open subject and the recent places of a programming or data field are noted (they count until hidden or removed) */
  const noteFields = (): void => {
    if (!app.account?.id) return;
    const open = isObj(app.subject) && typeof app.subject.id === 'string' ? [app.subject.id] : [];
    for (const id of new Set([...open, ...shell.recent().map(r => r.subj)])) if (id && isCodeField(info(id))) note(id, 'field');
  };
  const eligible = (): EligibleWhy | null => {
    if (!app.account?.id) return null;
    const hidden = hiddenNow();
    return workshopEligible({
      override: app.settings()['workshop'],
      met: met(),
      current: id => !hidden.has(id) && (!mine || mine.has(id) || (isObj(app.subject) && app.subject.id === id)),
      projects: projectIds(wkv).length,
    });
  };
  const available = (): boolean => app.config['shell'] !== false;
  let shown: boolean | null = null;
  /** draws the tabs again when the answer changed (a subject opened, a project made, the switch moved) */
  const recheck = (): void => {
    noteFields();
    const now = available() && !!eligible();
    if (now !== shown) {
      shown = now;
      shell.drawTabs();
    }
  };
  shell.registerTab(() => {
    refreshMine();
    shown = available() && !!eligible();
    return shown
      ? { key: 'workshop', href: '#/playground', icon: 'code', label: tE('engine.workshop.tab'), title: tE('engine.workshop.tabTip') }
      : null;
  });

  let screen: WorkshopScreen | null = null,
    pending: ActivityFiles | null = null,
    watching = false;
  const watch = (): void => {
    if (watching) return;
    watching = true;
    window.addEventListener('hashchange', () => {
      if (!onPlayground()) {
        // "Open in workshop" belongs to the navigation it started: leaving before the page drew it drops it (review X10)
        pending = null;
        if (screen) {
          screen.destroy();
          screen = null;
        }
      }
      recheck();
    });
  };
  watch();

  async function draw(box: HTMLElement): Promise<void> {
    if (screen) {
      box.replaceChildren(screen.el);
      if (pending) screen.openActivity(pending);
      pending = null;
      return;
    }
    box.replaceChildren(h('p', { class: 'muted' }, tE('engine.workshop.loading')));
    let piece: WorkshopPiece;
    try {
      piece = await load();
    } catch (e) {
      console.warn('[noema] workshop', e); // i18n-ignore (a console line)
      pending = null; // not kept for a later visit (review X10)
      const again = h('button', { type: 'button', class: 'btn small ws-retry' }, tE('engine.workshop.retry'));
      again.addEventListener('click', () => {
        void draw(box);
      });
      box.replaceChildren(h('div', { class: 'ws-failed', role: 'alert' }, h('p', {}, tE('engine.workshop.loadFailed')), again));
      return;
    }
    if (!onPlayground() || !box.isConnected) {
      pending = null;
      return;
    }
    screen ??= piece.mount({
      kv: wkv,
      t: tE,
      num: n => W().NoemaCore?.i18nRuntime?.fmt?.number(n) ?? String(n),
      now: () => Date.now(),
      menuButton: (items, o) => shell.menuButton(items, o),
      go: hash => {
        shell.go(hash);
      },
      changed: recheck,
    });
    box.replaceChildren(screen.el);
    if (pending) screen.openActivity(pending);
    pending = null;
    recheck();
  }

  shell.registerPage('playground', () => {
    const title = tE('engine.workshop.title');
    // reading: the landscape behind the page is dimmed; the tutor's character keeps to its small face here by the page's own
    // rule (src/features/workshop/ui/workshop.css), so it does not cover the examples, the editor or Run
    void draw(shell.page({ tab: 'workshop', crumbs: [[title]], cls: 'ns-workshop', reading: true }));
  });

  return {
    available,
    open(a) {
      if (!available()) return;
      pending = { ...a, back: a.back ?? location.hash, subjectId: a.subjectId ?? null };
      if (onPlayground() && screen) {
        screen.openActivity(pending);
        pending = null;
      } else shell.go('#/playground');
    },
    noteCode(id) {
      if (!id || !app.account?.id) return;
      note(id, 'activity');
      recheck();
    },
    eligible,
    redraw: recheck,
  };
}

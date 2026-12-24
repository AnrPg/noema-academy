/**
 * #/playground, the code workshop (docs/INTERACTIVE_CODE.md "The code workshop", docs/UI_MAP.md "Code workshop"): a page of the frame and its
 * Workshop tab (the rail and the bottom bar, before Progress) for the learners it makes sense for, and "Open in workshop" from a
 * code@1 activity (NoemaShell.workshop.open, which the activity core's RuntimeHost.openWorkshop calls). Its code is the lazy piece
 * build/workshop.js (src/composition/workshop-piece.ts), run on the first visit. The projects live in the account's store
 * (noema1:<account>:a:workshop, one key per project: workshop.p.<id>), so the backups and the sync carry them.
 *
 * Who sees the tab (src/features/workshop/domain/projects.ts workshopEligible): Settings › What I learn › Code workshop forces it
 * on or off; otherwise a learner who met a code@1 activity (the activity core notes each subject whose pack has one:
 * NoemaShell.workshop.noteCode), studies a subject of a programming, computer-science or data field, or already has projects.
 */
import { workshopEligible, type ActivityFiles, type EligibleWhy } from '../../features/workshop/domain/projects.ts';
import { pieceLoader, type PieceHost } from '../pieces.ts';
import type { WorkshopPiece } from '../workshop-piece.ts';
import type { WorkshopScreen } from '../workshop-screen.ts';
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
  NoemaI18n?: { t(key: string, vars?: Record<string, unknown>): string; fmt?: { number(n: number, o?: Intl.NumberFormatOptions): string } };
  NOEMA_ENGINE_BASE?: string;
  NOEMA_CONFIG?: Record<string, unknown>;
}
const W = (): PageWindow => globalThis as unknown as PageWindow;
const tE = (k: string, v?: Record<string, unknown>): string => W().NoemaI18n?.t(k, v) ?? k.split('.').pop() ?? k;
type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => v != null && typeof v === 'object' && !Array.isArray(v);
const onPlayground = (): boolean => /^#\/playground(?:[/?]|$)/.test(location.hash);

/** how many projects the account has (the index the piece keeps: src/composition/workshop-store.ts) */
function projectCount(kv: WorkshopApp['kv']): number {
  try {
    const v = JSON.parse(kv.get(kv.accountKey('workshop')) ?? 'null') as unknown;
    return isObj(v) && Array.isArray(v.ids) ? v.ids.length : 0;
  } catch {
    return 0;
  }
}

/** #/playground in the frame, its tab, and NoemaShell.workshop */
export function registerWorkshopPage(shell: WorkshopShell, app: WorkshopApp, page: PieceHost, script: string | undefined): WorkshopDoor {
  const load = pieceLoader<WorkshopPiece>(page, script, 'workshop', '__noemaWorkshopPiece');
  const codeKey = (): string => app.kv.accountKey('workshop.code');
  const codeSubjects = (): string[] => {
    try {
      const v = JSON.parse(app.kv.get(codeKey()) ?? '[]') as unknown;
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  };
  const info = (id: string): { group?: string | null; code?: boolean } | null => {
    const fromReg = (app.registry.subjects ?? []).find((s): s is Obj => isObj(s) && s.id === id);
    const open = isObj(app.subject) && app.subject.id === id ? app.subject : null;
    const s = fromReg ?? open;
    if (!s) return null;
    const f = isObj(s.features) ? s.features : {};
    return { group: typeof s.group === 'string' ? s.group : null, code: f.code === true };
  };
  const eligible = (): EligibleWhy | null => {
    if (!app.account?.id) return null;
    const open = isObj(app.subject) && typeof app.subject.id === 'string' ? [app.subject.id] : [];
    return workshopEligible({
      override: app.settings()['workshop'],
      codeSubjects: codeSubjects(),
      studied: [...new Set([...open, ...shell.recent().map(r => r.subj)])],
      subjectInfo: info,
      projects: projectCount(app.kv),
    });
  };
  const available = (): boolean => app.config['shell'] !== false;
  let shown: boolean | null = null;
  /** draws the tabs again when the answer changed (a subject opened, a project made, the switch moved) */
  const recheck = (): void => {
    const now = available() && !!eligible();
    if (now !== shown) {
      shown = now;
      shell.drawTabs();
    }
  };
  shell.registerTab(() => {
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
      if (!onPlayground() && screen) {
        screen.destroy();
        screen = null;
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
      box.replaceChildren(h('p', {}, tE('engine.workshop.loadFailed')));
      return;
    }
    if (!onPlayground() || !box.isConnected) return;
    screen ??= piece.mount({
      kv: app.kv,
      t: tE,
      num: n => W().NoemaI18n?.fmt?.number(n) ?? String(n),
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
    void draw(shell.page({ tab: 'workshop', crumbs: [[title]], cls: 'ns-workshop' }));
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
      const have = codeSubjects();
      if (have.includes(id)) return;
      app.kv.set(codeKey(), JSON.stringify([...have, id].slice(-200)));
      recheck();
    },
    eligible,
    redraw: recheck,
  };
}

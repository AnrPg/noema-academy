/**
 * NoemaShell's door to the institutions area (docs/adr/054): build/ui.js holds only this — the flag, the tab and the page
 * #/inst/… — and runs the lazy piece build/inst.js (src/composition/inst-piece.ts) the first time the page opens.
 *
 * The flag is the site's setting `institutions` in config.js (window.NOEMA_CONFIG; noema-web writes it from
 * NOEMA_INSTITUTIONS, with `apiUrl` from NOEMA_API_URL: src/composition/web-node.ts). Off (the default): no tab, no page
 * (#/inst/… opens Today), the piece is never loaded — no trace of the area. On: the tab "Institutions" before Progress
 * and the page, which signs its calls to noema-api with the Supabase session (NoemaCloud.token()).
 */
import { pieceLoader } from './pieces.ts';
import { shareTable } from './shared-stamps.ts';
import { UI_SHARED, UI_SHARED_KEY } from './ui-shared.ts';

/** Where build/inst.js leaves its module (src/composition/inst-piece.ts). */
export const INST_PIECE_KEY = '__noemaInstPiece';
/** the device key of the tenant an account chose last (per account) */
export const INST_TENANT_KEY = 'noema-inst:tenant:';

/** What the page hands the piece. */
export interface InstPageDeps {
  /** noema-api's address (config apiUrl); null: none set */
  readonly apiUrl: string | null;
  token(): Promise<string | null>;
  /** the signed-in person (the cloud session's user id), or null */
  person(): string | null;
  recall(): string | null;
  remember(tenantId: string): void;
  go(hash: string): void;
  toast(text: string): void;
  signIn(): void;
  locale(): string;
  /** runs the lazy piece of an area's screens, build/inst-<area>.js (next to build/inst.js), once; → its elements */
  loadArea(area: string): Promise<unknown>;
}
export interface InstChrome {
  readonly crumbs: readonly { readonly label: string; readonly href?: string }[];
  readonly back?: string;
}
/** What build/inst.js hands over. */
export interface InstPiece {
  mount(hash: string, host: HTMLElement, deps: InstPageDeps): InstChrome;
}

/** The part of the frame the door uses (src/composition/shell/host.ts). */
export interface InstShell {
  registerPage(key: string, fn: (args: readonly string[]) => unknown): void;
  registerTab(f: () => { key: string; href: string; icon: string; label: string; title: string } | null): void;
  page(c: { tab?: string; crumbs?: readonly (readonly [string, (string | null)?])[]; back?: string | null }): HTMLElement;
  chrome(c: { tab?: string; crumbs?: readonly (readonly [string, (string | null)?])[]; back?: string | null }): void;
  go(hash: string): void;
}

interface InstWindow {
  NOEMA_CONFIG?: { institutions?: unknown; apiUrl?: unknown };
  NoemaCore?: {
    cloud?: { token?: () => Promise<string | null>; session?: () => { user?: { id?: string } } | null };
    i18nRuntime?: { t(key: string): string; locale?: string };
  };
  Noema?: { toast?: (t: string, ms?: number) => void; openAccountPicker?: () => unknown };
  localStorage?: Storage;
}

/** Is the area on for this site? */
export const instOn = (cfg: InstWindow['NOEMA_CONFIG']): boolean => cfg?.institutions === true || cfg?.institutions === 'on';

export function instDoor(win: InstWindow & Window, script: string | undefined, shell: InstShell): boolean {
  if (!instOn(win.NOEMA_CONFIG)) return false;
  shareTable(UI_SHARED_KEY, UI_SHARED);
  const load = pieceLoader<InstPiece>(script, 'inst', INST_PIECE_KEY);
  const T = (k: string): string => win.NoemaCore?.i18nRuntime?.t(k) ?? k;
  const person = (): string | null => win.NoemaCore?.cloud?.session?.()?.user?.id ?? null;
  const store = (): Storage | null => {
    try {
      return win.localStorage;
    } catch {
      return null; // storage switched off: the choice is not kept
    }
  };
  const api = win.NOEMA_CONFIG?.apiUrl;
  const areas: Record<string, () => Promise<unknown>> = {};
  const deps: InstPageDeps = {
    apiUrl: typeof api === 'string' && api ? api : null,
    token: () => win.NoemaCore?.cloud?.token?.() ?? Promise.resolve(null),
    person,
    recall: () => store()?.getItem(INST_TENANT_KEY + (person() ?? '')) ?? null,
    remember: id => store()?.setItem(INST_TENANT_KEY + (person() ?? ''), id),
    go: h => {
      shell.go(h);
    },
    toast: t => win.Noema?.toast?.(t, 4000),
    signIn: () => void win.Noema?.openAccountPicker?.(),
    locale: () => win.NoemaCore?.i18nRuntime?.locale ?? 'en',
    loadArea: area => (areas[area] ??= pieceLoader<unknown>(script, 'inst-' + area, '__noemaInstArea:' + area))(),
  };
  shell.registerTab(() => ({ key: 'inst', href: '#/inst', icon: 'school', label: T('inst.tab'), title: T('inst.tabSub') }));
  shell.registerPage('inst', () => {
    const host = shell.page({ tab: 'inst', crumbs: [[T('inst.tab')]] });
    const hash = location.hash;
    load().then(
      p => {
        if (location.hash !== hash) return; // the learner went elsewhere meanwhile
        const c = p.mount(hash, host, deps);
        shell.chrome({ tab: 'inst', crumbs: c.crumbs.map(x => [x.label, x.href ?? null] as const), back: c.back ?? null });
      },
      (e: unknown) => {
        console.error('[inst]', e);
        host.textContent = T('inst.err.other');
      },
    );
  });
  return true;
}

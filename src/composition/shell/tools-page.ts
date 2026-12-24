/**
 * #/me/tools, Settings › Data and sync › Linked tools (docs/UI_MAP.md, docs/TOOL_TASKS.md §16; the owner's pick 2 C): the page of
 * the frame, and its row on Data and sync. The page's code is tool-task@1's (src/runtimes/tool-task/settings.ts), in
 * build/runtimes.js: the page loads that piece the first time (NoemaCore.runtimes, as the activities do) and mounts it with the
 * account's settings (the courses' choices) and the frame's words. The row shows where tool tasks are switched on
 * (NOEMA_CONFIG.activities["tool-task@1"], opt-in, ADR 057) and the page answers its address always.
 *
 * Log out on a shared device (review T12): signing out (engine/cloud.js, the event noema:signout) removes that account's linked
 * tools from this device — its keys and its LocalStack address in "noema-device-secrets" — without loading build/tools.js (no key
 * is needed to delete). The account is noted first (localStorage), so a removal the page's reload cut short ends at the next
 * start. Switching to another account keeps them: each account only ever reads its own (src/features/tool-tasks/application/links.ts).
 */
import { forgetDeviceSecrets } from '../../adapters/browser/device-secrets.ts';
import { h } from './dom.ts';
import type { Chrome } from './host.ts';

interface ToolsPieceLike {
  useSettings(s: { get(key: string): unknown; set(key: string, value: unknown): void }): void;
  settings(
    box: HTMLElement,
    d: {
      t: (k: string, v?: Readonly<Record<string, string | number>>) => string;
      tool: string | null;
      go: (hash: string) => void;
      when: (ms: number) => string;
      subjectName: (id: string) => string;
    },
  ): () => void;
}
interface PageWindow {
  NoemaCore?: {
    runtimes?: { load(id: string): Promise<unknown> };
    i18nRuntime?: {
      t(key: string, vars?: Readonly<Record<string, unknown>>): string;
      fmt?: { dateTime?(d: Date, o?: Intl.DateTimeFormatOptions): string };
      locale?: string;
    };
  };
  NOEMA_CONFIG?: { activities?: Readonly<Record<string, unknown>> };
  __noemaToolsPiece?: ToolsPieceLike;
}
const W = (): PageWindow => globalThis as unknown as PageWindow;

export interface ToolsPageShell {
  registerPage?(key: string, fn: (args: readonly string[]) => unknown): void;
  page(c: Chrome, ...kids: Node[]): HTMLElement;
  go(hash: string): void;
}
export interface ToolsPageApp {
  /** the frame's words (sh.*) */
  L(key: string): string;
  settings(): Readonly<Record<string, unknown>>;
  put(patch: Record<string, unknown>): void;
  /** a subject's title, or null */
  subjectTitle(id: string): string | null;
}

const tE = (k: string, v?: Readonly<Record<string, string | number>>): string => W().NoemaCore?.i18nRuntime?.t(k, v) ?? k;

/* i18n-ignore-start */ // the products' own names (the same in every language)
const NAMES: Readonly<Record<string, string>> = {
  'aws@1': 'AWS',
  'databricks@1': 'Databricks',
  'fabric@1': 'Microsoft Fabric',
  'foundry@1': 'Palantir Foundry',
};
/* i18n-ignore-end */

/** are tool tasks switched on here (the row on Data and sync shows then) */
export const toolTasksOn = (): boolean => W().NOEMA_CONFIG?.activities?.['tool-task@1'] === true;

/** draws #/me/tools[/<tool>] */
export function toolsPage(shell: ToolsPageShell, app: ToolsPageApp, tool: string | null): void {
  const known = tool && Object.prototype.hasOwnProperty.call(NAMES, tool) ? tool : null;
  const title = tE('engine.act.tool.set.title');
  const crumbs: (readonly [string, (string | null)?])[] = [
    [app.L('settings'), '#/me'],
    known ? [tE('engine.act.tool.set.accounts'), '#/me/tools'] : [tE('engine.act.tool.set.accounts')],
  ];
  if (known) crumbs.push([NAMES[known] ?? known]);
  const box = h('div', { class: 'ns-panel ns-tools' });
  shell.page({ tab: 'me', crumbs, back: known ? '#/me/tools' : '#/me' }, h('h1', {}, known ? (NAMES[known] ?? known) : title), box);
  const hash = location.hash;
  const fmt = (ms: number): string => {
    const d = new Date(ms);
    try {
      return (
        W().NoemaCore?.i18nRuntime?.fmt?.dateTime?.(d, { dateStyle: 'medium', timeStyle: 'short' }) ??
        d.toLocaleString(W().NoemaCore?.i18nRuntime?.locale)
      );
    } catch {
      return d.toLocaleString();
    }
  };
  const load = async (): Promise<ToolsPieceLike | null> => {
    await W().NoemaCore?.runtimes?.load('tool-task@1');
    return W().__noemaToolsPiece ?? null;
  };
  load().then(
    p => {
      if (location.hash !== hash) return; // the learner went elsewhere meanwhile
      if (!p) {
        box.textContent = tE('engine.act.tool.noTools');
        return;
      }
      p.useSettings({
        get: k => app.settings()[k],
        set: (k, value) => {
          app.put({ [k]: value });
        },
      });
      p.settings(box, {
        t: tE,
        tool: known,
        go: x => {
          shell.go(x);
        },
        when: fmt,
        subjectName: id => app.subjectTitle(id) ?? id,
      });
    },
    (e: unknown) => {
      console.warn('[tools]', e);
      box.textContent = tE('engine.act.tool.noTools');
    },
  );
}

/** the accounts whose linked tools are still to be removed from this device (not synced: it is this device's) */
const WIPE_KEY = 'noema-tools-wipe';
const pending = (): string[] => {
  try {
    const v = JSON.parse(globalThis.localStorage.getItem(WIPE_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : [];
  } catch {
    return [];
  }
};
const note = (list: readonly string[]): void => {
  try {
    if (list.length) globalThis.localStorage.setItem(WIPE_KEY, JSON.stringify(list));
    else globalThis.localStorage.removeItem(WIPE_KEY);
  } catch (e) {
    // no localStorage (private mode, blocked storage): the removal is tried now only, and the reason kept in the console
    console.warn('[noema] linked tools: pending removal not noted', e); // i18n-ignore (a console line)
  }
};

/** removes the linked tools of these accounts from this device (and of any still noted) → the accounts done */
export async function forgetLinkedTools(accounts: readonly string[], forget = forgetDeviceSecrets): Promise<readonly string[]> {
  const all = [...new Set([...pending(), ...accounts.filter(Boolean)])];
  if (!all.length) return [];
  note(all);
  const done: string[] = [];
  for (const a of all) {
    try {
      await forget(`${a}|`);
      done.push(a);
    } catch (e) {
      console.warn('[tools] the linked tools of an account could not be removed yet', e);
    }
  }
  note(pending().filter(a => !done.includes(a)));
  return done;
}

/** listens for sign-outs (once per page) and ends a removal a reload cut short */
export function watchSignOut(): void {
  const g = globalThis as { addEventListener?: typeof addEventListener; indexedDB?: IDBFactory; __noemaToolsWipe?: boolean };
  if (!g.addEventListener || !g.indexedDB || g.__noemaToolsWipe) return;
  g.__noemaToolsWipe = true;
  g.addEventListener('noema:signout', (e: Event) => {
    const person = (e as CustomEvent<{ person?: unknown } | null>).detail?.person;
    if (typeof person === 'string' && person) void forgetLinkedTools([person]);
  });
  if (pending().length) void forgetLinkedTools([]);
}

// from the start of the page (build/ui.js): a sign-out on any screen removes the account's linked tools
watchSignOut();

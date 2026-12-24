/**
 * #/me/tools, Settings › Accounts (docs/UI_MAP.md, docs/TOOL_TASKS.md §16; the owner's picks 2 C and "its own Accounts item"):
 * the page of the frame, titled Accounts, whose section "Linked tools" lists the learner's own tool accounts; a tool's page is
 * Settings › Accounts › <tool>. The page's code is tool-task@1's (src/runtimes/tool-task/settings.ts), in build/tools.js: the
 * page loads that piece the first time (NoemaCore.runtimes, as the activities do; src/composition/tools-door.ts) and mounts it
 * with the account's settings (the courses' choices) and the frame's words. The Settings item shows where tool tasks are
 * switched on (NOEMA_CONFIG.activities["tool-task@1"], opt-in, ADR 057) and the page answers its address always.
 *
 * Log out on a shared device (review T12, review 2 U1): signing out (src/composition/cloud.ts, the event noema:signout, detail
 * { person: <uid>, account: "u_<uid>" }), logging out of a local profile (ui-root.ts logOut) and deleting a profile (core.ts
 * wipeAccountData) remove that account's linked tools from this device — its keys and its LocalStack address in
 * "noema-device-secrets", named "<account id>|…" — without loading build/tools.js (DeviceSecrets.removeAll needs no key). The
 * account is noted first (localStorage), so a removal the page's reload cut short ends at the next start. Switching to another
 * account keeps them: each account only ever reads its own (src/features/tool-tasks/application/links.ts).
 */
import { browserDeviceSecrets } from '../../adapters/browser/device-secrets.ts';
import { cloudAccountId } from '../../ports/auth.ts';
import type { DeviceSecrets } from '../../ports/device-secrets.ts';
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
  NoemaI18n?: {
    t(key: string, vars?: Readonly<Record<string, unknown>>): string;
    fmt?: { dateTime?(d: Date, o?: Intl.DateTimeFormatOptions): string };
    locale?: string;
  };
  NoemaCore?: { runtimes?: { load(id: string): Promise<unknown> } };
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

const tE = (k: string, v?: Readonly<Record<string, string | number>>): string => W().NoemaI18n?.t(k, v) ?? k;

/* i18n-ignore-start */ // the products' own names (the same in every language)
const NAMES: Readonly<Record<string, string>> = {
  'aws@1': 'AWS',
  'databricks@1': 'Databricks',
  'fabric@1': 'Microsoft Fabric',
  'foundry@1': 'Palantir Foundry',
};
/* i18n-ignore-end */

/** are tool tasks switched on here (the Accounts item of Settings shows then) */
export const toolTasksOn = (): boolean => W().NOEMA_CONFIG?.activities?.['tool-task@1'] === true;

/** draws #/me/tools[/<tool>] */
export function toolsPage(shell: ToolsPageShell, app: ToolsPageApp, tool: string | null): void {
  const known = tool && Object.prototype.hasOwnProperty.call(NAMES, tool) ? tool : null;
  const title = tE('engine.act.tool.set.accounts');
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
      return W().NoemaI18n?.fmt?.dateTime?.(d, { dateStyle: 'medium', timeStyle: 'short' }) ?? d.toLocaleString(W().NoemaI18n?.locale);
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

/** the device's secrets, only to remove an account's records: no key is needed or made (DeviceSecrets.removeAll) */
type Forget = Pick<DeviceSecrets, 'removeAll'>;
let device: Forget | null = null;
const deviceSecrets = (): Forget => (device ??= browserDeviceSecrets());

/** removes the linked tools of these accounts (their ids as Noema.account.id names them: `u_<uid>` for a cloud account, the
    profile's id for a local one) from this device, and of any still noted → the accounts done */
export async function forgetLinkedTools(accounts: readonly string[], secrets: Forget = deviceSecrets()): Promise<readonly string[]> {
  const all = [...new Set([...pending(), ...accounts.filter(Boolean)])];
  if (!all.length) return [];
  note(all);
  const done: string[] = [];
  for (const a of all) {
    try {
      await secrets.removeAll(`${a}|`);
      done.push(a);
    } catch (e) {
      console.warn('[tools] the linked tools of an account could not be removed yet', e);
    }
  }
  note(pending().filter(a => !done.includes(a)));
  return done;
}

/** the accounts a sign-out names (src/composition/cloud.ts noema:signout, detail { person: <uid>, account: 'u_<uid>' }): the records are
    named by the account's id (src/ports/auth.ts cloudAccountId), never by the raw uid (review 2 U1) */
export function signedOutAccounts(detail: unknown): string[] {
  const d = detail !== null && typeof detail === 'object' ? (detail as { person?: unknown; account?: unknown }) : {};
  const out: string[] = [];
  if (typeof d.account === 'string' && d.account) out.push(d.account);
  if (typeof d.person === 'string' && d.person) out.push(cloudAccountId({ id: d.person }));
  return [...new Set(out)];
}

/** listens for sign-outs (once per page) and ends a removal a reload cut short */
export function watchSignOut(): void {
  const g = globalThis as { addEventListener?: typeof addEventListener; indexedDB?: IDBFactory; __noemaToolsWipe?: boolean };
  if (!g.addEventListener || !g.indexedDB || g.__noemaToolsWipe) return;
  g.__noemaToolsWipe = true;
  g.addEventListener('noema:signout', (e: Event) => {
    const gone = signedOutAccounts((e as CustomEvent<unknown>).detail);
    if (gone.length) void forgetLinkedTools(gone);
  });
  if (pending().length) void forgetLinkedTools([]);
}

/** the linked tools of an account that leaves this device (Log out of a local profile, a deleted profile: core.ts
    wipeAccountData): nothing on a page without IndexedDB (no secrets were kept there either: they lived in the page's memory) */
export function forgetAccountTools(account: string): Promise<readonly string[]> {
  const g = globalThis as { indexedDB?: IDBFactory };
  if (!g.indexedDB || !account) return Promise.resolve([]);
  return forgetLinkedTools([account]).catch((e: unknown) => {
    console.warn('[tools] linked tools not removed', e);
    return [];
  });
}

// from the start of the page (build/ui.js): a sign-out on any screen removes the account's linked tools
watchSignOut();

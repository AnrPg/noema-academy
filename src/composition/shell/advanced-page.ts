/**
 * #/me/advanced, Settings › Advanced (docs/UI_MAP.md, docs/TOOL_TASKS.md §20; the owner's pick 5 A of the server runner's
 * mockups and the note "add a Test my connection button"): the page of the frame whose group "Streamed programs" chooses how
 * a desktop task's program reaches the screen — Auto, Selkies or KasmVNC, saved when picked in the account's settings
 * ("streamMode") — and tests both streams from here. The group's code is tool-task@1's (src/runtimes/tool-task/
 * stream-settings.ts, in build/tools.js): the page loads that piece the first time, as Settings › Accounts does. The Settings
 * item shows where streamed programs are switched on (streamsOn: tool tasks on and NOEMA_CONFIG.tools.streams true, opt-in,
 * and the server's desktops not off: NOEMA_CONFIG.tools.desktops, review 2 S11);
 * the page answers its address always.
 */
import { h } from './dom.ts';
import { toolTasksOn, type ToolsPageApp, type ToolsPageShell } from './tools-page.ts';

interface AdvancedPieceLike {
  advanced(
    box: HTMLElement,
    d: {
      t: (k: string, v?: Readonly<Record<string, string | number>>) => string;
      num?: (n: number) => string;
      settings?: { get(key: string): unknown; set(key: string, value: unknown): void };
    },
  ): () => void;
}
interface PageWindow {
  NoemaI18n?: { t(key: string, vars?: Readonly<Record<string, unknown>>): string; locale?: string };
  NoemaCore?: { runtimes?: { load(id: string): Promise<unknown> } };
  NOEMA_CONFIG?: { tools?: { streams?: unknown; desktops?: unknown } };
  __noemaToolsPiece?: AdvancedPieceLike;
}
const W = (): PageWindow => globalThis as unknown as PageWindow;
const tE = (k: string, v?: Readonly<Record<string, string | number>>): string => W().NoemaI18n?.t(k, v) ?? k;

/** are streamed programs switched on here (the Advanced item of Settings shows then): not where the server opens no
    desktops (tools.desktops "off", its NOEMA_RUNNER_DESKTOPS, written by noema-web; review 2 S11) */
export const streamsOn = (): boolean =>
  toolTasksOn() && W().NOEMA_CONFIG?.tools?.streams === true && W().NOEMA_CONFIG?.tools?.desktops !== 'off';

/** draws #/me/advanced */
export function advancedPage(shell: ToolsPageShell, app: Pick<ToolsPageApp, 'L' | 'settings' | 'put'>): () => void {
  const title = tE('engine.act.tool.adv.title');
  const box = h('div', { class: 'ns-panel ns-advanced' });
  shell.page({ tab: 'me', crumbs: [[app.L('settings'), '#/me'], [title]], back: '#/me' }, h('h1', {}, title), box);
  const hash = location.hash;
  let stop: (() => void) | null = null;
  const load = async (): Promise<AdvancedPieceLike | null> => {
    await W().NoemaCore?.runtimes?.load('tool-task@1');
    return W().__noemaToolsPiece ?? null;
  };
  load().then(
    p => {
      if (location.hash !== hash) return;
      if (!p) {
        box.textContent = tE('engine.act.tool.noTools');
        return;
      }
      stop = p.advanced(box, {
        t: tE,
        num: n => {
          try {
            return new Intl.NumberFormat(W().NoemaI18n?.locale).format(n);
          } catch {
            return String(n);
          }
        },
        settings: {
          get: k => app.settings()[k],
          set: (k, value) => {
            app.put({ [k]: value });
          },
        },
      });
    },
    (e: unknown) => {
      console.warn('[advanced]', e);
      box.textContent = tE('engine.act.tool.noTools');
    },
  );
  return () => stop?.();
}

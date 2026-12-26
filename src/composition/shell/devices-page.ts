/**
 * #/me/devices, Settings › Devices (docs/UI_MAP.md, docs/adr/078 "The screens"; the owner's pick M3 A of the phase 6 mockups,
 * 2026-12-26): the computers where the Noema Helper (the Companion, docs/adr/077) lets this account use the learner's own
 * programs, with Add this computer and Unpair…. The page's code is tool-task@1's (src/runtimes/tool-task/devices.ts, in
 * build/tools.js): the page loads that piece the first time, as Settings › Accounts and Advanced do. The Settings item shows
 * where tool tasks are switched on (toolTasksOn), right after Accounts; the page answers its address always.
 */
import { h } from './dom.ts';
import type { ToolsPageApp, ToolsPageShell } from './tools-page.ts';

interface DevicesPieceLike {
  devices(
    box: HTMLElement,
    d: { t: (k: string, v?: Readonly<Record<string, string | number>>) => string; subjectName: (id: string) => string },
  ): () => void;
  useSettings(s: { get(key: string): unknown; set(key: string, value: unknown): void }): void;
}
interface PageWindow {
  NoemaI18n?: { t(key: string, vars?: Readonly<Record<string, unknown>>): string };
  NoemaCore?: { runtimes?: { load(id: string): Promise<unknown> } };
  __noemaToolsPiece?: DevicesPieceLike;
}
const W = (): PageWindow => globalThis as unknown as PageWindow;
const tE = (k: string, v?: Readonly<Record<string, string | number>>): string => W().NoemaI18n?.t(k, v) ?? k;

/** draws #/me/devices */
export function devicesPage(shell: ToolsPageShell, app: ToolsPageApp): () => void {
  const title = tE('engine.act.tool.local.devices.title');
  const box = h('div', { class: 'ns-panel ns-devices' });
  shell.page({ tab: 'me', crumbs: [[app.L('settings'), '#/me'], [title]], back: '#/me' }, h('h1', {}, title), box);
  const hash = location.hash;
  let stop: (() => void) | null = null;
  const load = async (): Promise<DevicesPieceLike | null> => {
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
      // the courses' choices live in the account's settings (where each course's Blender tasks run)
      p.useSettings({
        get: k => app.settings()[k],
        set: (k, value) => {
          app.put({ [k]: value });
        },
      });
      stop = p.devices(box, { t: tE, subjectName: id => app.subjectTitle(id) ?? id });
    },
    (e: unknown) => {
      console.warn('[devices]', e);
      box.textContent = tE('engine.act.tool.noTools');
    },
  );
  return () => stop?.();
}

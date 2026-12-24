/**
 * #/me/tools, Settings › Data and sync › Linked tools (docs/UI_MAP.md, docs/TOOL_TASKS.md §16; the owner's pick 2 C): the page of
 * the frame, and its row on Data and sync. The page's code is tool-task@1's (src/runtimes/tool-task/settings.ts), in
 * build/runtimes.js: the page loads that piece the first time (NoemaCore.runtimes, as the activities do) and mounts it with the
 * account's settings (the courses' choices) and the frame's words. The row shows where tool tasks are switched on
 * (NOEMA_CONFIG.activities["tool-task@1"], opt-in, ADR 057) and the page answers its address always.
 */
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

/** are tool tasks switched on here (the row on Data and sync shows then) */
export const toolTasksOn = (): boolean => W().NOEMA_CONFIG?.activities?.['tool-task@1'] === true;

/** the row "Linked tools" on Settings › Data and sync */
export function linkedToolsRow(): HTMLElement | null {
  if (!toolTasksOn()) return null;
  return h(
    'a',
    { class: 'subrow ns-toolsrow', href: '#/me/tools' },
    h(
      'span',
      { class: 'grow' },
      h('b', {}, tE('engine.act.tool.set.title')),
      h('div', { class: 'tiny' }, tE('engine.act.tool.set.rowSub')),
    ),
    h('span', { 'aria-hidden': 'true' }, '›'),
  );
}

/** draws #/me/tools[/<tool>] */
export function toolsPage(shell: ToolsPageShell, app: ToolsPageApp, tool: string | null): void {
  const known = tool && Object.prototype.hasOwnProperty.call(NAMES, tool) ? tool : null;
  const title = tE('engine.act.tool.set.title');
  const crumbs: (readonly [string, (string | null)?])[] = [
    [app.L('settings'), '#/me'],
    [app.L('data'), '#/me/data'],
    known ? [title, '#/me/tools'] : [title],
  ];
  if (known) crumbs.push([NAMES[known] ?? known]);
  const box = h('div', { class: 'ns-panel ns-tools' });
  shell.page({ tab: 'me', crumbs, back: known ? '#/me/tools' : '#/me/data' }, h('h1', {}, known ? (NAMES[known] ?? known) : title), box);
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

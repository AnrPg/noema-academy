/**
 * The entry of build/ui.js (tools/esbuild.mjs, kind "page"): the app's UI root (ui-root.ts). index.html loads it right
 * after build/app.js (with the i18n runtime), before every older script, so window.Noema,
 * window.NoemaThemes, window.NoemaShell, window.NoemaArt and window.NoemaImgLib exist when they load; the app starts once the page has loaded. The only
 * module with a side effect on import; tests import ui-root.ts instead.
 */
import { noemaI18n } from '../adapters/browser/i18n.ts';
import { conversationsWindow, type MountedTutor } from './conversations-window.ts';
import { pageImageLibrary } from './images-door.ts';
import { mdElement } from './tutor-page.ts';
import { createApp } from './ui-root.ts';
import { createReactions } from '../features/shell/ui/reactions.ts';

const app = createApp();
const page = window as unknown as Record<string, unknown>;
page['Noema'] = app.Noema;
page['NoemaThemes'] = app.themes;
page['NoemaShell'] = app.shell;
// the Roadmap dialogs by their older name, while engine/app/*.js call them so (NoemaShell.roadmaps)
page['NoemaCurMap'] = app.shell.roadmaps;
// the conversation store (NoemaCore.conversations, src/composition/conversations.ts) under its older name, for engine/cloud.js,
// engine/langui.js and engine/lang/85_prod.js
page['NoemaConvos'] = (page['NoemaCore'] as { conversations?: unknown } | undefined)?.conversations;
// the character's reactions (src/features/shell): window.NoemaReact, the API engine/react.js had
interface ReactGlobals {
  NoemaCore?: {
    storage: { kv: { get(k: string): string | null; set(k: string, v: string): boolean } };
    clock: { today(): string };
    errors: { report(e: unknown, o: { where: string; severity: 'warning' }): void };
  };
  NoemaArt?: { mascot(m: string): string; item(m: string, x: number, y: number, rot: number, fill: string, scale: number): string };
  Noema?: { stats?: { streakNow?(): number } };
}
const rg = page as ReactGlobals;
page['NoemaReact'] = createReactions({
  doc: document,
  character: () => app.themes.current(),
  game: () => app.themes.game(),
  tone: () => app.themes.tone(),
  mascot: m => rg.NoemaArt?.mascot(m) ?? '',
  item: (m, rot, fill) => rg.NoemaArt?.item(m, 0, 0, rot, fill, 1) ?? '',
  say: (k, v) => app.shell.L('rx.' + k, v),
  now: () => Date.now(),
  random: () => Math.random(),
  today: () => rg.NoemaCore?.clock.today() ?? '',
  kv: {
    get: k => rg.NoemaCore?.storage.kv.get(k) ?? null,
    set: (k, v) => {
      rg.NoemaCore?.storage.kv.set(k, v);
    },
  },
  streak: () => rg.Noema?.stats?.streakNow?.() ?? 0,
  report: (where, e) => {
    rg.NoemaCore?.errors.report(e, { where, severity: 'warning' });
  },
});
page['NoemaArt'] = app.art; // the characters' pictures for the older screens (src/composition/art-door.ts)
// pictures from the web for the pack builder (src/composition/images-door.ts; the search is the lazy piece build/images.js)
page['NoemaImgLib'] = pageImageLibrary((document.currentScript as HTMLScriptElement | null)?.src);
// the tutor of the open subject (build/study.js: NoemaCore.studyUi.tutor, mounted by engine/src/40_views.js), and Me ›
// Conversations in the frame
const i18n = noemaI18n();
const currentTutor = (): MountedTutor | null =>
  (page['NoemaCore'] as { studyUi?: { currentTutor(): MountedTutor | null } } | undefined)?.studyUi?.currentTutor() ?? null;
const win = conversationsWindow(i18n, currentTutor);
page['NoemaTutor'] = Object.freeze({
  current: currentTutor,
  md: (t: string): HTMLElement => mdElement(t, i18n, () => undefined),
  conversations: win.conversations,
  goConvo: win.goConvo,
});
Object.assign(app.shell, { convos: win.conversations, goConvo: win.goConvo });
const run = (): void => {
  app.start().catch((e: unknown) => {
    console.error('[noema] start', e);
  });
};
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
else run();

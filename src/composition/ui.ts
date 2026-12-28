/**
 * The entry of build/ui.js (tools/esbuild.mjs, kind "page"): the app's UI root (ui-root.ts). index.html loads it right
 * after build/app.js (with the i18n runtime), before every older script, so window.Noema,
 * window.NoemaThemes, window.NoemaShell and window.NoemaArt exist when they load; the app starts once the page has loaded. The only
 * module with a side effect on import; tests import ui-root.ts instead.
 */
import { noemaI18n } from '../adapters/browser/i18n.ts';
import { conversationsWindow, type MountedTutor } from './conversations-window.ts';
import { mdElement } from './tutor-page.ts';
import { createApp } from './ui-root.ts';
import { trackVisibleArea, watchFloating } from '../ui/core/viewport.ts';

// every dialog, sheet, menu and popover of every screen fits the part of the screen that shows (docs/UI_MAP.md "Small screens")
trackVisibleArea(window);
watchFloating(document);

const app = createApp();
const page = window as unknown as Record<string, unknown>;
page['Noema'] = app.Noema;
page['NoemaThemes'] = app.themes;
page['NoemaShell'] = app.shell;
// the Roadmap dialogs by their older name, while engine/app/*.js call them so (NoemaShell.roadmaps)
page['NoemaCurMap'] = app.shell.roadmaps;
// the conversation store (NoemaCore.conversations, src/composition/conversations.ts) under its older name, for src/composition/cloud.ts,
// the language courses (build/lang-activities.js)
page['NoemaConvos'] = (page['NoemaCore'] as { conversations?: unknown } | undefined)?.conversations;
page['NoemaArt'] = app.art; // the characters' pictures for the older screens (src/composition/art-door.ts)
// the tutor of the open subject (build/study.js: mounted by the subject's start, NoemaCore.studyUi.start()), and Me ›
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

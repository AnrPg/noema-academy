/**
 * The Roadmap screens in Lit (phase 3, area 3): the library and its invitations, the map (classic, treasure, list; level
 * bands) with the selected step and its preparation, the levels on a map (the ladder, the level test, the level-reached
 * moment, Claude's proposed arrangement), a step's placement test, sharing, the public Roadmaps, a member's review of the
 * owner's changes, the Claude app's inbox, preparing ahead and From your sources; ✨ the Claude guides (Create with Claude,
 * Set up Claude), the connector's OAuth consent and the classic overlays' frame (light DOM). The dialogs (dialogs/: a new
 * Roadmap and its planning, subjects on steps, a step's editor and sources, importing a map, the settings) are the lazy piece
 * build/roadmap-dialogs.js (src/composition/roadmap-dialogs-door.ts). Importing this module defines nothing: the root calls
 * defineRoadmapsUi() once (after the kit's defineUi()), and hands the screens their data port (data.ts).
 */
import { NoemaCloudForm, NoemaOauthConsent, NoemaOauthFail, NoemaOauthSignIn } from './claude-connect.ts';
import { NoemaClaudeGuide, NoemaClaudeSetup } from './claude-guide.ts';
import { NoemaCopyButton } from './claude-parts.ts';
import { NoemaRoadmapFromSources } from './from-sources.ts';
import { NoemaRoadmapInbox } from './inbox.ts';
import { NoemaRoadmapLevels } from './level-bar.ts';
import { NoemaRoadmapLevelReached } from './level-reached.ts';
import { NoemaRoadmapLevelTest } from './level-test.ts';
import { NoemaRoadmapInvite, NoemaRoadmapLibrary } from './library.ts';
import { NoemaRoadmapMap } from './map.ts';
import { NoemaRoadmapPrepareAhead } from './prepare-ahead.ts';
import { NoemaRoadmapPublic } from './public.ts';
import { NoemaRoadmapQuiz } from './quiz.ts';
import { NoemaRoadmapRestructure } from './restructure.ts';
import { NoemaRoadmapReview } from './review.ts';
import { NoemaRoadmapShare } from './share.ts';
import { NoemaRoadmapStep } from './step.ts';
import { NoemaRoadmapStepTest } from './step-test.ts';
import { NoemaOverlayFoot, NoemaRoadmapOverlayBar } from './overlay-parts.ts';

export const ROADMAP_ELEMENTS = {
  'noema-roadmap-library': NoemaRoadmapLibrary,
  'noema-roadmap-invite': NoemaRoadmapInvite,
  'noema-roadmap-map': NoemaRoadmapMap,
  'noema-roadmap-step': NoemaRoadmapStep,
  'noema-roadmap-share': NoemaRoadmapShare,
  'noema-roadmap-public': NoemaRoadmapPublic,
  'noema-roadmap-review': NoemaRoadmapReview,
  'noema-roadmap-inbox': NoemaRoadmapInbox,
  'noema-roadmap-prepare-ahead': NoemaRoadmapPrepareAhead,
  'noema-roadmap-from-sources': NoemaRoadmapFromSources,
  'noema-roadmap-levels': NoemaRoadmapLevels,
  'noema-roadmap-level-reached': NoemaRoadmapLevelReached,
  'noema-roadmap-level-test': NoemaRoadmapLevelTest,
  'noema-roadmap-quiz': NoemaRoadmapQuiz,
  'noema-roadmap-restructure': NoemaRoadmapRestructure,
  'noema-roadmap-step-test': NoemaRoadmapStepTest,
} as const;

declare global {
  interface HTMLElementTagNameMap {
    'noema-roadmap-library': NoemaRoadmapLibrary;
    'noema-roadmap-invite': NoemaRoadmapInvite;
    'noema-roadmap-map': NoemaRoadmapMap;
    'noema-roadmap-step': NoemaRoadmapStep;
    'noema-roadmap-share': NoemaRoadmapShare;
    'noema-roadmap-public': NoemaRoadmapPublic;
    'noema-roadmap-review': NoemaRoadmapReview;
    'noema-roadmap-inbox': NoemaRoadmapInbox;
    'noema-roadmap-prepare-ahead': NoemaRoadmapPrepareAhead;
    'noema-roadmap-from-sources': NoemaRoadmapFromSources;
    'noema-roadmap-levels': NoemaRoadmapLevels;
    'noema-roadmap-level-reached': NoemaRoadmapLevelReached;
    'noema-roadmap-level-test': NoemaRoadmapLevelTest;
    'noema-roadmap-quiz': NoemaRoadmapQuiz;
    'noema-roadmap-restructure': NoemaRoadmapRestructure;
    'noema-roadmap-step-test': NoemaRoadmapStepTest;
  }
}

/** The light-DOM elements of the Claude guides, the connector's consent and the classic overlays: built with their port
    (`new X(port, …)`), never by the parser. */
export const CLAUDE_ELEMENTS = {
  'noema-claude-guide': NoemaClaudeGuide,
  'noema-claude-setup': NoemaClaudeSetup,
  'noema-claude-copy': NoemaCopyButton,
  'noema-cloud-form': NoemaCloudForm,
  'noema-oauth-signin': NoemaOauthSignIn,
  'noema-oauth-consent': NoemaOauthConsent,
  'noema-oauth-fail': NoemaOauthFail,
  'noema-roadmap-overlay-bar': NoemaRoadmapOverlayBar,
  'noema-overlay-foot': NoemaOverlayFoot,
} as const;

/** Defines every Roadmap element once (again: nothing happens). */
export function defineRoadmapsUi(registry: CustomElementRegistry = customElements): void {
  for (const [tag, ctor] of Object.entries({ ...ROADMAP_ELEMENTS, ...CLAUDE_ELEMENTS })) if (!registry.get(tag)) registry.define(tag, ctor);
}

export { openDialog } from './open.ts';
export type * from './dialogs/port.ts';
export { provideRoadmapsData, requestRoadmapsData } from './data.ts';
export type * from './data.ts';
export { mapColumns, treasureLayout } from './layout.ts';
export { publicMatches } from './public.ts';
export { brandHead } from './claude-guide.ts';
export type { ClaudeGuidePort, GuideOptions, GuidePreset } from './claude-parts.ts';
export type { GuideCalls } from './claude-guide.ts';
export type { MapBarCalls } from './overlay-parts.ts';
export {
  NoemaRoadmapLibrary,
  NoemaRoadmapInvite,
  NoemaRoadmapMap,
  NoemaRoadmapStep,
  NoemaRoadmapShare,
  NoemaRoadmapPublic,
  NoemaRoadmapReview,
  NoemaRoadmapInbox,
  NoemaRoadmapPrepareAhead,
  NoemaRoadmapFromSources,
  NoemaRoadmapLevels,
  NoemaRoadmapLevelReached,
  NoemaRoadmapLevelTest,
  NoemaRoadmapQuiz,
  NoemaRoadmapRestructure,
  NoemaRoadmapStepTest,
  NoemaClaudeGuide,
  NoemaClaudeSetup,
  NoemaCopyButton,
  NoemaCloudForm,
  NoemaOauthSignIn,
  NoemaOauthConsent,
  NoemaOauthFail,
  NoemaRoadmapOverlayBar,
  NoemaOverlayFoot,
};

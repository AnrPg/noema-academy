/**
 * The institutions area's screens of "assign" (docs/adr/053, docs/handoff/ui2-screens.md): assignments: giving work, hand-ins, rubrics and feedback, groups and peer review, Claude’s drafts (docs/adr/035–041).
 * Every screen of this area is listed here; src/composition/inst-screens.ts already lists this module, so a new screen
 * only adds its entry below (and its element, its words in i18n/inst-assign/en.arb, its test). Paths start with 'assign'.
 */
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';

export const ASSIGN_SCREENS: readonly InstScreenDef[] = [];

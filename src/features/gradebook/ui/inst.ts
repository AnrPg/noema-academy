/**
 * The institutions area's screens of "grades" (docs/adr/053, docs/handoff/ui2-screens.md): the gradebook, outcome progress and the pending-work board (docs/adr/045, 046).
 * Every screen of this area is listed here; src/composition/inst-screens.ts already lists this module, so a new screen
 * only adds its entry below (and its element, its words in i18n/inst-grades/en.arb, its test). Paths start with 'grades'.
 */
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';

export const GRADES_SCREENS: readonly InstScreenDef[] = [];

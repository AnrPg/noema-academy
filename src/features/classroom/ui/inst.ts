/**
 * The institutions area's screens of "class" (docs/adr/053, docs/handoff/ui2-screens.md): a class: its space and stream, the class picture and its reteaching lesson (docs/adr/018, 047).
 * Every screen of this area is listed here; src/composition/inst-screens.ts already lists this module, so a new screen
 * only adds its entry below (and its element, its words in i18n/inst-class/en.arb, its test). Paths start with 'class'.
 */
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';

export const CLASS_SCREENS: readonly InstScreenDef[] = [];

/**
 * The institutions area's screens of "tutor" (docs/adr/053, docs/handoff/ui2-screens.md): the private tutor: clients, bookings, the calendar, the ledger and progress reports (docs/adr/042–044).
 * Every screen of this area is listed here; src/composition/inst-screens.ts already lists this module, so a new screen
 * only adds its entry below (and its element, its words in i18n/inst-tutor/en.arb, its test). Paths start with 'tutor'.
 */
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';

export const TUTOR_SCREENS: readonly InstScreenDef[] = [];

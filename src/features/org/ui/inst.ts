/**
 * The institutions area's screens of "admin" (docs/adr/053, docs/handoff/ui2-screens.md): running the institution: members and invitations, roles, consents, retention, webhooks, settings (docs/adr/014–016, 023, 034).
 * Every screen of this area is listed here; src/composition/inst-screens.ts already lists this module, so a new screen
 * only adds its entry below (and its element, its words in i18n/inst-admin/en.arb, its test). Paths start with 'admin'.
 */
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';

export const ADMIN_SCREENS: readonly InstScreenDef[] = [];

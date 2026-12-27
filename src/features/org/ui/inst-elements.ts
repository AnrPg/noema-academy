/**
 * The elements of the institutions area's screens of "admin" (docs/adr/054): the lazy piece build/inst-admin.js
 * (src/composition/inst-admin-piece.ts) hands them to the area's frame, which defines them the first time a screen of
 * "admin" opens. The screens' entries (path, roles, nav) are in ./inst.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { AdminAudit } from './inst-audit.ts';
import { AdminConsent } from './inst-consent.ts';
import { AdminData } from './inst-data.ts';
import { AdminMe } from './inst-me.ts';
import { AdminMembers } from './inst-members.ts';
import { AdminOversight } from './inst-oversight.ts';
import { AdminSettings } from './inst-settings.ts';
import { AdminSetup } from './inst-setup.ts';
import { AdminStart } from './inst-start.ts';
import { AdminTerms } from './inst-terms.ts';

export const ADMIN_ELEMENTS: InstElements = {
  'noema-inst-admin-setup': AdminSetup,
  'noema-inst-admin-start': AdminStart,
  'noema-inst-admin-settings': AdminSettings,
  'noema-inst-admin-terms': AdminTerms,
  'noema-inst-admin-members': AdminMembers,
  'noema-inst-admin-consent': AdminConsent,
  'noema-inst-admin-data': AdminData,
  'noema-inst-admin-audit': AdminAudit,
  'noema-inst-admin-oversight': AdminOversight,
  'noema-inst-admin-me': AdminMe,
};

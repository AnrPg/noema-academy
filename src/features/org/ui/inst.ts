/**
 * The institutions area's screens of "admin" (docs/adr/054, docs/handoff/ui2-screens.md): running the institution: members and invitations, roles, consents, retention, webhooks, settings (docs/adr/014–016, 023, 034).
 * Every screen of this area is listed here; src/composition/inst-screens.ts already lists this module, so a new screen
 * only adds its entry below (and its element, its words in i18n/inst-admin/en.arb, its test). Paths start with 'admin'.
 */
import type { Role } from '../../../contracts/tenancy.ts';
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';
import { AdminAudit } from './inst-audit.ts';
import { AdminConsent } from './inst-consent.ts';
import { AdminData } from './inst-data.ts';
import { AdminMe } from './inst-me.ts';
import { AdminMembers } from './inst-members.ts';
import { AdminOversight } from './inst-oversight.ts';
import { AdminSettings } from './inst-settings.ts';
import { AdminSetup } from './inst-setup.ts';

const MANAGERS: readonly Role[] = ['owner', 'admin'];

export const ADMIN_SCREENS: readonly InstScreenDef[] = [
  {
    id: 'admin.setup',
    area: 'admin',
    path: 'admin',
    tag: 'noema-inst-admin-setup',
    element: AdminSetup,
    title: 'inst.admin.setup.title',
    roles: MANAGERS,
    nav: { label: 'inst.admin.nav.setup', icon: 'done', order: 50, sub: 'inst.admin.nav.setupSub' },
  },
  {
    id: 'admin.settings',
    area: 'admin',
    path: 'admin/settings',
    tag: 'noema-inst-admin-settings',
    element: AdminSettings,
    title: 'inst.admin.settings.title',
    roles: MANAGERS,
    nav: { label: 'inst.admin.nav.settings', icon: 'settings', order: 51, sub: 'inst.admin.nav.settingsSub' },
  },
  {
    id: 'admin.members',
    area: 'admin',
    path: 'admin/members',
    tag: 'noema-inst-admin-members',
    element: AdminMembers,
    title: 'inst.admin.members.title',
    roles: MANAGERS,
    nav: { label: 'inst.admin.nav.members', icon: 'people', order: 52, sub: 'inst.admin.nav.membersSub' },
  },
  {
    id: 'admin.consent',
    area: 'admin',
    path: 'admin/consent',
    tag: 'noema-inst-admin-consent',
    element: AdminConsent,
    title: 'inst.admin.consent.title',
    roles: MANAGERS,
    nav: { label: 'inst.admin.nav.consent', icon: 'doc', order: 53, sub: 'inst.admin.nav.consentSub' },
  },
  {
    id: 'admin.data',
    area: 'admin',
    path: 'admin/data',
    tag: 'noema-inst-admin-data',
    element: AdminData,
    title: 'inst.admin.data.title',
    roles: MANAGERS,
    nav: { label: 'inst.admin.nav.data', icon: 'vault', order: 54, sub: 'inst.admin.nav.dataSub' },
  },
  {
    id: 'admin.audit',
    area: 'admin',
    path: 'admin/audit',
    tag: 'noema-inst-admin-audit',
    element: AdminAudit,
    title: 'inst.admin.audit.title',
    roles: MANAGERS,
    nav: { label: 'inst.admin.nav.audit', icon: 'list', order: 55, sub: 'inst.admin.nav.auditSub' },
  },
  {
    id: 'admin.oversight',
    area: 'admin',
    path: 'admin/oversight',
    tag: 'noema-inst-admin-oversight',
    element: AdminOversight,
    title: 'inst.admin.oversight.title',
    roles: MANAGERS,
    nav: { label: 'inst.admin.nav.oversight', icon: 'eye', order: 56, sub: 'inst.admin.nav.oversightSub' },
  },
  {
    id: 'admin.me',
    area: 'admin',
    path: 'admin/me',
    tag: 'noema-inst-admin-me',
    element: AdminMe,
    title: 'inst.admin.me.title',
    roles: ['owner', 'admin', 'teacher', 'staff', 'learner', 'guardian'],
    nav: { label: 'inst.admin.nav.me', icon: 'lock', order: 58, sub: 'inst.admin.nav.meSub' },
  },
];

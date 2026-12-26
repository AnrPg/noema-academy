/**
 * The institutions area's screens of "enrol" (phase 4, UI-4; docs/adr/077): applications and the waitlist, the learners
 * of the institution with each one's record (details, guardians, support, history) and changing an enrolment in steps.
 * They sit in the staff workspace's Organisation section, group People (src/ui/screens/inst/spaces.ts). Paths start
 * with 'enrol'.
 */
import type { Role } from '../../../contracts/tenancy.ts';
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';

/** the office: the managers and the staff (the server still checks each part: a role in the unit may do more) */
const OFFICE: readonly Role[] = ['owner', 'admin', 'staff'];
const KINDS = ['school', 'centre', 'university'] as const;

export const ENROL_SCREENS: readonly InstScreenDef[] = [
  {
    id: 'enrol.apps',
    area: 'enrol',
    path: 'enrol/applications',
    tag: 'noema-inst-enrol-apps',
    title: 'inst.enrol.ui.apps.title',
    roles: OFFICE,
    kinds: KINDS,
    nav: { label: 'inst.enrol.ui.nav.apps', icon: 'doc', order: 66 },
  },
  {
    id: 'enrol.learners',
    area: 'enrol',
    path: 'enrol/learners',
    tag: 'noema-inst-enrol-learners',
    title: 'inst.enrol.ui.learners.title',
    roles: OFFICE,
    kinds: KINDS,
    nav: { label: 'inst.enrol.ui.nav.learners', icon: 'people', order: 67 },
  },
  {
    id: 'enrol.record',
    area: 'enrol',
    path: 'enrol/learner/:personId',
    tag: 'noema-inst-enrol-record',
    title: 'inst.enrol.ui.record.title',
    roles: OFFICE,
    kinds: KINDS,
    parent: 'enrol.learners',
  },
  {
    id: 'enrol.change',
    area: 'enrol',
    path: 'enrol/learner/:personId/change',
    tag: 'noema-inst-enrol-change',
    title: 'inst.enrol.ui.change.title',
    roles: OFFICE,
    kinds: KINDS,
    parent: 'enrol.record',
  },
];

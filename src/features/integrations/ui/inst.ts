/**
 * The institutions area's screens of "lms" (docs/adr/092, docs/adr/103): the learning platforms (LTI 1.3) a school or a
 * university connects, as the owner chose in the phase-5 mockups (/mnt/project-files/mockups/phase5/CHOICES.md):
 *
 *   lms.home       the platforms, a card each with its four services (A · A card per LMS) — Organisation › Setup
 *   lms.connect    register one (an owner only: its launches sign people in), steps in the LMS's own words that may be jumped to at any time (B)
 *   lms.launch     where a launch from the platform lands: a welcome the first time (B), a new tab when the teacher
 *                  asked for one (C), and a teacher's choice of what to add, with its preview (C · Preview before adding)
 *   lms.classlist  a class's list from its platform course: compare then apply (A), automatic with a log (B), people with
 *                  their source (C) — under the class
 *
 * The gradebook's marks of grades sent back (C · Marks in the gradebook) are in the gradebook itself
 * (src/features/gradebook/ui/inst-book.ts). Paths start with 'lms'.
 */
import type { Role } from '../../../contracts/tenancy.ts';
import type { InstScreenDef, InstTenantKind } from '../../../ui/screens/inst/registry.ts';

const MANAGERS: readonly Role[] = ['owner', 'admin'];
/** a platform's launches sign people in, so only an owner connects or changes one (docs/adr/092, review 2 S1-R2-04) */
const OWNERS: readonly Role[] = ['owner'];
const TEACHING: readonly Role[] = ['owner', 'admin', 'teacher'];
const ANYONE: readonly Role[] = ['owner', 'admin', 'teacher', 'staff', 'learner'];
const KINDS: readonly InstTenantKind[] = ['school', 'university', 'centre'];

const screen = (name: string, path: string, title: string, roles: readonly Role[], more: Pick<InstScreenDef, 'nav' | 'parent'> = {}) => ({
  id: 'lms.' + name,
  area: 'lms' as const,
  path,
  tag: 'noema-inst-lms-' + name,
  title: 'inst.lms.' + title,
  roles,
  kinds: KINDS,
  ...more,
});

export const LMS_SCREENS: readonly InstScreenDef[] = [
  screen('home', 'lms', 'home.title', MANAGERS, { nav: { label: 'inst.lms.nav', icon: 'link', order: 65, sub: 'inst.lms.navSub' } }),
  screen('connect', 'lms/connect', 'connect.title', OWNERS, { parent: 'lms.home' }),
  screen('launch', 'lms/launch', 'launch.title', ANYONE),
  screen('classlist', 'lms/class/:classId', 'roster.title', TEACHING, { parent: 'class.space' }),
];

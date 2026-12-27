/**
 * The institutions area's screens of "prog" (docs/adr/093, 094, 103): a university's programmes, its catalogue of courses
 * and the term's sections, the registration window, the learners' registrations and the import of learning outcomes
 * (CASE 1.1), as the owner chose in the phase-5 mockups (/mnt/project-files/mockups/phase5/CHOICES.md):
 *
 *   prog.programmes     the programmes — Organisation › Academic
 *   prog.programme      one programme: Outline, Semester board, Table; a course opens over it with its prerequisites
 *                       upstream and downstream
 *   prog.mine           the learner's own programme (the same views, their progress on each course) — Grades
 *   prog.catalogue      the catalogue: Searchable list, Week of sections, By year and kind; filters, grouping, sorting
 *   prog.window         the registration window: One form, Rules as sentences
 *   prog.registrations  the office's view: Fill per section, Students with problems, Requests queue
 *   prog.outcomes       importing a CASE 1.1 framework: Side by side, Three steps
 *   prog.register       a learner registers: Basket with checks, Build your week, Guided steps — Grades
 *
 * Paths start with 'prog'. Only in a university.
 */
import type { Role } from '../../../contracts/tenancy.ts';
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';

const OFFICE: readonly Role[] = ['owner', 'admin', 'staff'];
const MANAGERS: readonly Role[] = ['owner', 'admin'];
const LEARNER: readonly Role[] = ['learner'];
const READERS: readonly Role[] = ['owner', 'admin', 'staff', 'teacher', 'learner'];

const screen = (
  name: string,
  path: string,
  title: string,
  roles: readonly Role[],
  more: Pick<InstScreenDef, 'nav' | 'parent' | 'piece'> = {},
) => ({
  id: 'prog.' + name,
  area: 'prog' as const,
  path,
  tag: 'noema-inst-prog-' + name,
  title: 'inst.prog.' + title,
  roles,
  kinds: ['university' as const],
  ...more,
});

export const PROG_SCREENS: readonly InstScreenDef[] = [
  screen('programmes', 'prog', 'programmes.title', OFFICE, { nav: { label: 'inst.prog.nav.programmes', icon: 'map', order: 70 } }),
  screen('programme', 'prog/programme/:programmeId', 'programme.title', READERS, { parent: 'prog.programmes' }),
  screen('catalogue', 'prog/catalogue', 'catalogue.title', READERS, { nav: { label: 'inst.prog.nav.catalogue', icon: 'book', order: 71 } }),
  // the window and the CASE import come with their own piece, build/inst-prog-setup.js (review 2 S2-R2-13)
  screen('window', 'prog/window', 'window.title', OFFICE, {
    nav: { label: 'inst.prog.nav.window', icon: 'today', order: 72 },
    piece: 'prog-setup',
  }),
  screen('registrations', 'prog/registrations', 'regs.title', OFFICE, {
    nav: { label: 'inst.prog.nav.registrations', icon: 'people', order: 73 },
  }),
  screen('outcomes', 'prog/outcomes', 'case.title', MANAGERS, {
    nav: { label: 'inst.prog.nav.outcomes', icon: 'upload', order: 74 },
    piece: 'prog-setup',
  }),
  screen('register', 'prog/register', 'register.title', LEARNER, { nav: { label: 'inst.prog.nav.register', icon: 'plus', order: 75 } }),
  screen('mine', 'prog/mine', 'mine.title', LEARNER, { nav: { label: 'inst.prog.nav.mine', icon: 'map', order: 76 } }),
];

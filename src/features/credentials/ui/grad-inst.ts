/**
 * The institutions area's screens of "grad" (docs/adr/101, 102, 103): a university's graduation rules, the degree audit,
 * what-if and transcripts, as the owner chose in the phase-5 mockups (/mnt/project-files/mockups/phase5/CHOICES.md,
 * "Graduation & transcripts"):
 *
 *   grad.rules        the graduation rules of a programme: Nested blocks (A, default), Table and versions (C) — versions
 *                     per intake year, publish, compare — Organisation › Academic
 *   grad.transcripts  the office's transcripts: Preview and sign (A, default), Batch for graduates (B; a graduate opens
 *                     their preview) — Organisation › Academic
 *   grad.audit        the learner's degree audit: Progress per requirement (B, default), Map of semesters (C) — Grades
 *   grad.whatif       what if: Change and compare (A, default), Saved scenarios (B) — Grades
 *   grad.transcript   the learner's transcript: The document (A) — Grades
 *
 * Paths start with 'grad'. Only in a university.
 */
import type { Role } from '../../../contracts/tenancy.ts';
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';

const OFFICE: readonly Role[] = ['owner', 'admin', 'staff'];
const LEARNER: readonly Role[] = ['learner'];

const screen = (name: string, path: string, roles: readonly Role[], more: Pick<InstScreenDef, 'nav' | 'parent'> = {}): InstScreenDef => ({
  id: 'grad.' + name,
  area: 'grad',
  path,
  tag: 'noema-inst-grad-' + name,
  title: `inst.grad.${name}.title`,
  roles,
  kinds: ['university'],
  ...more,
});

export const GRAD_SCREENS: readonly InstScreenDef[] = [
  screen('rules', 'grad', OFFICE, { nav: { label: 'inst.grad.nav.rules', icon: 'list', order: 77 } }),
  // the office's staff (the registrar) preview and issue transcripts too: the owner's "Transcript: preview and issue
  // (staff)", built as recommended while the owner's answer is pending (review 2; docs/adr/102)
  screen('transcripts', 'grad/transcripts', OFFICE, { nav: { label: 'inst.grad.nav.transcripts', icon: 'doc', order: 78 } }),
  screen('audit', 'grad/audit', LEARNER, { nav: { label: 'inst.grad.nav.audit', icon: 'progress', order: 84 } }),
  screen('whatif', 'grad/whatif', LEARNER, { nav: { label: 'inst.grad.nav.whatif', icon: 'regenerate', order: 85 } }),
  screen('transcript', 'grad/transcript', LEARNER, { nav: { label: 'inst.grad.nav.transcript', icon: 'doc', order: 86 } }),
];

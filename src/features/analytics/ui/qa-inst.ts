/**
 * The institutions area's screens of "qa" (docs/adr/106, 103): a programme's quality-assurance packs, as the owner chose
 * in the phase-5 mockups (/mnt/project-files/mockups/phase5/CHOICES.md, "Quality assurance"):
 *
 *   qa.run        run an export and its history: Steps with a gap check (C, default), Run with a preview (A), History
 *                 first with checksums (B) — Organisation › Academic
 *   qa.templates  the templates as a plugin catalogue (C), each opening its fields and where their figures come from
 *
 * Paths start with 'qa'. Only in a university; the institution's managers.
 */
import type { Role } from '../../../contracts/tenancy.ts';
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';

const MANAGERS: readonly Role[] = ['owner', 'admin'];

const screen = (name: string, path: string, more: Pick<InstScreenDef, 'nav' | 'parent'> = {}): InstScreenDef => ({
  id: 'qa.' + name,
  area: 'qa',
  path,
  tag: 'noema-inst-qa-' + name,
  title: `inst.quality.${name}.title`,
  roles: MANAGERS,
  kinds: ['university'],
  ...more,
});

export const QA_SCREENS: readonly InstScreenDef[] = [
  screen('run', 'qa', { nav: { label: 'inst.quality.nav.run', icon: 'report', order: 82 } }),
  screen('templates', 'qa/templates', { nav: { label: 'inst.quality.nav.templates', icon: 'cards', order: 83 } }),
];

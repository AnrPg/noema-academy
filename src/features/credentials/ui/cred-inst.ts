/**
 * The institutions area's screens of "cred" (docs/adr/104, 105, 103): micro-credentials, awarding them, certificates and
 * the credentials issued, as the owner chose in the phase-5 mockups (/mnt/project-files/mockups/phase5/CHOICES.md,
 * "Certificates & credentials"):
 *
 *   cred.micros       the micro-credentials — Organisation › Academic
 *   cred.micro        one micro-credential's definition: Form from outcomes (A, default), Badge preview beside (B), From
 *                     a module or Roadmap (C)
 *   cred.award        awarding it: Automatic, with review (C, default), Who meets it (A), One student's evidence (B)
 *   cred.certificates issuing certificates (PDF with QR): Preview, then issue (A, default), Template and batch (B), PDF
 *                     and digital together (C) — Organisation › Academic
 *   cred.issued       the credentials issued, by learner or micro-credential — Organisation › Academic
 *   cred.credential   one credential, the office's: its facts and Revoke, with a reason (A · From the credential)
 *   cred.mine         one credential, the holder's (the notification's link #/inst/grades/credentials/<id>): Add to wallet,
 *                     share, the PDF — Grades
 *
 * The holder's list is in My learning (#/credentials, "in My learning, for life") and the public check is #/check/<code>
 * (src/composition/inst-door.ts); both draw elements of this area's piece. Paths start with 'cred' (and the holder's
 * 'grades/credentials').
 */
import type { Role } from '../../../contracts/tenancy.ts';
import type { InstScreenDef, InstTenantKind } from '../../../ui/screens/inst/registry.ts';

/** the elements of the two pages outside any institution, drawn by the root (src/composition/inst-root.ts page) */
export const CRED_CHECK_TAG = 'noema-cred-check';
export const CRED_WALLET_TAG = 'noema-cred-wallet';

const OFFICE: readonly Role[] = ['owner', 'admin', 'staff'];
const HOLDER: readonly Role[] = ['learner', 'guardian'];
const KINDS: readonly InstTenantKind[] = ['school', 'centre', 'university'];

const screen = (name: string, path: string, roles: readonly Role[], more: Pick<InstScreenDef, 'nav' | 'parent'> = {}): InstScreenDef => ({
  id: 'cred.' + name,
  area: 'cred',
  path,
  tag: 'noema-inst-cred-' + name,
  title: `inst.creds.${name}.title`,
  roles,
  kinds: KINDS,
  ...more,
});

export const CRED_SCREENS: readonly InstScreenDef[] = [
  screen('micros', 'cred', OFFICE, { nav: { label: 'inst.creds.nav.micros', icon: 'star', order: 79 } }),
  screen('micro', 'cred/micro/:microId', OFFICE, { parent: 'cred.micros' }),
  screen('award', 'cred/micro/:microId/award', OFFICE, { parent: 'cred.micro' }),
  screen('certificates', 'cred/certificates', OFFICE, { nav: { label: 'inst.creds.nav.certificates', icon: 'doc', order: 80 } }),
  screen('issued', 'cred/issued', OFFICE, { nav: { label: 'inst.creds.nav.issued', icon: 'list', order: 81 } }),
  screen('credential', 'cred/credential/:credentialId', OFFICE, { parent: 'cred.issued' }),
  screen('mine', 'grades/credentials/:credentialId', HOLDER),
];

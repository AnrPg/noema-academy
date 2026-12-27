/**
 * The kinds of learning platform the LMS screens speak of, and the kind an issuer most likely is: a module with no lit
 * and no words, so the inst frame's origin banner (src/composition/inst-root.ts) uses it without the LMS screens.
 */

/** the learning platforms the steps speak of in their own words (other: any LTI 1.3 platform) */
export const LMS_KINDS = ['moodle', 'canvas', 'blackboard', 'brightspace', 'other'] as const;
export type LmsKind = (typeof LMS_KINDS)[number];

/** the kind of platform an issuer (or any of its addresses) most likely is */
export function kindOfIssuer(issuer: string): LmsKind {
  const s = issuer.toLowerCase();
  if (s.includes('instructure') || s.includes('canvas')) return 'canvas';
  if (s.includes('moodle')) return 'moodle';
  if (s.includes('blackboard')) return 'blackboard';
  if (s.includes('brightspace') || s.includes('d2l')) return 'brightspace';
  return 'other';
}

/** the product's own name of a kind (Moodle, Canvas…: a name, never translated); '' for other */
export const lmsBrand = (kind: LmsKind): string => (kind === 'other' ? '' : kind.charAt(0).toUpperCase() + kind.slice(1));

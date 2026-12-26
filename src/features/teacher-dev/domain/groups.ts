/**
 * Practice groups per subject (docs/adr/100). A subject is a label: one of the tenant's subjects (its settings', docs/adr/049)
 * or one the first member writes; the same subject written another way (case, accents, spaces) is the same group. Pure.
 */
import { MAX_SUBJECT } from '../../../contracts/tdev-community.ts';

/** The subject as shown: trimmed, inner spaces folded; null when empty or too long. */
export function subjectLabel(raw: string): string | null {
  const s = raw.normalize('NFC').trim().replace(/\s+/g, ' ');
  return s && s.length <= MAX_SUBJECT ? s : null;
}

/** The key one group per subject is kept under: lower case, accents and spaces folded. */
export const subjectKey = (label: string): string =>
  label
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('en')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

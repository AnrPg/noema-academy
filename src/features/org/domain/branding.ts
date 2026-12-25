/**
 * A tenant's branding (plan S1-HIER, docs/adr/081), pure: the WCAG 2.1 contrast of its accent colour, a darker accent
 * that passes when one does not, and the checks of its logo and its own domain. Branding is a logo and an accent only:
 * it never replaces a person's own character or theme (the app keeps theirs and adds the tenant's logo and accent to
 * the tenant's chrome).
 */
import { SCHOOL_LIMITS } from '../../../contracts/school.ts';

const channel = (c: number): number => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const rgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

/** The relative luminance of #rrggbb (WCAG 2.1). */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** The contrast ratio of two colours, 1–21 (WCAG 2.1), rounded to two decimals. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

/**
 * The accent is used as a button's background under white text, and as the colour of links and marks on the white page:
 * both must reach 4.5:1 (AA for normal text). Against white both ratios are the same number.
 */
export const accentContrast = (accent: string): { readonly withWhiteText: number; readonly onWhitePage: number } => {
  const c = contrast(accent, '#ffffff');
  return { withWhiteText: c, onWhitePage: c };
};
export const accentPasses = (accent: string): boolean => accentContrast(accent).withWhiteText >= SCHOOL_LIMITS.minContrast;

/** The same hue made darker step by step until it passes (the suggestion that comes with a refusal). */
export function darkerAccent(accent: string): string {
  const [r, g, b] = rgb(accent);
  for (let k = 1; k <= 100; k++) {
    const f = 1 - k / 100;
    const hex = `#${[r, g, b]
      .map(v =>
        Math.round(v * f)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')}`;
    if (accentPasses(hex)) return hex;
  }
  return '#000000';
}

/** A domain as kept (lower case, no trailing dot), or null when it is not a host name the tenant could own. */
export function cleanDomain(raw: string): string | null {
  const d = raw.trim().toLowerCase().replace(/\.$/, '');
  if (d.length > SCHOOL_LIMITS.maxDomain || !/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(d)) return null;
  // the app's own names are never a tenant's
  if (/(^|\.)noema-academy\.com$/.test(d) || /\.(localhost|local|internal)$/.test(d)) return null;
  return d;
}

/** A logo is a file of the tenant's vault (vault:…) or an https URL. */
export const logoOk = (ref: string): boolean => /^(https:\/\/[^\s]+|vault:[^\s]+)$/.test(ref) && ref.length <= SCHOOL_LIMITS.maxLogoRef;

/** A verification token: url-safe characters from random bytes. */
export function domainToken(bytes: Uint8Array): string {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  return [...bytes].map(b => A[b % 64] ?? 'A').join('');
}

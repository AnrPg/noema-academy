/**
 * The interface locales and the rules that pick one (docs/i18n.md §2; formerly the top of engine/i18n.js). Pure: the
 * configuration, the device's languages and the host are given.
 *
 *   LOCALES (endonyms, never flags) · chainOf(tag) · flagOf(tag, config, preview) · matchLocale(raw, usable) ·
 *   draftAllowed(…) · isolateParams(…): a text put into a right-to-left message is bidi-isolated · agoParts(ms): the unit of “3 days ago”
 */
import type { LocaleConfig } from '../../../ports/i18n.ts';

export interface UiLocale {
  readonly tag: string;
  readonly name: string;
  readonly dir: 'ltr' | 'rtl';
  /** a person's family name comes first (ja, zh) */
  readonly familyFirst?: boolean;
  /** a pseudo-locale for testing (never offered unless config.pseudoLocales) */
  readonly pseudo?: boolean;
}
export type LocaleFlag = 'on' | 'preview' | 'off';

/* i18n-ignore-start */ // endonyms: each language's own name
const ALL: readonly Omit<UiLocale, 'dir'>[] = [
  { tag: 'en', name: 'English' },
  { tag: 'el', name: 'Ελληνικά' },
  { tag: 'ru', name: 'Русский' },
  { tag: 'fr', name: 'Français' },
  { tag: 'ar-EG', name: 'العربية (مصر)' },
  { tag: 'de', name: 'Deutsch' },
  { tag: 'hi', name: 'हिन्दी' },
  { tag: 'zh-Hans', name: '中文（简体）' },
  { tag: 'zh-Hant', name: '中文（繁體）' },
  { tag: 'ja', name: '日本語' },
  { tag: 'it', name: 'Italiano' },
  { tag: 'es-ES', name: 'Español (España)' },
  { tag: 'sq', name: 'Shqip' },
  { tag: 'pt-PT', name: 'Português (Portugal)' },
  { tag: 'tr', name: 'Türkçe' },
  // pseudo-locales for testing: accented +40 %, and right-to-left
  { tag: 'en-XA', name: '[Ƥşḗŭḓǿ]', pseudo: true },
  { tag: 'ar-XB', name: '[ˁƤşḗŭḓǿ RTL]', pseudo: true },
];
/* i18n-ignore-end */
const RTL = new Set(['ar-EG', 'ar-XB']);
/** The UI locales, English first. */
export const LOCALES: readonly UiLocale[] = Object.freeze(
  ALL.map(L =>
    Object.freeze({
      ...L,
      dir: RTL.has(L.tag) ? ('rtl' as const) : ('ltr' as const),
      ...(/^(zh|ja)/.test(L.tag) ? { familyFirst: true } : {}),
    }),
  ),
);
const BY: ReadonlyMap<string, UiLocale> = new Map(LOCALES.map(L => [L.tag.toLowerCase(), L]));
/** the locale of a tag (any case), if it is a UI locale */
export const localeOf = (tag: string): UiLocale | undefined => BY.get(tag.toLowerCase());
/** the locales shipped on by default */
const DEFAULT_ON = new Set(['el', 'ru', 'fr']);

/** The fallback chain of a locale: itself, its language without the region, English (Traditional never falls to Simplified). */
export function chainOf(tag: string): string[] {
  const out = [tag],
    parts = tag.split('-');
  if (parts.length > 1 && !/^zh-/i.test(tag) && parts[0]) out.push(parts[0]);
  if (!out.includes('en')) out.push('en');
  return out;
}

/** 'on' | 'preview' | 'off' for a locale (English is always on; el, ru and fr default to on). */
export function flagOf(tag: string, config: LocaleConfig): LocaleFlag {
  if (tag === 'en') return 'on';
  const L = localeOf(tag);
  if (!L) return 'off';
  if (L.pseudo) return config.pseudoLocales ? 'on' : 'off';
  const f = config.locales?.[L.tag] ?? (DEFAULT_ON.has(L.tag) ? 'on' : 'off');
  return f === 'on' || f === 'preview' ? f : 'off';
}
/** a locale that may be shown here: on, or 'preview' on a deploy preview */
export const usableIn = (tag: string, config: LocaleConfig, preview: boolean): boolean => {
  const f = flagOf(tag, config);
  return f === 'on' || (f === 'preview' && preview);
};
/** Is this host a deploy preview (Netlify: deploy-preview-12--site, branch--site)? */
export const isPreviewHost = (hostname: string, config: LocaleConfig): boolean =>
  !!config.i18nPreview || /^(deploy-preview-\d+|[\w-]+--)/.test(hostname);

/** A language tag (BCP 47, any case, _ or -) → the UI locale it means if usable (RFC 4647 lookup with a few equivalences), else null. */
export function matchLocale(raw: unknown, usable: (tag: string) => boolean): string | null {
  if (typeof raw !== 'string' || !raw) return null;
  const lo = raw.replace(/_/g, '-').trim().toLowerCase(),
    base = lo.split('-')[0] ?? '';
  const exact = localeOf(lo);
  if (exact && usable(exact.tag)) return exact.tag;
  if (base === 'zh') {
    const x = /-(hant|tw|hk|mo)\b/.test(lo) ? 'zh-Hant' : 'zh-Hans';
    return usable(x) ? x : null;
  }
  const byBase = ({ es: 'es-ES', pt: 'pt-PT', ar: 'ar-EG' } as Readonly<Record<string, string>>)[base] ?? localeOf(base)?.tag ?? null;
  return byBase && usable(byBase) ? byBase : null;
}

/** May Claude's draft (not yet reviewed in Weblate) of a key be shown in a locale? In a 'preview' locale yes; in one that is
    'on' too (unless config.i18nDrafts === false) — but never a key marked sensitive (legal, billing, safety). */
export function draftAllowed(tag: string, key: string, config: LocaleConfig, sensitive: readonly string[]): boolean {
  if (config.i18nDrafts === true) return true;
  if (sensitive.includes(key)) return false;
  const f = flagOf(tag, config);
  return f === 'preview' || (f === 'on' && config.i18nDrafts !== false);
}

export type Params = Readonly<Record<string, unknown>>;
/** In a right-to-left locale a text put into a message ({title}, {name} …: often left-to-right) is bidi-isolated (FSI … PDI),
    so its direction neither takes from nor gives to the sentence around it. Only plain {x} arguments: numbers, plurals and
    selects keep their values. names: the plain arguments of the message (simpleArgs). */
export function isolateParams(params: Params, names: ReadonlySet<string>): Params {
  let out = params;
  for (const k of names) {
    const v = params[k];
    if (typeof v === 'string' && v) {
      if (out === params) out = { ...params };
      (out as Record<string, unknown>)[k] = '\u2068' + v + '\u2069';
    }
  }
  return out;
}
/** the names of a message's plain {x} arguments */
export const simpleArgs = (message: string): Set<string> => new Set([...message.matchAll(/\{\s*(\w+)\s*\}/g)].map(m => m[1] ?? ''));

/** “3 days ago”: the value and unit of a time difference (ms; negative = past), in the largest fitting unit. */
export function agoParts(diffMs: number): readonly [number, Intl.RelativeTimeFormatUnit] {
  const s = Math.round(diffMs / 1000),
    a = Math.abs(s);
  if (a < 60) return [s, 'second'];
  if (a < 3600) return [Math.round(s / 60), 'minute'];
  if (a < 86400) return [Math.round(s / 3600), 'hour'];
  if (a < 2592000) return [Math.round(s / 86400), 'day'];
  if (a < 31536000) return [Math.round(s / 2592000), 'month'];
  return [Math.round(s / 31536000), 'year'];
}

/**
 * I18n port: the interface language (docs/ARCHITECTURE.md §4, docs/i18n.md).
 *
 * `t(key, params)` formats a catalog message (ICU: plurals, selects, numbers in the locale's digits) in the current UI
 * locale, falling back along its chain to English; `err(e)` gives the words for an error (its "err." + code message, else
 * its English message: docs/i18n.md §6.1). Formats are Intl's, never hand-made. In the browser the adapter sits over the
 * runtime (src/features/i18n/application/runtime.ts, window.NoemaI18n) and its catalogs (i18n/<component>/*.arb →
 * engine/i18n/<locale>.js); the runtime reaches its page through the I18nHost port below.
 */
import type { Unsubscribe } from './common.ts';

export type MessageParams = { readonly [key: string]: string | number | boolean | null | undefined };
export type TextDirection = 'ltr' | 'rtl';

export interface I18nFormats {
  number(n: number, options?: Intl.NumberFormatOptions): string;
  percent(ratio: number, options?: Intl.NumberFormatOptions): string;
  /** '' for a missing or broken time stamp (never a RangeError). */
  date(moment: Date | number | string, options?: Intl.DateTimeFormatOptions): string;
  time(moment: Date | number | string, options?: Intl.DateTimeFormatOptions): string;
  relative(value: number, unit: Intl.RelativeTimeFormatUnit): string;
  list(items: readonly string[], options?: Intl.ListFormatOptions): string;
  compare(a: string, b: string): number;
  /** a language's name in the interface language (Intl.DisplayNames; the code when it has none) */
  language(code: string): string;
}

export interface I18n {
  t(key: string, params?: MessageParams): string;
  has(key: string): boolean;
  /** The words for an error: { code, params, message } or an Error with .code → t('err.' + code), else its message. */
  err(error: unknown): string;
  /** The CLDR plural category of n in the current locale. */
  plural(n: number): Intl.LDMLPluralRule;
  locale(): string;
  /** The fallback chain of a locale (default: the current one), most wanted first: itself, its language without the region,
      English (zh-Hant never falls to zh). A translated record (a pack's, a Roadmap's) is picked along it. */
  chain(locale?: string): readonly string[];
  dir(): TextDirection;
  readonly format: I18nFormats;
  onChange(listener: (locale: string) => void): Unsubscribe;
}

/* ---------- the runtime's page (I18nHost): where the catalogs, the device and <html> are ---------- */

/** one locale's built catalog (engine/i18n/<tag>.js) */
export interface Catalog {
  /** approved messages */
  readonly m?: Readonly<Record<string, string>>;
  /** Claude's drafts */
  readonly d?: Readonly<Record<string, string>>;
  /** the keys never shown as a draft (English only) */
  readonly s?: readonly string[];
}
/** the catalogs loaded so far, by locale (the catalog scripts fill it: window.NOEMA_I18N) */
export type CatalogRegistry = Record<string, Catalog | undefined>;
/** one ICU message, compiled for a locale */
export interface MessageFormatter {
  format(values?: Readonly<Record<string, unknown>>): unknown;
}
/** intl-messageformat's class */
export type MessageFormatClass = new (
  message: string,
  locale: string,
  formats?: undefined,
  opts?: { ignoreTag: boolean },
) => MessageFormatter;
/** the deployment's switches (config.js) */
export interface LocaleConfig {
  /** per locale: 'on' | 'preview' (deploy previews only) | 'off' */
  readonly locales?: Readonly<Record<string, string>>;
  readonly pseudoLocales?: boolean;
  /** Claude's drafts: true everywhere, false never, else in 'preview' and 'on' locales */
  readonly i18nDrafts?: boolean;
  /** the site counts as a deploy preview */
  readonly i18nPreview?: boolean;
}
export interface I18nHost {
  readonly catalogs: CatalogRegistry;
  /** the ICU formatter (undefined: messages fill plain {x} only) */
  messageFormat(): MessageFormatClass | undefined;
  config(): LocaleConfig;
  hostname(): string;
  /** the device's languages, most wanted first */
  languages(): readonly string[];
  /** the last account's settings (lang, numerals), read before any account is open */
  settings(): { readonly lang?: unknown; readonly numerals?: unknown };
  /** runs the catalog of a locale → whether it loaded (false where there is no page) */
  loadCatalog(tag: string): Promise<boolean>;
  /** <html lang dir> follow the UI locale (lang only the first time) */
  apply(locale: { readonly tag: string; readonly dir: TextDirection }, first: boolean): void;
  now(): number;
  warn(message: string): void;
}

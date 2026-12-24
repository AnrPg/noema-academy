/**
 * The I18nHost port over the page (docs/i18n.md): the registry the catalog scripts fill (window.NOEMA_I18N; English comes
 * with the page, another locale is a <script> engine/i18n/<tag>.js next to the page's), the vendored intl-messageformat
 * (engine/vendor/intl-messageformat.iife.js: window.IntlMessageFormat), config.js, the device's languages and <html>.
 */
import type { CatalogRegistry, I18nHost, LocaleConfig, MessageFormatClass } from '../../ports/i18n.ts';

export interface I18nPage {
  NOEMA_I18N?: CatalogRegistry;
  readonly NOEMA_CONFIG?: LocaleConfig;
  readonly IntlMessageFormat?: MessageFormatClass | { IntlMessageFormat?: MessageFormatClass; default?: MessageFormatClass };
  readonly navigator?: { readonly languages?: readonly string[]; readonly language?: string };
  readonly location?: { readonly hostname?: string };
  readonly document?: Document;
  readonly console?: { warn(...a: unknown[]): void };
}

/** base: the URL of engine/i18n/ (where the catalogs are); settings: the last account's a:settings */
export function pageI18nHost(
  page: I18nPage,
  base: string,
  settings: () => { lang?: unknown; numerals?: unknown },
  now: () => number,
): I18nHost {
  page.NOEMA_I18N ??= {};
  return {
    catalogs: page.NOEMA_I18N,
    messageFormat: () => {
      const M = page.IntlMessageFormat;
      if (!M) return undefined;
      return typeof M === 'function' ? M : (M.IntlMessageFormat ?? M.default);
    },
    config: () => page.NOEMA_CONFIG ?? {},
    hostname: () => page.location?.hostname ?? '',
    languages: () => {
      const n = page.navigator;
      if (n?.languages?.length) return n.languages;
      return n?.language ? [n.language] : [];
    },
    settings,
    loadCatalog: tag =>
      new Promise(res => {
        const doc = page.document;
        if (!doc?.head) {
          res(false);
          return;
        }
        const s = doc.createElement('script');
        s.src = base + tag + '.js';
        s.async = true;
        s.onload = () => {
          res(true);
        };
        s.onerror = () => {
          res(false);
        };
        doc.head.append(s);
      }),
    apply(L, first) {
      const d = page.document?.documentElement;
      if (!d) return;
      if (first) d.lang = L.tag;
      d.dir = L.dir;
      d.dataset['uiLocale'] = L.tag;
    },
    now,
    warn: m => page.console?.warn(m),
  };
}

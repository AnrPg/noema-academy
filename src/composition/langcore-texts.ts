/**
 * The catalogs of the language runtime's words (src/features/languages/domain/lang-text.ts: lc.* keys, docs/i18n.md), as the
 * composition roots give them: in the page over NoemaI18n (src/features/i18n), English from the built catalog NOEMA_I18N.en with
 * the vendored IntlMessageFormat until NoemaI18n is up; in Node (tests, tools, the skill's scripts) the English catalog of
 * tools/i18n/node.js, so Node prints the same English as the app.
 */
import type { LangTexts, TextParams } from '../features/languages/domain/lang-text.ts';

/** The constructor of intl-messageformat (engine/vendor/intl-messageformat.iife.js). */
export type MessageFormatCtor = new (
  message: string,
  locale: string,
  formats?: unknown,
  opts?: { ignoreTag?: boolean },
) => { format(params: TextParams): unknown };

/** An English formatter over a catalog ({key: ICU message}): a missing key reads as its last segment, as NoemaI18n does. */
export function englishFormatter(
  messages: Readonly<Record<string, string>>,
  IMF: MessageFormatCtor,
): (key: string, params: TextParams) => string {
  const cache = new Map<string, { format(params: TextParams): unknown }>();
  return (key, params) => {
    const msg = messages[key];
    if (msg == null) return key.split('.').pop() ?? key;
    let f = cache.get(key);
    if (!f) {
      try {
        f = new IMF(msg, 'en', undefined, { ignoreTag: true });
      } catch {
        f = { format: () => msg }; // a message the formatter cannot parse is shown as written
      }
      cache.set(key, f);
    }
    const out = f.format(params);
    return Array.isArray(out) ? out.join('') : String(out);
  };
}

interface PageI18n {
  t?(key: string, params?: TextParams, locale?: string): string;
  match?(locale: string): string | null;
  locale?: string;
}
interface PageGlobals {
  NoemaCore?: {
    i18nRuntime?: PageI18n;
  };
  NOEMA_I18N?: { en?: { m?: Record<string, string> } };
  IntlMessageFormat?: MessageFormatCtor | { IntlMessageFormat?: MessageFormatCtor; default?: MessageFormatCtor };
}
const ctorOf = (M: PageGlobals['IntlMessageFormat']): MessageFormatCtor | null => {
  if (!M) return null;
  if (typeof M === 'function') return M;
  return M.IntlMessageFormat || M.default || null;
};

/** The page's catalogs: NoemaI18n when it is up (looked up on every call: it loads after this bundle), else English. */
export function pageLangTexts(g: PageGlobals = globalThis as PageGlobals): LangTexts {
  let en: ((key: string, params: TextParams) => string) | null = null;
  const english = (key: string, params: TextParams): string => {
    if (!en) {
      const cat = g.NOEMA_I18N?.en?.m,
        M = ctorOf(g.IntlMessageFormat);
      if (cat && M) en = englishFormatter(cat, M);
    }
    return en ? en(key, params) : (key.split('.').pop() ?? key);
  };
  return {
    t: (key, params, locale) => {
      const N = g.NoemaCore?.i18nRuntime;
      if (N?.t) return locale ? N.t(key, params, locale) : N.t(key, params);
      return english(key, params);
    },
    locale: () => g.NoemaCore?.i18nRuntime?.locale || 'en',
    match: locale => g.NoemaCore?.i18nRuntime?.match?.(locale) ?? null,
    en: english,
  };
}

/** Node's catalogs: English only (no account, no screen), formatted by `en`. */
export function englishLangTexts(en: (key: string, params: TextParams) => string): LangTexts {
  return { t: (key, params) => en(key, params), locale: () => 'en', match: () => null, en };
}

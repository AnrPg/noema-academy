/**
 * The interface-language runtime (docs/i18n.md; formerly engine/i18n.js) — the one i18n runtime of the page, made by the
 * browser root (build/app.js) over its page (the I18nHost port: src/adapters/browser/i18n-host.ts) and published as
 * window.NoemaI18n for the older scripts; the I18n port's browser adapter (src/adapters/browser/i18n.ts) sits on it.
 *
 *   • catalogs: i18n/<component>/<locale>.arb (ICU MessageFormat), built by tools/i18n/build.js into engine/i18n/<locale>.js,
 *     each a script that fills the registry window.NOEMA_I18N[tag] = { m: messages, d: drafts, s: sensitive keys }; English
 *     comes with the page, any other locale lazily (a <script> next to the page's);
 *   • t(key, params) formats with intl-messageformat (the vendored engine/vendor/intl-messageformat.iife.js: plurals, select,
 *     numbers in the locale's digits) along the locale's fallback chain; a missing key shows its last part, logged once;
 *   • the locale: the account's choice (a:settings.lang; Arabic digits: a:settings.numerals), else the device's languages,
 *     else English; each locale has a flag in config.js (locales: { tag: 'on' | 'preview' | 'off' });
 *   • Intl helpers: numbers, dates, relative time, lists, collation, plural categories, names order.
 *
 * The older API stays: NoemaI18n.t(key, vars, pref), .lang(pref), .browser(), .LANGS, .LOCALES, .fmt, .use, .load, .ready.
 */
import {
  agoParts,
  chainOf,
  draftAllowed,
  flagOf,
  isolateParams,
  isPreviewHost,
  localeOf,
  LOCALES,
  matchLocale,
  simpleArgs,
  usableIn,
  type LocaleFlag,
  type Params,
  type UiLocale,
} from '../domain/locales.ts';
import { NOTICE_KEYS } from '../../../kernel/errors.ts';
import type { CatalogRegistry, I18nHost, MessageFormatter } from '../../../ports/i18n.ts';

export interface I18nFmt {
  number(n: number, o?: Intl.NumberFormatOptions): string;
  percent(x: number, o?: Intl.NumberFormatOptions): string;
  date(d: Date | number | string, o?: Intl.DateTimeFormatOptions): string;
  time(d: Date | number | string, o?: Intl.DateTimeFormatOptions): string;
  relative(v: number, unit: Intl.RelativeTimeFormatUnit, o?: Intl.RelativeTimeFormatOptions): string;
  ago(ts: number | string, now?: number): string;
  list(items: readonly unknown[], o?: Intl.ListFormatOptions): string;
  collator(o?: Intl.CollatorOptions): Intl.Collator;
  compare(a: unknown, b: unknown): number;
  plural(n: number): Intl.LDMLPluralRule;
  name(given: string, family: string): string;
  langName(code: string): string;
  upper(s: unknown): string;
  lower(s: unknown): string;
}

/** window.NoemaI18n: the runtime with its older API */
export interface I18nRuntime {
  t(key: string, params?: Params | null, pref?: unknown): string;
  has(key: string, tag?: string): boolean;
  err(e: unknown): string;
  lang(pref: unknown): string;
  browser(): string;
  match(raw: unknown): string | null;
  chain(tag: string): string[];
  use(pref: unknown, o?: { digits?: Readonly<Record<string, string>> }): Promise<string>;
  load(tag: string): Promise<string>;
  readonly ready: Promise<string>;
  flag(tag: string): LocaleFlag;
  available(): UiLocale[];
  onChange(listener: (locale: string) => void): void;
  readonly locale: string;
  readonly dir: 'ltr' | 'rtl';
  setDigits(tag: string, nu: string): void;
  readonly fmt: I18nFmt;
  readonly LOCALES: readonly UiLocale[];
  readonly LANGS: readonly (readonly [string, string])[];
  missingKeys(): string[];
  readonly catalogs: CatalogRegistry;
}

const toText = (x: unknown): string => (typeof x === 'string' ? x : x == null ? '' : typeof x === 'number' ? String(x) : JSON.stringify(x));
const asDate = (d: Date | number | string): Date => (d instanceof Date ? d : new Date(d));

export function createI18nRuntime(env: I18nHost): I18nRuntime {
  const CAT = env.catalogs;
  const loading = new Map<string, Promise<boolean>>();
  const cache = new Map<string, MessageFormatter>(),
    missing = new Set<string>(),
    simple = new Map<string, Set<string>>();
  const listeners: ((l: string) => void)[] = [];
  const preview = (): boolean => isPreviewHost(env.hostname(), env.config());
  const usable = (tag: string): boolean => usableIn(tag, env.config(), preview());
  const match = (raw: unknown): string | null => matchLocale(raw, usable);
  /** the device's best supported locale (or 'en') */
  const browser = (): string => env.languages().map(match).find(Boolean) ?? 'en';
  /** the locale to show for a preference (the account's settings.lang): the preference when usable, else the device's, else English */
  const lang = (pref: unknown): string => match(pref) ?? browser();

  /** Loads a locale's catalog (and its fallbacks) → the tag. English comes with the page. */
  function load(tag: string): Promise<string> {
    const wanted = chainOf(tag).filter(t => !CAT[t] && t !== 'en' && localeOf(t));
    return Promise.all(
      wanted.map(t => {
        let p = loading.get(t);
        if (!p) {
          p = env.loadCatalog(t).then(ok => {
            if (!ok) env.warn('[i18n] no catalog for ' + t);
            return ok;
          });
          loading.set(t, p);
        }
        return p;
      }),
    ).then(() => {
      cache.clear();
      return tag;
    });
  }
  /** the message of a key for a locale: approved first, then a draft, along the chain */
  function source(tag: string, key: string): readonly [string, string] | null {
    const sensitive = CAT['en']?.s ?? [];
    for (const t of chainOf(tag)) {
      const c = CAT[t];
      if (!c) continue;
      const m = c.m?.[key];
      if (m != null) return [m, t];
      const d = c.d?.[key];
      if (d != null && draftAllowed(t, key, env.config(), sensitive)) return [d, t];
    }
    return null;
  }

  const state = { locale: 'en', digits: {} as Record<string, string> };
  /** the locale string Intl uses: the tag plus the chosen digits (Arabic: arab by default, latn on request) */
  const intlTag = (tag: string): string => {
    const nu = state.digits[tag];
    return nu ? `${tag}-u-nu-${nu}` : tag;
  };
  function format(tag: string, key: string, params: Params | null | undefined): string {
    const src = source(tag, key);
    if (!src) {
      if (!missing.has(key)) {
        missing.add(key);
        env.warn('[i18n] missing key: ' + key);
      }
      return key.split('.').pop() ?? key;
    }
    const [msg, from] = src;
    const ck = tag + '\u0000' + key;
    let f = cache.get(ck);
    if (!f) {
      const M = env.messageFormat();
      if (!M) f = { format: p => msg.replace(/\{(\w+)\}/g, (m, k: string) => (p?.[k] != null ? toText(p[k]) : m)) };
      else
        try {
          f = new M(msg, intlTag(from === 'en' && tag !== 'en' ? 'en' : tag), undefined, { ignoreTag: true });
        } catch (e) {
          env.warn(`[i18n] invalid message ${key} (${from}): ${e instanceof Error ? e.message : toText(e)}`);
          f = { format: () => msg };
        }
      cache.set(ck, f);
    }
    let p: Params = params ?? {};
    if (localeOf(tag)?.dir === 'rtl') {
      let names = simple.get(msg);
      if (!names) simple.set(msg, (names = simpleArgs(msg)));
      p = isolateParams(p, names);
    }
    try {
      const out = f.format(p);
      return Array.isArray(out) ? out.map(toText).join('') : toText(out);
    } catch (e) {
      env.warn(`[i18n] ${key}: ${e instanceof Error ? e.message : toText(e)}`);
      return msg;
    }
  }
  /** t('home.due', { n: 3 }) in the current locale; the third argument (a preference) is kept for older callers */
  function t(key: string, params?: Params | null, pref?: unknown): string {
    let tag = state.locale;
    if (pref !== undefined) {
      tag = lang(pref);
      // not loaded yet: English now, the right words on the next draw
      if (!chainOf(tag).every(x => x === 'en' || CAT[x] || !localeOf(x))) void load(tag);
    }
    return format(tag, key, params);
  }
  const has = (key: string, tag: string = state.locale): boolean => source(tag, key) !== null;
  /** The words for an error: a backend answer { code, params, message } or an Error with .code/.params → t('err.' + code),
      an internal code the learner may be told about → its catalog key (NOTICE_KEYS of src/kernel/errors.ts), else its
      (English) message — older servers and unknown codes keep working (docs/i18n.md §6). */
  function err(e: unknown): string {
    if (e == null) return '';
    const o = e as { error?: unknown };
    const x = (o.error && typeof o.error === 'object' ? o.error : e) as { code?: unknown; params?: unknown; message?: unknown };
    const code = typeof x.code === 'string' ? x.code : '';
    const msg = toText(x.message) || (e instanceof Error ? e.message : toText(e));
    const key = code ? (NOTICE_KEYS[code] ?? 'err.' + code) : '';
    return key && has(key) ? t(key, (x.params ?? {}) as Params) : msg;
  }

  /* ---------- the current locale ---------- */
  try {
    const a = env.settings();
    state.locale = lang(a.lang);
    if (typeof a.numerals === 'string' && a.numerals) state.digits = { 'ar-EG': a.numerals };
  } catch (e) {
    env.warn('[i18n] the account’s settings: ' + (e instanceof Error ? e.message : toText(e)));
    state.locale = browser();
  }
  const current = (): UiLocale => localeOf(state.locale) ?? (LOCALES[0] as UiLocale);
  /** Switches to a locale (the account's preference, or null for the device's) → its tag once its catalog is in. */
  function use(pref: unknown, { digits }: { digits?: Readonly<Record<string, string>> } = {}): Promise<string> {
    const tag = lang(pref);
    if (digits) state.digits = { ...state.digits, ...digits };
    return load(tag).then(() => {
      const changed = tag !== state.locale;
      state.locale = tag;
      if (digits) cache.clear();
      env.apply(current(), false);
      if (changed)
        for (const f of listeners)
          try {
            f(tag);
          } catch (e) {
            env.warn('[i18n] a listener failed: ' + (e instanceof Error ? e.message : toText(e)));
          }
      return tag;
    });
  }
  const ready = load(state.locale).then(() => {
    env.apply(current(), true);
    return state.locale;
  });

  /* ---------- Intl helpers (never hand-formatted) ---------- */
  const coll: { c: Intl.Collator | null; loc: string | null } = { c: null, loc: null };
  const fmt: I18nFmt = {
    number: (n, o) => new Intl.NumberFormat(intlTag(state.locale), o).format(n),
    percent: (x, o) => new Intl.NumberFormat(intlTag(state.locale), { style: 'percent', maximumFractionDigits: 0, ...o }).format(x),
    // a missing or broken time stamp (an old record, a hand-edited backup) gives '' — never a RangeError that stops a page
    date: (d, o = { dateStyle: 'medium' }) => {
      const x = asDate(d);
      return Number.isNaN(x.getTime()) ? '' : new Intl.DateTimeFormat(intlTag(state.locale), o).format(x);
    },
    time: (d, o = { timeStyle: 'short' }) => {
      const x = asDate(d);
      return Number.isNaN(x.getTime()) ? '' : new Intl.DateTimeFormat(intlTag(state.locale), o).format(x);
    },
    relative: (v, unit, o = { numeric: 'auto' }) => new Intl.RelativeTimeFormat(intlTag(state.locale), o).format(v, unit),
    /** “3 days ago” from a time stamp (or an ISO date), in the largest fitting unit */
    ago(ts, now = env.now()) {
      const at = typeof ts === 'number' ? ts : new Date(ts).getTime();
      if (!Number.isFinite(at)) return '';
      const [v, u] = agoParts(at - now);
      return fmt.relative(v, u);
    },
    list: (items, o = { type: 'conjunction' }) => new Intl.ListFormat(state.locale, o).format(items.map(toText)),
    collator: (o = { sensitivity: 'base', numeric: true }) => new Intl.Collator(state.locale, o),
    // one Collator per locale: a sort calls this thousands of times
    compare: (a, b) => {
      if (!coll.c || coll.loc !== state.locale) {
        coll.c = fmt.collator();
        coll.loc = state.locale;
      }
      return coll.c.compare(toText(a), toText(b));
    },
    plural: n => new Intl.PluralRules(state.locale).select(n),
    /** a person's name in the locale's order (family first for ja and zh) */
    name: (given, family) => (current().familyFirst ? [family, given].filter(Boolean).join('') : [given, family].filter(Boolean).join(' ')),
    /** a language's name in the UI language (Intl.DisplayNames) */
    langName: code => {
      try {
        return new Intl.DisplayNames([state.locale, 'en'], { type: 'language' }).of(code) ?? code;
      } catch {
        return code; // a code Intl does not know: shown as it is
      }
    },
    /** locale-aware case: Greek uppercase without accents comes from the locale rules */
    upper: s => toText(s).toLocaleUpperCase(state.locale),
    lower: s => toText(s).toLocaleLowerCase(state.locale),
  };

  return {
    t,
    has,
    err,
    lang,
    browser,
    match,
    chain: chainOf,
    use,
    load,
    ready,
    flag: tag => flagOf(tag, env.config()),
    /** the locales offered in the picker: those switched on (and preview ones on deploy previews) */
    available: () => LOCALES.filter(L => usable(L.tag)),
    onChange: f => {
      listeners.push(f);
    },
    get locale() {
      return state.locale;
    },
    get dir() {
      return current().dir;
    },
    setDigits: (tag, nu) => {
      state.digits = { ...state.digits, [tag]: nu };
      cache.clear();
    },
    fmt,
    LOCALES,
    /** older callers: [[tag, endonym]] (filtered by available() where offered) */
    LANGS: LOCALES.filter(L => !L.pseudo).map(L => [L.tag, L.name] as const),
    missingKeys: () => [...missing],
    catalogs: CAT,
  };
}

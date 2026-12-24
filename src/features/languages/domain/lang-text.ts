/**
 * The words a learner reads in the language courses (docs/i18n.md: catalog i18n/langcore, keys lc.*), the TypeScript home of
 * engine/langcore.js's lc* helpers.
 *
 *   lcU / lcUP   lc.ui.*    the interface: exercise instructions, labels, feedback — in the UI language;
 *   lcX / lcXP   lc.expl.*  explanations: “why” lines, grammar terms, notes — in the explanation locale (D19, docs/language-packs.md
 *                           §2.2: setExplainLocale, called by the app when a course opens; the UI language until then).
 *   …P variants return parts [text | {w, lang} …] for messages with words of a learned language inside (the UI renders them).
 *   lcEn: English whatever the UI language — for the prompts, which stay English.
 *
 * Pure: the catalogs come in through setLangTexts (the composition root: over NoemaI18n in the page, the English catalog in
 * Node). Without one a key reads as its last segment, as NoemaI18n does for a missing key.
 */

/** A message's parameters: plain values, or (for the …P variants) a word of a learned language or parts. */
export type TextParam = string | number | boolean | null | undefined | object;
export type TextParams = Readonly<Record<string, TextParam>>;

/** The catalogs the texts come from (set by the composition root). */
export interface LangTexts {
  /** The message in the UI language, or in `locale` when given (a locale that `match` returned). */
  t(key: string, params: TextParams, locale?: string): string;
  /** The UI locale ('en' when none is known). */
  locale(): string;
  /** The offered locale that stands for `locale`, or null (the explanation locale then follows the UI). */
  match(locale: string): string | null;
  /** The message in English, whatever the UI language. */
  en(key: string, params: TextParams): string;
}

const lastSegment = (key: string): string => key.split('.').pop() ?? key;

/** Before the composition root sets the catalogs: every key reads as its last segment. */
const NO_TEXTS: LangTexts = {
  t: key => lastSegment(key),
  locale: () => 'en',
  match: () => null,
  en: key => lastSegment(key),
};

let texts: LangTexts = NO_TEXTS;
/** D19: the explanation locale, set when a course opens (null: the UI language). */
let explainLocale: string | null = null;

/** The composition root's catalogs (null: back to none). */
export function setLangTexts(t: LangTexts | null): void {
  texts = t ?? NO_TEXTS;
}

/** D19: the explanation locale (docs/language-packs.md §2.2) — set by the app when a course opens; lc.expl.* follow it. */
export function setExplainLocale(loc?: string | null): void {
  explainLocale = loc || null;
}

/** English, whatever the UI language (the prompts, which stay English). */
export const lcEn = (key: string, params?: TextParams): string => texts.en(key, params ?? {});
/** The UI language. */
export const lcU = (key: string, params?: TextParams): string => texts.t(key, params ?? {});
/** The UI locale. */
export const lcLocale = (): string => texts.locale();
/** The explanation locale's words (the UI language when no explanation locale is set or offered). */
export const lcX = (key: string, params?: TextParams): string => {
  const loc = explainLocale ? texts.match(explainLocale) : null;
  return loc ? texts.t(key, params ?? {}, loc) : texts.t(key, params ?? {});
};

/** A part of a message with words inside: text, or whatever object the caller put in (a word {w, lang}). */
export type TextPart = string | object;

/** A message as parts: params that are objects ({w, lang}) or arrays of parts are put in as they are. */
function lcParts(fmt: (key: string, params: TextParams) => string, key: string, params?: TextParams): TextPart[] {
  const rich: object[] = [],
    p: Record<string, TextParam> = {};
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v && typeof v === 'object') {
      p[k] = '\uE000' + String(rich.length) + '\uE001';
      rich.push(v);
    } else p[k] = v;
  }
  const out: TextPart[] = [];
  for (const piece of fmt(key, p).split(/(\uE000\d+\uE001)/)) {
    const m = /^\uE000(\d+)\uE001$/.exec(piece);
    if (!m) {
      if (piece) out.push(piece);
      continue;
    }
    const v = rich[Number(m[1])];
    if (Array.isArray(v)) out.push(...(v as TextPart[]));
    else out.push(v as TextPart);
  }
  return out;
}
export const lcUP = (key: string, params?: TextParams): TextPart[] => lcParts(lcU, key, params);
export const lcXP = (key: string, params?: TextParams): TextPart[] => lcParts(lcX, key, params);

/** “a or b or c” (lc.expl.or joins two at a time). */
export const lcOr = (items: readonly string[]): string => (items.length ? items.reduce((a, b) => lcX('lc.expl.or', { a, b })) : '');

/** The labels of a table of codes (grammar tags, parts of speech …): {code: key} read in the current language each time. */
export function lcLabels(keys: Readonly<Record<string, string>>, fmt: (key: string) => string = lcX): Readonly<Record<string, string>> {
  const o: Record<string, string> = {};
  for (const [code, key] of Object.entries(keys))
    Object.defineProperty(o, code, { enumerable: true, configurable: true, get: () => fmt(key) });
  return o;
}

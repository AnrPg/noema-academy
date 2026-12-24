/**
 * Subject packs in several languages (docs/i18n.md §10, pack format v3). The interface language never changes a pack's
 * content by itself; a pack MAY offer its metadata (subject.i18n) and its chapters (pack.translations) in other languages,
 * and the learner sees them when the pack has their interface locale (or its language: es-ES → es; never English for
 * someone else). Otherwise: the pack's own texts, with a small tag naming their language.
 */
import type { Pack, PackChapter, Rest, SubjectEntry } from './model.ts';

/** The interface locale and its fallback chain (I18n.chain), most wanted first. */
export interface LocaleView {
  readonly ui: string;
  readonly chain: readonly string[];
}

/** The language of a tag as packs and tags compare them: its primary subtag, lower case (Chinese keeps its script/region). */
export const langKey = (tag: unknown): string => {
  const x = typeof tag === 'string' && tag ? tag : 'en';
  return /^zh-/i.test(x) ? x.toLowerCase() : (x.split('-')[0] ?? x).toLowerCase();
};

/** The one of `offered` to show (a key of subject.i18n / pack.translations), or null: the pack's own texts (`own`). */
export function packLocale(offered: readonly unknown[] | null | undefined, own: string | null | undefined, at: LocaleView): string | null {
  const keys = (offered ?? []).filter((x): x is string => typeof x === 'string');
  if (!keys.length) return null;
  const mine = (own || 'en').toLowerCase();
  const want = at.chain.filter(t => t !== 'en' || langKey(at.ui) === 'en');
  for (const t of want) {
    if (t.toLowerCase() === mine) return null;
    const k = keys.find(x => x.toLowerCase() === t.toLowerCase());
    if (k) return k;
  }
  return null;
}

const WORDS = ['title', 'appTitle', 'description', 'searchExamples'] as const;
const PARTS = ['hero', 'tutor'] as const;

/** A subject (pack.subject, a registry entry, a synced card) as the learner sees it: its words in their language when the
    pack offers it (metaLocale), and the language its content is shown in (contentLang). */
export function localizedSubject<S extends Rest>(s: S, at: LocaleView): S & { contentLang: string; metaLocale?: string } {
  const own = typeof s['language'] === 'string' && s['language'] ? s['language'] : 'en';
  const locales = Array.isArray(s['contentLocales']) ? (s['contentLocales'] as readonly unknown[]) : null;
  const out: Record<string, unknown> = { ...s, contentLang: packLocale(locales, own, at) ?? own };
  const i18n = s['i18n'];
  const loc = i18n && typeof i18n === 'object' ? packLocale(Object.keys(i18n), own, at) : null;
  if (!loc) return out as S & { contentLang: string };
  const words = (i18n as Record<string, Rest | undefined>)[loc] ?? {};
  out['metaLocale'] = loc;
  for (const k of WORDS) {
    const v = words[k];
    if (typeof v === 'string' && v.trim()) out[k] = v;
  }
  for (const k of PARTS) {
    const v = words[k];
    if (v && typeof v === 'object') out[k] = { ...(s[k] ?? {}), ...(v as Rest) };
  }
  return out as S & { contentLang: string; metaLocale: string };
}

const idsOf = (x: PackChapter, k: 'sections'): string => (x[k] ?? []).map(y => y.id).join();

/** The chapters to study: the pack's translation for `loc` (same ids, so progress is shared), chapter by chapter; a chapter
    without a translation — or whose sections differ — stays in the pack's language; items a translation lacks (a later
    patch) are kept from the source, so nothing is lost. */
export function translatedChapters(pack: Pack, loc: string): PackChapter[] {
  const t0 = pack.translations?.[loc]?.chapters;
  const tr = new Map((Array.isArray(t0) ? (t0 as readonly PackChapter[]) : []).map(c => [c.id, c]));
  return pack.chapters.map(c => {
    const t = tr.get(c.id);
    if (!t || idsOf(t, 'sections') !== idsOf(c, 'sections')) return c;
    const fill = <K extends 'exercises' | 'flashcards' | 'debug'>(k: K): NonNullable<PackChapter[K]>[number][] => {
      const own = (t[k] ?? []) as readonly { id: string }[],
        have = new Set(own.map(x => x.id));
      return [...own, ...((c[k] ?? []) as readonly { id: string }[]).filter(x => x.id && !have.has(x.id))] as NonNullable<
        PackChapter[K]
      >[number][];
    };
    const srcEx = new Map((c.exercises ?? []).map(e => [e.id, e]));
    // the videos shown with an exercise are the same in every language
    const exercises = fill('exercises').map(e => (!e.attach && srcEx.get(e.id)?.attach ? { ...e, attach: srcEx.get(e.id)?.attach } : e));
    // a translation without its own map keeps the pack's (the Info window)
    return {
      ...t,
      src: c.src ?? t.src,
      map: t.map ?? c.map,
      exercises,
      flashcards: fill('flashcards'),
      debug: fill('debug'),
      pitfalls: t.pitfalls ?? c.pitfalls ?? [],
    };
  });
}

/** The language of a subject's content when it is not the interface language (its small tag), else null. Language courses
    have none. */
export function contentTagOf(
  s: Pick<SubjectEntry, 'id' | 'kind' | 'contentLang' | 'language'> | null | undefined,
  ui: string,
): string | null {
  if (!s || s.kind === 'language' || (s.id || '').startsWith('lang:')) return null;
  const code = s.contentLang || s.language || 'en';
  return langKey(code) === langKey(ui) ? null : code;
}

/**
 * A translation can live in its own file (noema-translation, docs/i18n.md §10): the pack then says
 * translations: { "<locale>": { file: true, chapters: n } } and the chapters are fetched only for the learner who reads that
 * language. Packs with the chapters inline work as before.
 */
import { isRecord, type Pack, type TranslationFile, type TranslationRef } from './model.ts';

/** A noema-translation file of the pack `id`. */
export const isTranslationOf = (f: unknown, id: string): f is TranslationFile =>
  isRecord(f) && f['format'] === 'noema-translation' && f['pack'] === id && Array.isArray(f['chapters']);
/** Any noema-translation file (imported on its own: 📥). */
export const isTranslationFile = (f: unknown): f is TranslationFile =>
  isRecord(f) &&
  f['format'] === 'noema-translation' &&
  typeof f['pack'] === 'string' &&
  typeof f['locale'] === 'string' &&
  Array.isArray(f['chapters']);

/** The file that keeps an inline translation of a pack on its own. */
export function translationFile(p: Pack, loc: string, t: TranslationRef): TranslationFile {
  return {
    format: 'noema-translation',
    v: 1,
    pack: p.subject.id,
    locale: loc,
    source: p.subject.language || 'en',
    version: p.version ?? null,
    chapters: Array.isArray(t.chapters) ? (t.chapters as TranslationFile['chapters']) : [],
    ...(t.glossary ? { glossary: t.glossary } : {}),
  };
}
/** What the pack keeps of a translation that lives in its own file: that it is there, and how many chapters it has. */
export const fileRef = (t: TranslationRef): TranslationRef => ({ file: true, chapters: Array.isArray(t.chapters) ? t.chapters.length : 0 });

/** The pack's translation `loc` with the chapters (and the glossary's cards in that language, docs/GLOSSARY.md) of its file. */
export const withFile = (t: TranslationRef, f: TranslationFile): TranslationRef => ({
  ...t,
  chapters: f.chapters,
  ...(f.glossary ? { glossary: f.glossary } : {}),
});

/** An imported pack after a translation was attached to it: it names the translation (and its title in that language), and
    every inline translation becomes a reference to its file. */
export function packNaming(pack: Pack, f: TranslationFile): Pack {
  const translations: Record<string, TranslationRef> = {
    ...(pack.translations ?? {}),
    [f.locale]: { file: true, chapters: f.chapters.length },
  };
  for (const [loc, t] of Object.entries(translations)) if (Array.isArray(t.chapters)) translations[loc] = fileRef(t);
  const subject =
    f.subject && typeof f.subject === 'object'
      ? { ...pack.subject, i18n: { ...(pack.subject.i18n ?? {}), [f.locale]: { ...(pack.subject.i18n?.[f.locale] ?? {}), ...f.subject } } }
      : pack.subject;
  return { ...pack, translations, subject };
}

/** A version mismatch: the file was made for another version of the pack. */
export const otherVersion = (pack: Pick<Pack, 'version'>, f: Pick<TranslationFile, 'version'>): boolean =>
  !!(pack.version && f.version && f.version !== pack.version);

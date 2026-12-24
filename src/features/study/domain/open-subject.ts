/**
 * The open subject's rules that the page's engine follows when a subject opens (src/composition/subject-engine.ts): its
 * pictures and media in the language the content is shown in, the stable key of each flashcard, a part of the whole pack
 * before the source filter, the learner profile of the AI's prompts, and the capability flags other apps read.
 */

/** A media registry (pictures, or videos/audio/animations) with each entry's words in the language the content is shown
    in: an entry's i18n.<locale> replaces those fields (a picture's `data` only when it is an image's data URL — the picture
    with its own words drawn in that language; CONTENT_SPEC.md "Packs in several languages", docs/MULTIMEDIA.md). */
export function localizedRegistry<T extends Readonly<Record<string, unknown>>>(
  all: Readonly<Record<string, T>>,
  locale: string | null,
  fields: readonly string[],
): Record<string, T> {
  if (!locale) return { ...all };
  const out: Record<string, T> = {};
  for (const [k, m] of Object.entries(all)) {
    const i18n = m['i18n'] as Readonly<Record<string, unknown>> | undefined;
    const L = i18n && typeof i18n === 'object' ? (i18n[locale] as Readonly<Record<string, unknown>> | undefined) : undefined;
    if (!L || typeof L !== 'object') {
      out[k] = m;
      continue;
    }
    const words = fields.filter(f => {
      const v = L[f];
      return typeof v === 'string' && v.trim() !== '' && (f !== 'data' || /^data:image\//.test(v));
    });
    out[k] = { ...m, ...Object.fromEntries(words.map(f => [f, L[f]])) };
  }
  return out;
}
export const PICTURE_WORDS: readonly string[] = ['alt', 'caption', 'data'];
export const MEDIA_WORDS: readonly string[] = ['title', 'alt', 'caption'];

/** A flashcard's key for its memory (FSRS): the card's id; packs without ids: its position in the chapter. Independent of
    the source filter. */
export function cardKey(chapterId: string, card: { readonly id?: string; readonly _key?: string }, k: number): string {
  return card.id || card._key || chapterId + '#' + String(k);
}

export type PartKind = 'chapter' | 'section' | 'playbook' | 'exercise';
interface PackChapter<E> {
  readonly id: string;
  readonly sections: readonly { readonly id: string }[];
  readonly debug: readonly { readonly id: string }[];
  readonly exercises: readonly E[];
}
/** A part of the whole pack (before the source filter): its chapter, or the exercise itself (null: not in the pack). */
export function findInPack<C extends PackChapter<E>, E extends { readonly id: string }>(
  chapters: readonly C[],
  kind: string,
  id: string,
): C | E | null {
  for (const c of chapters) {
    if (kind === 'chapter' && c.id === id) return c;
    if (kind === 'section' && c.sections.some(s => s.id === id)) return c;
    if (kind === 'playbook' && c.debug.some(d => d.id === id)) return c;
    if (kind === 'exercise') {
      const e = c.exercises.find(x => x.id === id);
      if (e) return e;
    }
  }
  return null;
}

/* i18n-ignore-start */ // the learner profile is part of the AI's prompts (English)
/** The learner profile of the tutor's prompts: the account's "About me", else the profile's, else a default. */
export function learnerProfile(settingsLearner: string, accountLearner: string, name: string): string {
  return (
    settingsLearner ||
    accountLearner ||
    `The learner (${name || 'the student'}) learns best when challenged, tested and given tightly structured, co-located information.`
  );
}
/* i18n-ignore-end */

/** The account's capability flags (a:caps, synced; read by sibling apps) with one more on → the new text, or null when it
    is already on. Each feature merges only its own flag; an unreadable value counts as none. */
export function withCapability(raw: string | null, flag: string): string | null {
  let c: Record<string, unknown> = {};
  try {
    const v: unknown = JSON.parse(raw ?? '{}');
    if (v && typeof v === 'object' && !Array.isArray(v)) c = v as Record<string, unknown>;
  } catch {
    c = {}; // an unreadable value: the flags start again (each feature sets its own)
  }
  if (c[flag]) return null;
  return JSON.stringify({ ...c, [flag]: 1 });
}

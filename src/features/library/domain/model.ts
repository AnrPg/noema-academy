/**
 * The library's data as the app keeps it (docs/i18n.md §10, docs/CURRICULUM.md §9): a subject pack (noema-pack, its
 * subject, chapters and translations), a translation in its own file (noema-translation), a subject as the lists show it
 * (the registry's, a private one, an imported pack with its synced card "packmeta"), and the learner's own name for one.
 * The shapes are open: a pack carries much more than the library reads, and everything it does not read passes through.
 */

/** Anything a pack or a card carries beyond what the library reads. */
export type Rest = { readonly [key: string]: unknown };

export interface Identified {
  readonly id: string;
}
export interface PackSection extends Identified, Rest {}
export interface PackExercise extends Identified, Rest {
  readonly type?: string;
  readonly attach?: unknown;
}
export interface PackChapter extends Rest {
  readonly id: string;
  readonly num?: number;
  readonly title?: string;
  readonly emoji?: string;
  readonly sections?: readonly PackSection[];
  readonly exercises?: readonly PackExercise[];
  readonly flashcards?: readonly Identified[];
  readonly debug?: readonly Identified[];
  readonly pitfalls?: readonly unknown[];
  readonly map?: unknown;
  readonly src?: unknown;
}
/** A subject's words in another language (subject.i18n[<locale>]). */
export interface SubjectWords extends Rest {
  readonly title?: string;
  readonly appTitle?: string;
  readonly description?: string;
  readonly searchExamples?: string;
  readonly hero?: Rest;
  readonly tutor?: Rest;
}
export interface PackSubject extends Rest {
  readonly id: string;
  readonly title?: string;
  readonly description?: string;
  readonly emoji?: string;
  readonly language?: string;
  readonly levels?: readonly unknown[];
  readonly i18n?: Readonly<Record<string, SubjectWords>>;
  readonly features?: Readonly<Record<string, unknown>>;
}
/** A translation of the chapters: inline (chapters) or in its own file (file: true, chapters: how many). */
export interface TranslationRef extends Rest {
  readonly file?: boolean;
  readonly chapters?: readonly PackChapter[] | number;
  readonly glossary?: unknown;
}
export interface PackCounts {
  readonly chapters: number;
  readonly sections: number;
  readonly exercises: number;
  readonly [key: string]: unknown;
}
export interface Pack extends Rest {
  readonly format?: string;
  readonly subject: PackSubject;
  readonly chapters: readonly PackChapter[];
  readonly translations?: Readonly<Record<string, TranslationRef>>;
  readonly version?: string | null;
  readonly counts?: PackCounts;
  readonly media?: Readonly<Record<string, { readonly fetch?: string; readonly data?: unknown; readonly restricted?: unknown } & Rest>>;
  readonly multimedia?: Readonly<Record<string, Rest>>;
  readonly sources?: { readonly sources?: readonly Rest[] } & Rest;
  readonly curriculum?: { readonly id: string; readonly node: string } | null;
}
/** A translation in its own file (format noema-translation, docs/i18n.md §10). */
export interface TranslationFile extends Rest {
  readonly format: 'noema-translation';
  readonly v?: number;
  readonly pack: string;
  readonly locale: string;
  readonly source?: string;
  readonly version?: string | null;
  readonly chapters: readonly PackChapter[];
  readonly glossary?: unknown;
  readonly subject?: SubjectWords;
}
/** Where a subject comes from: the library's, a private one of the account, or one of its own (imported, shared, from Explore). */
export type Origin = 'library' | 'private' | 'imported';
/** A chapter as a list of subjects knows it (no content). */
export interface ChapterInfo {
  readonly id?: string;
  readonly num?: number;
  readonly title?: string;
  readonly sections?: number | readonly unknown[];
}
/** A subject as the lists show it: the registry's entry, a pack's subject, or a synced card, with where it comes from. */
export interface SubjectEntry extends Rest {
  readonly id: string;
  readonly title?: string;
  readonly description?: string;
  readonly emoji?: string;
  readonly language?: string;
  readonly kind?: string;
  readonly group?: string;
  readonly owner?: string;
  readonly system?: boolean;
  readonly path?: string;
  readonly origin?: Origin;
  readonly counts?: Partial<PackCounts> & { readonly [key: string]: unknown };
  readonly version?: string | null;
  readonly chapters?: readonly ChapterInfo[];
  readonly contentLocales?: readonly string[];
  readonly i18n?: Readonly<Record<string, SubjectWords>>;
  readonly updateAvailable?: boolean;
  readonly sharedBy?: string;
  readonly publicFrom?: string;
  readonly publicOwner?: string;
  readonly publicId?: string;
  readonly publicAt?: string | null;
  readonly publicSkip?: string;
  readonly curriculum?: string;
  readonly node?: string;
  readonly hidden?: boolean;
  /** the language its content is shown in (localizedSubject) */
  readonly contentLang?: string;
  /** the locale of the words shown, when they are a translation */
  readonly metaLocale?: string;
  /** the words before the learner's own name for it (✏️: saving them unchanged keeps no override) */
  readonly _origTitle?: string;
  readonly _origDesc?: string;
  readonly trLocales?: Readonly<Record<string, { readonly path?: string }>>;
}
/** The learner's own name, description or emoji for a subject (a:subjoverride:<id>, synced; the pack is not changed). */
export interface SubjectOverride {
  readonly title?: string;
  readonly description?: string;
  readonly emoji?: string;
}

export const isRecord = (x: unknown): x is Rest => !!x && typeof x === 'object' && !Array.isArray(x);
export const isPack = (x: unknown): x is Pack =>
  isRecord(x) && isRecord(x['subject']) && typeof x['subject']['id'] === 'string' && Array.isArray(x['chapters']);

/**
 * What the library needs of the world (its ports): the device's store of packs (IndexedDB "packs"), the account's synced
 * key-value records, the account's cloud storage, the source files, the Roadmaps, Claude's picture fetcher, the scripts of
 * the library's packs and the interface language. The app's root (src/composition/library-area.ts) implements them over the
 * page's globals, each one read when it is used.
 */
import type { Severity } from '../../../kernel/errors.ts';
import type { LocaleView } from '../domain/locale.ts';
import type { Pack, SubjectEntry, SubjectOverride, TranslationFile } from '../domain/model.ts';
import type { Group, RoadmapsView, StepOn, ViaStep } from '../domain/subjects.ts';

/** The device's store of packs (IndexedDB "packs": <account>|<id>, tr|<account>|<id>|<locale>, cache|<account>). */
export interface PackDb {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  entries(prefix: string): Promise<readonly (readonly [string, unknown])[]>;
  keys(prefix: string): Promise<readonly string[]>;
}

/** An account's records (noema1:<account>:a:<name>, synced) and the device's keys. */
export interface Records {
  /** the key of a record of the account */
  key(name: string, acc: string): string;
  get(key: string): string | null;
  set(key: string, text: string): void;
  del(key: string): void;
  keys(prefix: string): readonly string[];
}

/** The account's cloud storage (NoemaCloud, src/composition/cloud.ts), for a signed-in cloud account only. */
export interface CloudPacks {
  /** someone is signed in on this device */
  signedIn(): boolean;
  /** the account is the signed-in cloud account (its packs live in its storage) */
  isAccount(acc: string): boolean;
  /** the signed-in user's id (the folder of their files) */
  userId(): string | null;
  downloadPack(id: string): Promise<unknown>;
  uploadPack(p: Pack): Promise<unknown>;
  /** a JSON file of the account's storage (packs/<name>) */
  downloadJson(path: string): Promise<unknown>;
  uploadJson(path: string, value: unknown): Promise<unknown>;
  /** the files under a folder of the account: name → size */
  list(prefix: string): Promise<readonly { readonly name: string; readonly size: number }[] | null>;
  deleteObjects(bucket: string, paths: readonly string[]): Promise<unknown>;
}

/** The source files of a subject and its activities' files (NoemaSrcFiles, src/composition/source-files.ts). */
export interface SourceFiles {
  isZip(f: Blob): Promise<boolean>;
  readBundle(f: Blob): Promise<{ pack: unknown; file: unknown }>;
  attachPackaged(acc: string, pack: Pack, file: unknown): Promise<{ attached: string[]; missing: string[]; bad: string[] }>;
  attachActivityFiles(acc: string, pack: Pack, file: unknown): Promise<{ missing: string[] }>;
  packaged(p: Pack): readonly { id: string }[];
  index(acc: string, subject: string): Readonly<Record<string, unknown>>;
  downloadBundle(acc: string, pack: Pack, o: { live: Pack; base: string | null }): Promise<{ files: number; missing: string[] }>;
  removeActivityFiles(acc: string, pack: Pack): Promise<unknown>;
  removeAll(acc: string, subject: string): Promise<unknown>;
  wireActivities(acc: string, meta: SubjectEntry, pack: Pack): void;
  attachShared(acc: string, pack: Pack, bucket: string): Promise<{ failed: string[] }>;
}

/** What the library does to the Roadmaps (NoemaCore.roadmaps.curriculum, src/features/roadmaps/application/curriculum.ts): the steps a subject teaches, detaching one. */
export interface Roadmaps extends RoadmapsView {
  stepsOf(subject: string): readonly StepOn[];
  /** a step made for this subject forgets it */
  clearStep(roadmap: string, node: string): void;
  /** a step the subject was 📦 attached to: planned and prepared the usual way again */
  detach(roadmap: string, node: string): void;
  /** a new version of a subject that teaches steps: those steps follow it */
  refreshAssigned(subject: string, pack: Pack): void;
}

/** The interface language and the library's messages. */
export interface Words {
  t(key: string, params?: Readonly<Record<string, string | number>>): string;
  locale(): LocaleView;
  err(e: unknown): string;
  /** a language's name in the interface language */
  langName(code: string): string;
}

/** Everything the library uses. */
export interface LibraryDeps {
  readonly db: PackDb;
  readonly records: Records;
  readonly cloud: CloudPacks;
  /** null: no source files on this page */
  sourceFiles(): SourceFiles | null;
  /** null: no Roadmaps on this page */
  roadmaps(acc: string): Roadmaps | null;
  readonly words: Words;
  /** the registry of the library (library/registry.js): its subjects and groups */
  registry(): { readonly subjects: readonly SubjectEntry[]; readonly groups: readonly Group[] };
  /** a profile's list of subjects (null: all) */
  allowed(acc: string): ReadonlySet<string> | null;
  /** the packs the page has already (library packs loaded by their script, packs this session made) */
  readonly loaded: { get(id: string): Pack | undefined; drop(id: string): void };
  /** the translations the library's scripts brought (NOEMA_TRANSLATIONS: "<id>|<locale>") */
  libraryTranslation(id: string, loc: string): unknown;
  /** loads a script of the library (a pack's pack.js, a translation's tr.<locale>.js) */
  loadScript(src: string): Promise<void>;
  /** a library pack's JSON beside its script (for a package) */
  fetchJson(path: string): Promise<unknown>;
  /** "fetch": "app" web pictures (docs/VISUAL.md §6): → whether any was embedded; null: no fetcher on the page */
  fillWebPictures(p: Pack): Promise<{ embedded: boolean }> | null;
  /** the content checks of a translation (NoemaCore.content.checkTranslation, once the contracts are in) */
  checkTranslation(f: TranslationFile, pack: Pack): Promise<{ errors: readonly string[] }>;
  /** 文A language help imported on its own (NoemaCore.bridges.attach) */
  attachBridge(acc: string, file: unknown): Promise<{ native: string; title: string }>;
  /** a value saved as a JSON file on the learner's device */
  saveJson(name: string, value: unknown): void;
  /** the formats of packs of the app's earlier names */
  readonly oldPackFormats: readonly string[];
  /** the bytes the browser grants this site (0: unknown) */
  quota(): Promise<number>;
  /** the step this tab came from on the map (sessionStorage), null when none */
  viaStep(): ViaStep | null;
  /** waits `ms` (a race against a slow job) */
  sleep(ms: number): Promise<void>;
  now(): number;
  toast(text: string, ms?: number): void;
  report(e: unknown, where: string, severity?: Severity): void;
}

/** The learner's own words for a subject, as kept. */
export type Override = SubjectOverride;

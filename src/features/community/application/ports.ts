/**
 * What sharing, the 🔔 and 🌍 Explore need of the world: the cloud's shares and public subjects (NoemaCloud, src/composition/cloud.ts), shared
 * Roadmaps (src/features/roadmaps/application/share.ts), the lesson updates' rows (NoemaShell.lessonUpdates), the 🔔 news kept on this device, the
 * library (importing a pack), the source files that came with a subject, and the page's timers. The app's root
 * (src/composition/community-area.ts) implements them over the page's globals.
 */
import type { Severity } from '../../../kernel/errors.ts';
import type { PublicCard, PublicRow } from '../domain/updates.ts';

/** One row of the 🔔: a share, an invitation, an update or a piece of news (its kind says which). */
export interface Note {
  readonly id: string;
  readonly kind?: string;
  readonly [key: string]: unknown;
}

/** The cloud's sharing (NoemaCloud, src/composition/cloud.ts). */
export interface ShareCloud {
  /** the account is the signed-in cloud account */
  isAccount(acc: string): boolean;
  /** the cloud can be asked (a project is configured) */
  available(): boolean;
  incomingShares(): Promise<readonly Note[] | null>;
  downloadShared(id: string): Promise<unknown>;
  answerShare(id: string, yes: boolean): Promise<unknown>;
  listPublic(): Promise<readonly PublicListRow[] | null>;
  publicRows(ids: readonly string[]): Promise<readonly PublicRow[] | null>;
  /** a public pack's JSON */
  publicPack(owner: string, id: string): Promise<unknown>;
}
/** A public subject as the cloud lists it. */
export interface PublicListRow {
  readonly subject_id: string;
  readonly owner: string;
  readonly owner_name?: string | null;
  readonly title?: string;
  readonly description?: string;
  readonly emoji?: string;
  readonly language?: string | null;
  readonly updated_at?: string;
  readonly meta?: { readonly [key: string]: unknown } | null;
}

/** Shared Roadmaps (src/features/roadmaps/application/share.ts). */
export interface SharedRoadmaps {
  invites(): Promise<readonly Note[] | null>;
  /** the updates of shared Roadmaps that wait (their changes, a step prepared again) */
  updates(acc: string): readonly Note[];
  onChange(f: () => void): void;
  join(acc: string, roadmap: string): Promise<{ id: string; title?: string; goal?: string }>;
  decline(roadmap: string): Promise<unknown>;
  takeChanges(acc: string, roadmap: string, ids: readonly string[]): Promise<unknown>;
  /** the review of a shared map's changes (you tick what you take) */
  reviewChanges(acc: string, roadmap: string, onDone: () => void): Promise<unknown>;
  download(acc: string, roadmap: string, node: string): Promise<unknown>;
  keepStep(acc: string, roadmap: string, node: string): void;
  /** how many steps a subject teaches as 📦 attached (planned again when it changes) */
  assignedSteps(acc: string, subject: string): number;
}

/** 💬→📖 Claude's changes to a lesson that wait (docs/LESSON_UPDATES.md). */
export interface LessonUpdates {
  bell(acc: string): readonly Note[];
  review(request: unknown): void;
  decline(request: unknown): Promise<unknown>;
}

/** The library's part (src/features/library): importing a pack, the account's cards of subjects taken from Explore. */
export interface LibraryPort {
  importPack(
    acc: string,
    pack: unknown,
    extra: Readonly<Record<string, unknown>>,
  ): Promise<{ readonly id: string; readonly title?: string }>;
  /** the files that came with a shared / public subject → this account (device + cloud): the names that failed */
  attachSharedFiles(acc: string, pack: unknown, bucket: string): Promise<readonly string[] | null>;
  publicCards(acc: string): readonly (PublicCard | null)[];
  keepMine(acc: string, subject: string, mark: string): void;
  /** a subject id the library has already */
  takenId(id: string): boolean;
}

export interface CommunityDeps {
  readonly cloud: ShareCloud;
  sharedRoadmaps(): SharedRoadmaps | null;
  lessonUpdates(): LessonUpdates | null;
  /** 🔔 news kept on this device */
  news(acc: string | null): readonly Note[];
  readonly library: LibraryPort;
  t(key: string, params?: Readonly<Record<string, string | number>>): string;
  slug(s: string): string;
  toast(text: string, ms?: number): void;
  report(e: unknown, where: string, severity?: Severity): void;
  now(): string;
  every(ms: number, f: () => void): () => void;
  /** the page is shown again */
  onVisible(f: () => void): void;
}

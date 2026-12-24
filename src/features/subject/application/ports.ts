/**
 * What the open subject's page needs from the world, as the composition hands it over (src/composition/subject-page.ts).
 * The learning log is the bridge's plain surface (NoemaCore.learning), the one the older screens read as `LOG`.
 */
import type { Unsubscribe } from '../../../ports/common.ts';

/** a progress fold of one subject: read only, the same object while events fold in */
export type Progress = Readonly<Record<string, unknown>> & { readonly fc: Readonly<Record<string, unknown>> };

/** an event the page asks the log to record */
export interface EventDraft {
  readonly type: string;
  readonly subject?: string;
  readonly item?: string;
  readonly data: Readonly<Record<string, unknown>>;
  readonly origin?: string;
  readonly id?: string;
  readonly day?: string;
}

/** the learning log of the account (NoemaCore.learning) */
export interface SubjectLog {
  progress(subject: string): Progress;
  settings(subject?: string): Readonly<Record<string, unknown>>;
  /** → the event, or null (refused: reported by the log) */
  record(draft: EventDraft): unknown;
  recordOnce(drafts: readonly EventDraft[]): Promise<readonly unknown[]>;
  setSubjectSetting(subject: string, key: string, value: unknown): boolean;
  onSettings(f: (s: Readonly<Record<string, unknown>>) => void): Unsubscribe;
  onChange(f: (events: readonly unknown[], why: string) => void): Unsubscribe;
  flush(): Promise<boolean>;
  idFor(prefix: string, parts: readonly string[]): string;
  cardRating(grade: number): unknown;
}

/** one key of the account's key-value store (a:settings, a:caps) */
export interface AccountKey {
  get(): string | null;
  set(text: string): void;
}

/** the Gemini key: on this device only (never in a:settings, so never synced) */
export interface DeviceKey {
  get(): string;
  set(key: string): void;
}

/** the account's cloud: the results inbox's rows */
export interface InboxStore {
  /** signed in to a cloud account that has the rows */
  ready(): boolean;
  rows(prefix: string): Promise<readonly { readonly key: string; readonly value: string }[]>;
  remove(key: string): Promise<void>;
  /** sends what the log holds to the cloud */
  push(): Promise<void>;
}

/** the short sounds of the answers (✓, ✗, a win, a tap) */
export type ToneKind = 'ok' | 'bad' | 'win' | 'tap';
export interface Tones {
  play(kind: ToneKind): void;
}

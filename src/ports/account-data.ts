/**
 * The account's data as the account pages (Me › Profile, AI, Data and sync, Help: src/features/account) reach it: the
 * backups and restore points of this device, the automatic backup to a folder, the cloud account (sync, snapshots, the
 * self-test), the profiles of this device and the account's settings. The browser's adapter is
 * src/adapters/browser/account-data.ts (over the page's Noema core and NoemaCloud); the unit tests use fakes.
 *
 * Nothing here may lose packs or progress: every way back (a file, a restore point, a cloud snapshot) is applied by the
 * backup service, which keeps a restore point of what it replaces (src/composition/shell/core.ts backup.apply).
 */

/** A backup file's object (format noema-academy-backup), as the backup service validated it. */
export interface BackupFile {
  readonly format: string;
  readonly version?: number;
  readonly data: Readonly<Record<string, unknown>>;
  readonly account: { readonly id: string; readonly name?: string; readonly emoji?: string };
  readonly conversations?: readonly unknown[];
  readonly createdAt?: string;
}

/** One restore point of this device (newest first). k/p: its name as a catalog key and its parameters, when it has one. */
export interface RestorePointRow {
  readonly key: string;
  readonly label: string;
  readonly k: string | null;
  readonly p: Readonly<Record<string, unknown>> | null;
  readonly at: number;
  readonly size: number;
}

export type RestoreMode = 'replace' | 'merge';

export interface BackupPort {
  /** the account's whole backup (packs it imported, settings, conversations, the learning log) */
  collect(acc: string, o?: { readonly includeSecrets?: boolean }): Promise<BackupFile>;
  /** a file the browser downloads */
  download(obj: BackupFile): void;
  /** a parsed file → a backup (an older format is converted); throws when it is not one */
  validate(raw: unknown): BackupFile;
  /** writes a backup into an account; keeps a restore point of what it replaces first */
  apply(obj: BackupFile, acc: string, mode: RestoreMode): Promise<unknown>;
  /** keeps a restore point of the account now */
  restorePoint(
    acc: string,
    label: string,
    words?: { readonly k?: string; readonly p?: Readonly<Record<string, unknown>> },
  ): Promise<unknown>;
  listRestorePoints(acc: string): Promise<readonly RestorePointRow[]>;
  getRestorePoint(key: string): Promise<BackupFile>;
  /** how many conversations the account has */
  conversations(acc: string): Promise<number>;
  /** when the account was last downloaded / written to its folder (0: never) */
  lastDownload(acc: string): number;
  lastFolder(acc: string): number;
}

/** The folder the account is written to every few minutes (the File System Access API: Chrome and Edge). */
export interface FolderHandle {
  readonly name: string;
}
export interface AutoBackupPort {
  supported(): boolean;
  handle(acc: string): Promise<FolderHandle | null>;
  /** asks for a folder (throws an AbortError when the learner cancels) → its name */
  choose(acc: string): Promise<string>;
  disable(acc: string): Promise<void>;
  /** may the app write there now (ask: ask the browser for it) */
  permitted(hd: FolderHandle, ask?: boolean): Promise<boolean>;
  run(acc: string, force?: boolean): Promise<unknown>;
  start(acc: string): Promise<unknown>;
}

export interface CloudStatusView {
  readonly error?: unknown;
  readonly syncing?: boolean;
  readonly pending?: number;
  readonly lastSync?: number;
}
export interface CloudSnapshotRow {
  readonly id: string;
  readonly label: string;
  readonly created_at: string;
  readonly size_bytes?: number;
}
export interface SelfTestStep {
  readonly name: string;
  readonly running?: boolean;
  readonly ok?: boolean;
  readonly ms?: number;
  readonly note?: string;
  readonly error?: unknown;
  readonly hint?: string;
}
export interface CloudPort {
  /** is the cloud set up on this site at all */
  configured(): boolean;
  session(): { readonly user: { readonly id: string; readonly email: string } } | null;
  status(): CloudStatusView;
  /** → stops the listener (a screen that goes calls it) */
  onStatus(f: (s: CloudStatusView) => void): () => void;
  push(acc: string): Promise<unknown>;
  /** → how many keys came down */
  pull(acc: string): Promise<number>;
  snapshot(label?: string): Promise<unknown>;
  listSnapshots(): Promise<readonly CloudSnapshotRow[]>;
  getSnapshot(id: string): Promise<BackupFile>;
  deleteSnapshot(id: string): Promise<unknown>;
  uploadFile(kind: string, file: File): Promise<unknown>;
  /** false: the person chose to stay signed in (hand-ins of the institutions area still waiting on this device) */
  signOut(): Promise<unknown>;
  saveProfile(patch: Readonly<Record<string, unknown>>): Promise<unknown>;
  selfTest(onStep: (s: SelfTestStep) => void): Promise<readonly { readonly ok?: boolean }[]>;
}

/** A profile of this device (a local account). */
export interface LocalProfile {
  readonly id: string;
  readonly name: string;
  readonly emoji?: string;
  readonly pin?: string | null;
  readonly created?: number;
  readonly [k: string]: unknown;
}
export interface ProfilesPort {
  saveLocal(a: LocalProfile): void;
  removeLocal(id: string): void;
  wipe(id: string): Promise<unknown>;
  /** forgets which account and subject are open (the next start asks) */
  forgetCurrent(): void;
  /** opens an account (and a subject) — the page reloads */
  switchTo(acc: string, subject: string | null): void;
  /** the keys the account has, each marked as changed now (they go up at the next sync) */
  touchAll(acc: string, now: number): void;
}

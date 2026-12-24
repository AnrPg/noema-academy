/**
 * The account's data (src/ports/account-data.ts) in the browser: the page's Noema core (window.Noema: backups, restore
 * points, the folder backup, the profiles of this device — src/composition/shell/core.ts) and the cloud (window.NoemaCore?.cloud,
 * with the API of engine/cloud.js). Each global is read at every call: the cloud may arrive after the page.
 */
import type {
  AutoBackupPort,
  BackupFile,
  BackupPort,
  CloudPort,
  CloudSnapshotRow,
  CloudStatusView,
  FolderHandle,
  LocalProfile,
  ProfilesPort,
  RestorePointRow,
  RestoreMode,
  SelfTestStep,
} from '../../ports/account-data.ts';

/** what the adapter calls of window.Noema */
export interface NoemaPage {
  readonly config: { readonly supabaseUrl?: string };
  readonly backup: {
    collect(acc: string, o?: { includeSecrets?: boolean }): Promise<BackupFile>;
    download(obj: BackupFile): void;
    validate(raw: unknown): BackupFile;
    apply(obj: BackupFile, acc: string, mode: RestoreMode): Promise<unknown>;
    restorePoint(acc: string, label: string, words?: { k?: string; p?: Readonly<Record<string, unknown>> }): Promise<unknown>;
    listRestorePoints(acc: string): Promise<readonly RestorePointRow[]>;
    getRestorePoint(key: string): Promise<unknown>;
  };
  readonly autoBackup: {
    supported(): boolean;
    handle(acc: string): Promise<FolderHandle | null>;
    choose(acc: string): Promise<string>;
    disable(acc: string): Promise<void>;
    permitted(hd: FolderHandle, ask?: boolean): Promise<boolean>;
    run(acc: string, force?: boolean): Promise<unknown>;
    start(acc: string): Promise<unknown>;
  };
  readonly convos: { list(acc: string): Promise<readonly unknown[]> };
  readonly kv: { accountData(acc: string): Readonly<Record<string, unknown>> };
  jget<T>(k: string, d: T): T;
  jset(k: string, v: unknown): unknown;
  saveLocalAccount(a: LocalProfile): void;
  removeLocalAccount(id: string): void;
  wipeAccountData(id: string): unknown;
  switchTo(acc: string, subj: string | null): void;
}
/** what the adapter calls of window.NoemaCore?.cloud */
export interface CloudGlobal {
  session(): { readonly user: { readonly id: string; readonly email: string } } | null;
  status(): CloudStatusView;
  onStatus(f: (s: CloudStatusView) => void): void;
  push(acc: string): Promise<unknown>;
  pull(acc: string): Promise<number>;
  snapshot(label?: string): Promise<unknown>;
  listSnapshots(): Promise<readonly CloudSnapshotRow[]>;
  getSnapshot(id: string): Promise<BackupFile>;
  deleteSnapshot(id: string): Promise<unknown>;
  uploadFile(kind: string, file: File): Promise<unknown>;
  signOut(): Promise<unknown>;
  saveProfile(patch: Readonly<Record<string, unknown>>): Promise<unknown>;
  selfTest(onStep: (s: SelfTestStep) => void): Promise<readonly { readonly ok?: boolean }[]>;
}
interface Page {
  Noema?: NoemaPage;
  NoemaCore?: {
    cloud?: CloudGlobal;
  };
}
const W = (): Page => globalThis as unknown as Page;
const P = 'noema1:';

function noema(): NoemaPage {
  const N = W().Noema;
  if (!N) throw new Error('the page has no Noema core'); // i18n-ignore (a programming error)
  return N;
}
function cloudOf(): CloudGlobal {
  const C = W().NoemaCore?.cloud;
  if (!C) throw new Error('the cloud is not on this page'); // i18n-ignore (a programming error)
  return C;
}

export function browserBackup(): BackupPort {
  return {
    collect: (acc, o) => noema().backup.collect(acc, o ? { includeSecrets: !!o.includeSecrets } : undefined),
    download: obj => {
      noema().backup.download(obj);
    },
    validate: raw => noema().backup.validate(raw),
    apply: (obj, acc, mode) => noema().backup.apply(obj, acc, mode),
    restorePoint: (acc, label, words) => noema().backup.restorePoint(acc, label, words ? { ...words } : undefined),
    listRestorePoints: acc => noema().backup.listRestorePoints(acc),
    getRestorePoint: async key => (await noema().backup.getRestorePoint(key)) as BackupFile,
    conversations: async acc => (await noema().convos.list(acc)).length,
    lastDownload: acc => noema().jget<number>(`${P}${acc}:meta:lastDownloadBackup`, 0),
    lastFolder: acc => noema().jget<number>(`${P}${acc}:meta:lastFolderBackup`, 0),
  };
}

export function browserAutoBackup(): AutoBackupPort {
  const A = () => noema().autoBackup;
  return {
    supported: () => A().supported(),
    handle: acc => A().handle(acc),
    choose: acc => A().choose(acc),
    disable: acc => A().disable(acc),
    permitted: (hd, ask) => A().permitted(hd, ask),
    run: (acc, force) => A().run(acc, force),
    start: acc => A().start(acc),
  };
}

export function browserCloud(): CloudPort {
  return {
    configured: () => !!noema().config.supabaseUrl && !!W().NoemaCore?.cloud,
    session: () => W().NoemaCore?.cloud?.session() ?? null,
    status: () => cloudOf().status(),
    onStatus: f => {
      cloudOf().onStatus(f);
    },
    push: acc => cloudOf().push(acc),
    pull: acc => cloudOf().pull(acc),
    snapshot: label => (label === undefined ? cloudOf().snapshot() : cloudOf().snapshot(label)),
    listSnapshots: () => cloudOf().listSnapshots(),
    getSnapshot: id => cloudOf().getSnapshot(id),
    deleteSnapshot: id => cloudOf().deleteSnapshot(id),
    uploadFile: (kind, file) => cloudOf().uploadFile(kind, file),
    signOut: () => cloudOf().signOut(),
    saveProfile: patch => cloudOf().saveProfile(patch),
    selfTest: onStep => cloudOf().selfTest(onStep),
  };
}

export function browserProfiles(): ProfilesPort {
  return {
    saveLocal: a => {
      noema().saveLocalAccount(a);
    },
    removeLocal: id => {
      noema().removeLocalAccount(id);
    },
    wipe: id => Promise.resolve(noema().wipeAccountData(id)),
    forgetCurrent: () => {
      noema().jset(P + 'current', {});
    },
    switchTo: (acc, subj) => {
      noema().switchTo(acc, subj);
    },
    touchAll: (acc, now) => {
      const N = noema();
      const mt = N.jget<Record<string, number>>(`${P}${acc}:meta:mtime`, {});
      for (const k of Object.keys(N.kv.accountData(acc))) mt[k] = now;
      N.jset(`${P}${acc}:meta:mtime`, mt);
    },
  };
}

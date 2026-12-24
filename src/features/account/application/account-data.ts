/**
 * The account pages' use cases (src/features/account): every way back to an earlier state of the account and every move
 * of it between this device, a file and the cloud, in the order that never loses packs or progress:
 *   - a backup file or a restore point is written by the backup service, which first keeps a restore point of what it
 *     replaces; a cloud snapshot is restored only after a snapshot of the account as it is now, and goes up at once;
 *   - a profile of this device is deleted only after its backup (without secrets) was downloaded;
 *   - copying a local profile into the cloud account first takes a snapshot of the cloud account, then merges;
 *   - signing out first sends what has not gone up yet.
 * What the page does after (reload, open another account) is the caller's; the time comes from the Clock port (deps.now).
 */
import type {
  AutoBackupPort,
  BackupFile,
  BackupPort,
  CloudPort,
  LocalProfile,
  ProfilesPort,
  RestoreMode,
} from '../../../ports/account-data.ts';
import { restoredProfileId } from '../domain/account.ts';

export interface AccountDataDeps {
  readonly backup: BackupPort;
  readonly autoBackup: AutoBackupPort;
  readonly cloud: CloudPort;
  readonly profiles: ProfilesPort;
  /** the time (the composition's Clock port: clock.now) */
  readonly now: () => number;
  /** a failure that must not stop what follows (a snapshot before a copy, a push before signing out) */
  readonly report: (e: unknown, where: string) => void;
}

export type AccountData = ReturnType<typeof createAccountData>;

export function createAccountData(d: AccountDataDeps) {
  const { backup, cloud, profiles } = d;
  return {
    backup,
    autoBackup: d.autoBackup,
    cloud,
    /** a file's text → its backup (an Error with the reason when it is not one) */
    readFile(text: string, notBackup: () => Error): BackupFile {
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        throw notBackup(); // not JSON at all: the same words as any other file that is not a backup
      }
      return backup.validate(raw);
    },
    /** a backup written into the open account (a restore point of it is kept first, by the backup service) */
    restore(obj: BackupFile, acc: string, mode: RestoreMode): Promise<unknown> {
      return backup.apply(obj, acc, mode);
    },
    /** a backup restored as a new profile of this device → its id (the caller opens it) */
    async restoreAsNew(obj: BackupFile, name: string): Promise<string> {
      const now = d.now();
      const id = restoredProfileId(name, now);
      profiles.saveLocal({ id, name, emoji: obj.account.emoji ?? '♻️', created: now });
      await backup.apply(obj, id, 'replace');
      return id;
    },
    /** a restore point of this device written back */
    async restorePoint(key: string, acc: string): Promise<void> {
      await backup.apply(await backup.getRestorePoint(key), acc, 'replace');
    },
    async downloadRestorePoint(key: string): Promise<void> {
      backup.download(await backup.getRestorePoint(key));
    },
    /** a cloud snapshot written back: a snapshot of now first (its failure stops the restore), then up at once */
    async restoreSnapshot(id: string, acc: string, beforeLabel: string): Promise<void> {
      await cloud.snapshot(beforeLabel);
      await backup.apply(await cloud.getSnapshot(id), acc, 'replace');
      await cloud.push(acc).catch((e: unknown) => {
        d.report(e, 'account.push');
      });
    },
    async downloadSnapshot(id: string): Promise<void> {
      backup.download(await cloud.getSnapshot(id));
    },
    /** this device's profile copied into the signed-in cloud account (merged) → the cloud account's id */
    async copyToCloud(acc: string, userId: string, snapLabel: string): Promise<string> {
      const target = 'u_' + userId;
      await cloud.snapshot(snapLabel).catch((e: unknown) => {
        d.report(e, 'account.snapshot');
      });
      await backup.apply(await backup.collect(acc, { includeSecrets: true }), target, 'merge');
      profiles.touchAll(target, d.now());
      return target;
    },
    /** a profile of this device deleted: its backup (without secrets) downloaded first */
    async deleteLocalProfile(acc: string): Promise<void> {
      backup.download(await backup.collect(acc, { includeSecrets: false }));
      await profiles.wipe(acc);
      profiles.removeLocal(acc);
      profiles.forgetCurrent();
    },
    /** sends, then receives → how many keys came down */
    async syncNow(acc: string): Promise<number> {
      await cloud.push(acc);
      return cloud.pull(acc);
    },
    /** sends what has not gone up yet (a failure does not keep the learner signed in), then signs out → false when the
        person chose to stay signed in (hand-ins still waiting on this device) */
    async signOut(acc: string): Promise<boolean> {
      await cloud.push(acc).catch((e: unknown) => {
        d.report(e, 'account.pushBeforeSignOut');
      });
      if ((await cloud.signOut()) === false) return false;
      profiles.forgetCurrent();
      return true;
    },
    /** opens an account (and a subject): the page starts again on it */
    open(acc: string, subject: string | null): void {
      profiles.switchTo(acc, subject);
    },
    saveLocalProfile(a: LocalProfile): void {
      profiles.saveLocal(a);
    },
    saveCloudProfile(patch: Readonly<Record<string, unknown>>): Promise<unknown> {
      return cloud.saveProfile(patch);
    },
  };
}

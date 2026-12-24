/* The account's ways back and moves never lose packs or progress: what runs before what (a restore point / a snapshot of
   now before anything is replaced, a backup downloaded before a profile is deleted, a push before signing out), and the
   account pages' naming rules. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AutoBackupPort, BackupFile, BackupPort, CloudPort, ProfilesPort } from '../../../ports/account-data.ts';
import { byteSize, restorePointName, restoredProfileId, snapshotLabelKey, subjectLabel } from '../domain/account.ts';
import { createAccountData } from './account-data.ts';

const file = (id: string, data: Record<string, unknown> = {}): BackupFile => ({
  format: 'noema-academy-backup',
  version: 3,
  data,
  account: { id, name: id, emoji: '🦊' },
});

function world() {
  const log: string[] = [];
  const accounts: Record<string, Record<string, unknown>> = { anr: { 's:x:state': 'progress' }, u_42: { 'a:settings': '{}' } };
  const points: Record<string, BackupFile> = {};
  const snaps: Record<string, BackupFile> = { s1: file('u_42', { 's:x:state': 'older' }) };
  let fail: string | null = null;
  const backup: BackupPort = {
    collect: (acc, o) => {
      log.push(`collect ${acc} ${o?.includeSecrets ? 'secrets' : 'plain'}`);
      return Promise.resolve(file(acc, { ...accounts[acc] }));
    },
    download: obj => {
      log.push('download ' + obj.account.id);
    },
    validate: raw => {
      if (!raw || typeof raw !== 'object' || !('data' in raw)) throw new Error('not a backup');
      return raw as BackupFile;
    },
    apply: (obj, acc, mode) => {
      // the real service keeps a restore point first (src/composition/shell/core.ts)
      points['restore|' + acc] = file(acc, { ...accounts[acc] });
      log.push(`apply ${obj.account.id}→${acc} ${mode}`);
      accounts[acc] = mode === 'merge' ? { ...accounts[acc], ...obj.data } : { ...obj.data };
      return Promise.resolve(true);
    },
    restorePoint: () => Promise.resolve('k'),
    listRestorePoints: () => Promise.resolve([]),
    getRestorePoint: key => Promise.resolve(points[key] ?? file('anr', { 's:x:state': 'point' })),
    conversations: () => Promise.resolve(0),
    lastDownload: () => 0,
    lastFolder: () => 0,
  };
  const cloud: CloudPort = {
    configured: () => true,
    session: () => ({ user: { id: '42', email: 'a@b.c' } }),
    status: () => ({}),
    onStatus: () => () => undefined,
    push: acc => {
      log.push('push ' + acc);
      return fail === 'push' ? Promise.reject(new Error('offline')) : Promise.resolve(true);
    },
    pull: acc => {
      log.push('pull ' + acc);
      return Promise.resolve(3);
    },
    snapshot: label => {
      log.push('snapshot ' + String(label));
      return fail === 'snapshot' ? Promise.reject(new Error('quota')) : Promise.resolve(true);
    },
    listSnapshots: () => Promise.resolve([]),
    getSnapshot: id => Promise.resolve(snaps[id] ?? file('u_42')),
    deleteSnapshot: () => Promise.resolve(true),
    uploadFile: () => Promise.resolve(true),
    signOut: () => {
      log.push('signOut');
      return Promise.resolve(fail === 'signOut' ? false : undefined);
    },
    saveProfile: () => Promise.resolve(true),
    selfTest: () => Promise.resolve([]),
  };
  const profiles: ProfilesPort = {
    saveLocal: a => {
      log.push('saveLocal ' + a.id);
    },
    removeLocal: id => {
      log.push('removeLocal ' + id);
    },
    wipe: id => {
      log.push('wipe ' + id);
      Reflect.deleteProperty(accounts, id);
      return Promise.resolve(true);
    },
    forgetCurrent: () => {
      log.push('forgetCurrent');
    },
    switchTo: () => undefined,
    touchAll: (acc, now) => {
      log.push(`touch ${acc} ${String(now)}`);
    },
  };
  const autoBackup = {} as AutoBackupPort;
  const reported: string[] = [];
  const T = Date.UTC(2026, 11, 24, 10),
    clock = { now: () => T };
  const app = createAccountData({
    backup,
    autoBackup,
    cloud,
    profiles,
    now: clock.now,
    report: (_e, where) => {
      reported.push(where);
    },
  });
  return {
    app,
    log,
    accounts,
    points,
    reported,
    clock,
    failOn: (w: string | null) => {
      fail = w;
    },
  };
}

test('a backup file restored: replace keeps a restore point of what it replaces; merge keeps keys the file has not', async () => {
  const w = world();
  await w.app.restore(file('maria', { 's:y:state': 'theirs' }), 'anr', 'merge');
  assert.deepEqual(w.accounts['anr'], { 's:x:state': 'progress', 's:y:state': 'theirs' });
  await w.app.restore(file('maria', { 's:y:state': 'theirs' }), 'anr', 'replace');
  assert.deepEqual(
    w.points['restore|anr']?.data,
    { 's:x:state': 'progress', 's:y:state': 'theirs' },
    'the state before is a restore point',
  );
  // and that point brings it back
  await w.app.restorePoint('restore|anr', 'anr');
  assert.deepEqual(w.accounts['anr'], { 's:x:state': 'progress', 's:y:state': 'theirs' });
});

test('a file that is not JSON gets the words of any file that is not a backup', () => {
  const w = world();
  assert.throws(
    () => w.app.readFile('{oops', () => new Error('not a backup file')),
    (e: Error) => e.message === 'not a backup file',
  );
  assert.throws(() => w.app.readFile('{"x":1}', () => new Error('x')), /not a backup/);
  assert.equal(w.app.readFile(JSON.stringify(file('anr')), () => new Error('x')).account.id, 'anr');
});

test('restored as a new profile: the profile exists before the backup is written into it', async () => {
  const w = world();
  const id = await w.app.restoreAsNew(file('maria', { 's:z:state': 'm' }), 'Maria (restored)');
  assert.equal(id, restoredProfileId('Maria (restored)', w.clock.now()));
  assert.deepEqual(w.log, ['saveLocal ' + id, `apply maria→${id} replace`]);
  assert.deepEqual(w.accounts[id], { 's:z:state': 'm' });
});

test('a cloud snapshot restored: a snapshot of now first, then the snapshot written, then pushed; no snapshot → nothing replaced', async () => {
  const w = world();
  await w.app.restoreSnapshot('s1', 'u_42', 'Before restoring');
  assert.deepEqual(w.log, ['snapshot Before restoring', 'apply u_42→u_42 replace', 'push u_42']);
  const w2 = world();
  w2.failOn('snapshot');
  await assert.rejects(w2.app.restoreSnapshot('s1', 'u_42', 'Before'));
  assert.deepEqual(w2.accounts['u_42'], { 'a:settings': '{}' }, 'the account is untouched when the snapshot of now failed');
  const w3 = world();
  w3.failOn('push');
  await w3.app.restoreSnapshot('s1', 'u_42', 'Before');
  assert.deepEqual(w3.reported, ['account.push'], 'a failed push is reported; the restore stands');
});

test('a local profile copied into the cloud: snapshot (a failure is reported, the copy goes on), merge with secrets, every key marked', async () => {
  const w = world();
  w.failOn('snapshot');
  const target = await w.app.copyToCloud('anr', '42', 'Before copying');
  assert.equal(target, 'u_42');
  assert.deepEqual(w.log, [
    'snapshot Before copying',
    'collect anr secrets',
    'apply anr→u_42 merge',
    `touch u_42 ${String(w.clock.now())}`,
  ]);
  assert.deepEqual(w.accounts['u_42'], { 'a:settings': '{}', 's:x:state': 'progress' });
  assert.deepEqual(w.reported, ['account.snapshot']);
});

test('a profile of this device is deleted only after its backup was downloaded', async () => {
  const w = world();
  await w.app.deleteLocalProfile('anr');
  assert.deepEqual(w.log, ['collect anr plain', 'download anr', 'wipe anr', 'removeLocal anr', 'forgetCurrent']);
});

test('sync now sends before it receives; signing out sends first, even when that fails', async () => {
  const w = world();
  assert.equal(await w.app.syncNow('u_42'), 3);
  assert.deepEqual(w.log, ['push u_42', 'pull u_42']);
  const w2 = world();
  w2.failOn('push');
  await w2.app.signOut('u_42');
  assert.deepEqual(w2.log, ['push u_42', 'signOut', 'forgetCurrent']);
  assert.deepEqual(w2.reported, ['account.pushBeforeSignOut']);
  // the person chose to stay signed in (hand-ins still waiting on this device): the account stays the current one
  const w3 = world();
  w3.failOn('signOut');
  assert.equal(await w3.app.signOut('u_42'), false);
  assert.deepEqual(w3.log, ['push u_42', 'signOut']);
});

test('names: a subject, a snapshot, a restore point, a restored profile, a size', () => {
  assert.equal(subjectLabel('a', [{ id: 'a', title: 'Alpha' }], null, null), 'Alpha');
  assert.equal(subjectLabel('b', [], { id: 'b', title: 'Open' }, null), 'Open');
  assert.equal(subjectLabel('c', [], null, { title: 'The step' }), 'The step');
  assert.equal(subjectLabel('cur-bq29at-prerequisite-round-1-storage-tables-k8jn', [], null, null), 'Prerequisite round 1 storage tables');
  assert.equal(snapshotLabelKey('Manual snapshot'), 'engine.cl.snapManual');
  assert.equal(snapshotLabelKey('Daily auto-snapshot'), 'engine.cl.snapDaily');
  assert.equal(snapshotLabelKey('toString'), null);
  assert.equal(snapshotLabelKey('Mein Snapshot'), null);
  assert.deepEqual(
    restorePointName({ label: 'old words', k: 'x.y', p: { a: 1 } }, k => k === 'x.y'),
    { key: 'x.y', params: { a: 1 } },
  );
  assert.deepEqual(
    restorePointName({ label: 'old words', k: 'gone', p: null }, () => false),
    { text: 'old words' },
  );
  assert.equal(restoredProfileId('Μαρία', 36 ** 4 + 5), 'restored-0005');
  assert.equal(restoredProfileId('Maria (restored)', 36 ** 4 + 5), 'maria-restored-0005');
  assert.deepEqual(byteSize(2_500_000), { unit: 'MB', value: 2.5 });
  assert.deepEqual(byteSize(2_500), { unit: 'KB', value: 3 });
  assert.deepEqual(byteSize(999), { unit: 'B', value: 999 });
});

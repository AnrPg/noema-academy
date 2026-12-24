/* The account pages in a DOM (happy-dom), their data faked: Backup & restore (its sections, collapsed; a restore point
   brought back only after "yes"; a backup file restored by replace, merge or as a new profile, through the use cases that
   keep a restore point first), the profile (a profile of this device deleted only after its backup was downloaded), the
   cloud page without a cloud, and Help (every guide; ✨ Set up Claude built when first opened). */
import '../../../../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { catalogI18n } from '../../../../adapters/memory/i18n.ts';
import type { BackupFile, BackupPort, CloudPort, ProfilesPort, AutoBackupPort } from '../../../../ports/account-data.ts';
import { provideServices } from '../../../../ui/core/services.ts';
import { arb, settle, testServices } from '../../../../ui/test/services.ts';
import { createAccountData } from '../../application/account-data.ts';
import type { AccountEnv } from '../env.ts';
import { accountView } from '../index.ts';

afterEach(() => {
  document.body.replaceChildren();
});

const EN = {
  ...arb(new URL('../../../../../i18n/engine/en.arb', import.meta.url).pathname),
  ...arb(new URL('../../../../../i18n/loader/en.arb', import.meta.url).pathname),
};
const file = (id: string, data: Record<string, unknown> = {}): BackupFile => ({
  format: 'noema-academy-backup',
  version: 3,
  data,
  account: { id, name: id },
});

function world(kind: 'local' | 'cloud' = 'local', cloudPort?: CloudPort) {
  const log: string[] = [];
  let yes: (() => void | Promise<void>) | null = null;
  const backup: BackupPort = {
    collect: acc => {
      log.push('collect ' + acc);
      return Promise.resolve(file(acc));
    },
    download: o => {
      log.push('download ' + o.account.id);
    },
    validate: raw => {
      if (!raw || typeof raw !== 'object' || !('data' in raw)) throw new Error('not a backup');
      return raw as BackupFile;
    },
    apply: (o, acc, mode) => {
      log.push(`apply ${o.account.id}→${acc} ${mode}`);
      return Promise.resolve(true);
    },
    restorePoint: () => Promise.resolve('k'),
    listRestorePoints: () =>
      Promise.resolve([{ key: 'restore|anr|1', label: 'Before restoring', k: null, p: null, at: Date.UTC(2026, 11, 1), size: 2048 }]),
    getRestorePoint: () => Promise.resolve(file('anr', { point: 1 })),
    conversations: () => Promise.resolve(2),
    lastDownload: () => 0,
    lastFolder: () => 0,
  };
  const autoBackup: AutoBackupPort = {
    supported: () => false,
    handle: () => Promise.resolve(null),
    choose: () => Promise.reject(new Error('no')),
    disable: () => Promise.resolve(),
    permitted: () => Promise.resolve(false),
    run: () => Promise.resolve(true),
    start: () => Promise.resolve(true),
  };
  const cloud = cloudPort ?? ({ configured: () => false, session: () => null } as unknown as CloudPort);
  const profiles: ProfilesPort = {
    saveLocal: a => {
      log.push('saveLocal ' + a.id);
    },
    removeLocal: id => {
      log.push('removeLocal ' + id);
    },
    wipe: id => {
      log.push('wipe ' + id);
      return Promise.resolve(true);
    },
    forgetCurrent: () => {
      log.push('forgetCurrent');
    },
    switchTo: acc => {
      log.push('open ' + acc);
    },
    touchAll: () => undefined,
  };
  const data = createAccountData({ backup, autoBackup, cloud, profiles, now: () => 36 ** 4, report: () => undefined });
  const node = (cls: string, text = ''): HTMLElement => {
    const d = document.createElement('div');
    d.className = cls;
    d.textContent = text;
    return d;
  };
  const env: AccountEnv = {
    data,
    account: () => ({ id: 'anr', name: 'ANR', emoji: '🦉', kind }),
    subject: () => ({ id: 'demo', title: 'Demo', language: 'en' }),
    settings: () => ({ models: [] }),
    save: () => undefined,
    flushSave: () => {
      log.push('flushSave');
    },
    accountSettings: () => ({}),
    putAccountSettings: () => undefined,
    kv: { get: () => null, set: () => undefined, del: () => undefined },
    askSubjectOnStartDefault: () => false,
    xpBySubject: () => ({ demo: 30 }),
    subjectsFor: () => Promise.resolve([{ id: 'demo', title: 'Demo' }]),
    stepTitle: () => null,
    toast: t => {
      log.push('toast ' + t);
    },
    confirm: (_t, y) => {
      yes = y;
    },
    modal: build => {
      const m = node('modal'),
        box = node('box');
      m.append(box);
      document.body.append(m);
      const close = (): void => {
        m.remove();
      };
      build(box, close);
      return close;
    },
    tip: t => node('htip', t),
    guideBody: id => node('guide', 'guide ' + id),
    guideButton: (_id, label) => node('btn', label),
    openGuide: () => undefined,
    guides: () => [
      { id: 'gemini', icon: '🔑', title: 'Gemini' },
      { id: 'restore', icon: '♻️', title: 'Restore' },
      { id: 'claude', icon: '✨', title: 'Claude' },
    ],
    art: () => '',
    uiLang: () => 'en',
    langName: c => c,
    gemini: { detect: () => Promise.resolve([]), test: () => Promise.resolve(''), fallbackModels: ['m'] },
    chatLangs: () => [['', 'auto']],
    chatLangIs: () => false,
    claude: () => null,
    claudeGuide: () => undefined,
    claudeSetupView: () => node('steps', 'the steps'),
    close: () => {
      log.push('close');
    },
    openAccountPicker: () => undefined,
    openSubjectPicker: () => undefined,
    openMenu: () => undefined,
    route: () => undefined,
    reload: () => {
      log.push('reload');
    },
    embedProviders: () => [],
    listFormat: x => x.join(', '),
    space: () => null,
    python: () => ({ enabled: false, service: () => Promise.resolve(null) }),
    report: () => undefined,
  };
  const host = document.createElement('div');
  host.className = 'accbody ns-accbody';
  document.body.append(host);
  provideServices(host, { ...testServices(), i18n: catalogI18n({ en: EN }) });
  return {
    env,
    host,
    log,
    backup,
    yes: async () => {
      assert.ok(yes, 'a question was asked');
      await yes();
    },
  };
}
const tick = (): Promise<void> => new Promise(r => setTimeout(r, 0));
async function drawn(host: HTMLElement): Promise<void> {
  for (let i = 0; i < 20 && !host.querySelector('details.accsec'); i++) await tick();
  await settle(host);
}

test('Backup & restore: four sections, all closed; a restore point is brought back only after yes, then the page starts again', async () => {
  const w = world();
  accountView('backup', w.host, w.env);
  await drawn(w.host);
  const secs = [...w.host.querySelectorAll('details.accsec')];
  assert.equal(secs.length, 4);
  assert.ok(secs.every(d => !(d as HTMLDetailsElement).open));
  assert.match(w.host.textContent, /2 conversations|conversation/);
  const restore = [...w.host.querySelectorAll<HTMLButtonElement>('.subrow button')].find(
    b => b.textContent.trim() === EN['engine.bk.restore'],
  );
  assert.ok(restore);
  restore.click();
  assert.ok(!w.log.some(l => l.startsWith('apply')), 'nothing happens before yes');
  await w.yes();
  assert.deepEqual(
    w.log.filter(l => !l.startsWith('toast')),
    ['apply anr→anr replace', 'reload'],
  );
});

test('a restore point that cannot be brought back, and a download that fails, are told to the learner (nothing happens silently)', async () => {
  const w = world();
  const reported: string[] = [];
  w.env.report = (_e, where) => {
    reported.push(where);
  };
  w.backup.getRestorePoint = () => Promise.reject(new Error('the point is gone'));
  w.backup.collect = () => Promise.reject(new Error('IndexedDB is closed'));
  accountView('backup', w.host, w.env);
  await drawn(w.host);
  const button = (label: string): HTMLButtonElement => {
    const b = [...w.host.querySelectorAll<HTMLButtonElement>('button')].find(x => x.textContent.includes(label));
    assert.ok(b, label);
    return b;
  };
  button(EN['engine.bk.restore'] ?? '').click();
  await w.yes();
  button(EN['engine.bk.download'] ?? '').click();
  for (let k = 0; k < 10; k++) await tick();
  assert.deepEqual(
    w.log.filter(l => l.startsWith('toast') || l === 'reload'),
    ['toast ⚠️ the point is gone', 'toast ⚠️ IndexedDB is closed'],
  );
  assert.deepEqual(reported, ['account.restorePoint', 'account.download']);
});

test('a backup file: what it holds, then replace, merge or a new profile', async () => {
  for (const [i, want] of [
    [0, ['apply x→anr replace', 'reload']],
    [1, ['apply x→anr merge', 'reload']],
    [2, ['saveLocal x-restored-0000', 'apply x→x-restored-0000 replace', 'open x-restored-0000']],
  ] as const) {
    const w = world();
    accountView('backup', w.host, w.env);
    await drawn(w.host);
    const input = w.host.querySelector<HTMLInputElement>('input[type=file]');
    assert.ok(input);
    Object.defineProperty(input, 'files', { value: [new File([JSON.stringify(file('x', { a: 1 }))], 'b.json')] });
    input.dispatchEvent(new Event('change'));
    for (let k = 0; k < 20 && !document.querySelector('.modal'); k++) await tick();
    const box = document.querySelector('.modal .box');
    assert.ok(box);
    assert.match(box.textContent, /x/);
    box.querySelectorAll<HTMLButtonElement>('button')[i]?.click();
    for (let k = 0; k < 20; k++) await tick();
    assert.deepEqual(
      w.log.filter(l => !l.startsWith('toast')),
      want,
    );
    assert.equal(document.querySelector('.modal'), null);
  }
});

test('a file that is not a backup is refused, and nothing is written', async () => {
  const w = world();
  accountView('backup', w.host, w.env);
  await drawn(w.host);
  const input = w.host.querySelector<HTMLInputElement>('input[type=file]');
  assert.ok(input);
  Object.defineProperty(input, 'files', { value: [new File(['{oops'], 'b.json')] });
  input.dispatchEvent(new Event('change'));
  for (let k = 0; k < 20; k++) await tick();
  assert.equal(document.querySelector('.modal'), null);
  assert.deepEqual(w.log, ['toast ⚠️ ' + (EN['loader.backup.notBackup'] ?? '')]);
});

test('the profile: deleting a profile of this device downloads its backup first', async () => {
  const w = world();
  accountView('profile', w.host, w.env);
  await settle(w.host);
  assert.match(w.host.querySelector('[data-sid="demo"]')?.textContent ?? '', /Demo/);
  w.host.querySelector<HTMLButtonElement>('.dangerzone button')?.click();
  await w.yes();
  assert.deepEqual(w.log, ['collect anr', 'download anr', 'wipe anr', 'removeLocal anr', 'forgetCurrent', 'reload']);
});

test('the cloud page without a cloud: the owner’s and GitHub’s guides', async () => {
  const w = world();
  accountView('cloud', w.host, w.env);
  await settle(w.host);
  assert.ok(w.host.querySelector('.callout.warn'));
  assert.deepEqual(
    [...w.host.querySelectorAll('.guide')].map(g => g.textContent),
    ['guide cloudOwner', 'guide github'],
  );
});

test('the signed-in cloud page: its status listener stops when the page goes; a failed snapshot restore or sign-out is told', async () => {
  let listeners = 0;
  const cloud = {
    configured: () => true,
    session: () => ({ user: { id: '1', email: 'a@example.com' } }),
    status: () => ({ syncing: false, lastSync: null, error: null, pending: 0 }),
    onStatus: () => {
      listeners++;
      return () => {
        listeners--;
      };
    },
    listSnapshots: () => Promise.resolve([{ id: 's1', label: 'auto', created_at: '2026-12-01T10:00:00Z', size_bytes: 10 }]),
    snapshot: () => Promise.reject(new Error('offline')),
    getSnapshot: () => Promise.resolve(file('u_1')),
    signOut: () => Promise.reject(new Error('the server did not answer')),
    push: () => Promise.resolve(0),
  } as unknown as CloudPort;
  const w = world('cloud', cloud);
  const el = accountView('cloud', w.host, w.env);
  await settle(w.host);
  for (let k = 0; k < 10; k++) await tick();
  assert.equal(listeners, 1);
  const button = (label: string): HTMLButtonElement => {
    const b = [...w.host.querySelectorAll<HTMLButtonElement>('button')].find(x => x.textContent.trim() === label);
    assert.ok(b, label);
    return b;
  };
  button(EN['engine.bk.restore'] ?? '').click();
  await w.yes();
  button(EN['engine.cl.signOut'] ?? '').click();
  for (let k = 0; k < 10; k++) await tick();
  assert.deepEqual(
    w.log.filter(l => l.startsWith('toast') || l === 'reload' || l.startsWith('apply')),
    ['toast ⚠️ offline', 'toast ⚠️ the server did not answer'],
    'no restore without the snapshot of now; both failures are told',
  );
  el?.remove();
  assert.equal(listeners, 0, 'the listener went with the page');
  accountView('cloud', w.host, w.env);
  await settle(w.host);
  assert.equal(listeners, 1, 'a new visit listens once');
});

test('Help: every guide in a section; Set up Claude builds its steps when first opened', async () => {
  const w = world();
  accountView('help', w.host, w.env);
  await settle(w.host);
  const secs = [...w.host.querySelectorAll<HTMLDetailsElement>('details.accsec')];
  assert.equal(secs.length, 3);
  assert.match(secs[0]?.querySelector('.pill')?.textContent ?? '', new RegExp(EN['engine.help.notSetUp'] ?? 'x'));
  const claude = secs[2];
  assert.ok(claude);
  assert.equal(claude.querySelector('.steps'), null);
  claude.open = true;
  claude.dispatchEvent(new Event('toggle'));
  assert.ok(claude.querySelector('.claudesetup .steps'));
});

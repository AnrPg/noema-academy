/* The library's use cases over a fake world (from engine/app/library.js, TD-13 A/B): the device's copies inside their budget,
   the subjects of an account, the learner's own words, hiding, importing (translations into their own files, the synced
   card, the upload), opening a pack (the device's copy, a newer one in the account, once a session), deleting, exporting. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NoemaError } from '../../../kernel/errors.ts';
import type { Pack, SubjectEntry } from '../domain/model.ts';
import { createLibrary } from './library.ts';
import { createPackCache, sizeOf } from './pack-cache.ts';
import type { LibraryDeps, Roadmaps, SourceFiles } from './ports.ts';

interface World {
  d: LibraryDeps;
  readonly db: Map<string, unknown>;
  readonly records: Map<string, string>;
  readonly cloudFiles: Map<string, unknown>;
  readonly toasts: string[];
  readonly reports: string[];
  readonly uploads: string[];
  readonly saved: string[];
  readonly deleted: string[];
  cloud: boolean;
  quota: number;
  full: number;
  time: number;
}

function world(over: Partial<LibraryDeps> = {}): World {
  const db = new Map<string, unknown>(),
    records = new Map<string, string>(),
    cloudFiles = new Map<string, unknown>();
  const w: World = {
    db,
    records,
    cloudFiles,
    toasts: [],
    reports: [],
    uploads: [],
    saved: [],
    deleted: [],
    cloud: false,
    quota: 0,
    full: 0,
    time: 1000,
    d: undefined as unknown as LibraryDeps,
  };
  const d: LibraryDeps = {
    db: {
      get: k => Promise.resolve(db.get(k)),
      put: (k, v) => {
        if (w.full > 0) {
          w.full--;
          return Promise.reject(Object.assign(new Error('full'), { name: 'QuotaExceededError' }));
        }
        db.set(k, v);
        return Promise.resolve();
      },
      del: k => {
        db.delete(k);
        return Promise.resolve();
      },
      entries: p => Promise.resolve([...db].filter(([k]) => k.startsWith(p))),
      keys: p => Promise.resolve([...db.keys()].filter(k => k.startsWith(p))),
    },
    records: {
      key: (name, acc) => `noema1:${acc}:a:${name}`,
      get: k => records.get(k) ?? null,
      set: (k, v) => {
        records.set(k, v);
      },
      del: k => {
        records.delete(k);
      },
      keys: p => [...records.keys()].filter(k => k.startsWith(p)),
    },
    cloud: {
      signedIn: () => w.cloud,
      isAccount: acc => w.cloud && acc === 'me',
      userId: () => (w.cloud ? 'uid' : null),
      downloadPack: id =>
        cloudFiles.has(`packs/${id}.json`) ? Promise.resolve(cloudFiles.get(`packs/${id}.json`)) : Promise.reject(new Error('404')),
      uploadPack: p => {
        w.uploads.push(`packs/${p.subject.id}.json`);
        cloudFiles.set(`packs/${p.subject.id}.json`, p);
        return Promise.resolve();
      },
      downloadJson: path => Promise.resolve(cloudFiles.get(path) ?? null),
      uploadJson: (path, v) => {
        w.uploads.push(path);
        cloudFiles.set(path, v);
        return Promise.resolve();
      },
      list: () => Promise.resolve([...cloudFiles].map(([k, v]) => ({ name: k.replace(/^packs\//, ''), size: sizeOf(v) }))),
      deleteObjects: (_b, paths) => {
        w.deleted.push(...paths);
        return Promise.resolve();
      },
    },
    sourceFiles: () => null,
    roadmaps: () => null,
    words: {
      t: (k, p) => k + (p ? JSON.stringify(p) : ''),
      locale: () => ({ ui: 'en', chain: ['en'] }),
      err: e => (e as Error).message,
      langName: c => c,
    },
    registry: () => ({ subjects: [{ id: 'lib', title: 'Library' }], groups: [] }),
    allowed: () => null,
    loaded: { get: () => undefined, drop: () => undefined },
    libraryTranslation: () => null,
    loadScript: () => Promise.resolve(),
    fetchJson: () => Promise.resolve(null),
    fillWebPictures: () => null,
    checkTranslation: () => Promise.resolve({ errors: [] }),
    attachBridge: () => Promise.resolve({ native: 'ru', title: 'T' }),
    saveJson: name => {
      w.saved.push(name);
    },
    oldPackFormats: ['old-pack'],
    quota: () => Promise.resolve(w.quota),
    viaStep: () => null,
    sleep: () => Promise.resolve(),
    now: () => w.time,
    toast: text => {
      w.toasts.push(text);
    },
    report: (_e, where) => {
      w.reports.push(where);
    },
    ...over,
  };
  w.d = d;
  return w;
}

const pack = (id = 'p1', over: Partial<Pack> = {}): Pack => ({
  format: 'noema-pack',
  subject: { id, title: id.toUpperCase(), language: 'en' },
  chapters: [{ id: 'ch01', sections: [{ id: 's1' }], exercises: [{ id: 'e1' }] }],
  ...over,
});
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

test('pack cache: a local profile writes its copy as it is (no index)', async () => {
  const w = world(),
    c = createPackCache(w.d);
  await c.keepCopy('local', 'p', { a: 1 });
  assert.deepEqual(w.db.get('local|p'), { a: 1 });
  assert.equal(w.db.has('cache|local'), false);
  assert.deepEqual([...(await c.confirmedCopies('local'))], []);
  assert.equal(await c.freeSpace('local', null), 0);
});

test('pack cache: a cloud account measures its copies; a confirmed one may leave, the newest stays inside the budget', async () => {
  const w = world();
  w.cloud = true;
  const one = { x: 'a'.repeat(100) },
    size = sizeOf(one);
  w.quota = size * 4 * 2 - 4; // a budget a bit under two copies
  const c = createPackCache(w.d),
    gone: string[] = [];
  c.onDropped((_acc, id) => gone.push(id));
  w.cloudFiles.set('packs/old.json', one); // the account holds the same file
  await c.keepCopy('me', 'old', one, 'pack', { fromCloud: true });
  w.time = 2000;
  await c.keepCopy('me', 'new', one, 'pack', { fromCloud: true });
  assert.equal(w.db.has('me|old'), false, 'the least recently opened left');
  assert.deepEqual(gone, ['old']);
  assert.ok(w.db.has('me|new'));
  assert.deepEqual([...(await c.confirmedCopies('me'))], ['new']);
});

test('pack cache: a copy not uploaded yet (or changed here) is the only one and never leaves', async () => {
  const w = world();
  w.cloud = true;
  const one = { x: 'b'.repeat(100) };
  w.quota = sizeOf(one) * 4;
  const c = createPackCache(w.d);
  await c.keepCopy('me', 'mine', one, 'pack', { fromCloud: false });
  w.cloudFiles.set('packs/mine.json', one);
  w.time = 2000;
  await c.keepCopy('me', 'other', one, 'pack', { fromCloud: true });
  assert.ok(w.db.has('me|mine'), 'pinned');
  await c.markCopy('me', 'mine', 'pack', true);
  w.time = 3000;
  await c.keepCopy('me', 'third', one, 'pack', { fromCloud: true });
  assert.equal(w.db.has('me|mine'), false, 'once uploaded it may leave');
});

test('pack cache: a write the device refuses as full makes room (the older half) and tries once more', async () => {
  const w = world();
  w.cloud = true;
  const c = createPackCache(w.d);
  for (const [i, id] of ['a', 'b', 'c', 'd'].entries()) {
    w.time = 100 + i;
    w.cloudFiles.set(`packs/${id}.json`, { id });
    await c.keepCopy('me', id, { id }, 'pack', { fromCloud: true });
  }
  w.full = 1;
  await c.keepCopy('me', 'e', { id: 'e' }, 'pack', { fromCloud: true });
  assert.deepEqual([...w.db.keys()].filter(k => k.startsWith('me|')).sort(), ['me|c', 'me|d', 'me|e']);
  w.time = 500;
  c.touchCopy('me', 'c');
  assert.ok((await c.freeSpace('me', 'e')) > 0);
  assert.deepEqual([...w.db.keys()].filter(k => k.startsWith('me|')).sort(), ['me|c', 'me|e'], 'touched: c is the newest but e is open');
  await c.forget('me', 'c');
  assert.deepEqual([...(await c.confirmedCopies('me'))], ['e']);
});

test('pack cache: copies kept before the index are measured once (adopted)', async () => {
  const w = world();
  w.cloud = true;
  w.db.set('me|old', { a: 1 });
  w.db.set('tr|me|old|el', { b: 2 });
  const c = createPackCache(w.d);
  c.touchCopy('me', 'old');
  await c.markCopy('me', 'old', 'pack', true);
  const ix = w.db.get('cache|me') as Record<string, { b: Record<string, number> }>;
  assert.equal(ix['@adopted'], 1);
  assert.deepEqual(ix['old']?.b, { pack: sizeOf({ a: 1 }), el: sizeOf({ b: 2 }) });
});

test('subjects: the registry, imported packs and synced cards; own words, hidden, the Shelf', async () => {
  const w = world();
  const L = createLibrary(w.d);
  await L.importPack('me', clone(pack('p1')));
  w.records.set('noema1:me:a:packmeta:p2', JSON.stringify({ id: 'p2', title: 'Elsewhere' }));
  assert.deepEqual(
    (await L.subjectsFor('me')).map(s => [s.id, s.origin]),
    [
      ['lib', 'library'],
      ['p1', 'imported'],
      ['p2', 'imported'],
    ],
  );
  L.setOverride('me', 'p1', { title: 'Mine', emoji: '🧪' });
  assert.equal(L.hasOverride('me', 'p1'), true);
  assert.equal((await L.subjectsFor('me')).find(s => s.id === 'p1')?.title, 'Mine');
  L.setOverride('me', 'p1', { title: null, emoji: '' });
  assert.equal(L.hasOverride('me', 'p1'), false, 'nothing left: the record goes');
  L.setHidden('me', 'lib', true);
  assert.deepEqual(
    (await L.shelf('me')).map(s => s.id),
    ['p1', 'p2'],
  );
  L.setHidden('me', 'lib', false);
  assert.ok((await L.shelf('me')).some(s => s.id === 'lib'));
  assert.equal(L.isOwnCard('me', 'p1'), true);
});

test('importPack: an old format renamed, counts, the card, translations into their own files, the upload', async () => {
  const w = world();
  w.cloud = true;
  const L = createLibrary(w.d);
  const p = clone(pack('p1', { format: 'old-pack', version: '2', translations: { el: { chapters: [{ id: 'ch01', title: 'Ένα' }] } } }));
  const s = await L.importPack('me', p, { sharedBy: 'ann' });
  assert.equal(s.origin, 'imported');
  assert.equal(s['sharedBy'], 'ann');
  assert.deepEqual(p.translations, { el: { file: true, chapters: 1 } });
  assert.deepEqual(w.uploads, ['packs/p1.tr.el.json', 'packs/p1.json']);
  assert.equal((w.db.get('tr|me|p1|el') as { format: string }).format, 'noema-translation');
  const card = JSON.parse(w.records.get('noema1:me:a:packmeta:p1') ?? '{}') as SubjectEntry;
  assert.deepEqual(card.counts, { chapters: 1, sections: 1, exercises: 1 });
  assert.deepEqual(card.contentLocales, ['el']);
  assert.deepEqual([...(await L.cache.confirmedCopies('me'))], ['p1'], 'uploaded: the copy is the account’s');
  await assert.rejects(L.importPack('me', { format: 'zip' }), (e: unknown) => e instanceof NoemaError && e.code === 'input.invalid');
});

test('importPack: the files that came with a share are set aside (not stored)', async () => {
  const w = world();
  const L = createLibrary(w.d);
  const p = clone(pack('p1', { sharedFiles: { a: 1 } }));
  await L.importPack('me', p);
  assert.equal(Object.keys(p).includes('sharedFiles'), false);
  assert.deepEqual((p as { _sharedFiles?: unknown })._sharedFiles, { a: 1 });
  assert.equal(Object.keys(p).includes('_sharedFiles'), false, 'not enumerable');
});

test('getPack: the device copy; a newer version in the account downloaded once a session; the copy when that fails', async () => {
  const w = world();
  w.cloud = true;
  const L = createLibrary(w.d);
  await L.importPack('me', clone(pack('p1', { version: '1' })));
  const meta = (await L.subjectsFor('me')).find(s => s.id === 'p1') as SubjectEntry;
  assert.equal((await L.getPack('me', meta)).version, '1');
  let downloads = 0;
  const down = w.d.cloud.downloadPack.bind(w.d.cloud);
  w.d.cloud.downloadPack = id => {
    downloads++;
    return down(id);
  };
  w.cloudFiles.set('packs/p1.json', pack('p1', { version: '2' }));
  const newer = { ...meta, version: '2' };
  assert.equal((await L.getPack('me', newer)).version, '2');
  assert.ok(w.toasts.some(t => t.includes('loader.pack.upToDate')));
  w.db.delete('me|p1'); // a device that could not keep it
  assert.equal((await L.getPack('me', newer)).version, '2');
  assert.equal(downloads, 1, 'never twice a session');
  // the account cannot be reached: the copy, and the learner is told
  const w2 = world();
  w2.cloud = true;
  const L2 = createLibrary(w2.d);
  await L2.importPack('me', clone(pack('p1', { version: '1' })));
  w2.cloudFiles.clear();
  const m2 = (await L2.subjectsFor('me')).find(s => s.id === 'p1') as SubjectEntry;
  assert.equal((await L2.getPack('me', { ...m2, version: '3' })).version, '1');
  assert.ok(w2.toasts.some(t => t.includes('loader.pack.newFailed')));
  await assert.rejects(L2.getPack('me', { id: 'nowhere', origin: 'imported' }), (e: unknown) => e instanceof NoemaError);
  await assert.rejects(L2.loadSubject('me', 'unknown'), (e: unknown) => e instanceof NoemaError && e.code === 'state.not_found');
});

test('contentLocale / openedSubject: the translation in its own file, the learner’s own name', async () => {
  const w = world({ words: { t: k => k, locale: () => ({ ui: 'el', chain: ['el', 'en'] }), err: () => '', langName: c => c } });
  const L = createLibrary(w.d);
  const p = clone(pack('p1', { translations: { el: { chapters: [{ id: 'ch01', title: 'Ένα' }] } } }));
  await L.importPack('me', p);
  const stored = w.db.get('me|p1') as Pack;
  const meta = (await L.subjectsFor('me')).find(s => s.id === 'p1') as SubjectEntry;
  assert.equal(await L.contentLocale('me', meta, stored), 'el');
  assert.deepEqual((stored.translations?.['el']?.chapters as unknown as { title: string }[])[0]?.title, 'Ένα');
  L.setOverride('me', 'p1', { title: 'Δικό μου' });
  assert.equal(L.openedSubject('me', stored)['title'], 'Δικό μου');
  const inline = await L.inlineTranslations('me', null, { ...stored, translations: { el: { file: true }, de: { file: true } } });
  assert.deepEqual(Object.keys(inline.translations ?? {}), ['el'], 'a translation that cannot be had is left out');
});

test('deleteSubject: the device, the account, the card, the own words and the steps it taught; progress is not touched', async () => {
  const cleared: string[] = [],
    detached: string[] = [];
  const nodes = { a: { pack: { id: 'p1', assigned: true } }, b: { pack: { id: 'p1' } } };
  const R: Roadmaps = {
    list: () => [{ id: 'c', nodes }],
    get: () => ({ id: 'c', nodes }),
    stepsOf: () => [
      { c: { id: 'c', nodes }, nid: 'a' },
      { c: { id: 'c', nodes }, nid: 'b' },
    ],
    clearStep: (_c, n) => cleared.push(n),
    detach: (_c, n) => detached.push(n),
    refreshAssigned: () => undefined,
  };
  const w = world({ roadmaps: () => R });
  w.cloud = true;
  const L = createLibrary(w.d);
  await L.importPack('me', clone(pack('p1', { translations: { el: { chapters: [] } } })));
  L.setOverride('me', 'p1', { title: 'x' });
  w.records.set('noema1:me:a:progress', '{"keep":1}');
  await L.deleteSubject('me', { id: 'p1', curriculum: 'c', node: 'b' });
  assert.equal(w.db.has('me|p1'), false);
  assert.equal(w.db.has('tr|me|p1|el'), false);
  assert.equal(w.records.has('noema1:me:a:packmeta:p1'), false);
  assert.equal(w.records.has('noema1:me:a:subjoverride:p1'), false);
  assert.equal(w.records.get('noema1:me:a:progress'), '{"keep":1}');
  assert.deepEqual(w.deleted, ['uid/packs/p1.json', 'uid/packs/p1.tr.el.json']);
  assert.deepEqual(detached, ['a']);
  assert.deepEqual(cleared, ['b', 'b']);
});

test('importPackFile: a pack, a translation of a subject the learner has, language help, anything else refused', async () => {
  const w = world();
  const L = createLibrary(w.d);
  const blob = (x: unknown): Blob => new Blob([typeof x === 'string' ? x : JSON.stringify(x)]);
  const s = await L.importPackFile('me', blob(pack('p1', { version: '1' })));
  assert.equal(s?.id, 'p1');
  assert.ok(w.toasts.some(t => t.startsWith('📥 loader.import.done')));
  const tr = { format: 'noema-translation', pack: 'p1', locale: 'el', version: '1', chapters: [{ id: 'ch01', title: 'Ένα' }] };
  assert.equal(await L.importPackFile('me', blob(tr)), null);
  assert.ok(w.toasts.some(t => t.startsWith('🌐 loader.tr.attached')));
  assert.deepEqual((w.db.get('me|p1') as Pack).translations, { el: { file: true, chapters: 1 } });
  assert.equal(await L.importPackFile('me', blob({ format: 'noema-bridge' })), null);
  assert.ok(w.toasts.some(t => t.startsWith('文A bridge.attached')));
  await assert.rejects(L.importPackFile('me', blob('not json')), (e: unknown) => e instanceof NoemaError && e.code === 'input.invalid');
  await assert.rejects(
    L.importPackFile('me', blob({ ...tr, pack: 'unknown' })),
    (e: unknown) => e instanceof NoemaError && e.code === 'state.not_found',
  );
});

test('importPackFile: a package (.zip) brings its files; the toast names what is missing', async () => {
  const SF: SourceFiles = {
    isZip: () => Promise.resolve(true),
    readBundle: () => Promise.resolve({ pack: clone(pack('z')), file: {} }),
    attachPackaged: () => Promise.resolve({ attached: ['a.pdf'], missing: ['b.pdf'], bad: [] }),
    attachActivityFiles: () => Promise.resolve({ missing: [] }),
    packaged: () => [],
    index: () => ({}),
    downloadBundle: () => Promise.resolve({ files: 0, missing: [] }),
    removeActivityFiles: () => Promise.resolve(),
    removeAll: () => Promise.resolve(),
    wireActivities: () => undefined,
    attachShared: () => Promise.resolve({ failed: [] }),
  };
  const w = world({ sourceFiles: () => SF });
  const L = createLibrary(w.d);
  assert.equal((await L.importPackFile('me', new Blob(['PK'])))?.id, 'z');
  const last = w.toasts.at(-1) ?? '';
  assert.match(last, /loader\.import\.doneWithFiles/);
  assert.match(last, /loader\.import\.filesMissing.*b\.pdf/);
});

test('exportPackage: without source files the pack is saved as JSON; with them a package of the stored pack', async () => {
  const w = world();
  await createLibrary(w.d).exportPackage('me', pack('p1'));
  assert.deepEqual(w.saved, ['p1.json']);
  let got: Pack | null = null;
  const SF = {
    downloadBundle: (_a: string, p: Pack) => {
      got = p;
      return Promise.resolve({ files: 2, missing: ['x'] });
    },
  } as unknown as SourceFiles;
  const w2 = world({ sourceFiles: () => SF });
  const L = createLibrary(w2.d);
  await L.importPack('me', clone(pack('p1', { translations: { el: { chapters: [{ id: 'ch01' }] } } })));
  await L.exportPackage('me', { ...pack('p1'), extra: 'engine' });
  assert.ok(got);
  assert.equal((got as Pack)['extra'], undefined, 'the stored pack, not the open one');
  assert.ok(Array.isArray((got as Pack).translations?.['el']?.chapters), 'it stands alone');
  assert.ok(w2.toasts.some(t => t.includes('loader.export.missingActivities')));
});

test('unlinkFromStep: the card no longer names its step (📚 the Shelf) — only when it names the step asked about', () => {
  const w = world();
  const L = createLibrary(w.d);
  const key = 'noema1:me:a:packmeta:p1';
  w.records.set(key, JSON.stringify({ id: 'p1', title: 'P', curriculum: 'c1', node: 'a' }));
  L.unlinkFromStep('me', 'p1', { roadmap: 'c1', node: 'b' }); // another step's
  const card = (): Record<string, unknown> => JSON.parse(w.records.get(key) ?? '{}') as Record<string, unknown>;
  assert.equal(card()['node'], 'a');
  L.unlinkFromStep('me', 'p1', { roadmap: 'c2', node: null }); // another Roadmap's
  assert.equal(card()['curriculum'], 'c1');
  L.unlinkFromStep('me', 'p1', { roadmap: 'c1', node: null }); // any step of c1
  assert.deepEqual(JSON.parse(w.records.get(key) ?? '{}'), { id: 'p1', title: 'P' });
  w.records.set(key, JSON.stringify({ id: 'p1', curriculum: 'c9', node: 'z' }));
  L.unlinkFromStep('me', 'p1'); // whatever it names
  assert.deepEqual(JSON.parse(w.records.get(key) ?? '{}'), { id: 'p1' });
  L.unlinkFromStep('me', 'nope'); // no card: nothing
  assert.equal(w.records.has('noema1:me:a:packmeta:nope'), false);
});

test('cards and markPublicSkip: the library is the one writer of the cards (the public subjects’ updates ask it, review L2-5)', () => {
  const w = world();
  const L = createLibrary(w.d);
  w.records.set('noema1:me:a:packmeta:p1', JSON.stringify({ id: 'p1', publicFrom: 'u2', version: '2' }));
  w.records.set('noema1:me:a:packmeta:p2', '{not json');
  w.records.set('noema1:you:a:packmeta:p3', JSON.stringify({ id: 'p3' }));
  assert.deepEqual(L.cards('me'), [{ id: 'p1', publicFrom: 'u2', version: '2' }, null]);
  L.markPublicSkip('me', 'p1', '3');
  assert.deepEqual(JSON.parse(w.records.get('noema1:me:a:packmeta:p1') ?? '{}'), {
    id: 'p1',
    publicFrom: 'u2',
    version: '2',
    publicSkip: '3',
  });
  L.markPublicSkip('me', 'nope', '1'); // no card: nothing
  assert.equal(w.records.has('noema1:me:a:packmeta:nope'), false);
});

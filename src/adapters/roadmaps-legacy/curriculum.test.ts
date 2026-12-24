/* The Roadmap builder's ports over the page's globals: read at each call (a global that arrives later is used), the
   account's writes through Noema.kv when the app has it, the words without the i18n runtime, a cloud push only when
   signed in, and nothing touched at import. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { legacyCurriculumPorts, type CurriculumGlobals } from './curriculum.ts';

test('the globals are read at each call; writes go through Noema.kv when it is there', () => {
  const g: CurriculumGlobals = {};
  const P = legacyCurriculumPorts(() => g);
  assert.equal(P.claude.available(), false);
  assert.equal(P.llm.pick('a', 'auto'), null);
  const store = new Map<string, string>();
  g.NoemaCore = {
    storage: {
      kv: {
        get: k => store.get(k) ?? null,
        set: (k, v) => store.set(k, v),
        delete: k => store.delete(k),
        keys: p => [...store.keys()].filter(k => k.startsWith(p)),
      },
    },
  };
  P.kv.set('noema1:a:a:x', '1');
  assert.equal(P.kv.get('noema1:a:a:x'), '1');
  const synced: string[] = [];
  g.Noema = { kv: { set: k => synced.push('set ' + k), del: k => synced.push('del ' + k) } };
  P.kv.set('noema1:a:a:y', '2');
  P.kv.delete('noema1:a:a:x');
  assert.deepEqual(synced, ['set noema1:a:a:y', 'del noema1:a:a:x']);
  assert.deepEqual(P.kv.keys('noema1:a:a:'), ['noema1:a:a:x']);
});

type Claude = NonNullable<NonNullable<NonNullable<CurriculumGlobals['NoemaCore']>['ai']>['claude']>;

test('words: the i18n runtime, else the English catalog, else the key', () => {
  const g: CurriculumGlobals = {};
  const P = legacyCurriculumPorts(() => g);
  assert.equal(P.words.t('roadmap.x'), 'roadmap.x');
  g.NOEMA_I18N = { en: { m: { 'roadmap.x': 'Ready' } } };
  assert.equal(P.words.t('roadmap.x'), 'Ready');
  g.NoemaCore = { i18nRuntime: { t: k => '«' + k + '»', err: () => 'err' } };
  assert.equal(P.words.t('roadmap.x'), '«roadmap.x»');
  assert.equal(P.words.err(new Error('e')), 'err');
});

test('the cloud is pushed only when signed in; a failed push is reported, not thrown', async () => {
  const reports: string[] = [];
  let pushes = 0;
  const g: CurriculumGlobals = {
    NoemaCore: {
      errors: { report: (_e, o) => reports.push(o.where) },
      cloud: { session: () => null, push: () => Promise.resolve(pushes++) },
    },
  };
  const P = legacyCurriculumPorts(() => g);
  P.cloud.push('a');
  assert.equal(pushes, 0);
  g.NoemaCore = { ...g.NoemaCore, cloud: { session: () => ({}), push: () => Promise.reject(new Error('offline')) } };
  P.cloud.push('a');
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(reports, ['roadmaps.cloud.push']);
});

test("this device's keys go straight to its store, never through Noema.kv (which would time them as an account's)", () => {
  const store = new Map<string, string>();
  const synced: string[] = [];
  const g: CurriculumGlobals = {
    NoemaCore: {
      storage: {
        kv: {
          get: k => store.get(k) ?? null,
          set: (k, v) => store.set(k, v),
          delete: k => store.delete(k),
          keys: p => [...store.keys()].filter(k => k.startsWith(p)),
        },
      },
    },
    Noema: { kv: { set: k => synced.push(k), del: k => synced.push(k) } },
  };
  const P = legacyCurriculumPorts(() => g);
  P.device.set('noema-device:curgen:paused', '1');
  assert.equal(P.device.get('noema-device:curgen:paused'), '1');
  assert.deepEqual(synced, []);
  assert.deepEqual([...store.keys()], ['noema-device:curgen:paused']);
});

test("the library's cards are read as text (a description that is not text never breaks an attach); a job is checked", async () => {
  const g: CurriculumGlobals = {
    Noema: {
      subjectsFor: () =>
        Promise.resolve([
          { id: 'phys', title: 'Physics', description: { en: 'Motion' }, version: 3 },
          { id: 'bio', kind: 'pack' },
        ]),
    },
    NoemaCore: { ai: { claude: { jobs: () => Promise.resolve([{ nope: 1 }]) } as unknown as Claude } },
  };
  const P = legacyCurriculumPorts(() => g);
  const list = await P.library.subjectsFor('a');
  const [a, b] = list;
  assert.ok(a && b);
  assert.equal(a.description, '{"en":"Motion"}');
  assert.equal(a.version, null);
  assert.equal(b.title, undefined);
  assert.equal(b.kind, 'pack');
  await assert.rejects(P.claude.jobs('a'), /not a job/);
});

test("sharing comes from the root's getter when it hands one (never the page's alias then)", () => {
  const alias = { taken: () => true, isMember: () => true };
  const g: CurriculumGlobals = { NoemaCurShare: alias };
  const mine = { taken: () => false, isMember: () => false };
  let asked = 0;
  const P = legacyCurriculumPorts(() => g, {
    share: () => {
      asked++;
      return mine;
    },
  });
  assert.equal(P.share.taken({}, 'a'), false);
  assert.equal(P.share.isMember({}), false);
  assert.equal(asked, 2, 'read at each call');
  assert.equal(legacyCurriculumPorts(() => g).share.taken({}, 'a'), true, 'without a getter: the page (node suites)');
});

test('a step removed from the map: the library unlinks its subject, or the missing library is reported (review L2-11)', () => {
  const reports: string[] = [],
    unlinked: string[] = [];
  const g: CurriculumGlobals = { NoemaCore: { errors: { report: (_e, o) => reports.push(`${o.where} ${o.severity}`) } } };
  const P = legacyCurriculumPorts(() => g);
  P.library.unlinkFromStep('a', 'p1', { roadmap: 'c1', node: 's1' });
  assert.deepEqual(reports, ['roadmaps.unlink warning']);
  g.Noema = { unlinkFromStep: (_acc, id) => unlinked.push(id) };
  P.library.unlinkFromStep('a', 'p1', { roadmap: 'c1', node: 's1' });
  P.library.unlinkFromStep(null, 'p2');
  assert.deepEqual(unlinked, ['p1']);
  assert.equal(reports.length, 1);
});

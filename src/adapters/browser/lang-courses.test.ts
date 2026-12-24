/* The course jobs' ports over fakes of the page's globals: the synced writer (the frame's, else this device's store), the
   packs collection, the private cloud (paths under the user's folder, signed in as u_<uid>), the Claude calls (the
   provider and the checks), the course rules and the registry's library courses. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { err, ok } from '../../kernel/result.ts';
import type { DocumentStore, KeyValueStore } from '../../ports/storage.ts';
import { docsDevice, pageCourseCloud, pageCourseLlm, pageLangCore, pageLibrary, pageSyncedKv } from './lang-courses.ts';

const win = (g: Record<string, unknown>): Window => g as unknown as Window;

describe('the course jobs over the page', () => {
  test('synced writes: through the frame when it is there, else into this device', () => {
    const log: string[] = [];
    const kv = {
      set: (k: string) => {
        log.push('kv set ' + k);
        return ok(undefined);
      },
      delete: (k: string) => {
        log.push('kv delete ' + k);
        return ok(undefined);
      },
    } as unknown as KeyValueStore;
    pageSyncedKv(win({}), kv).set('a', '1');
    pageSyncedKv(win({}), kv).delete('a');
    const frame = { kv: { set: (k: string) => log.push('frame set ' + k), del: (k: string) => log.push('frame del ' + k) } };
    pageSyncedKv(win({ Noema: frame }), kv).set('b', '2');
    pageSyncedKv(win({ Noema: frame }), kv).delete('b');
    assert.deepEqual(log, ['kv set a', 'kv delete a', 'frame set b', 'frame del b']);
  });

  test('the device: the packs collection; a failed read throws', async () => {
    const m = new Map<string, unknown>();
    const docs = {
      get: (c: string, k: string) => Promise.resolve(c === 'packs' && k !== 'bad' ? ok(m.get(k)) : err(new Error('no'))),
      put: (c: string, k: string, v: unknown) => {
        m.set(c + '/' + k, v);
        return Promise.resolve(ok(undefined));
      },
    } as unknown as DocumentStore;
    const d = docsDevice(docs);
    await d.put('x', 1);
    assert.deepEqual([...m.keys()], ['packs/x']);
    await assert.rejects(() => d.get('bad'), /no/);
  });

  test('the cloud: signed in as u_<uid>, files removed under the user’s folder, no inbox without kvRows', async () => {
    const log: string[] = [];
    const NoemaCloud = {
      session: () => ({ user: { id: '42' } }),
      downloadObject: (p: string) => Promise.resolve({ json: () => Promise.resolve({ p }) }),
      uploadObject: (p: string, b: Blob, type: string) => {
        log.push(`up ${p} ${b.type} ${type}`);
        return Promise.resolve();
      },
      deleteObjects: (bucket: string, ps: string[]) => {
        log.push(`del ${bucket} ${ps.join()}`);
        return Promise.resolve();
      },
      kvDelete: (k: string) => {
        log.push('drop ' + k);
        return Promise.resolve();
      },
    };
    const c = pageCourseCloud(win({ NoemaCloud }));
    assert.equal(c.signedIn('u_42'), true);
    assert.equal(c.signedIn('local'), false);
    assert.deepEqual(await c.get('langs/a.json'), { p: 'langs/a.json' });
    await c.put('langs/a.json', { a: 1 });
    await c.remove(['langs/a.json']);
    await c.drop('k');
    await c.pull('u_42');
    assert.equal(c.rows('a:langin:'), null);
    assert.deepEqual(log, ['up langs/a.json application/json application/json', 'del noema-private 42/langs/a.json', 'drop k']);
    assert.equal(pageCourseCloud(win({})).signedIn('u_42'), false);
    await assert.rejects(() => pageCourseCloud(win({})).get('x'), /not loaded/);
  });

  test('Claude: the key of the profile, the JSON call with its checks', async () => {
    let asked: Record<string, unknown> = {};
    const g = {
      NoemaClaude: { Key: { get: (a: string) => (a === 'u_1' ? 'sk' : null) } },
      NoemaLLM: {
        json: (o: Record<string, unknown>) => {
          asked = o;
          return Promise.resolve({ data: { ok: true } });
        },
        parseJSON: (t: string) => JSON.parse(t) as unknown,
      },
    };
    const l = pageCourseLlm(win(g));
    assert.equal(l.hasKey('u_1'), true);
    assert.equal(l.hasKey('u_2'), false);
    const r = await l.json({ acc: 'u_1', system: 's', prompt: 'p', schema: {}, validate: () => [], onRepair: () => undefined });
    assert.deepEqual(r, { ok: true });
    assert.equal(asked['provider'], 'claude');
    assert.equal(asked['repairs'], 2);
    assert.deepEqual(l.parseJSON('[1]'), [1]);
  });

  test('the course rules and the library courses', async () => {
    assert.throws(() => pageLangCore(win({})), /langcore/);
    const packs = { a: { course: { id: 'a' }, nodes: [] } };
    const lib = pageLibrary(win({ document: {}, NOEMA_REGISTRY: { languages: [{ id: 'a' }, { id: 'b' }] }, NOEMA_LANGPACKS: packs }));
    assert.deepEqual(await lib(), [packs.a], 'a course with no path and no script is left out');
  });
});

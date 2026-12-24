/* The course jobs' ports over fakes of the page's globals: the synced writer (the frame's, else this device's store), the
   packs collection, the private cloud (paths under the user's folder, signed in as u_<uid>), the Claude key on this device
   and the registry's library courses. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { err, ok } from '../../kernel/result.ts';
import type { DocumentStore, KeyValueStore } from '../../ports/storage.ts';
import { docsDevice, pageCourseCloud, pageCourseLlm, pageLibrary, pageSyncedKv } from './lang-courses.ts';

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

  test('the cloud: signed in as u_<uid>, files removed under the user’s folder, the synced keys sent', async () => {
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
      push: (a: string) => {
        log.push('push ' + a);
        return Promise.resolve();
      },
    };
    const c = pageCourseCloud(win({ NoemaCloud }));
    assert.equal(c.signedIn('u_42'), true);
    assert.equal(c.signedIn('local'), false);
    assert.deepEqual(await c.get('langs/a.json'), { p: 'langs/a.json' });
    await c.put('langs/a.json', { a: 1 });
    await c.remove(['langs/a.json']);
    await c.push('u_42');
    assert.deepEqual(log, ['up langs/a.json application/json application/json', 'del noema-private 42/langs/a.json', 'push u_42']);
    assert.equal(pageCourseCloud(win({})).signedIn('u_42'), false);
    await assert.rejects(() => pageCourseCloud(win({})).get('x'), /not loaded/);
  });

  test('Claude: the key of the profile on this device', () => {
    const l = pageCourseLlm(win({ NoemaCore: { ai: { claude: { Key: { get: (a: string) => (a === 'u_1' ? 'sk' : null) } } } } }));
    assert.equal(l.hasKey('u_1'), true);
    assert.equal(l.hasKey('u_2'), false);
    assert.equal(pageCourseLlm(win({})).hasKey('u_1'), false);
  });

  test('the library courses', async () => {
    const packs = { a: { course: { id: 'a' }, nodes: [] } };
    const lib = pageLibrary(win({ document: {}, NOEMA_REGISTRY: { languages: [{ id: 'a' }, { id: 'b' }] }, NOEMA_LANGPACKS: packs }));
    assert.deepEqual(await lib(), [packs.a], 'a course with no path and no script is left out');
  });
});

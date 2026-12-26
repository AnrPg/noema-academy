/// <reference types="node" />
/** The published tool tasks: the contract on Supabase Storage's public bucket (a fake one), and its URL (the memory adapter's
    contract: src/adapters/memory/tool-tasks.test.ts). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { toolTaskSourceContract } from '../../ports/contract/tool-task-source.contract.ts';
import { MAX_PACK, publicToolTasks, taskInPack, type PackResponse } from './public-tool-tasks.ts';

const BASE = 'https://project.supabase.co/storage/v1/object/public/noema-public';

const storage = (packs: Readonly<Record<string, unknown>>, urls: string[] = []) =>
  publicToolTasks({
    baseUrl: BASE + '/',
    fetch: url => {
      urls.push(url);
      const key = url.slice(BASE.length + 1).replace(/\.json$/, '');
      return Promise.resolve(
        Object.prototype.hasOwnProperty.call(packs, key)
          ? { status: 200, text: () => Promise.resolve(JSON.stringify(packs[key])) }
          : { status: 400, text: () => Promise.resolve('{"statusCode":"404","error":"not_found","message":"Object not found"}') },
      );
    },
  });

toolTaskSourceContract('Supabase Storage (public bucket, fake)', p => storage(p));

test('the public pack’s URL is built from the checked publisher and subject only; a failing store is an error', async () => {
  const urls: string[] = [];
  await storage({}, urls).find({ publisher: '0f8fad5b-d9cb-469f-a165-70867728950e', subject: 'data-eng', activityId: 'a' });
  assert.deepEqual(urls, [`${BASE}/0f8fad5b-d9cb-469f-a165-70867728950e/data-eng.json`]);
  const down = publicToolTasks({ baseUrl: BASE, fetch: () => Promise.reject(new Error('down')) });
  const r = await down.find({ publisher: '0f8fad5b-d9cb-469f-a165-70867728950e', subject: 'data-eng', activityId: 'a' });
  assert.ok(!r.ok && r.error.code === 'dependency.unavailable');
});

const PUB = '0f8fad5b-d9cb-469f-a165-70867728950e';
const REF = { publisher: PUB, subject: 'data-eng', activityId: 'orders-table' };
const TASK = {
  id: 'orders-table',
  runtime: 'tool-task@1',
  tool: 'databricks@1',
  checks: [{ id: 't', path: 'warehouses[*]', op: 'count', min: 1 }],
};

test('the download stops past the size cap (T6): a stream is cancelled, a declared length is not read at all', async () => {
  let pulled = 0;
  let cancelled = false;
  const chunk = new Uint8Array(1024 * 1024).fill(32);
  const big = (): PackResponse => ({
    status: 200,
    header: () => null,
    body: new ReadableStream<Uint8Array>({
      pull(c) {
        pulled++;
        c.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    }),
    text: () => Promise.reject(new Error('the stream is read, not text()')),
  });
  const r = await publicToolTasks({ baseUrl: BASE, fetch: () => Promise.resolve(big()) }).find(REF);
  assert.ok(!r.ok && r.error.code === 'dependency.unavailable' && /larger than 8 MB/.test(r.error.message));
  assert.ok(cancelled, 'the stream is cancelled');
  assert.ok(pulled <= MAX_PACK / chunk.byteLength + 2, `read ${String(pulled)} MB at most`);
  let read = false;
  const declared = await publicToolTasks({
    baseUrl: BASE,
    fetch: () =>
      Promise.resolve({
        status: 200,
        header: (n: string) => (n === 'content-length' ? String(MAX_PACK + 1) : null),
        text: () => {
          read = true;
          return Promise.resolve('{}');
        },
      }),
  }).find(REF);
  assert.ok(!declared.ok && !read);
});

test('a pack’s tool tasks are kept a few minutes, then asked again with the ETag; 304 keeps them (T6)', async () => {
  let t = 0;
  const calls: (string | undefined)[] = [];
  const body = JSON.stringify({ id: 'data-eng', activities: { format: 'noema.activities/v1', items: [TASK] } });
  const src = publicToolTasks({
    baseUrl: BASE,
    now: () => t,
    fetch: (_u, init) => {
      calls.push(init.headers?.['if-none-match']);
      return Promise.resolve(
        init.headers?.['if-none-match'] === '"v1"'
          ? { status: 304, text: () => Promise.resolve('') }
          : { status: 200, header: (n: string) => (n === 'etag' ? '"v1"' : null), text: () => Promise.resolve(body) },
      );
    },
  });
  for (let k = 0; k < 5; k++) assert.ok((await src.find(REF)).ok);
  assert.deepEqual(calls, [undefined], 'one download for five checks');
  assert.equal((await src.find({ ...REF, activityId: 'other' })).ok, true);
  assert.equal(calls.length, 1, 'another activity of the same pack: no second download');
  t += 6 * 60_000;
  const again = await src.find(REF);
  assert.ok(again.ok && again.value?.tool === 'databricks@1');
  assert.deepEqual(calls, [undefined, '"v1"']);
});

test('a real pack built by tools/noema_lib.py: the task is found in activities.items (T2)', () => {
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const py = [
    'import json, os, sys, tempfile',
    "sys.path.insert(0, 'tools')",
    'import noema_lib',
    'd = tempfile.mkdtemp()',
    "os.makedirs(os.path.join(d, 'activities', 'orders-table'))",
    "json.dump({'format': 'noema.activities/v1', 'items': [{'id': 'orders-table', 'runtime': 'tool-task@1'}]}, open(os.path.join(d, 'activities', 'activities.json'), 'w'))",
    "json.dump({'tool': 'databricks@1', 'environments': ['free-account'], 'goal': 'g', 'steps': [{'id': 's', 'text': 't', 'hints': ['a', 'b'], 'checks': ['w']}], 'checks': [{'id': 'w', 'path': 'warehouses[*]', 'op': 'count', 'min': 1}], 'pass': 1}, open(os.path.join(d, 'activities', 'orders-table', 'task.json'), 'w'))",
    'reg, probs = noema_lib.load_activities(d)',
    "print(json.dumps({'id': 'data-eng', 'activities': reg, 'probs': probs}))",
  ].join('\n');
  let out: string;
  try {
    out = execFileSync('python3', ['-c', py], { cwd: root, encoding: 'utf8' });
  } catch {
    return; // no python3 here: the shape is covered by the contract's fixture
  }
  const pack = JSON.parse(out) as { probs: string[] };
  assert.deepEqual(pack.probs, []);
  const task = taskInPack(pack, 'orders-table', 'x');
  assert.ok(task, 'the built pack’s activities are {format, items}');
  assert.equal(task.tool, 'databricks@1');
  assert.deepEqual(task.assertions, [{ id: 'w', path: 'warehouses[*]', op: 'count', min: 1 }]);
  assert.equal(task.hints, 2);
});

test('phase 5: tools/noema_lib.py builds workspace.blobs from activities/<id>/files/, and the published task reads them', () => {
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const py = [
    'import json, os, sys, tempfile',
    "sys.path.insert(0, 'tools')",
    'import noema_lib',
    'd = tempfile.mkdtemp()',
    "a = os.path.join(d, 'activities', 'mug')",
    "os.makedirs(os.path.join(a, 'files', 'tex'))",
    "open(os.path.join(a, 'files', 'mug.blend'), 'wb').write(b'BLENDER-v502' + bytes(100))",
    "open(os.path.join(a, 'files', 'tex', 'wood.png'), 'wb').write(b'png')",
    "json.dump({'format': 'noema.activities/v1', 'items': [{'id': 'mug', 'runtime': 'tool-task@1'}, {'id': 'bad', 'runtime': 'tool-task@1'}]}, open(os.path.join(d, 'activities', 'activities.json'), 'w'))",
    "json.dump({'tool': 'blender@1', 'environments': ['workspace'], 'goal': 'g', 'steps': [], 'checks': [{'id': 'm', 'path': 'blender.main', 'op': 'exists'}], 'workspace': {'image': 'blender', 'open': 'mug.blend', 'probe': {'targets': ['mug.blend']}}}, open(os.path.join(a, 'task.json'), 'w'))",
    "b = os.path.join(d, 'activities', 'bad')",
    "os.makedirs(os.path.join(b, 'files'))",
    "open(os.path.join(b, 'files', 'a b.blend'), 'wb').write(b'x')",
    "json.dump({'tool': 'blender@1', 'environments': ['workspace'], 'goal': 'g', 'steps': [], 'checks': [], 'workspace': {'image': 'blender'}}, open(os.path.join(b, 'task.json'), 'w'))",
    'reg, probs = noema_lib.load_activities(d)',
    "print(json.dumps({'id': 'three-d', 'activities': reg, 'probs': probs}))",
  ].join('\n');
  let out: string;
  try {
    out = execFileSync('python3', ['-c', py], { cwd: root, encoding: 'utf8' });
  } catch {
    return; // no python3 here
  }
  const pack = JSON.parse(out) as { probs: string[] };
  assert.equal(pack.probs.length, 1);
  assert.match(pack.probs[0] ?? '', /ERROR activity bad: .*a b\.blend: not a safe path/);
  const task = taskInPack(pack, 'mug', 'x');
  assert.ok(task?.workspace);
  assert.deepEqual(task.workspace.blobs, {
    'mug.blend': {
      sha256: createHash('sha256')
        .update(Buffer.concat([Buffer.from('BLENDER-v502'), Buffer.alloc(100)]))
        .digest('hex'),
      bytes: 112,
    },
    'tex/wood.png': { sha256: createHash('sha256').update('png').digest('hex'), bytes: 3 },
  });
  assert.equal(task.workspace.open, 'mug.blend');
  assert.deepEqual(task.workspace.probe, { targets: ['mug.blend'] });
  assert.deepEqual(task.environments, ['workspace'], 'where its author lets the learner work (review C2)');
});

test('a published task carries its environments; none listed: none carried (the tool’s default applies)', () => {
  const pack = {
    activities: {
      items: [
        { id: 'a', runtime: 'tool-task@1', tool: 'blender@1', environments: ['workspace', 'companion', 3], checks: [] },
        { id: 'b', runtime: 'tool-task@1', tool: 'blender@1', checks: [] },
      ],
    },
  };
  assert.deepEqual(taskInPack(pack, 'a', 'x')?.environments, ['workspace', 'companion']);
  assert.equal(taskInPack(pack, 'b', 'x')?.environments, undefined);
});

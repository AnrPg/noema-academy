/// <reference types="node" />
/** Phase 5 on the runner (docs/adr/072 "Phase 5"): a desktop opens its task's file and waits for the uploads; an upload checks
    its sha256 and the last one writes ~/.noema/uploaded; the probe of an image with a probe of its own runs both probes with
    two nonces and the targets as argv, merges the parts, and refuses a cut, missing or doubled line; the targets are checked
    again on the runner; the common probe hashes a desktop's files. Then the runner's routes: the probe body and PUT files. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ownerKey, parseProbe, probeCommand, UPLOADED_MARK, WORKSPACE_HOME } from '../contracts/workspaces.ts';
import { memoryWorkspaces } from '../adapters/memory/workspaces.ts';
import type { ExecResult } from '../ports/workspaces.ts';
import { createWorkspaceManager } from '../features/code-runner/application/workspaces.ts';
import { workspacesHttp } from '../adapters/runner-http/workspaces-http.ts';
import { createRunnerService } from './runner-node.ts';

const ME = ownerKey('maria');
const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
const N1 = 'abcdef0123456789abcdef0123456789';
const N2 = '0123456789abcdef0123456789abcdef';

function setup(run?: (argv: readonly string[]) => Partial<ExecResult>) {
  let n = 0;
  let k = 0;
  const memory = memoryWorkspaces({ ...(run ? { run } : {}) });
  const manager = createWorkspaceManager({
    workspaces: memory,
    imageOf: i => `noema-run-${i.image}:test`,
    now: Date.now,
    newId: () => `ws${String(++n).padStart(18, '0')}`,
    newNonce: () => (k++ % 2 ? N2 : N1),
  });
  return { memory, manager };
}

test('open: a desktop opens its file (NOEMA_DESKTOP_OPEN) and waits for its uploads (NOEMA_WAIT_UPLOADS); its own limits', async () => {
  const { memory, manager } = setup();
  const a = await manager.open({ owner: ME, activity: 'blender-first-mug', image: 'blender', open: 'scenes/mug.blend', uploads: 2 });
  assert.ok(a.ok, a.ok ? '' : a.error.message);
  const spec = memory.made[0];
  assert.ok(spec);
  const env = spec.env ?? {};
  assert.equal(env['NOEMA_DESKTOP_OPEN'], 'scenes/mug.blend');
  assert.equal(env['NOEMA_WAIT_UPLOADS'], '1');
  assert.deepEqual(spec.limits, { cpus: 3, memoryMb: 4096, pids: 512, homeMb: 2048 });
  assert.equal(spec.shmMb, 512);
  const b = await manager.open({ owner: ownerKey('nikos'), activity: 'wire', image: 'wireshark' });
  assert.ok(b.ok);
  assert.equal(memory.made[1]?.env?.['NOEMA_WAIT_UPLOADS'], undefined, 'no uploads: the program starts at once');
  for (const bad of [
    { image: 'blender', open: '../x.blend' },
    { image: 'blender', open: '-x.blend' },
    { image: 'workspace', open: 'a.txt' },
    { image: 'blender', uploads: 9 },
  ]) {
    const r = await manager.open({ owner: ownerKey('eleni'), activity: 'x-task', ...bad });
    assert.ok(!r.ok && r.error.code === 'input.invalid', JSON.stringify(bad));
  }
});

test('upload: the sha256 is checked; the last announced upload writes ~/.noema/uploaded, once', async () => {
  const { memory, manager } = setup();
  const a = await manager.open({ owner: ME, activity: 'blender-first-mug', image: 'blender', uploads: 2 });
  assert.ok(a.ok);
  const one = new Uint8Array([1, 2, 3]);
  const two = new Uint8Array([4, 5]);
  const bad = await manager.upload(a.value.id, ME, { path: 'a.blend', sha256: sha(two), bytes: one });
  assert.ok(!bad.ok && bad.error.code === 'input.invalid');
  assert.ok((await manager.upload(a.value.id, ME, { path: 'a.blend', sha256: sha(one), bytes: one })).ok);
  const marks = () => (memory.get(a.value.id)?.ran ?? []).filter(c => c[0] === 'touch');
  assert.equal(marks().length, 0, 'not yet: one of two');
  assert.ok((await manager.upload(a.value.id, ME, { path: 'b.png', sha256: sha(two), bytes: two })).ok);
  assert.deepEqual(marks(), [['touch', `${WORKSPACE_HOME}/${UPLOADED_MARK}`]]);
  const notMine = await manager.upload(a.value.id, ownerKey('nikos'), { path: 'c.blend', sha256: sha(one), bytes: one });
  assert.ok(!notMine.ok && notMine.error.code === 'workspace.closed');
  assert.deepEqual([...(memory.get(a.value.id)?.uploaded.keys() ?? [])], ['a.blend', 'b.png']);
});

test('probe: both probes at once with their own nonces, the targets as argv, the parts merged; a desktop’s files hashed', async () => {
  const seen: (readonly string[])[] = [];
  const { manager } = setup(argv => {
    seen.push(argv);
    if (argv[0] === '/opt/noema/probe/blender') {
      const nonce = argv[1];
      const line = { main: 'mug.blend', files: [{ path: 'mug.blend', ok: true, objects: [{ name: 'Mug', type: 'MESH', secret: 1 }] }] };
      return { stdout: `Read blend\nNOEMA-PROBE ${nonce ?? ''} ${JSON.stringify(line)}\nBlender quit\n`, exitCode: 0 };
    }
    return { stdout: `${N1}\tF\tf\t12\tmug.blend\0${N1}\tX\t${'e'.repeat(64)}\tmug.blend\0`, exitCode: 0 };
  });
  const a = await manager.open({ owner: ME, activity: 'blender-first-mug', image: 'blender' });
  assert.ok(a.ok);
  const p = await manager.probe(a.value.id, ME, { targets: { targets: ['mug.blend'] } });
  assert.ok(p.ok, p.ok ? '' : `${p.error.code} ${p.error.message}`);
  assert.deepEqual(p.value.files, [{ path: 'mug.blend', type: 'file', size: 12, sha256: 'e'.repeat(64) }]);
  assert.deepEqual(p.value.blender, {
    main: 'mug.blend',
    files: [{ path: 'mug.blend', ok: true, objects: [{ name: 'Mug', type: 'MESH' }] }],
  });
  const common = seen.find(c => c[0] === '/bin/bash');
  assert.deepEqual(common?.slice(-2), [N1, 'hash'], 'a desktop’s common probe hashes its files');
  const own = seen.find(c => c[0] === '/opt/noema/probe/blender');
  assert.deepEqual(own, ['/opt/noema/probe/blender', N2, 'mug.blend'], 'the nonce, then the targets');
  for (const targets of [['../x.blend'], ['-x.blend'], ['a.txt']]) {
    const r = await manager.probe(a.value.id, ME, { targets: { targets } });
    assert.ok(!r.ok && r.error.code === 'input.invalid', JSON.stringify(targets));
  }
  const q = await manager.probe(a.value.id, ME, {
    targets: { targets: [], queries: [{ id: 'a', capture: 'x.pcap', filter: 'http', fields: ['http.host'] }] },
  });
  assert.ok(!q.ok && q.error.code === 'input.invalid', 'Blender’s probe takes no queries');
});

test('probe: a cut output, no line or two lines are refused (workspace.probe), never graded; a slow probe is dependency.timeout', async () => {
  let answer: Partial<ExecResult> = {};
  const { manager } = setup(argv => (argv[0] === '/opt/noema/probe/wireshark' ? answer : { stdout: '' }));
  const a = await manager.open({ owner: ME, activity: 'wireshark-login', image: 'wireshark' });
  assert.ok(a.ok);
  const cases: [Partial<ExecResult>, string][] = [
    [{ stdout: `NOEMA-PROBE ${N2} {}`, truncated: true }, 'truncated'],
    [{ stdout: 'nothing' }, 'missing'],
    [{ stdout: `NOEMA-PROBE ${N1} {}` }, 'missing'],
    [{ stdout: `NOEMA-PROBE ${N2} {}\nNOEMA-PROBE ${N2} {}` }, 'twice'],
    [{ stdout: `NOEMA-PROBE ${N2} {nope` }, 'unreadable'],
  ];
  for (const [r, reason] of cases) {
    answer = r;
    const p = await manager.probe(a.value.id, ME);
    assert.ok(
      !p.ok && p.error.code === 'workspace.probe' && p.error.params['reason'] === reason,
      `${reason}: ${p.ok ? 'graded' : p.error.code}`,
    );
  }
  answer = { stdout: '', timedOut: true };
  const slow = await manager.probe(a.value.id, ME);
  assert.ok(!slow.ok && slow.error.code === 'dependency.timeout');
  answer = {
    stdout: `NOEMA-PROBE ${N2} ${JSON.stringify({
      wireshark: { lastProfile: 'Default' },
      captures: [
        { path: 'b.pcap', frames: 3 },
        { path: 'a.pcap', frames: 1 },
      ],
    })}`,
  };
  const good = await manager.probe(a.value.id, ME, {
    targets: { targets: ['a.pcap'], queries: [{ id: 'hosts', capture: 'a.pcap', filter: 'http.request', fields: ['http.host'] }] },
  });
  assert.ok(good.ok, good.ok ? '' : good.error.message);
  assert.deepEqual(good.value.captures, [
    { path: 'a.pcap', frames: 1 },
    { path: 'b.pcap', frames: 3 },
  ]);
  assert.equal(good.value.wireshark?.['lastProfile'], 'Default');
});

test('the common probe’s hashes: records of the nonce only, attached to their files', () => {
  const out = `${N1}\tF\tf\t3\ta.txt\0${N1}\tF\td\t0\tdir\0${N1}\tX\t${'a'.repeat(64)}\ta.txt\0${N2}\tX\t${'b'.repeat(64)}\tdir\0bad\tX\tzz\ta.txt\0`;
  assert.deepEqual(parseProbe(out, N1).files, [
    { path: 'a.txt', type: 'file', size: 3, sha256: 'a'.repeat(64) },
    { path: 'dir', type: 'dir', size: 0 },
  ]);
  assert.deepEqual(probeCommand(N1).slice(-1), [N1]);
  assert.deepEqual(probeCommand(N1, { hash: true }).slice(-2), [N1, 'hash']);
});

test('the runner’s routes: the probe’s targets in its signed body, a file by PUT (its sha256 checked), a body too large refused', async () => {
  const SECRET = 'test-only-runner-key-'.padEnd(40, 'k');
  let n = 0;
  const got: (readonly string[])[] = [];
  const memory = memoryWorkspaces({
    run: argv => {
      got.push(argv);
      return argv[0] === '/opt/noema/probe/blender'
        ? { stdout: `NOEMA-PROBE ${argv[1] ?? ''} ${JSON.stringify({ main: argv[2] ?? null })}` }
        : { stdout: '' };
    },
  });
  const service = createRunnerService(
    { NOEMA_RUNNER_SECRET: SECRET },
    { workspaces: memory, log: () => undefined, newId: () => `id${String(++n)}` },
  );
  const srv = createServer((req, res) => {
    service.handle(req, res);
  });
  await new Promise<void>(r => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${String((srv.address() as AddressInfo).port)}`;
  try {
    const runner = workspacesHttp({ url, secret: SECRET, now: Date.now });
    const a = await runner.open({ owner: ME, activity: 'blender-first-mug', image: 'blender', open: 'mug.blend', uploads: 1 });
    assert.ok(a.ok, a.ok ? '' : a.error.message);
    const bytes = new Uint8Array(3 * 1024 * 1024).map((_, i) => (i * 7) & 0xff);
    const up = await runner.upload(a.value.id, ME, { path: 'mug.blend', sha256: sha(bytes), bytes });
    assert.ok(up.ok, up.ok ? '' : up.error.message);
    assert.equal(sha(memory.get(a.value.id)?.uploaded.get('mug.blend') ?? new Uint8Array()), sha(bytes), 'intact through HTTP');
    assert.ok(
      got.some(c => c[0] === 'touch'),
      'the uploads marked done',
    );
    const wrong = await runner.upload(a.value.id, ME, { path: 'x.blend', sha256: 'c'.repeat(64), bytes });
    assert.ok(!wrong.ok && wrong.error.code === 'input.invalid');
    const p = await runner.probe(a.value.id, ME, { targets: { targets: ['mug.blend'] } });
    assert.ok(p.ok, p.ok ? '' : p.error.message);
    assert.equal(p.value.blender?.['main'], 'mug.blend');
    const huge = await runner.probe(a.value.id, ME, {
      targets: { targets: Array.from({ length: 8 }, (_, i) => `${String(i)}${'m'.repeat(1100)}.blend`) },
    });
    assert.ok(!huge.ok, 'a probe body over its cap is refused');
  } finally {
    await service.workspaces.closeAll();
    srv.closeAllConnections();
    await new Promise<void>(r => {
      srv.close(() => {
        r();
      });
    });
  }
});

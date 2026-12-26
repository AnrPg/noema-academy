/// <reference types="node" />
/** Phase 5's probes as the runner reads them (docs/adr/072 "Phase 5"): the recorded outputs of the Blender and Wireshark
    images' probes (tests/fixtures/{blender,wireshark}, cloud/runner/images/{blender,wireshark}/PROBE.md) through their
    parsers; the probe targets, the blobs and the dissections a task may name; the probe's argv. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseBlenderProbe, BLENDER_PATHS } from './probe-blender.ts';
import { parseWiresharkProbe, wiresharkQueriesProblem, WIRESHARK_PATHS } from './probe-wireshark.ts';
import { imageProbeCommand, parseImageProbe } from './probes.ts';
import { WORKSPACE_IMAGES, probeTargetsProblem, type WorkspaceImage, workspaceBlobsProblem, putCommand, NOEMA_PUT } from './workspaces.ts';
import { TOOL_CATALOG } from './tool-task.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const fixture = (p: string): string => readFileSync(`${ROOT}/tests/fixtures/${p}`, 'utf8');
const N = 'fixture-nonce-0001';
const line = (json: string): string => `Blender 5.2 noise\nNOEMA-PROBE ${N} ${JSON.stringify(JSON.parse(json))}\n`;
const imageOf = (id: string): WorkspaceImage => {
  const i = Object.values(WORKSPACE_IMAGES).find(x => x.id === id);
  if (!i) throw new Error(`no image ${id}`);
  return i;
};
const blender = imageOf('blender');
const wireshark = imageOf('wireshark');
const probeOf = (i: WorkspaceImage) => {
  if (!i.probe) throw new Error(`${i.id} has no probe`);
  return i.probe;
};

test('the Blender probe’s recorded outputs read whole: the mug, its modifiers, its material and its render', () => {
  const done = parseBlenderProbe(line(fixture('blender/probe-done.json')), N);
  assert.ok(done.ok, done.ok ? '' : done.why);
  const b = done.value['blender'] as {
    main: string;
    files: {
      ok: boolean;
      objects: { name: string; modifiers: { type: string; levels?: number; thickness?: number }[] }[];
      materials: { name: string; principled: { baseColor: number[] } }[];
    }[];
    renders: { path: string; width: number }[];
  };
  assert.equal(b.main, 'done-mug.blend');
  const mug = b.files.at(0)?.objects.find(o => o.name === 'Mug');
  assert.ok(mug);
  assert.deepEqual(
    mug.modifiers.map(m => m.type),
    ['SOLIDIFY', 'SUBSURF'],
  );
  assert.equal(mug.modifiers.at(1)?.levels, 2);
  assert.equal(mug.modifiers.at(0)?.thickness, 0.05);
  assert.deepEqual(b.files.at(0)?.materials.find(m => m.name === 'Glaze')?.principled.baseColor, [0.8, 0.05, 0.05, 1]);
  assert.deepEqual(
    b.renders.map(r => [r.path, r.width]),
    [['renders/mug.png', 640]],
  );
  // nothing of the fixture is lost by the shape: every key it holds is one the shape names
  const raw = JSON.parse(fixture('blender/probe-done.json')) as unknown;
  assert.deepEqual(done.value['blender'], JSON.parse(JSON.stringify(raw)), 'the shape keeps the probe’s whole output');
  const starter = parseImageProbe('blender', line(fixture('blender/probe-starter.json')), N);
  assert.ok(starter.ok);
  assert.ok(BLENDER_PATHS.includes('blender.files.objects.modifiers.levels'));
});

test('the Wireshark probe’s recorded outputs read: profiles, captures with their digests, the dissections', () => {
  for (const f of ['probe-output.json', 'probe-output-queries.json']) {
    const r = parseWiresharkProbe(`NOEMA-PROBE ${N} ${JSON.stringify(JSON.parse(fixture(`wireshark/${f}`)))}`, N);
    assert.ok(r.ok, r.ok ? '' : r.why);
    const caps = r.value['captures'] as { path: string; digest?: string; frames?: number }[];
    const login = caps.find(c => c.path.endsWith('login.pcapng'));
    assert.ok(login, f);
    assert.equal(login.digest, '9635482d44a3be7e39d2227340f07605c83c029fe49fb443150fe35f893444bd', f);
    assert.equal(login.frames, 34);
    const w = r.value['wireshark'] as {
      profiles?: { name: string }[];
      dissected?: { id: string; count?: number; columns?: { field: string; values: string[] }[] }[];
    };
    assert.ok((w.profiles ?? []).length >= 1, f);
    if (f === 'probe-output-queries.json') {
      const posts = w.dissected?.find(d => d.id === 'posts');
      assert.ok(posts);
      assert.equal(posts.count, 1);
      assert.deepEqual(posts.columns?.find(c => c.field === 'http.host')?.values, ['shop.example']);
    }
  }
  assert.ok(WIRESHARK_PATHS.includes('captures.digest'));
  assert.ok(WIRESHARK_PATHS.includes('wireshark.dissected.columns.values'));
});

test('probe targets: the image’s own extensions, safe paths, at most 8, none twice; an image without a probe takes none', () => {
  assert.equal(probeTargetsProblem(blender, ['mug.blend', 'scenes/b.blend']), null);
  assert.equal(probeTargetsProblem(wireshark, ['captures/a.pcapng', 'b.pcap.gz', 'c.ntar']), null);
  for (const bad of [
    ['../x.blend'],
    ['/abs.blend'],
    ['-x.blend'],
    ['a.png'],
    ['a.blend', 'a.blend'],
    Array.from({ length: 9 }, (_, i) => `${String(i)}.blend`),
    'x',
  ]) {
    assert.ok(probeTargetsProblem(blender, bad), JSON.stringify(bad));
  }
  assert.ok(probeTargetsProblem(imageOf('desktop'), ['a.blend']));
  assert.equal(probeTargetsProblem(imageOf('desktop'), undefined), null);
});

test('blobs: the image’s extensions, a sha256 and a size within the caps, never a text file’s path', () => {
  const ok = { sha256: 'a'.repeat(64), bytes: 10 };
  assert.equal(workspaceBlobsProblem(blender, { 'mug.blend': ok, 'tex/wood.png': ok }), null);
  assert.ok(workspaceBlobsProblem(blender, { 'mug.exe': ok }));
  assert.ok(workspaceBlobsProblem(blender, { 'mug.blend': { sha256: 'A'.repeat(64), bytes: 1 } }));
  assert.ok(workspaceBlobsProblem(blender, { 'mug.blend': { sha256: 'a'.repeat(64), bytes: 33 * 1024 * 1024 } }));
  assert.ok(workspaceBlobsProblem(blender, { 'mug.blend': ok }, { 'mug.blend': 'x' }));
  assert.ok(workspaceBlobsProblem(blender, Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`${String(i)}.blend`, ok]))));
  assert.ok(
    workspaceBlobsProblem(blender, {
      'a.blend': { ...ok, bytes: 30 * 1024 * 1024 },
      'b.blend': { ...ok, bytes: 30 * 1024 * 1024 },
      'c.blend': { ...ok, bytes: 30 * 1024 * 1024 },
    }),
    '64 MB in all',
  );
  assert.equal(workspaceBlobsProblem(wireshark, { 'captures/login.pcapng': ok }), null);
});

test('dissections: ids, captures, filters without macros, tshark field names', () => {
  const q = {
    id: 'posts',
    capture: 'captures/login.pcapng',
    filter: 'http.request.method == "POST"',
    fields: ['frame.number', 'http.host'],
  };
  assert.equal(wiresharkQueriesProblem([q]), null);
  for (const bad of [
    [],
    [{ ...q, id: 'Bad id' }],
    [q, q],
    [{ ...q, capture: '../x.pcap' }],
    [{ ...q, capture: 'x.txt' }],
    [{ ...q, filter: '${evil}' }],
    [{ ...q, filter: 'a\nb' }],
    [{ ...q, fields: [] }],
    [{ ...q, fields: ['a b'] }],
    [{ ...q, extra: 1 }],
  ])
    assert.ok(wiresharkQueriesProblem(bad), JSON.stringify(bad));
});

test('the probe’s argv: the image’s command, the nonce, the targets, then Wireshark’s queries as one JSON argument', () => {
  assert.deepEqual(imageProbeCommand(probeOf(blender), 'n0nce000', { targets: ['mug.blend'] }), [
    '/opt/noema/probe/blender',
    'n0nce000',
    'mug.blend',
  ]);
  const q = { id: 'posts', capture: 'a.pcap', filter: '', fields: ['http.host'] };
  assert.deepEqual(imageProbeCommand(probeOf(wireshark), 'n0nce000', { targets: ['a.pcap'], queries: [q] }), [
    '/opt/noema/probe/wireshark',
    'n0nce000',
    'a.pcap',
    '--queries',
    JSON.stringify([q]),
  ]);
  assert.deepEqual(putCommand('a.blend', 'a'.repeat(64), 3, false), [NOEMA_PUT, 'a.blend', 'a'.repeat(64), '3']);
  assert.deepEqual(TOOL_CATALOG['blender@1']?.images, ['blender']);
  assert.deepEqual(TOOL_CATALOG['wireshark@1']?.images, ['wireshark']);
});

test('review P18: lists whose order means something keep it; the extras PROBE.md lists are kept; a list is sorted before it is cut', async () => {
  const { shaped } = await import('./probe-common.ts');
  const b = parseBlenderProbe(
    `NOEMA-PROBE ${N} ${JSON.stringify({
      main: 'a.blend',
      files: [{ path: 'a.blend', ok: true, objects: [{ name: 'Mug', type: 'MESH', materials: ['Glaze', 'Clay', 'Base'] }] }],
    })}`,
    N,
  );
  assert.ok(b.ok);
  const files = (b.value['blender'] as { files: { objects: { materials: string[] }[] }[] }).files;
  assert.deepEqual(files[0]?.objects[0]?.materials, ['Glaze', 'Clay', 'Base'], 'slot 0 stays first');
  const w = parseWiresharkProbe(
    `NOEMA-PROBE ${N} ${JSON.stringify({
      wireshark: {
        recentFilters: ['tcp', 'dns', 'http'],
        profiles: [
          {
            name: 'Default',
            columnsSource: 'profile',
            colorRulesSource: 'default',
            decodeAs: [{ table: 'tcp.port', value: '8080', protocol: 'HTTP', secret: 1 }],
          },
        ],
      },
      captures: [{ path: 'a.pcapng', ok: true, savedAt: 1766616336.881 }],
    })}`,
    N,
  );
  assert.ok(w.ok);
  const ws = w.value['wireshark'] as { recentFilters: string[]; profiles: Record<string, unknown>[] };
  assert.deepEqual(ws.recentFilters, ['tcp', 'dns', 'http'], 'most recent first');
  assert.deepEqual(ws.profiles[0], {
    name: 'Default',
    columnsSource: 'profile',
    colorRulesSource: 'default',
    decodeAs: [{ table: 'tcp.port', value: '8080', protocol: 'HTTP' }],
  });
  assert.deepEqual(w.value['captures'], [{ path: 'a.pcapng', ok: true, savedAt: 1766616336.881 }]);
  for (const p of ['wireshark.profiles.decodeAs.protocol', 'captures.savedAt', 'wireshark.profiles.columnsSource'])
    assert.ok(WIRESHARK_PATHS.includes(p), p);
  // sorted whole, then cut: which items stay never depends on the probe's order
  assert.deepEqual(shaped(['d', 'c', 'b', 'a'], { list: 'str', max: 2 }), ['a', 'b']);
  assert.deepEqual(shaped(['d', 'c', 'b', 'a'], { list: 'str', max: 2, ordered: true }), ['d', 'c']);
});

test('review P19: the paths of starting files follow one rule (no .noema/) in the contract, the publisher and the connector', async () => {
  const { WORKSPACE_PATH_RE } = await import('./workspaces.ts');
  for (const [file, name] of [
    ['src/features/source-files/domain/files.ts', 'BLOB_PATH'],
    ['src/connector/services/packfiles.ts', 'TOOL_FILE_PATH'],
  ] as const) {
    const m = new RegExp(`const ${name} = /(.+)/;`).exec(readFileSync(`${ROOT}/${file}`, 'utf8'));
    assert.equal(m?.[1], WORKSPACE_PATH_RE.source, `${file} ${name}`);
  }
  assert.ok(!WORKSPACE_PATH_RE.test('.noema/uploaded'));
});

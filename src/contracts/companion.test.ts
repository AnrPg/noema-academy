/// <reference types="node" />
/** Phase 6's contracts (docs/adr/083, 084): Fusion's probe line through its parser (caps, units rounded, unknown keys dropped,
    the nonce, a cut or oversize line), FUSION_PATHS in the catalogue, and the Companion's local API: requests refused before
    they run, answers read strictly, the schema the Rust side's is compared with. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FUSION_LIM, FUSION_PATHS, parseFusionProbe } from './probe-fusion.ts';
import { TOOL_CATALOG, assertionProblems, evaluate, readSavedFile } from './tool-task.ts';
import {
  COMPANION_PORTS,
  COMPANION_WIRE_ERRORS,
  LOCAL_PROBES,
  companionAccountTag,
  companionHostPort,
  companionOriginAllowed,
  companionSchema,
  companionWireError,
  localFileRequestProblem,
  localOpenRequestProblem,
  localProbeRequestProblem,
  pairFinishProblem,
  readEvents,
  readHello,
  readPrograms,
  readWireError,
  versionAtLeast,
} from './companion.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const BRACKET = JSON.parse(readFileSync(`${ROOT}/tests/fixtures/fusion/first-bracket.json`, 'utf8')) as Record<string, unknown>;
const N = '0123456789abcdef0123456789abcdef';
const line = (v: unknown, nonce = N): string => `NOEMA-PROBE ${nonce} ${JSON.stringify(v)}\n`;

test('the bracket is what the add-in answers: tests/fixtures/fusion/first-bracket.json is a copy of the add-in’s fixture', () => {
  // the source is companion/fusion-addin/fakes/bracket-snapshot.json, written by fakes/make_fixture.py from the fake design
  assert.equal(
    readFileSync(`${ROOT}/tests/fixtures/fusion/first-bracket.json`, 'utf8'),
    readFileSync(`${ROOT}/companion/fusion-addin/fakes/bracket-snapshot.json`, 'utf8'),
    'run python3 companion/fusion-addin/fakes/make_fixture.py',
  );
});

test('the bracket reads whole: parameters, a body, sketches, the timeline in its order, features, the mass', () => {
  const r = parseFusionProbe(line(BRACKET), N);
  assert.ok(r.ok, r.ok ? '' : r.why);
  const f = r.value['fusion'] as Record<string, unknown>;
  assert.deepEqual(
    (f['parameters'] as { name: string }[]).map(p => p.name),
    ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8', 'thickness', 'width'],
    'sorted by name',
  );
  assert.deepEqual(
    (f['timeline'] as { name: string }[]).map(p => p.name),
    ['Base', 'Extrude1', 'Fillet1', 'HolePoint', 'Hole1'],
    'in its order',
  );
  const body = (f['components'] as { bodies: { volume: number }[] }[])[0]?.bodies[0];
  assert.equal(body?.volume, 11841.4602, 'rounded to 4 decimals');
  const checks = [
    { id: 'thickness', path: 'fusion.parameters[name=thickness].value', op: 'equals' as const, value: 5 },
    { id: 'user', path: 'fusion.parameters[name=thickness].user', op: 'equals' as const, value: true },
    { id: 'volume', path: 'fusion.components[name=Bracket].bodies[0].volume', op: 'range' as const, min: 11700, max: 12000 },
    { id: 'base', path: 'fusion.sketches[name=Base].fullyConstrained', op: 'equals' as const, value: true },
    { id: 'fillet', path: 'fusion.features[type=FilletFeature].size', op: 'range' as const, min: 1.99, max: 2.01 },
    { id: 'hole', path: 'fusion.features[type=HoleFeature].diameter', op: 'range' as const, min: 5.99, max: 6.01 },
    { id: 'healthy', path: 'fusion.timeline[health=error]', op: 'count' as const, max: 0 },
    { id: 'order', path: 'fusion.timeline[1].type', op: 'equals' as const, value: 'ExtrudeFeature' },
  ];
  for (const c of checks)
    assert.deepEqual(assertionProblems(c, TOOL_CATALOG['fusion@1']?.observes, TOOL_CATALOG['fusion@1']?.paths), [], c.id);
  const rep = evaluate(checks, { data: r.value });
  assert.ok(rep.passed, rep.detail);
});

test('the parser drops what its shape does not name, caps lists, refuses another nonce, two lines, a cut line and an oversize one', () => {
  const big = {
    ...BRACKET,
    secret: 'x',
    document: { name: 'D', token: 'never' },
    parameters: Array.from({ length: FUSION_LIM.parameters + 50 }, (_, i) => ({ name: `p${String(i).padStart(4, '0')}`, value: i })),
  };
  const r = parseFusionProbe(line(big), N);
  assert.ok(r.ok);
  const f = r.value['fusion'] as Record<string, unknown>;
  assert.equal(f['secret'], undefined);
  assert.deepEqual(f['document'], { name: 'D' });
  assert.equal((f['parameters'] as unknown[]).length, FUSION_LIM.parameters);
  assert.deepEqual(parseFusionProbe(line(BRACKET), 'f'.repeat(32)), { ok: false, why: 'missing' });
  assert.deepEqual(parseFusionProbe(line(BRACKET) + line(BRACKET), N), { ok: false, why: 'twice' });
  assert.deepEqual(parseFusionProbe(line(BRACKET).slice(0, 200), N), { ok: false, why: 'unreadable' });
  assert.deepEqual(parseFusionProbe(line({ ...BRACKET, pad: 'x'.repeat(FUSION_LIM.bytes) }), N), { ok: false, why: 'too-big' });
  assert.deepEqual(parseFusionProbe(line([1, 2]), N), { ok: false, why: 'shape' });
});

test('a busy Fusion: the parts it could not read come back as partial, known codes only', () => {
  const r = parseFusionProbe(
    line({
      app: { version: '2.0' },
      partial: [
        { key: 'fusion', code: 'fusion.busy' },
        { key: 'fusion', code: 'rm -rf' },
        { key: 'x', code: 'fusion.busy' },
      ],
    }),
    N,
  );
  assert.ok(r.ok);
  assert.deepEqual(r.partial, [{ key: 'fusion', code: 'fusion.busy' }]);
});

test('the catalogue: fusion@1 on the learner’s computer only (Windows, macOS), channel A; blender@1 also there; paths from the shape', () => {
  const f = TOOL_CATALOG['fusion@1'];
  assert.ok(f);
  assert.equal(f.channel, 'A');
  assert.deepEqual(
    f.environments.map(e => [e.id, e.where, e.credential]),
    [['companion', 'companion', false]],
  );
  assert.deepEqual(f.local?.os, ['windows', 'mac']);
  assert.deepEqual(f.paths, FUSION_PATHS);
  assert.ok(FUSION_PATHS.includes('fusion.features.distance') && FUSION_PATHS.includes('fusion.components.bodies.bbox.x'));
  const b = TOOL_CATALOG['blender@1'];
  assert.deepEqual(
    b?.environments.map(e => e.id),
    ['workspace', 'companion'],
  );
  for (const [id, d] of Object.entries(TOOL_CATALOG))
    assert.equal(
      d.environments.some(e => e.where === 'companion'),
      Object.prototype.hasOwnProperty.call(LOCAL_PROBES, id),
      `${id}: a tool on the learner’s computer has a local probe`,
    );
});

test('a live design’s saved line: live and modified are read, modified only with live', () => {
  assert.deepEqual(readSavedFile({ file: 'Bracket v3', at: '2026-12-26T14:02:00Z', live: true, modified: true }), {
    file: 'Bracket v3',
    at: '2026-12-26T14:02:00Z',
    live: true,
    modified: true,
  });
  assert.deepEqual(readSavedFile({ file: 'a.blend', modified: true }), { file: 'a.blend' });
});

test('the local API’s requests are refused before they run: programs, nonces, paths that leave the folder, Fusion with files', () => {
  const ok = { program: 'blender', nonce: N, ms: 30000, targets: ['starter-mug.blend'], grant: 'g1', folder: 'blender/blender-first-mug' };
  assert.equal(localProbeRequestProblem(ok), null);
  assert.equal(localProbeRequestProblem({ program: 'fusion', nonce: N, ms: 8000, parts: ['fusion'] }), null);
  assert.notEqual(localProbeRequestProblem({ ...ok, program: 'maya' }), null);
  assert.notEqual(localProbeRequestProblem({ ...ok, nonce: 'abc' }), null);
  assert.notEqual(localProbeRequestProblem({ ...ok, targets: ['../x.blend'] }), null);
  assert.notEqual(localProbeRequestProblem({ ...ok, targets: ['/etc/passwd'] }), null);
  assert.notEqual(localProbeRequestProblem({ ...ok, targets: ['-x.blend'] }), null);
  assert.notEqual(localProbeRequestProblem({ ...ok, folder: '../..' }), null);
  assert.notEqual(localProbeRequestProblem({ ...ok, grant: undefined }), null);
  assert.notEqual(localProbeRequestProblem({ ...ok, extra: 1 }), null);
  assert.notEqual(localProbeRequestProblem({ program: 'fusion', nonce: N, ms: 8000, targets: ['a.f3d'] }), null);
  const file = {
    grant: 'g1',
    folder: 's/a',
    path: 'starter.blend',
    publisher: '0f8fad5b-d9cb-469f-a165-70867728950e',
    subject: 'blender',
    sha256: 'a'.repeat(64),
    bytes: 10,
  };
  assert.equal(localFileRequestProblem(file), null);
  assert.notEqual(localFileRequestProblem({ ...file, sha256: 'x' }), null);
  assert.notEqual(localFileRequestProblem({ ...file, path: 'a/../../b' }), null);
  assert.notEqual(localFileRequestProblem({ ...file, bytes: 1 << 30 }), null);
  assert.equal(localOpenRequestProblem({ program: 'blender', grant: 'g1', folder: 's/a', path: 'x.blend' }), null);
  assert.notEqual(localOpenRequestProblem({ program: 'blender', grant: 'g1', folder: 's/a', path: '.noema/x' }), null);
  assert.equal(pairFinishProblem({ pairingId: 'p'.repeat(16), code: '123456', accountTag: 'a'.repeat(64) }), null);
  assert.notEqual(pairFinishProblem({ pairingId: 'p'.repeat(16), code: '12345', accountTag: 'a'.repeat(64) }), null);
});

test('origins, hosts and ports: exact origins only (a debug build adds a local page), loopback names with the Companion’s ports', () => {
  assert.ok(companionOriginAllowed('https://noema.anr.4kq.net'));
  assert.ok(!companionOriginAllowed('https://noema.anr.4kq.net.evil.example'));
  assert.ok(!companionOriginAllowed('http://127.0.0.1:5173'));
  assert.ok(companionOriginAllowed('http://127.0.0.1:5173', true));
  assert.equal(companionHostPort('127.0.0.1:47613'), 47613);
  assert.equal(companionHostPort('[::1]:47616'), 47616);
  assert.equal(companionHostPort('localhost:47614'), 47614);
  assert.equal(companionHostPort('evil.example:47613'), null, 'DNS rebinding');
  assert.equal(companionHostPort('127.0.0.1:8080'), null);
  assert.deepEqual(COMPANION_PORTS, [47613, 47614, 47615, 47616]);
  assert.match(companionAccountTag('acc_1', 'https://noema.anr.4kq.net'), /^[0-9a-f]{64}$/);
  assert.notEqual(companionAccountTag('acc_1', 'https://a'), companionAccountTag('acc_1', 'https://b'));
});

test('answers are read strictly: hello, programs, events, refusals; versions compare by their numbers', () => {
  assert.deepEqual(readHello({ app: 'noema-companion', api: 1, version: '0.1.0', paired: false, os: 'mac', email: 'x' }), {
    app: 'noema-companion',
    api: 1,
    version: '0.1.0',
    paired: false,
    os: 'mac',
  });
  assert.equal(readHello({ app: 'other', api: 1, version: '1', paired: false }), null);
  assert.deepEqual(
    readPrograms([
      { id: 'fusion', found: true, bridge: 'installed', path: 'C:/secret' },
      { id: 'maya', found: true },
    ]),
    [{ id: 'fusion', found: true, bridge: 'installed' }],
  );
  assert.deepEqual(
    readEvents([
      { seq: 1, at: 1, kind: 'bridge', program: 'fusion', state: 'connected' },
      { seq: 2, at: 2, kind: 'boom' },
    ]),
    [{ seq: 1, at: 1, kind: 'bridge', program: 'fusion', state: 'connected' }],
  );
  assert.deepEqual(readWireError({ error: { code: 'pair_code', message: 'wrong', left: 3 } }), { code: 'pair_code', left: 3 });
  assert.equal(readWireError({ error: { code: 'nope' } }), null);
  // every code the Companion sends (error.rs WIRE) is known and mapped, the last three too
  assert.deepEqual(readWireError({ error: { code: 'unavailable', message: 'the packs host' } }), { code: 'unavailable' });
  assert.equal(companionWireError('unsupported').code, 'companion.outdated');
  assert.equal(companionWireError('unavailable').code, 'dependency.unavailable');
  assert.equal(companionWireError('internal').code, 'internal.unexpected');
  for (const [code, status] of Object.entries(COMPANION_WIRE_ERRORS)) {
    assert.ok(companionWireError(code as keyof typeof COMPANION_WIRE_ERRORS).code, code);
    assert.ok(status >= 400 && status < 600, code);
  }
  assert.ok(versionAtLeast('4.2.3', '4.2') && versionAtLeast('5.2', '4.2') && !versionAtLeast('4.1.9', '4.2'));
  assert.ok(versionAtLeast('2026.11', '2026.11') && !versionAtLeast('2026.9', '2026.11'));
});

test('the schema: every body the Rust side mirrors, closed objects, the constants', () => {
  const s = companionSchema() as { $defs: Record<string, { additionalProperties?: boolean }>; 'x-ports': number[] };
  for (const k of [
    'hello',
    'pairStart',
    'pairFinish',
    'paired',
    'program',
    'grant',
    'observe',
    'observed',
    'file',
    'open',
    'event',
    'error',
  ])
    assert.equal(s.$defs[k]?.additionalProperties, false, k);
  assert.deepEqual(s['x-ports'], [47613, 47614, 47615, 47616]);
  assert.equal(JSON.stringify(companionSchema()), JSON.stringify(s), 'deterministic');
});

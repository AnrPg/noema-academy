/// <reference types="node" />
/** The reference tasks of phase 5 (tools/activities_examples/blender-first-mug, wireshark-find-the-login; docs/TOOL_TASKS.md §21–22)
    and of phase 6 (fusion-first-bracket, graded on tests/fixtures/fusion/first-bracket.json; docs/TOOL_TASKS.md §24)
    pass the validator in their pack form (workspace.blobs as tools/noema_lib.py builds it from activities/<id>/files/), and their
    checks, graded by the app's own evaluate, pass on what the images' probes recorded of a finished task
    (tests/fixtures/blender/probe-done.json; tests/fixtures/wireshark/probe-output.json with the learner's two exports, whose
    digest and sha256 tests/fixtures/wireshark/expected.json holds) and fail on the starting state (probe-starter.json; the
    Wireshark home without the exports). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkToolTaskItem, toolTaskWarnings } from './tool-task.ts';
import { evaluate, type Assertion, type Json } from '../../../../contracts/tool-task.ts';
import { parseBlenderProbe } from '../../../../contracts/probe-blender.ts';
import { parseWiresharkProbe } from '../../../../contracts/probe-wireshark.ts';
import { parseFusionProbe } from '../../../../contracts/probe-fusion.ts';

const ROOT = fileURLToPath(new URL('../../../../..', import.meta.url));
const EX = `${ROOT}/tools/activities_examples`;
const N = 'fixture-nonce-0001';
const rj = (p: string): Record<string, unknown> => JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>;

/** activities/<id>/files/** → workspace.blobs (tools/noema_lib.py _tool_blobs) */
function blobsOf(dir: string): Record<string, { sha256: string; bytes: number }> {
  const out: Record<string, { sha256: string; bytes: number }> = {};
  const walk = (d: string, rel: string): void => {
    for (const n of readdirSync(d).sort()) {
      const p = `${d}/${n}`;
      const r = rel ? `${rel}/${n}` : n;
      if (statSync(p).isDirectory()) walk(p, r);
      else {
        const b = readFileSync(p);
        out[r] = { sha256: createHash('sha256').update(b).digest('hex'), bytes: b.length };
      }
    }
  };
  walk(`${dir}/files`, '');
  return out;
}

/** an example as the pack carries it: the registry entry, its task, its string tables and its blobs */
function item(id: string): Record<string, unknown> {
  const d = `${EX}/${id}`;
  const task = rj(`${d}/task.json`);
  const strings: Record<string, unknown> = Object.fromEntries(
    readdirSync(d)
      .map(f => /^strings\.([\w-]+)\.json$/.exec(f))
      .filter((m): m is RegExpExecArray => !!m)
      .map((m): [string, unknown] => [m[1] ?? '', rj(`${d}/${m[0]}`)]),
  );
  const w = task['workspace'] as Record<string, unknown> | undefined;
  const l = task['local'] as Record<string, unknown> | undefined;
  const files = existsSync(`${d}/files`) ? blobsOf(d) : undefined;
  return {
    ...rj(`${d}/activity.json`),
    ...task,
    ...(w ? { workspace: { ...w, ...(files ? { blobs: files } : {}) } } : {}),
    ...(l ? { local: { ...l, ...(files ? { blobs: files } : {}) } } : {}),
    strings,
  };
}
const checksOf = (a: Record<string, unknown>): Assertion[] => a['checks'] as Assertion[];

test('blender-first-mug: valid, its starter is a blob, and it passes on the finished mug, not on the starter', () => {
  const a = item('blender-first-mug');
  assert.deepEqual(checkToolTaskItem(a), []);
  const blobs = (a['workspace'] as { blobs: Record<string, { sha256: string }> }).blobs;
  assert.deepEqual(Object.keys(blobs), ['starter-mug.blend']);
  assert.equal(
    blobs['starter-mug.blend']?.sha256,
    createHash('sha256')
      .update(readFileSync(`${ROOT}/tests/fixtures/blender/starter-mug.blend`))
      .digest('hex'),
    'the starter is the fixture the probe recorded',
  );
  assert.match(toolTaskWarnings(a).join('\n'), /reach the learner only from the published course/);
  const snap = (f: string): { data: { [k: string]: Json } } => {
    const r = parseBlenderProbe(`NOEMA-PROBE ${N} ${JSON.stringify(rj(`${ROOT}/tests/fixtures/blender/${f}`))}\n`, N);
    assert.ok(r.ok, r.ok ? '' : r.why);
    return { data: { files: [], ...r.value } };
  };
  const done = evaluate(checksOf(a), snap('probe-done.json'));
  assert.ok(done.passed, done.detail);
  const start = evaluate(checksOf(a), snap('probe-starter.json'));
  assert.equal(start.passed, false);
  assert.equal(start.detail, '-solidify -subsurf -glaze -red -green -blue -render -png');
});

test('wireshark-find-the-login: valid, its capture is a blob, and it passes with the two exports, not without', () => {
  const a = item('wireshark-find-the-login');
  assert.deepEqual(checkToolTaskItem(a), []);
  assert.deepEqual(Object.keys((a['workspace'] as { blobs: object }).blobs), ['captures/login.pcapng']);
  const exp = rj(`${ROOT}/tests/fixtures/wireshark/expected.json`) as {
    'post-only': { digest: string; frames: number };
    'logo.png': { sha256: string; bytes: number };
  };
  const r = parseWiresharkProbe(`NOEMA-PROBE ${N} ${JSON.stringify(rj(`${ROOT}/tests/fixtures/wireshark/probe-output.json`))}\n`, N);
  assert.ok(r.ok, r.ok ? '' : r.why);
  const recorded = r.value as { wireshark: Json; captures: readonly Json[] };
  // what the probes add once the learner has exported: the capture target exports/logins.pcapng (the image's probe) and
  // exports/logo.png with its sha256 (the common file probe)
  const exported = {
    wireshark: recorded.wireshark,
    captures: [
      ...recorded.captures,
      { path: 'exports/logins.pcapng', ok: true, format: 'pcapng', frames: exp['post-only'].frames, digest: exp['post-only'].digest },
    ],
    files: [{ path: 'exports/logo.png', type: 'file', size: exp['logo.png'].bytes, sha256: exp['logo.png'].sha256 }],
  };
  const done = evaluate(checksOf(a), { data: exported });
  assert.ok(done.passed, done.detail);
  const start = evaluate(checksOf(a), { data: { ...recorded, files: [] } });
  assert.equal(start.passed, false);
  assert.equal(start.detail, '+host-column +post-button -logins -logo', 'the recorded home has the column and the button already');
});

test('fusion-first-bracket: valid on the learner’s computer only, and it passes on the finished bracket, not on a new design', () => {
  const a = item('fusion-first-bracket');
  assert.deepEqual(checkToolTaskItem(a), []);
  assert.deepEqual(a['environments'], ['companion']);
  assert.deepEqual(
    toolTaskWarnings(a).filter(w => /measured/.test(w)),
    [],
    'its measured values are checked with ranges',
  );
  const r = parseFusionProbe(`NOEMA-PROBE ${N} ${JSON.stringify(rj(`${ROOT}/tests/fixtures/fusion/first-bracket.json`))}\n`, N);
  assert.ok(r.ok, r.ok ? '' : r.why);
  const done = evaluate(checksOf(a), { data: r.value });
  assert.ok(done.passed, done.detail);
  const fresh = {
    fusion: {
      document: { name: 'Untitled', designType: 'parametric', units: 'mm', modified: false },
      parameters: [],
      components: [],
      sketches: [],
      timeline: [],
      features: [],
      joints: [],
    },
  };
  const start = evaluate(checksOf(a), { data: fresh });
  assert.equal(start.passed, false);
  assert.equal(start.detail, '-width -thickness -sketch -extrude -volume -fillet -hole +healthy');
});

test('blender-first-mug on the learner’s computer: local carries the same starting file, valid', () => {
  const a = item('blender-first-mug');
  assert.deepEqual(a['environments'], ['workspace', 'companion']);
  const l = a['local'] as { blobs: Record<string, unknown>; open: string; probe: { targets: string[] } };
  assert.deepEqual(Object.keys(l.blobs), ['starter-mug.blend']);
  assert.equal(l.open, 'starter-mug.blend');
});

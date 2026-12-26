/// <reference types="node" />
/** blender@1 and wireshark@1 (docs/adr/072 "Phase 5") pass the Tool contract over the memory runner (the image probes
    answer from what the learner saved), and both pass only the published task's probe targets to the runner, never more. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toolContract } from '../../ports/contract/tool.contract.ts';
import { memoryWorkspaceRunner } from '../memory/workspace-runner.ts';
import { blenderTool } from './tool.ts';
import { wiresharkTool } from '../wireshark/tool.ts';
import { savedOf } from '../workspace-probe/tool.ts';
import { savedTargetOf, type WorkspaceSnapshot } from '../../contracts/workspaces.ts';
import { readSavedFile } from '../../contracts/tool-task.ts';
import type { LocalProbeRequest } from '../../contracts/companion.ts';
import { memoryCompanion, memoryCompanionApp } from '../memory/companion.ts';

const OWNER = 'o'.repeat(32);
/** a probe's snapshot with only the image's own parts filled */
const snap = (x: Partial<WorkspaceSnapshot>): WorkspaceSnapshot => ({ files: [], history: [], git: { repos: [] }, ...x });

async function desktop(image: 'blender' | 'wireshark') {
  let saved = false;
  const runner = memoryWorkspaceRunner({
    now: () => 1,
    imageProbe: (img, t) =>
      img === 'blender'
        ? {
            blender: {
              main: t?.targets[0] ?? null,
              files: saved ? [{ path: 'mug.blend', ok: true, objects: [{ name: 'Mug', type: 'MESH' }] }] : [],
            },
          }
        : {
            wireshark: { profiles: [{ name: 'Default' }] },
            captures: saved ? [{ path: 'login.pcapng', ok: true, frames: 34, digest: 'd'.repeat(64) }] : [],
          },
  });
  const opened = await runner.open({ owner: OWNER, activity: 'a', image });
  assert.ok(opened.ok);
  const id = opened.value.id;
  return { runner, id, save: () => (saved = true) };
}

toolContract('blender@1 (memory runner)', async () => {
  const d = await desktop('blender');
  return {
    tool: blenderTool({ runner: d.runner, now: () => 1 }),
    session: { environment: 'workspace', scope: d.id, owner: OWNER, probe: { targets: ['mug.blend'] } },
    sample: {
      spec: {},
      holds: [
        { id: 'main', path: 'blender.main', op: 'equals', value: 'mug.blend' },
        { id: 'mug', path: 'blender.files[path=mug.blend].objects[name=Mug]', op: 'exists' },
      ],
    },
    learner: () => {
      d.save();
    },
  };
});

toolContract('wireshark@1 (memory runner)', async () => {
  const d = await desktop('wireshark');
  return {
    tool: wiresharkTool({ runner: d.runner, now: () => 1 }),
    session: { environment: 'workspace', scope: d.id, owner: OWNER, probe: { targets: ['login.pcapng'] } },
    sample: { spec: {}, holds: [{ id: 'cap', path: 'captures[path=login.pcapng].frames', op: 'equals', value: 34 }] },
    learner: () => {
      d.save();
    },
  };
});

test('the runner gets the session’s (published) targets only; Wireshark’s dissections go with them, Blender takes none', async () => {
  const b = await desktop('blender');
  const r = await blenderTool({ runner: b.runner, now: () => 1 }).observe({
    environment: 'workspace',
    scope: b.id,
    owner: OWNER,
    probe: { targets: ['mug.blend'], queries: [{ id: 'q', capture: 'x.pcap', filter: '', fields: ['frame.number'] }] },
  });
  assert.ok(r.ok, r.ok ? '' : r.error.message);
  assert.deepEqual(b.runner.probes, [{ targets: ['mug.blend'] }]);
  const w = await desktop('wireshark');
  const q = { id: 'q', capture: 'login.pcapng', filter: 'http', fields: ['http.host'] };
  const rw = await wiresharkTool({ runner: w.runner, now: () => 1 }).observe({
    environment: 'workspace',
    scope: w.id,
    owner: OWNER,
    probe: { targets: ['login.pcapng'], queries: [q] },
  });
  assert.ok(rw.ok);
  assert.deepEqual(w.runner.probes, [{ targets: ['login.pcapng'], queries: [q] }]);
  // no targets in the session: the image's probe reads what it reads by itself
  const none = await wiresharkTool({ runner: w.runner, now: () => 1 }).observe({ environment: 'workspace', scope: w.id, owner: OWNER });
  assert.ok(none.ok);
  assert.equal(w.runner.probes.at(-1), undefined);
});

test('review 2 Q2: 16 checked files and a target more are cut to what the runner takes, never refused', async () => {
  const w = await desktop('wireshark');
  const hashFirst = Array.from({ length: 16 }, (_, i) => `f${String(i).padStart(2, '0')}.bin`);
  const r = await wiresharkTool({ runner: w.runner, now: () => 1 }).observe({
    environment: 'workspace',
    scope: w.id,
    owner: OWNER,
    probe: { targets: ['captures/login.pcapng'] },
    hashFirst,
  });
  assert.ok(r.ok, r.ok ? '' : r.error.message);
  // the checked files first: the target is past the cap
  assert.deepEqual(w.runner.probeOptions.at(-1)?.hashFirst, hashFirst);
});

test('review 2 Q1: the saved line names the learner’s work (the export), not the starting capture', () => {
  const targets = { targets: ['captures/login.pcapng', 'exports/logins.pcapng'] };
  const start = { path: 'captures/login.pcapng', ok: true, frames: 34, savedAt: 1_766_750_000 };
  // savedTargetOf of the shipped example's task: its starting capture is a blob, the export is not
  const main = savedTargetOf({ blobs: { 'captures/login.pcapng': { sha256: 'a'.repeat(64), bytes: 10 } }, probe: targets });
  assert.equal(main, 'exports/logins.pcapng');
  assert.equal(savedTargetOf({ blobs: { 'starter-mug.blend': {} }, probe: { targets: ['starter-mug.blend'] } }), 'starter-mug.blend');
  assert.equal(savedTargetOf({}), undefined);
  // before the export: missing, so "We found no saved exports/logins.pcapng"
  const before = savedOf(snap({ captures: [start, { path: 'exports/logins.pcapng', ok: false, error: 'missing' }] }), targets, main);
  assert.deepEqual(before, { file: 'exports/logins.pcapng', problem: 'missing' });
  // after it: its own time, not the starting capture's
  const after = savedOf(
    snap({ captures: [start, { path: 'exports/logins.pcapng', ok: true, frames: 3, savedAt: 1_766_750_600 }] }),
    targets,
    main,
  );
  assert.deepEqual(after, { file: 'exports/logins.pcapng', at: new Date(1_766_750_600_000).toISOString() });
  // no saved target from the server: the first target, as before
  assert.equal(savedOf(snap({ captures: [start] }), targets)?.file, 'captures/login.pcapng');
  // a saved target that is not one of the targets is not trusted
  assert.equal(savedOf(snap({ captures: [start] }), targets, 'elsewhere.pcapng')?.file, 'captures/login.pcapng');
});

test('review 2 P13: the other targets that could not be read are listed; a capture past the budget is not-read', () => {
  const targets = { targets: ['captures/login.pcapng', 'exports/logins.pcapng', 'exports/b.pcapng', 'exports/c.pcapng'] };
  const s = savedOf(
    snap({
      captures: [
        { path: 'captures/login.pcapng', ok: false, error: 'unreadable' },
        { path: 'exports/logins.pcapng', ok: false, error: 'noTime', savedAt: 1_766_750_600 },
        { path: 'exports/b.pcapng', ok: false, error: 'noBudget' },
        { path: 'exports/c.pcapng', ok: true, frames: 1 },
      ],
    }),
    targets,
    'exports/logins.pcapng',
  );
  assert.deepEqual(s, {
    file: 'exports/logins.pcapng',
    at: new Date(1_766_750_600_000).toISOString(),
    problem: 'not-read',
    others: [
      { file: 'captures/login.pcapng', problem: 'unreadable' },
      { file: 'exports/b.pcapng', problem: 'not-read' },
    ],
  });
  // Blender: a file the probe's Blender could not open alone (review 2 Q4) is too-big, the main one is read
  const b = savedOf(
    snap({
      blender: {
        main: 'mug.blend',
        files: [
          { path: 'mug.blend', ok: true, savedAt: '2026-12-26T10:00:00Z' },
          { path: 'expands.blend', ok: false, error: 'too-big' },
        ],
      },
    }),
    { targets: ['mug.blend', 'expands.blend'] },
  );
  assert.deepEqual(b, { file: 'mug.blend', at: '2026-12-26T10:00:00Z', others: [{ file: 'expands.blend', problem: 'too-big' }] });
  // what an answer carries is read back the same, unknown problems and long lists dropped
  assert.deepEqual(readSavedFile(JSON.parse(JSON.stringify(s))), s);
  assert.deepEqual(readSavedFile({ file: 'a', problem: 'odd', others: [{ file: 'b', problem: 'odd' }] }), { file: 'a' });
  assert.equal(readSavedFile({ file: '' }), undefined);
});

/* ---------- phase 6 (docs/adr/084): the same blender@1 on the learner's own computer, through the Companion ---------- */

/** a paired memory Companion with Blender 4.2 and a granted folder; the probe answers what the learner saved */
async function local() {
  let saved = false;
  const seen: LocalProbeRequest[] = [];
  const app = memoryCompanionApp({
    now: () => 1,
    programs: [{ id: 'blender', found: true, version: '4.2.3' }],
    probe: r => {
      seen.push(r);
      const files = saved
        ? [{ path: 'starter-mug.blend', ok: true, savedAt: '2026-12-26T10:00:00Z', objects: [{ name: 'Mug', type: 'MESH' }] }]
        : [];
      return `Blender 4.2.3\nNOEMA-PROBE ${r.nonce} ${JSON.stringify({ main: r.targets?.[0] ?? null, files, renders: [] })}\n`;
    },
  });
  const companion = memoryCompanion({ app, origin: 'https://noema.anr.4kq.net', account: () => 'acc_1', now: () => 1 });
  const p = await companion.pair({});
  assert.ok(p.ok);
  assert.ok((await companion.confirm(p.value.pairingId, app.control.codeOf(p.value.pairingId) ?? '')).ok);
  await companion.requestGrant('tasks');
  app.control.answer('allowed', { label: '~/Noema' });
  const g = await companion.grants();
  assert.ok(g.ok && g.value[0]);
  return { companion, grant: g.value[0].id, seen, save: () => (saved = true) };
}

toolContract('blender@1 on the learner’s computer (memory Companion)', async () => {
  const l = await local();
  return {
    tool: blenderTool({ runner: null, now: () => 1, companion: l.companion }),
    session: {
      environment: 'companion',
      local: { grant: l.grant, folder: 'blender/blender-first-mug' },
      probe: { targets: ['starter-mug.blend'] },
    },
    sample: {
      spec: {},
      holds: [
        { id: 'main', path: 'blender.main', op: 'equals', value: 'starter-mug.blend' },
        { id: 'mug', path: 'blender.files[path=starter-mug.blend].objects[name=Mug]', op: 'exists' },
      ],
    },
    learner: () => {
      l.save();
    },
  };
});

test('on the computer: the Companion gets the targets, the task folder and the nonce; the saved line is the target’s; no folder is refused', async () => {
  const l = await local();
  l.save();
  const tool = blenderTool({ runner: null, now: () => 1, companion: l.companion, nonce: () => 'e'.repeat(32) });
  const session = {
    environment: 'companion' as const,
    local: { grant: l.grant, folder: 'blender/blender-first-mug' },
    probe: { targets: ['starter-mug.blend'] },
  };
  const r = await tool.observe(session);
  assert.ok(r.ok, r.ok ? '' : r.error.code);
  assert.deepEqual(l.seen[0], {
    program: 'blender',
    nonce: 'e'.repeat(32),
    parts: ['files', 'blender'],
    ms: 30000,
    grant: l.grant,
    folder: 'blender/blender-first-mug',
    targets: ['starter-mug.blend'],
  });
  assert.deepEqual(r.value.saved, { file: 'starter-mug.blend', at: '2026-12-26T10:00:00Z' });
  const none = await tool.observe({ environment: 'companion', probe: { targets: ['starter-mug.blend'] } });
  assert.ok(!none.ok);
  assert.equal(none.error.code, 'input.invalid');
  // the workspace place still goes to the runner (none here)
  const ws = await tool.observe({ environment: 'workspace', scope: 'a'.repeat(20), owner: OWNER });
  assert.ok(!ws.ok);
  assert.equal(ws.error.code, 'runner.unavailable');
});

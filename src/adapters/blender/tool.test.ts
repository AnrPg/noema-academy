/// <reference types="node" />
/** blender@1 and wireshark@1 (docs/adr/072 "Phase 5") pass the Tool contract over the memory runner (the image probes
    answer from what the learner saved), and both pass only the published task's probe targets to the runner, never more. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toolContract } from '../../ports/contract/tool.contract.ts';
import { memoryWorkspaceRunner } from '../memory/workspace-runner.ts';
import { blenderTool } from './tool.ts';
import { wiresharkTool } from '../wireshark/tool.ts';

const OWNER = 'o'.repeat(32);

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

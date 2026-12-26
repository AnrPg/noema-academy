/// <reference types="node" />
/** learn.tool_nonce and learn.check_tool_task for the learner's own computer (docs/adr/083, 084): only a published task is
    graded on our API, from the device's probe line and a nonce of this person and activity taken once; the published checks
    grade; a cut line, another nonce, a line over its cap or a used nonce is refused, never graded; the answer, the event and
    the provenance say observedOn learner-device; Blender's published local targets name the saved file. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { memoryOutbox } from '../adapters/memory/dispatch.ts';
import { memoryTenancy } from '../adapters/memory/tenancy.ts';
import { memoryToolTasks } from '../adapters/memory/tool-tasks.ts';
import { createOperationBus, type CallContext } from '../features/platform/application/operation-bus.ts';
import { handleToolTaskOperations } from '../features/tool-tasks/application/check.ts';
import { createToolNonces } from '../features/tool-tasks/application/nonce.ts';
import { createToolRegistry } from './tool-tasks.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const BRACKET = JSON.parse(readFileSync(`${ROOT}/tests/fixtures/fusion/first-bracket.json`, 'utf8')) as Record<string, unknown>;
const T0 = Date.UTC(2026, 11, 26, 14, 2);
const PUBLISHER = '0f8fad5b-d9cb-469f-a165-70867728950e';
const CHECKS = [
  { id: 'thickness', path: 'fusion.parameters[name=thickness].value', op: 'equals', value: 5 },
  { id: 'hole', path: 'fusion.features[type=HoleFeature].diameter', op: 'range', min: 5.99, max: 6.01 },
];
const PACKS = {
  [`${PUBLISHER}/fusion`]: {
    id: 'fusion',
    version: '1.0.0',
    activities: {
      format: 'noema.activities/v1',
      items: [
        {
          id: 'bracket',
          runtime: 'tool-task@1',
          tool: 'fusion@1',
          environments: ['companion'],
          steps: [{ id: 's', text: 't', hints: ['h'], checks: ['thickness', 'hole'] }],
          checks: CHECKS,
        },
        {
          id: 'mug',
          runtime: 'tool-task@1',
          tool: 'blender@1',
          environments: ['companion'],
          local: { probe: { targets: ['starter-mug.blend'] } },
          steps: [{ id: 's', text: 't', hints: ['h'], checks: ['mug'] }],
          checks: [{ id: 'mug', path: 'blender.files[path=starter-mug.blend].objects[name=Mug]', op: 'exists' }],
        },
        {
          // a phase 5 task its author has observed by our runner only (review 1 of phase 6, C2)
          id: 'mug-server',
          runtime: 'tool-task@1',
          tool: 'blender@1',
          environments: ['workspace'],
          workspace: { image: 'blender', probe: { targets: ['starter-mug.blend'] } },
          steps: [{ id: 's', text: 't', hints: ['h'], checks: ['mug'] }],
          checks: [{ id: 'mug', path: 'blender.files[path=starter-mug.blend].objects[name=Mug]', op: 'exists' }],
        },
        {
          // no environments listed: the tool's default only (blender@1: workspace)
          id: 'mug-default',
          runtime: 'tool-task@1',
          tool: 'blender@1',
          workspace: { image: 'blender', probe: { targets: ['starter-mug.blend'] } },
          steps: [{ id: 's', text: 't', hints: ['h'], checks: ['mug'] }],
          checks: [{ id: 'mug', path: 'blender.files[path=starter-mug.blend].objects[name=Mug]', op: 'exists' }],
        },
      ],
    },
  },
};

function setup() {
  let n = 0;
  const outbox = memoryOutbox(() => T0);
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: () => T0 }, newId: () => `op${String(++n)}` });
  const store = memoryTenancy(outbox);
  handleToolTaskOperations(bus, {
    transact: store.transact,
    now: () => T0,
    newId: () => `id${String(++n).padStart(6, '0')}`,
    tools: createToolRegistry({ fetch: () => Promise.reject(new Error('none')), now: () => T0 }),
    published: memoryToolTasks(PACKS),
    nonces: createToolNonces({ secret: 'test-secret', now: () => T0, random: () => (++n).toString(16).padStart(8, '0') }),
  });
  return { bus, outbox };
}
const me = (id = 'maria'): CallContext => ({ principal: { id, kind: 'learner', scopes: ['learn:*'] } });
const line = (nonce: string, v: unknown = BRACKET): string => `NOEMA-PROBE ${nonce} ${JSON.stringify(v)}\n`;
const base = { activityId: 'bracket', tool: 'fusion@1', environment: 'companion', publisher: PUBLISHER, subject: 'fusion', hintsUsed: 0 };

async function nonce(bus: ReturnType<typeof setup>['bus'], activityId = 'bracket', who = 'maria'): Promise<string> {
  const r = await bus.call<{ nonce: string; expiresAt: number }>(
    'learn.tool_nonce',
    { activityId, publisher: PUBLISHER, subject: 'fusion' },
    me(who),
  );
  assert.ok(r.ok, r.ok ? '' : r.error.message);
  return r.value.data.nonce;
}

test('a published Fusion task: the device’s line, a nonce of this person, the published checks; observedOn in the answer and the event', async () => {
  const { bus, outbox } = setup();
  const n = await nonce(bus);
  // the device claims an easier list: the published one grades
  const r = await bus.call<Record<string, unknown>>(
    'learn.check_tool_task',
    { ...base, assertions: [{ id: 'easy', path: 'fusion.app', op: 'exists' }], probeLine: line(n), nonce: n },
    me(),
  );
  assert.ok(r.ok, r.ok ? '' : `${r.error.code} ${r.error.message}`);
  const a = r.value.data;
  assert.equal(a['passed'], true);
  assert.equal(a['detail'], '+thickness +hole');
  assert.equal(a['assertionsFrom'], 'published');
  assert.equal(a['observedOn'], 'learner-device');
  assert.deepEqual(a['saved'], { file: 'Bracket v3', at: new Date(T0).toISOString(), live: true, modified: true });
  assert.equal(r.value.provenance['observedOn'], 'learner-device');
  const ev = outbox.rows()[0]?.event.data as Record<string, unknown>;
  assert.equal(ev['observedOn'], 'learner-device');
  assert.equal(ev['environment'], 'companion');
  // the nonce is taken: the same line again is refused
  const again = await bus.call('learn.check_tool_task', { ...base, assertions: CHECKS, probeLine: line(n), nonce: n }, me());
  assert.ok(!again.ok);
  assert.equal(again.error.code, 'input.constraint');
  assert.equal(again.error.params['rule'], 'tool.nonce');
});

test('refused, never graded: a local pack, no line or nonce, another person’s nonce, a cut line, another nonce in the line, a line over its cap', async () => {
  const { bus, outbox } = setup();
  const code = async (inp: Record<string, unknown>, who = 'maria'): Promise<string> => {
    const r = await bus.call('learn.check_tool_task', { assertions: CHECKS, ...inp }, me(who));
    return r.ok
      ? 'ok'
      : `${r.error.code}${r.error.params['rule'] ? ':' + String(r.error.params['rule']) : ''}${r.error.params['reason'] ? ':' + String(r.error.params['reason']) : ''}`;
  };
  const local = { activityId: 'bracket', tool: 'fusion@1', environment: 'companion', hintsUsed: 0 };
  assert.equal(await code({ ...local, probeLine: line('a'.repeat(32)), nonce: 'a'.repeat(32) }), 'input.constraint:tool.where');
  assert.equal(await code({ ...base }), 'input.invalid');
  assert.equal(await code({ ...base, probeLine: line('a'.repeat(32)) }), 'input.invalid');
  const theirs = await nonce(bus, 'bracket', 'pavel');
  assert.equal(await code({ ...base, probeLine: line(theirs), nonce: theirs }), 'input.constraint:tool.nonce');
  const n1 = await nonce(bus);
  assert.equal(await code({ ...base, probeLine: line(n1).slice(0, 200), nonce: n1 }), 'workspace.probe:unreadable');
  const n2 = await nonce(bus);
  assert.equal(await code({ ...base, probeLine: line('f'.repeat(32)), nonce: n2 }), 'workspace.probe:missing');
  const n3 = await nonce(bus);
  assert.equal(
    await code({ ...base, probeLine: line(n3, { pad: 'x'.repeat(1024 * 1024) }), nonce: n3 }),
    'input.invalid:maxLength',
    'the schema’s cap',
  );
  assert.equal(await code({ activityId: 'bracket', tool: 'aws@1', environment: 'real', hintsUsed: 0, probeLine: 'x' }), 'input.invalid');
  assert.equal(outbox.rows().length, 0, 'nothing was graded');
});

test('Blender on the learner’s computer: the published local targets name the saved file', async () => {
  const { bus } = setup();
  const n = await nonce(bus, 'mug');
  const probe = {
    main: 'starter-mug.blend',
    files: [{ path: 'starter-mug.blend', ok: true, savedAt: '2026-12-26T13:50:00Z', objects: [{ name: 'Mug', type: 'MESH' }] }],
    renders: [],
  };
  const r = await bus.call<Record<string, unknown>>(
    'learn.check_tool_task',
    {
      activityId: 'mug',
      tool: 'blender@1',
      environment: 'companion',
      publisher: PUBLISHER,
      subject: 'fusion',
      hintsUsed: 0,
      assertions: [{ id: 'mug', path: 'blender.files', op: 'exists' }],
      probeLine: line(n, probe),
      nonce: n,
    },
    me(),
  );
  assert.ok(r.ok, r.ok ? '' : `${r.error.code} ${r.error.message}`);
  assert.equal(r.value.data['passed'], true);
  assert.deepEqual(r.value.data['saved'], { file: 'starter-mug.blend', at: '2026-12-26T13:50:00Z' });
});

test('a published task whose author did not offer the computer: a line from it is refused, never graded (review C2)', async () => {
  const { bus, outbox } = setup();
  const snap = { version: '4.2.0', files: [{ path: 'starter-mug.blend', objects: [{ name: 'Mug', type: 'MESH' }] }] };
  for (const activityId of ['mug-server', 'mug-default']) {
    const n = await nonce(bus, activityId);
    const r = await bus.call<Record<string, unknown>>(
      'learn.check_tool_task',
      {
        ...base,
        activityId,
        tool: 'blender@1',
        assertions: [{ id: 'mug', path: 'blender.app', op: 'exists' }],
        probeLine: line(n, snap),
        nonce: n,
      },
      me(),
    );
    assert.ok(!r.ok, activityId);
    assert.equal(r.error.code, 'input.constraint');
    assert.equal(r.error.params['rule'], 'tool.where');
    assert.equal(r.error.params['reason'], 'not-offered');
    assert.equal(r.error.retryable, false);
  }
  assert.equal(outbox.rows().length, 0, 'no grade, no event');
});

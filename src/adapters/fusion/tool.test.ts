/// <reference types="node" />
/** fusion@1 (docs/adr/078) passes the Tool contract over the memory Companion (the add-in answers the open design), and its
    own rules: the nonce passed through, the line parsed with it (on the device and from the device's line on the server),
    the live design's saved line, a busy Fusion's partial, a line of another nonce or over its cap never graded. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { toolContract } from '../../ports/contract/tool.contract.ts';
import { memoryCompanion, memoryCompanionApp } from '../memory/companion.ts';
import type { Companion } from '../../ports/companion.ts';
import type { LocalProbeRequest } from '../../contracts/companion.ts';
import { fusionTool } from './tool.ts';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const BRACKET = JSON.parse(readFileSync(`${ROOT}/tests/fixtures/fusion/first-bracket.json`, 'utf8')) as Record<string, unknown>;
const T = Date.UTC(2026, 11, 26, 14, 2);
const N = 'abcdefabcdefabcdefabcdefabcdef01';

/** a paired memory Companion whose add-in answers `design()` */
async function paired(
  design: () => unknown,
  seen: LocalProbeRequest[] = [],
): Promise<{ companion: Companion; app: ReturnType<typeof memoryCompanionApp> }> {
  const app = memoryCompanionApp({
    now: () => T,
    programs: [{ id: 'fusion', found: true, version: '2.0.21508', bridge: 'connected' }],
    probe: r => {
      seen.push(r);
      return `Fusion log line\nNOEMA-PROBE ${r.nonce} ${JSON.stringify(design())}\n`;
    },
  });
  const companion = memoryCompanion({ app, origin: 'https://noema.anr.4kq.net', account: () => 'acc_1', now: () => T });
  const p = await companion.pair({});
  assert.ok(p.ok);
  assert.ok((await companion.confirm(p.value.pairingId, app.control.codeOf(p.value.pairingId) ?? '')).ok);
  return { companion, app };
}

toolContract('fusion@1 (memory Companion, the add-in’s answers)', async () => {
  let done = false;
  const { companion } = await paired(() => (done ? BRACKET : { document: { name: 'Untitled', designType: 'parametric' }, parameters: [] }));
  return {
    tool: fusionTool({ companion, now: () => T }),
    session: { environment: 'companion' },
    sample: {
      spec: {},
      holds: [
        { id: 'thickness', path: 'fusion.parameters[name=thickness].value', op: 'equals', value: 5 },
        { id: 'hole', path: 'fusion.features[type=HoleFeature].diameter', op: 'range', min: 5.99, max: 6.01 },
      ],
    },
    learner: () => {
      done = true;
    },
  };
});

test('the nonce goes to the add-in, only the parts named are asked, within the session’s time; the live design is the saved line', async () => {
  const seen: LocalProbeRequest[] = [];
  const { companion } = await paired(() => BRACKET, seen);
  const tool = fusionTool({ companion, now: () => T });
  const r = await tool.observe({ environment: 'companion', nonce: N, parts: ['fusion', 'nope'], until: T + 3000 });
  assert.ok(r.ok, r.ok ? '' : r.error.code);
  assert.deepEqual(seen[0], { program: 'fusion', nonce: N, parts: ['fusion'], ms: 3000 });
  assert.deepEqual(r.value.saved, { file: 'Bracket v3', at: new Date(T).toISOString(), live: true, modified: true });
  assert.equal(r.value.environment, 'companion');
});

test('a busy Fusion answers what it could not read as partial; the checks of that part fail, never guessed', async () => {
  const { companion } = await paired(() => ({ app: { version: '2.0' }, partial: [{ key: 'fusion', code: 'fusion.busy' }] }));
  const tool = fusionTool({ companion, now: () => T });
  const r = await tool.observe({ environment: 'companion' });
  assert.ok(r.ok);
  assert.deepEqual(r.value.partial, [{ key: 'fusion', code: 'fusion.busy' }]);
  const c = tool.check([{ id: 't', path: 'fusion.parameters[name=thickness].value', op: 'equals', value: 5 }], r.value);
  assert.ok(c.ok && !c.value.passed);
});

test('on our API: the device’s line is parsed with the server’s nonce; another nonce, a cut line or one over the cap is no reading', async () => {
  const tool = fusionTool({ companion: null, now: () => T });
  const line = `NOEMA-PROBE ${N} ${JSON.stringify(BRACKET)}\n`;
  const r = await tool.observe({ environment: 'companion', nonce: N, line });
  assert.ok(r.ok);
  assert.equal(tool.check([{ id: 't', path: 'fusion.parameters[name=thickness].value', op: 'equals', value: 5 }], r.value).ok, true);
  for (const [l, why] of [
    [line, 'missing', 'f'.repeat(32)],
    [line.slice(0, 300), 'unreadable'],
    [`NOEMA-PROBE ${N} {"pad":"${'x'.repeat(1024 * 1024)}"}`, 'too-big'],
  ] as const) {
    const nonce = l === line ? 'f'.repeat(32) : N;
    const x = await tool.observe({ environment: 'companion', nonce, line: l });
    assert.ok(!x.ok);
    assert.equal(x.error.code, 'workspace.probe');
    assert.equal(x.error.params['reason'], why);
  }
  const none = await fusionTool({ companion: null, now: () => T }).observe({ environment: 'companion' });
  assert.ok(!none.ok);
  assert.equal(none.error.code, 'companion.absent');
  const other = await tool.observe({ environment: 'workspace' });
  assert.ok(!other.ok);
  assert.equal(other.error.code, 'plugin.unknown');
});

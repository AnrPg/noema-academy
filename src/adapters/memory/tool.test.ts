/// <reference types="node" />
/** The fake tool passes the Tool contract (the reference adapter of docs/adr/057). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toolContract } from '../../ports/contract/tool.contract.ts';
import { fakeTool } from './tool.ts';

const SECRET = 'fake-secret-0123456789';

const down = fakeTool();
down.setReachable(false);

toolContract('fake (LocalStack-like, no credential)', () =>
  Promise.resolve({
    tool: fakeTool({ now: () => 1 }),
    session: { environment: 'localstack' },
    unreachable: { tool: down, session: { environment: 'localstack' } },
    sample: {
      spec: { items: [{ name: 'cube', value: { bevel: 0.1 } }] },
      holds: [
        { id: 'cube', path: 'items[name=cube]', op: 'exists' },
        { id: 'bevel', path: 'items[name=cube].value.bevel', op: 'range', min: 0.09, max: 0.11 },
      ],
    },
  }),
);

toolContract('fake (a real account with the learner’s credential)', () =>
  Promise.resolve({
    tool: fakeTool({ now: () => 1, secret: SECRET }),
    session: { environment: 'real', credential: { kind: 'token', secret: SECRET } },
    denied: { environment: 'real', credential: { kind: 'token', secret: 'wrong' } },
    secrets: [SECRET],
    sample: { spec: { items: [{ name: 'a', value: 1 }] }, holds: [{ id: 'a', path: 'items[name=a].value', op: 'equals', value: 1 }] },
  }),
);

test('the fake: the learner acts in the tool; a real environment without a credential is refused', async () => {
  const t = fakeTool();
  t.act(items => [...items, { name: 'mine', value: true }]);
  const s = await t.observe({ environment: 'localstack' });
  assert.ok(s.ok && JSON.stringify(s.value.data) === '{"items":[{"name":"mine","value":true}]}');
  const r = await t.observe({ environment: 'real' });
  assert.ok(!r.ok && r.error.code === 'tool.credential_missing');
  t.setReachable(false);
  const u = await t.observe({ environment: 'localstack' });
  assert.ok(!u.ok && u.error.code === 'tool.unreachable');
});

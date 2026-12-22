import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { createMemorySettingsStore } from '../adapters/memory/settings-store.ts';
import { ok } from '../kernel/result.ts';
import { createOperationBus, type CallContext } from '../features/platform/application/operation-bus.ts';
import { createSettingsService, handleSettingsOperations } from '../features/platform/application/settings-service.ts';

const learner: CallContext = { principal: { id: 'me', kind: 'learner', scopes: ['platform:*', 'jobs:*'] } };
function setup() {
  let n = 0;
  const bus = createOperationBus({
    registry: defaultRegistry(),
    clock: { now: () => Date.UTC(2026, 11, 22) },
    newId: () => `id${String(++n)}`,
  });
  const store = createMemorySettingsStore();
  const svc = createSettingsService({ store, clock: { now: () => Date.UTC(2026, 11, 22) } });
  handleSettingsOperations(bus, svc, () => ({ person: 'me' }));
  return { bus, store, svc };
}
const code = (r: { ok: boolean; error?: { code: string } }): string => (r.ok ? 'ok' : (r.error?.code ?? '?'));

test('the bus: unknown operation, missing scope, invalid input, no handler', async () => {
  const { bus } = setup();
  assert.equal(code(await bus.call('ops.nope', {}, learner)), 'ops.unknown');
  assert.equal(
    code(
      await bus.call(
        'platform.set_setting',
        { key: 'x', level: 'person', value: 1 },
        { principal: { id: 'me', kind: 'learner', scopes: ['learn:read'] } },
      ),
    ),
    'auth.missing_scope',
  );
  const bad = await bus.call('platform.set_setting', { key: 'learning.session.default_minutes', level: 'nowhere', value: 25 }, learner);
  assert.equal(code(bad), 'input.invalid');
  assert.equal(bad.ok ? '' : bad.error.params['path'], '/level');
  assert.equal(code(await bus.call('jobs.get', { id: 'j' }, learner)), 'dependency.unavailable');
});

test('settings through the bus: effective value with provenance, a set that emits SettingChanged, refusals', async () => {
  const { bus, store } = setup();
  const before = await bus.call<{ value: number; level: string }>(
    'platform.get_effective_setting',
    { key: 'learning.session.default_minutes' },
    learner,
  );
  assert.ok(before.ok);
  assert.equal(before.value.data.value, 15);
  assert.equal(before.value.data.level, 'platform');
  assert.deepEqual(before.value.receipt.events, []);
  const set = await bus.call<{ value: number; level: string }>(
    'platform.set_setting',
    { key: 'learning.session.default_minutes', level: 'person', value: 25 },
    learner,
  );
  assert.ok(set.ok);
  assert.equal(set.value.data.value, 25);
  assert.equal(set.value.data.level, 'person');
  assert.deepEqual(set.value.receipt.events, ['ev_1']);
  assert.equal(store.events[0]?.name, 'SettingChanged');
  assert.equal(
    code(await bus.call('platform.set_setting', { key: 'learning.session.default_minutes', level: 'person', value: 20 }, learner)),
    'settings.invalid',
  );
  assert.equal(
    code(await bus.call('platform.set_setting', { key: 'wellbeing.intervention_budget', level: 'person', value: 9 }, learner)),
    'settings.out_of_range',
  );
  assert.equal(
    code(await bus.call('platform.set_setting', { key: 'learning.mastery.autonomous_threshold', level: 'person', value: 0.8 }, learner)),
    'settings.level',
  );
  assert.equal(code(await bus.call('platform.set_setting', { key: 'nope.key', level: 'person', value: 1 }, learner)), 'settings.unknown');
  assert.equal(
    code(await bus.call('platform.set_setting', { key: 'agents.wellbeing.rollout', level: 'person', value: 'disabled' }, learner)),
    'input.constraint',
  );
  const flag = await bus.call<{ value: string }>(
    'platform.set_flag',
    { key: 'agents.wellbeing.rollout', level: 'person', mode: 'disabled' },
    learner,
  );
  assert.ok(flag.ok);
  assert.equal(flag.value.data.value, 'disabled');
  assert.equal(store.events.at(-1)?.name, 'FlagChanged');
});

test('idempotency: the same key and input answer the first receipt; another input is a conflict', async () => {
  const { bus, store } = setup();
  const ctx = { ...learner, idempotencyKey: 'k1' };
  const a = await bus.call('platform.set_setting', { key: 'learning.session.default_minutes', level: 'person', value: 25 }, ctx);
  const b = await bus.call('platform.set_setting', { key: 'learning.session.default_minutes', level: 'person', value: 25 }, ctx);
  assert.ok(a.ok && b.ok);
  assert.equal(b.value.receipt.replayed, true);
  assert.deepEqual(b.value.receipt.events, a.value.receipt.events);
  assert.equal(store.events.length, 1, 'written once');
  assert.equal(
    code(await bus.call('platform.set_setting', { key: 'learning.session.default_minutes', level: 'person', value: 10 }, ctx)),
    'idempotency.key_conflict',
  );
});

test('idempotency: overlapping calls with one key run the handler once; another input meanwhile is a conflict', async () => {
  const { bus, store } = setup();
  const ctx = { ...learner, idempotencyKey: 'k2' };
  const input = { key: 'learning.session.default_minutes', level: 'person', value: 25 };
  const [a, b, c] = await Promise.all([
    bus.call('platform.set_setting', input, ctx),
    bus.call('platform.set_setting', input, ctx),
    bus.call('platform.set_setting', { ...input, value: 10 }, ctx),
  ]);
  assert.ok(a.ok && b.ok);
  assert.equal(b.value.receipt.replayed, true);
  assert.equal(code(c), 'idempotency.key_conflict');
  assert.equal(store.events.length, 1, 'written once');
});

test('settings: a scope or a target outside the caller’s is refused; level and value are checked for any target', async () => {
  const { bus } = setup();
  const K = 'learning.session.default_minutes';
  assert.equal(code(await bus.call('platform.get_effective_setting', { key: K, scope: { person: 'me' } }, learner)), 'ok');
  assert.equal(code(await bus.call('platform.get_effective_setting', { key: K, scope: { section: 's1' } }, learner)), 'auth.forbidden');
  assert.equal(
    code(await bus.call('platform.set_setting', { key: K, level: 'person', target: 'other', value: 25 }, learner)),
    'auth.forbidden',
  );
  assert.equal(code(await bus.call('platform.set_setting', { key: K, level: 'tenant', value: 25 }, learner)), 'input.constraint');
  assert.equal(
    code(await bus.call('platform.set_setting', { key: K, level: 'tenant', target: 't9', value: 20 }, learner)),
    'settings.invalid',
  );
  assert.equal(
    code(await bus.call('platform.set_setting', { key: K, level: 'section', target: 's9', value: 25 }, learner)),
    'settings.level',
  );
});

test('a command whose handler emits no event is refused as a bug', async () => {
  const { bus } = setup();
  bus.handle('jobs.cancel', () => Promise.resolve(ok({ data: { id: 'j', state: 'cancelled' } })));
  assert.equal(code(await bus.call('jobs.cancel', { id: 'j' }, learner)), 'invariant.failed');
});

test('plugins: listed with their switch; enabling checks the sandbox and emits PluginEnabled', async () => {
  const { bus } = setup();
  const { createMemoryPluginSwitches } = await import('../adapters/memory/settings-store.ts');
  const { handlePluginOperations } = await import('../features/platform/application/plugins-service.ts');
  const { NoemaError } = await import('../kernel/errors.ts');
  const { err: e } = await import('../kernel/result.ts');
  handlePluginOperations(bus, {
    plugins: () => [
      { id: 'pace@1', kind: 'signal-detector', version: '1.0.0', origin: 'first-party', permissions: ['read:learn'] },
      { id: 'odd@1', kind: 'agent', version: '1.0.0', origin: 'third-party', permissions: [] },
    ],
    canRun: id => (id === 'odd@1' ? e(new NoemaError('plugin.sandbox', 'no sandbox')) : ok(null)),
    switches: createMemoryPluginSwitches(),
  });
  const off = await bus.call('platform.enable_plugin', { id: 'pace@1', enabled: false }, learner);
  assert.ok(off.ok);
  assert.deepEqual(off.value.receipt.events, ['pe_1']);
  const list = await bus.call<{ plugins: { id: string; enabled: boolean }[] }>(
    'platform.list_plugins',
    { kind: 'signal-detector' },
    learner,
  );
  assert.ok(list.ok);
  assert.deepEqual(
    list.value.data.plugins.map(p => [p.id, p.enabled]),
    [['pace@1', false]],
  );
  assert.equal(code(await bus.call('platform.enable_plugin', { id: 'odd@1', enabled: true }, learner)), 'plugin.sandbox');
  assert.equal(code(await bus.call('platform.enable_plugin', { id: 'none@1', enabled: true }, learner)), 'plugin.unknown');
});

test('decision records: a stable id, replay, explanation keys, the store, overrides, and agents.get_decision_record', async () => {
  const { memoryStorage } = await import('../adapters/memory/storage.ts');
  const { documentRecordStore, RECORDS_COLLECTION } = await import('../adapters/local/decision-records.ts');
  const { createDecisionRecords, handleRecordOperations } = await import('../features/compliance/application/decision-records.ts');
  const { explain, makeRecord, replays } = await import('../features/compliance/domain/decision-record.ts');
  const draft = {
    at: '2026-12-22T05:00:00.000Z',
    day: '2026-12-22',
    account: 'me',
    agent: { id: 'planner', version: '1.0.0' },
    policy: 'noema-self-study@1.0.0',
    rollout: 'soft_block' as const,
    power: 'suggest' as const,
    inputs: { events: ['e1', 'e2'], versions: { signals: '1.0.0', model: '1.0.0' } },
    seed: 's1',
    candidates: [
      { action: 'review', target: 'card:1', score: 0.7, terms: { forgetting: 0.7 } },
      { action: 'probe', target: 'ex:9', score: 0.4 },
    ],
    chosen: { action: 'review', target: 'card:1' },
    checks: [{ rule: 'budget', passed: true }],
    status: 'applied' as const,
    reasons: [{ code: 'forgetting', key: 'why.forgetting', params: { days: 6 }, refs: ['e1'] }],
  };
  const a = makeRecord(draft);
  assert.equal(makeRecord({ ...draft }).id, a.id, 'same decision, same id');
  assert.notEqual(makeRecord({ ...draft, seed: 's2' }).id, a.id);
  assert.match(a.id, /^dr_20261222050000000_[0-9a-f]{12}$/);
  assert.equal(
    replays(a, inputs => (inputs.events.length ? { action: 'review', target: 'card:1' } : null)),
    true,
  );
  assert.equal(
    replays(a, () => ({ action: 'probe', target: 'ex:9' })),
    false,
  );
  assert.deepEqual(
    explain(a).map(l => l.key),
    ['ui.decision.headline.applied', 'why.forgetting', 'ui.decision.change'],
  );
  const storage = memoryStorage({ collections: [RECORDS_COLLECTION] });
  const records = createDecisionRecords(documentRecordStore(storage.docs));
  const saved = await records.record(draft);
  assert.ok(saved.ok);
  const over = await records.override('me', saved.value.id, { by: 'me', at: '2026-12-22T05:01:00Z', from: 'review', to: 'skip' });
  assert.ok(over.ok);
  assert.equal(over.value.overrides.length, 1);
  const again = await records.record(draft);
  assert.ok(again.ok);
  assert.equal(again.value.overrides.length, 1, 'recording the same draft again keeps the override');
  const [o2, o3] = await Promise.all([
    records.override('me', saved.value.id, { by: 'me', at: '2026-12-22T05:02:00Z', from: 'skip', to: 'review' }),
    records.override('me', saved.value.id, { by: 't1', at: '2026-12-22T05:02:01Z', from: 'review', to: 'probe' }),
  ]);
  assert.ok(o2.ok && o3.ok);
  const kept = await records.get('me', saved.value.id);
  assert.ok(kept.ok);
  assert.equal(kept.value.overrides.length, 3, 'two overlapping overrides are both kept');
  assert.equal(
    code(await records.override('me', 'dr_00000000000000000_000000000000', { by: 'me', at: 'x', from: 'a', to: 'b' })),
    'records.not_found',
  );
  assert.deepEqual(
    explain(over.value)
      .map(l => l.key)
      .includes('ui.decision.overridden'),
    true,
  );
  const { bus } = setup();
  handleRecordOperations(bus, records, id => id);
  const got = await bus.call<{ record: { id: string; explanation: unknown[] } }>(
    'agents.get_decision_record',
    { id: saved.value.id },
    { principal: { id: 'me', kind: 'learner', scopes: ['agents:read'] } },
  );
  assert.ok(got.ok);
  assert.equal(got.value.data.record.id, saved.value.id);
  assert.ok(got.value.data.record.explanation.length >= 3);
  assert.equal(
    code(
      await bus.call('agents.get_decision_record', { id: 'dr_x' }, { principal: { id: 'me', kind: 'learner', scopes: ['agents:read'] } }),
    ),
    'records.not_found',
  );
});

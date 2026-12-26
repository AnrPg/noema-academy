/// <reference types="node" />
/** tool-task@1's session over a fake tool: steps close as their checks hold, hints cost × 0.85, a step that needs a real account
    is announced with its cost, and what prepare made is removed by reset. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { err, ok } from '../../kernel/result.ts';
import { NoemaError } from '../../kernel/errors.ts';
import { evaluate } from '../../contracts/tool-task.ts';
import type { ToolGateway } from '../../ports/tool.ts';
import { createTaskSession, gradedChecks, lastOf, readTask, watchedSteps } from './session.ts';

const ITEM = {
  id: 's3-versioning',
  runtime: 'tool-task@1',
  tool: 'aws@1',
  environments: ['localstack', 'real'],
  goal: 'goal',
  costNote: 'cost',
  prepare: { buckets: [{ name: 'noema-start' }] },
  steps: [
    { id: 'make', text: 's1', hints: ['h1', 'h2'], checks: ['bucket'] },
    { id: 'version', text: 's2', hints: ['h3'], checks: ['versioned'] },
    { id: 'real', text: 's3', hints: ['h4'], checks: ['bucket'], needs: 'real' },
  ],
  checks: [
    { id: 'bucket', path: 's3.buckets[name=logs]', op: 'exists' },
    { id: 'versioned', path: 's3.buckets[name=logs].versioning', op: 'equals', value: 'Enabled' },
  ],
};

/** a gateway over a state the test changes, as the learner would in the tool */
function gateway(): { g: ToolGateway; state: { buckets: { name: string; versioning: string | null }[] }; calls: string[] } {
  const state = { buckets: [] as { name: string; versioning: string | null }[] };
  const calls: string[] = [];
  return {
    state,
    calls,
    g: {
      available: () => true,
      prepare: (_a, _t, env) => {
        calls.push('prepare ' + env);
        return Promise.resolve(ok({ tool: 'aws@1', created: [{ kind: 'bucket', id: 'noema-start' }] }));
      },
      check: req => {
        calls.push('check ' + req.environment + ' hints=' + String(req.hintsUsed));
        if (req.environment === 'real') return Promise.resolve(err(new NoemaError('tool.credential_missing', 'no key')));
        return Promise.resolve(
          ok(evaluate(req.assertions, { data: { s3: JSON.parse(JSON.stringify(state)) as never } }, { hintsUsed: req.hintsUsed })),
        );
      },
      reset: (_t, env, receipt) => {
        calls.push('reset ' + env);
        return Promise.resolve(ok({ removed: [...receipt.created], missing: [], kept: [] }));
      },
    },
  };
}

test('readTask: the item as the session reads it; not a task → null', () => {
  const t = readTask(ITEM);
  assert.ok(t);
  assert.deepEqual(t.environments, ['localstack', 'real']);
  assert.equal(t.steps[2]?.needs, 'real');
  assert.equal(readTask({ id: 'x', tool: 'nope@1', goal: 'g', steps: [], checks: [] }), null);
});

test('a session: prepare, hints, checks closing steps one by one, the notice before a real account, reset', async () => {
  const task = readTask(ITEM);
  assert.ok(task);
  const { g, state, calls } = gateway();
  const s = createTaskSession(task, g);
  const p = await s.prepare();
  assert.ok(p.ok && s.state().receipt?.created.length === 1);
  assert.equal(s.hint(), 'h1');
  assert.equal(s.hint(), 'h2');
  assert.equal(s.hint(), null, 'no third hint in step 1');
  const c0 = await s.check();
  assert.ok(c0.ok && !c0.value.passed);
  assert.equal(s.state().step, 0);
  state.buckets.push({ name: 'logs', versioning: null });
  const c1 = await s.check();
  assert.ok(c1.ok);
  assert.deepEqual(s.state().closed, ['make'], 'the step that needs a real account is only watched on LocalStack: never closed there');
  assert.deepEqual(s.state().watched, ['real']);
  assert.equal(s.state().step, 1);
  assert.equal(s.notice(), null, 'step 2 runs in LocalStack');
  state.buckets[0] = { name: 'logs', versioning: 'Enabled' };
  const c2 = await s.check();
  assert.ok(c2.ok && c2.value.passed);
  assert.equal(c2.value.score, Math.round(0.85 * 0.85 * 1e4) / 1e4, 'two hints: × 0.85²');
  assert.deepEqual(calls.filter(x => x.startsWith('check')).at(-1), 'check localstack hints=2');
  // a saved state starts where the learner was
  const again = createTaskSession(task, g, JSON.parse(JSON.stringify(s.save())));
  assert.deepEqual(again.state().closed, s.state().closed);
  assert.deepEqual(again.state().attempts, [false, false, true], 'each attempt kept');
  assert.equal(again.state().hints.make, 2);
  const r = await s.reset();
  assert.ok(r.ok && s.state().receipt === null && s.state().closed.length === 0);
});

test('a step that needs the learner’s own account is announced with what it may cost', async () => {
  const task = readTask({ ...ITEM, steps: [ITEM.steps[2]] });
  assert.ok(task);
  const { g } = gateway();
  const s = createTaskSession(task, g);
  assert.deepEqual(s.notice(), { step: 'real', environment: 'real', cost: 'paid', costNote: 'cost' });
  assert.ok(s.choose('real'));
  assert.equal(s.notice(), null);
  assert.equal(s.choose('free-account'), false, 'not an environment of this task');
  const c = await s.check();
  assert.ok(!c.ok && c.error.code === 'tool.credential_missing');
});

test('one call to the tool at a time', async () => {
  const task = readTask(ITEM);
  assert.ok(task);
  const { g } = gateway();
  const s = createTaskSession(task, g);
  const [a, b] = await Promise.all([s.check(), s.check()]);
  assert.ok(a.ok);
  assert.ok(!b.ok && b.error.code === 'input.constraint');
});

test('the runtime without the app’s tools fails with its own words (the core shows the fallback)', async () => {
  const { createToolTaskRuntime } = await import('./runtime.ts');
  const host = { t: (k: string) => k, tools: undefined } as unknown as Parameters<typeof createToolTaskRuntime>[0];
  const rt = createToolTaskRuntime(host);
  assert.equal(rt.id, 'tool-task@1');
  assert.equal(rt.available?.(), false);
  const failed: string[] = [];
  rt.mount({} as HTMLElement, {
    act: { id: 'x', runtime: 'tool-task@1' },
    init: null,
    title: '',
    onMessage: () => undefined,
    onFail: c => failed.push(c),
  });
  assert.deepEqual(failed, ['noTools']);
  assert.equal(rt.failText?.('noTools')?.text, 'engine.act.tool.noTools');
});

test('readTask: a Databricks task’s fixed queries travel with its check', () => {
  const t = readTask({
    id: 'orders',
    tool: 'databricks@1',
    environments: ['free-account'],
    goal: 'g',
    steps: [],
    checks: [],
    queries: [{ id: 'n', sql: 'SELECT count(*) AS n FROM main.default.orders', rows: 1 }, 'not a query'],
  });
  assert.ok(t);
  assert.deepEqual(t.queries, [{ id: 'n', sql: 'SELECT count(*) AS n FROM main.default.orders', rows: 1 }]);
  assert.deepEqual(t.environments, ['free-account']);
});

test('on LocalStack the steps that need a real account are watched: out of the score, no hints; in the account they count', async () => {
  const item = {
    ...ITEM,
    steps: [
      { id: 'make', text: 's1', hints: ['h1'], checks: ['bucket'] },
      { id: 'real', text: 's3', hints: ['h4'], checks: ['versioned'], needs: 'real', expected: 'e3' },
    ],
  };
  const task = readTask(item);
  assert.ok(task);
  assert.equal(task.steps[1]?.expected, 'e3');
  assert.deepEqual(watchedSteps(task, 'localstack'), ['real']);
  assert.deepEqual(watchedSteps(task, 'real'), []);
  assert.deepEqual(
    gradedChecks(task, 'localstack').map(c => c.id),
    ['bucket'],
  );
  const seen: string[][] = [];
  const { g, state } = gateway();
  const s = createTaskSession(task, {
    ...g,
    check: req => {
      seen.push(req.assertions.map(a => a.id));
      return g.check(req);
    },
  });
  assert.equal(s.hint(1), null, 'no hint for a watched step');
  state.buckets.push({ name: 'logs', versioning: null });
  const c = await s.check();
  assert.ok(c.ok && c.value.passed && c.value.score === 1, 'the watched step leaves the score');
  assert.deepEqual(seen.at(-1), ['bucket']);
  assert.equal(s.state().step, 2, 'nothing left to do here');
  assert.ok(s.choose('real'));
  assert.deepEqual(s.state().watched, []);
  assert.equal(s.hint(1), 'h4');
});

test('a task whose every step is watched here has nothing to check', async () => {
  const task = readTask({ ...ITEM, steps: [ITEM.steps[2]] });
  assert.ok(task);
  const s = createTaskSession(task, gateway().g);
  const c = await s.check();
  assert.ok(!c.ok && c.error.code === 'input.constraint');
});

test('the last check is kept with the state (T17): its results, the parts not read and when; another place forgets it', async () => {
  const task = readTask(ITEM);
  assert.ok(task);
  const { g, state } = gateway();
  const partialGateway: ToolGateway = {
    ...g,
    check: async req => {
      const r = await g.check(req);
      return r.ok ? ok({ ...r.value, partial: [{ key: 'iam', code: 'tool.denied' }], observedAt: '2026-12-24T09:30:00.000Z' } as never) : r;
    },
  };
  const s = createTaskSession(task, partialGateway, undefined, () => 42);
  state.buckets.push({ name: 'logs', versioning: 'Enabled' });
  const r = await s.check();
  assert.ok(r.ok);
  assert.equal(r.value.at, Date.parse('2026-12-24T09:30:00.000Z'), 'the time the tool was read');
  assert.deepEqual(r.value.partial, [{ key: 'iam', code: 'tool.denied' }]);
  const saved = JSON.parse(JSON.stringify(s.save())) as Record<string, unknown>;
  assert.ok(saved.last, 'kept');
  const again = createTaskSession(task, g, saved);
  const last = again.state().last;
  assert.ok(last && last.passed && last.results.length === 2 && last.at === r.value.at);
  assert.deepEqual(last.partial, [{ key: 'iam', code: 'tool.denied' }]);
  const elsewhere = createTaskSession(task, g, saved);
  elsewhere.choose('real');
  assert.equal(elsewhere.state().last, null, 'a result of LocalStack is not shown for the account');
  assert.equal(createTaskSession(task, g, { ...saved, last: { score: 'x' } }).state().last, null, 'a broken one is dropped');
  // without observedAt: the host's clock
  const plain = createTaskSession(task, g, undefined, () => 7);
  const p = await plain.check();
  assert.ok(p.ok && p.value.at === 7);
});

test('the kept result holds no value read from the learner’s account (review 2 U7): ok, found and the score only', async () => {
  const task = readTask(ITEM);
  assert.ok(task);
  const { g, state } = gateway();
  const s = createTaskSession(task, g);
  state.buckets.push({ name: 'logs', versioning: 'Enabled' });
  const r = await s.check();
  assert.ok(r.ok && r.value.results.some(x => x.got === 'Enabled'), 'this page still shows what it found');
  assert.ok(
    s.state().last?.results.some(x => x.got === 'Enabled'),
    'in memory',
  );
  const saved = JSON.parse(JSON.stringify(s.save())) as { last: { results: Record<string, unknown>[]; score: number } };
  assert.ok(!JSON.stringify(saved).includes('Enabled') && saved.last.results.every(x => !('got' in x)), 'never in the state');
  assert.deepEqual(
    saved.last.results.map(x => [x.id, x.ok, x.found]),
    [
      ['bucket', true, 1],
      ['versioned', true, 1],
    ],
  );
  // a state an older version wrote with `got`: read back without it, so the next save drops it
  const old = { ...saved, last: { ...saved.last, results: saved.last.results.map(x => ({ ...x, got: 'secret-name' })) } };
  const again = createTaskSession(task, g, old);
  assert.ok(again.state().last?.results.every(x => x.got === undefined));
  assert.ok(!JSON.stringify(again.save()).includes('secret-name'));
});

test('a grade from a published pack that is not this copy closes no step and is kept marked (review 2 U6)', async () => {
  const task = readTask(ITEM);
  assert.ok(task);
  const { g, state } = gateway();
  let differs = true;
  const published: ToolGateway = {
    ...g,
    check: async req => {
      const r = await g.check(req);
      return r.ok && differs ? ok({ ...r.value, packDiffers: true } as never) : r;
    },
  };
  const s = createTaskSession(task, published);
  state.buckets.push({ name: 'logs', versioning: 'Enabled' });
  const r = await s.check();
  assert.ok(r.ok && r.value.passed && r.value.packDiffers === true);
  assert.deepEqual(s.state().closed, [], 'the steps are the copy’s: none closes from the other pack’s results');
  const saved = JSON.parse(JSON.stringify(s.save())) as Record<string, unknown>;
  assert.equal(createTaskSession(task, g, saved).state().last?.packDiffers, true, 'the note comes back with the kept result');
  differs = false;
  const same = await s.check();
  assert.ok(same.ok && same.value.packDiffers === undefined);
  assert.deepEqual(s.state().closed, ['make', 'version'], 'the same pack closes the steps again');
});

test('Q2 A of phase 5: the saved file a check read is kept with the last check (in the page only), a malformed one dropped', () => {
  const base = { score: 1, passed: true, detail: '', results: [] };
  const l = lastOf({ ...base, saved: { file: 'mug.blend', at: '2026-12-24T10:00:00Z' } } as never, 5);
  assert.deepEqual(l.saved, { file: 'mug.blend', at: '2026-12-24T10:00:00Z' });
  assert.deepEqual(lastOf({ ...base, saved: { file: 'a.pcapng', problem: 'too-big' } } as never, 5).saved, {
    file: 'a.pcapng',
    problem: 'too-big',
  });
  assert.equal(lastOf({ ...base, saved: { at: 'x' } } as never, 5).saved, undefined);
  assert.deepEqual(lastOf({ ...base, saved: { file: 'm.blend', at: 'not a date', problem: 'nope' } } as never, 5).saved, {
    file: 'm.blend',
  });
});

/* 📦 attaching a subject to a step, then re-planning only that step (attach.ts). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Roadmap } from '../domain/model.ts';
import { createStepAttach, type AttachDeps, type AttachNews } from './attach.ts';

/** a few turns of the microtask queue (the fake plans answer in it) */
const ticks = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
/** the step s, which every test's Roadmap has */
const step = (c: Roadmap): Roadmap['nodes'][string] => {
  const n = c.nodes['s'];
  if (!n) throw new Error('no step s');
  return n;
};

function setup(o: { provider?: string; replan?: boolean; key?: boolean; error?: string } = {}) {
  const c: Roadmap = { id: 'r', provider: o.provider ?? 'auto', nodes: { s: { id: 's', title: 'Step' } }, edges: [] };
  const news: AttachNews[] = [],
    calls: string[] = [];
  let plans: ((v: { queued?: boolean; stale?: string[] }) => void)[] = [];
  const deps: AttachDeps = {
    get: () => c,
    save: () => calls.push('save'),
    assign: (_a, _c, nid, sid) => {
      calls.push(`assign ${nid} ${sid}`);
      if (o.error) return Promise.resolve({ error: o.error });
      const n = c.nodes[nid];
      if (n) {
        n.pack = { id: sid, title: 'Subj', assigned: true };
        if (o.replan) n.replan = true;
      }
      return Promise.resolve({ ok: true, replan: !!o.replan });
    },
    plan: () => {
      calls.push('plan');
      return new Promise(r => plans.push(r));
    },
    detach: (_a, _c, nid) => {
      calls.push('detach ' + nid);
      return {};
    },
    keyReady: () => o.key ?? true,
  };
  const A = createStepAttach(deps, n => news.push(n));
  const answer = async (v: { queued?: boolean; stale?: string[] } = {}): Promise<void> => {
    await ticks();
    const p = plans;
    plans = [];
    for (const r of p) r(v);
    await ticks();
  };
  return { c, news, calls, A, answer };
}

test('attached without a new plan: it teaches the step (quiet: nothing said)', async () => {
  const s = setup();
  assert.equal(await s.A.attach('me', 'r', 's', 'phys'), true);
  assert.deepEqual(s.news, [{ kind: 'teaches', subject: 'Subj', title: 'Step' }]);
  const q = setup();
  await q.A.attach('me', 'r', 's', 'phys', { quiet: true });
  assert.deepEqual(q.news, []);
});

test('a refusal is said and nothing else happens', async () => {
  const s = setup({ error: 'no' });
  assert.equal(await s.A.attach('me', 'r', 's', 'phys'), false);
  assert.deepEqual(s.news, [{ kind: 'error', error: 'no' }]);
});

test('a new plan: by the Claude app, without a key, or here right away', async () => {
  const app = setup({ provider: 'claudeapp', replan: true });
  await app.A.attach('me', 'r', 's', 'phys');
  assert.deepEqual(app.news, [{ kind: 'attachedApp', title: 'Step' }]);
  const nokey = setup({ replan: true, key: false });
  await nokey.A.attach('me', 'r', 's', 'phys');
  assert.deepEqual(nokey.news, [{ kind: 'attachedNoKey', title: 'Step' }]);
  const here = setup({ replan: true });
  await here.A.attach('me', 'r', 's', 'phys');
  assert.equal(here.news[0]?.kind, 'attachedNow');
  step(here.c).replan = undefined;
  await here.answer();
  assert.deepEqual(here.news[1], { kind: 'newPlan', title: 'Step', assigned: true });
  assert.deepEqual(here.calls, ['assign s phys', 'plan', 'save']);
});

test('another subject attached while the step is planned: it is planned again; a stale answer too', async () => {
  const s = setup({ replan: true });
  step(s.c).replan = true;
  void s.A.replanNow('me', 'r', 's');
  void s.A.replanNow('me', 'r', 's'); // while it runs
  await s.answer();
  assert.equal(s.calls.filter(x => x === 'plan').length, 2, 'planned again');
  step(s.c).replan = undefined;
  await s.answer({ stale: ['s'] });
  assert.equal(s.calls.filter(x => x === 'plan').length, 2, 'no request left: it stops');
  assert.equal(s.news.at(-1)?.kind, 'newPlan');
  const q = setup({ replan: true });
  void q.A.replanNow('me', 'r', 's');
  step(q.c).replan = undefined;
  await q.answer({ queued: true });
  assert.deepEqual(q.news, [{ kind: 'appReplans', title: 'Step' }]);
});

test('a failed plan is said; detach re-plans when the step needs it', async () => {
  const s = setup();
  const deps = s.A;
  const failing = createStepAttach(
    {
      get: () => s.c,
      save: () => undefined,
      assign: () => Promise.resolve({}),
      plan: () => Promise.reject(new Error('down')),
      detach: () => ({}),
      keyReady: () => true,
    },
    n => s.news.push(n),
  );
  await failing.replanNow('me', 'r', 's');
  assert.equal(s.news[0]?.kind, 'replanFail');
  const gone = createStepAttach(
    {
      get: () => s.c,
      save: () => undefined,
      assign: () => Promise.resolve({}),
      plan: () => Promise.resolve({ error: 'This Roadmap is no longer here.' }),
      detach: () => ({}),
      keyReady: () => true,
    },
    n => s.news.push(n),
  );
  await gone.replanNow('me', 'r', 's'); // the Roadmap was deleted on another device meanwhile: never "✅ new plan"
  assert.deepEqual(s.news[1], { kind: 'replanFail', title: 'Step', error: 'This Roadmap is no longer here.' });
  s.news.length = 1;
  step(s.c).replan = true;
  assert.equal(deps.detach('me', 'r', 's'), null);
  assert.ok(s.calls.includes('detach s') && s.calls.includes('plan'));
});

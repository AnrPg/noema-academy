import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ProgrammeRun, ProgrammeSources } from '../../../contracts/programme.ts';
import type { ProgrammeWork } from '../../../ports/programme.ts';
import { refreshProgrammeLearning } from './programme.ts';

// The worker's pass over a queue where some tenants fail every time (phase-4 review S1-03): a failure is stamped, so it
// goes after the others and waits the gap; the pass takes batches until nothing is due, so a backlog larger than one batch
// is worked off in one pass, and no failing tenant holds up a healthy one.
const DAY = 86_400_000;
const GAP = 3_600_000;

function fakeWork(tenants: readonly string[], poison: ReadonlySet<string>) {
  const runs = new Map<string, number>();
  const failures = new Map<string, { at: number; n: number }>();
  const sources = (tenantId: string): ProgrammeSources => ({
    tenantId,
    timeZone: 'UTC',
    units: [],
    teachers: [],
    outcomes: [],
    maps: [],
    plans: [],
    assignments: [],
    exams: [],
    syllabus: [],
    voided: [],
    terms: [],
  });
  const work: ProgrammeWork = {
    due(now, everyMs, minGapMs, limit) {
      const after = (t: string): number => Math.max(runs.get(t) ?? -1, failures.get(t)?.at ?? -1);
      return Promise.resolve(
        tenants
          .filter(t => (failures.get(t)?.at ?? -Infinity) <= now - minGapMs)
          .filter(t => !runs.has(t) || (runs.get(t) ?? 0) <= now - everyMs)
          .sort((a, b) => after(a) - after(b) || (a < b ? -1 : 1))
          .slice(0, limit),
      );
    },
    failed(tenantId, now) {
      failures.set(tenantId, { at: now, n: (failures.get(tenantId)?.n ?? 0) + 1 });
      return Promise.resolve();
    },
    sources(tenantId) {
      return poison.has(tenantId) ? Promise.reject(new Error('broken')) : Promise.resolve(sources(tenantId));
    },
    evidence() {
      return Promise.resolve({ answers: [], diagnoses: [], cut: false });
    },
    save(run: ProgrammeRun) {
      runs.set(run.tenantId, run.computedAt);
      failures.delete(run.tenantId);
      return Promise.resolve();
    },
  };
  return { work, runs, failures };
}

test('six tenants that fail every time ahead of a healthy one: one pass still works the healthy one out', async () => {
  const poison = new Set(['tn_a1', 'tn_a2', 'tn_a3', 'tn_a4', 'tn_a5', 'tn_a6']);
  const f = fakeWork([...poison, 'tn_z1'], poison);
  let now = 10 * DAY;
  let n = 0;
  await assert.rejects(refreshProgrammeLearning({ work: f.work, now: () => now, newId: () => `id${String(++n)}`, limit: 5 }), /broken/);
  assert.ok(f.runs.has('tn_z1'), 'the healthy tenant was worked out in the same pass');
  assert.deepEqual([...f.failures.keys()].sort(), [...poison].sort(), 'each failure is stamped');
  // within the gap, the failing tenants are not tried again; after it, they are, and fail again
  now += GAP / 2;
  assert.deepEqual(await refreshProgrammeLearning({ work: f.work, now: () => now, newId: () => `id${String(++n)}`, limit: 5 }), {
    tenants: 0,
    failed: 0,
  });
  now += GAP;
  await assert.rejects(refreshProgrammeLearning({ work: f.work, now: () => now, newId: () => `id${String(++n)}`, limit: 5 }));
  assert.equal(f.failures.get('tn_a1')?.n, 2, 'counted in a row');
});

test('a backlog larger than a batch is worked off in one pass, within its time', async () => {
  const tenants = Array.from({ length: 23 }, (_, i) => `tn_${String(i).padStart(2, '0')}`);
  const f = fakeWork(tenants, new Set());
  let now = 10 * DAY;
  const r = await refreshProgrammeLearning({ work: f.work, now: () => now, newId: () => 'id', limit: 5 });
  assert.deepEqual(r, { tenants: 23, failed: 0 });
  // a pass whose time is up stops between batches
  const g = fakeWork(tenants, new Set());
  const slow: ProgrammeWork = { ...g.work, save: (...a) => ((now += 60_000), g.work.save(...a)) };
  const s = await refreshProgrammeLearning({ work: slow, now: () => now, newId: () => 'id', limit: 5, passMs: 5 * 60_000 });
  assert.equal(s.tenants, 5, 'the batch under way finishes, no new one starts');
});

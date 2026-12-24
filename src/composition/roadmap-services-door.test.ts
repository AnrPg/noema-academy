/* The facades of build/roadmap-services.js (roadmap-services-door.ts, review L-2): an operation that returns a promise loads
   the piece (once), one that answers at once says the piece is not in yet, and after ready() every operation answers. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createImport } from '../features/roadmaps/application/import.ts';
import { createSourcePlan } from '../features/roadmaps/application/source-plan.ts';
import type { ServiceDeps } from '../features/roadmaps/application/services.ts';
import { shareOwnerOps } from '../features/roadmaps/application/share-owner.ts';
import { lazyRoadmapTools, type RoadmapServicesPiece } from './roadmap-services-door.ts';

const deps = { texts: () => undefined, clock: { now: () => 0 } } as unknown as ServiceDeps;

test('the import and From your sources facades: async loads, now needs ready()', async () => {
  let loads = 0;
  const piece: RoadmapServicesPiece = { createImport, createSourcePlan, shareOwnerOps };
  const T = lazyRoadmapTools(() => {
    loads++;
    return Promise.resolve(piece);
  }, deps);
  assert.equal(loads, 0, 'nothing is loaded to make the facades');
  assert.throws(
    () => T.import.parse('A\n  B'),
    (e: unknown) => (e as { code?: string }).code === 'dependency.unavailable' && /roadmap-services\.js/.test(String(e)),
  );
  await assert.rejects(T.sourcePlan.propose('acc', []), /Add some material first/, 'an async operation loads, then runs');
  assert.equal(loads, 1);
  await T.ready();
  assert.equal(loads, 1, 'loaded once');
  const map = '- Algebra\n  - Equations\n- Geometry';
  assert.deepEqual(T.import.parse(map), createImport(deps).parse(map), 'after ready() a call answers at once');
  assert.equal(typeof T.sourcePlan.COURSE_MAX, 'number');
  assert.ok(Object.isFrozen(T.import) && Object.isFrozen(T.sourcePlan));
});

test('a failed load of the piece is said, and the next call tries again (review L2-6)', async () => {
  let loads = 0;
  const piece: RoadmapServicesPiece = { createImport, createSourcePlan, shareOwnerOps };
  const T = lazyRoadmapTools(() => (++loads === 1 ? Promise.reject(new Error('offline')) : Promise.resolve(piece)), deps);
  await assert.rejects(T.ready(), /offline/);
  assert.throws(
    () => T.import.parse('A'),
    (e: unknown) => (e as { code?: string }).code === 'dependency.unavailable',
  );
  await T.ready();
  assert.equal(loads, 2, 'loaded again');
  assert.deepEqual(T.import.parse('- A\n- B'), createImport(deps).parse('- A\n- B'), 'and answers at once');
  await T.ready();
  assert.equal(loads, 2, 'and kept');
});

/// <reference types="node" />
/**
 * The PedagogyPolicyStore and PredictionStore contract (plan LX-PED, docs/adr/064): every adapter passes it, with the same
 * answers as cloud/sql/institutions/035_pedagogy_runtime.sql and the generated policies. `make()` gives a fresh, empty
 * unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PREDICTION_WINDOW_MAX_MS,
  PREDICTION_WINDOW_MS,
  type ClassPrediction,
  type PublishedPolicy,
  type SavedBinding,
} from '../../contracts/pedagogy-runtime.ts';
import type { ClassSpace } from '../../contracts/classroom.ts';
import type { TenancyFactory } from './tenancy.contract.ts';
import { T0, TN, assignmentSchool } from './assignments.contract.ts';

const binding = (term: string, revision: number, by = 'o', over: Partial<SavedBinding> = {}): SavedBinding => ({
  tenantId: TN,
  term,
  rules: ['question_before_reveal'],
  priority: 10,
  coverage: 'executable',
  savedBy: by,
  savedAt: T0 + revision,
  revision,
  ...over,
});
const policy = (version: string, by = 'o'): PublishedPolicy => ({
  tenantId: TN,
  id: `school@${version}`,
  name: 'school',
  version,
  release: '1.0.0',
  bindings: [{ term: 'retrieval-based-learning', rules: ['question_before_reveal'], priority: 10, coverage: 'executable' }],
  coverage: { executable: 1, constraint: 0, rationale: 0, counterexample: 0, pending: 0 },
  complete: true,
  publishedBy: by,
  publishedAt: T0 + 10,
});
const space = (id: string, by: string): ClassSpace => ({
  id,
  tenantId: TN,
  title: `Class ${id}`,
  unitId: null,
  createdBy: by,
  createdAt: T0,
});
// a prediction is recorded at the database's time where there is one (038, S1R2-12), so its lesson is near now
const NOW = Date.now();
const prediction = (id: string, by: string, classId = 'cl_tclass1', at = NOW + 20): ClassPrediction => ({
  id,
  tenantId: TN,
  classId,
  madeBy: by,
  lessonRef: 'lp_week1',
  subject: 'phys-s01',
  item: 'q1',
  predictedBp: 6000,
  from: NOW + 60_000,
  to: NOW + 60_000 + PREDICTION_WINDOW_MS,
  recordedAt: at,
});

export function pedagogyRuntimeContract(name: string, make: TenancyFactory): void {
  describe(`PedagogyPolicyStore and PredictionStore contract: ${name}`, () => {
    test('bindings: managers save, from revision 0, one revision at a time; every member reads; outsiders nothing', async () => {
      const run = await assignmentSchool(make);
      assert.deepEqual(await run('o', tx => tx.policy.bindings(TN)), [], 'none saved yet');
      await assert.rejects(
        run('t', tx => tx.policy.saveBinding(binding('retrieval-based-learning', 1, 't'), 0)),
        'a teacher does not',
      );
      await assert.rejects(
        run('l', tx => tx.policy.saveBinding(binding('retrieval-based-learning', 1, 'l'), 0)),
        'nor a learner',
      );
      await assert.rejects(
        run('o', tx => tx.policy.saveBinding(binding('retrieval-based-learning', 1, 't'), 0)),
        'in their own name only',
      );
      await assert.rejects(
        run('o', tx => tx.policy.saveBinding(binding('retrieval-based-learning', 1, 'o', { rules: ['infer_emotion'] }), 0)),
        'a rule of the law is refused',
      );
      assert.equal(await run('o', tx => tx.policy.saveBinding(binding('retrieval-based-learning', 1), 0)), true);
      assert.equal(await run('o', tx => tx.policy.saveBinding(binding('retrieval-based-learning', 1), 0)), false, 'a second first save');
      const next = binding('retrieval-based-learning', 2, 'o', {
        priority: 5,
        coverage: 'pending',
        rules: [],
        pendingReason: 'not built yet',
      });
      assert.equal(await run('t', tx => tx.policy.saveBinding({ ...next, savedBy: 't' }, 1)), false, 'a teacher changes nothing');
      assert.equal(await run('o', tx => tx.policy.saveBinding(next, 1)), true);
      assert.equal(await run('o', tx => tx.policy.saveBinding({ ...next, revision: 3, priority: 7 }, 1)), false, 'stale');
      await assert.rejects(
        run('o', tx => tx.policy.saveBinding({ ...next, revision: 9 }, 2)),
        'a jump of revisions',
      );
      const read = await run('l', tx => tx.policy.bindings(TN));
      assert.equal(read.length, 1, 'a learner reads the tenant’s bindings');
      assert.deepEqual({ ...read[0], rules: [...(read[0]?.rules ?? [])] }, { ...next, rules: [] });
      await run('o', tx => tx.policy.saveBinding(binding('spaced-repetition', 1), 0));
      assert.deepEqual(
        (await run('t', tx => tx.policy.bindings(TN))).map(b => b.term),
        ['retrieval-based-learning', 'spaced-repetition'],
        'by term',
      );
      assert.deepEqual(await run('x', tx => tx.policy.bindings(TN)), [], 'an outsider reads nothing');
    });

    test('policies: published once by a manager, never changed; every member reads them', async () => {
      const run = await assignmentSchool(make);
      await assert.rejects(
        run('t', tx => tx.policy.publish(policy('1.0.0', 't'))),
        'a teacher does not publish',
      );
      await assert.rejects(
        run('o', tx => tx.policy.publish(policy('1.0.0', 'u'))),
        'in their own name only',
      );
      assert.equal(await run('o', tx => tx.policy.publish(policy('1.0.0'))), true);
      assert.equal(await run('o', tx => tx.policy.publish(policy('1.0.0'))), false, 'the same id again');
      assert.equal(await run('o', tx => tx.policy.publish({ ...policy('1.1.0'), publishedAt: T0 + 11 })), true);
      const seen = await run('m', tx => tx.policy.policies(TN));
      assert.deepEqual(
        seen.map(p => p.id),
        ['school@1.0.0', 'school@1.1.0'],
      );
      assert.deepEqual(seen[0]?.bindings, policy('1.0.0').bindings, 'its bindings as published');
      assert.deepEqual(seen[0].coverage, policy('1.0.0').coverage);
      assert.deepEqual(await run('x', tx => tx.policy.policies(TN)), []);
    });

    test('predictions: a teacher of the class records in their own name; only they read them back', async () => {
      const run = await assignmentSchool(make);
      await assert.rejects(
        run('u', tx => tx.predictions.record(prediction('pr_byuteach1', 'u'))),
        'not a teacher of this class',
      );
      await assert.rejects(
        run('l', tx => tx.predictions.record(prediction('pr_bylearn01', 'l'))),
        'a learner does not',
      );
      await assert.rejects(
        run('o', tx => tx.predictions.record(prediction('pr_byowner01', 'o'))),
        'the owner is no teacher of the class',
      );
      await assert.rejects(
        run('t', tx => tx.predictions.record(prediction('pr_inname001', 'u'))),
        'in their own name only',
      );
      await assert.rejects(
        run('t', tx => tx.predictions.record({ ...prediction('pr_toomuch01', 't'), predictedBp: 10_001 })),
        'bp ≤ 10 000',
      );
      await run('t', tx => tx.predictions.record(prediction('pr_first0001', 't')));
      await run('t', tx => tx.predictions.record({ ...prediction('pr_second001', 't', 'cl_tclass1', NOW + 30), item: 'q2' }));
      // a question of a lesson once per teacher, whoever races (phase-3 review S1-17)
      await assert.rejects(
        run('t', tx => tx.predictions.record(prediction('pr_twice0001', 't', 'cl_tclass1', NOW + 31))),
        'a question of the lesson once',
      );
      await assert.rejects(
        run('t', tx => tx.predictions.record({ ...prediction('pr_late00001', 't'), from: NOW - 3_600_000, item: 'q9' })),
        'made before the lesson, not an hour into it',
      );
      await assert.rejects(
        run('t', tx => tx.predictions.record({ ...prediction('pr_far000001', 't'), from: NOW + 400 * 86_400_000, item: 'q9' })),
        'at most a year ahead (S2-R2-16)',
      );
      await assert.rejects(
        run('t', tx =>
          tx.predictions.record({ ...prediction('pr_wide00001', 't'), to: NOW + 60_000 + PREDICTION_WINDOW_MAX_MS + 1, item: 'q9' }),
        ),
        'a window of at most 30 days (S2-R2-01)',
      );
      await assert.rejects(
        run('t', tx => tx.predictions.record({ ...prediction('pr_back00001', 't'), to: NOW + 60_000, item: 'q9' })),
        'a window ends after its start',
      );
      // the same lesson taught to another class of the teacher's is predicted for it too (S2-R2-02)
      await run('t', tx => tx.classroom.createSpace(space('cl_tclass2', 't')));
      await run('t', tx => tx.predictions.record(prediction('pr_otherc001', 't', 'cl_tclass2', NOW + 31)));
      await assert.rejects(
        run('t', tx => tx.predictions.record(prediction('pr_otherc002', 't', 'cl_tclass2', NOW + 31))),
        'and once there',
      );
      // without a lesson, the same question may be asked again
      await run('t', tx => tx.predictions.record({ ...prediction('pr_nolesn01', 't', 'cl_tclass1', NOW + 32), lessonRef: null }));
      await run('t', tx => tx.predictions.record({ ...prediction('pr_nolesn02', 't', 'cl_tclass1', NOW + 33), lessonRef: null }));
      await run('u', tx => tx.predictions.record(prediction('pr_ofuclass1', 'u', 'cl_uclass1')));
      await assert.rejects(
        run('t', tx => tx.predictions.record(prediction('pr_first0001', 't'))),
        'an id once',
      );
      assert.deepEqual(
        (await run('t', tx => tx.predictions.mine(TN, null, 10))).map(p => p.id),
        ['pr_nolesn02', 'pr_nolesn01', 'pr_otherc001', 'pr_second001', 'pr_first0001'],
        'newest first',
      );
      const latest = await run('t', tx => tx.predictions.mine(TN, null, 1));
      assert.deepEqual(
        latest.map(p => ({ ...p, recordedAt: 0 })),
        [{ ...prediction('pr_nolesn02', 't', 'cl_tclass1', 0), lessonRef: null }],
        'as recorded (the time is the database’s where there is one)',
      );
      assert.deepEqual(await run('t', tx => tx.predictions.mine(TN, 'cl_uclass1', 10)), [], 'one class');
      await run('t', tx => tx.predictions.record({ ...prediction('pr_lesson002', 't', 'cl_tclass1', NOW + 40), lessonRef: 'lp_week2' }));
      assert.deepEqual(
        (await run('t', tx => tx.predictions.mine(TN, null, 10, 'lp_week1'))).map(p => p.id),
        ['pr_otherc001', 'pr_second001', 'pr_first0001'],
        'one lesson',
      );
      assert.deepEqual(
        (await run('t', tx => tx.predictions.mine(TN, 'cl_tclass1', 10, 'lp_week2'))).map(p => p.id),
        ['pr_lesson002'],
        'one class and one lesson',
      );
      assert.deepEqual(await run('o', tx => tx.predictions.mine(TN, null, 10)), [], 'a manager reads none of them');
      assert.deepEqual(
        (await run('u', tx => tx.predictions.mine(TN, null, 10))).map(p => p.id),
        ['pr_ofuclass1'],
        'another teacher reads only their own',
      );
    });
  });
}

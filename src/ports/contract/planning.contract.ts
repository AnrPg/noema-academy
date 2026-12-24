/// <reference types="node" />
/**
 * The LessonPlanStore contract (plan PD2-PLAN, docs/adr/060): every adapter passes it, with the same answers as
 * cloud/sql/institutions/033_lesson_plans.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { LearningOutcome, LessonPlan, OutcomeFramework, OutcomeMap } from '../../contracts/planning.ts';
import type { TenancyFactory } from './tenancy.contract.ts';
import { T0, TN, assignmentSchool } from './assignments.contract.ts';

const outcome = (id: string, by: string, over: Partial<LearningOutcome> = {}): LearningOutcome => ({
  id,
  tenantId: TN,
  frameworkId: null,
  code: null,
  text: 'Explain why a heavier body does not fall faster',
  lang: 'en',
  subject: 'phys',
  taxonomy: 'revised-bloom-taxonomy',
  levels: [
    { dimension: 'cognitive-process', value: 'understand' },
    { dimension: 'knowledge-type', value: 'conceptual' },
  ],
  release: '1.0.0',
  madeBy: by,
  madeAt: T0 + 10,
  ...over,
});
const framework = (id: string, by: string, over: Partial<OutcomeFramework> = {}): OutcomeFramework => ({
  id,
  tenantId: TN,
  name: 'Physics, lower secondary',
  version: '2024',
  source: null,
  hash: 'a'.repeat(64),
  outcomes: 2,
  importedBy: by,
  importedAt: T0 + 20,
  ...over,
});
export const samplePlan = (id: string, by: string, over: Partial<LessonPlan> = {}): LessonPlan => ({
  id,
  tenantId: TN,
  classId: 'cl_tclass1',
  reteachId: null,
  title: 'Falling bodies',
  subject: 'phys',
  release: '1.0.0',
  minutes: 45,
  outcomes: [],
  phases: [
    {
      title: 'Predict',
      minutes: 10,
      text: null,
      outcomes: [],
      items: [{ subject: 'phys', item: 'q1', dims: [{ dimension: 'poe-phase', values: ['predict'] }] }],
    },
  ],
  pedagogy: { terms: { technique: ['predict-observe-explain'] }, template: null, variants: [] },
  status: 'draft',
  aiRef: null,
  madeBy: by,
  madeAt: T0 + 30,
  updatedAt: T0 + 30,
  revision: 1,
  publishedBy: null,
  publishedAt: null,
  ...over,
});

export function planningContract(name: string, make: TenancyFactory): void {
  describe(`LessonPlanStore contract: ${name}`, () => {
    test('teachers and managers define outcomes in their own name; every member reads them; never twice', async () => {
      const run = await assignmentSchool(make);
      await run('t', tx => tx.plans.addOutcome(outcome('lo_tout001', 't')));
      await run('o', tx => tx.plans.addOutcome(outcome('lo_oout001', 'o', { taxonomy: null, levels: [], release: null, madeAt: T0 + 11 })));
      await assert.rejects(
        run('l', tx => tx.plans.addOutcome(outcome('lo_lout001', 'l'))),
        'a learner',
      );
      await assert.rejects(
        run('t', tx => tx.plans.addOutcome(outcome('lo_tout002', 'o'))),
        'in someone else’s name',
      );
      await assert.rejects(
        run('x', tx => tx.plans.addOutcome(outcome('lo_xout001', 'x'))),
        'outside the tenant',
      );
      await assert.rejects(
        run('t', tx => tx.plans.addOutcome(outcome('lo_tout001', 't'))),
        'once',
      );
      await assert.rejects(
        run('t', tx => tx.plans.addOutcome(outcome('lo_tout003', 't', { taxonomy: null, release: null }))),
        'levels need a taxonomy',
      );
      const ids = (rows: readonly LearningOutcome[]) => rows.map(o => o.id);
      assert.deepEqual(ids(await run('l', tx => tx.plans.outcomes(TN, { limit: 10 }))), ['lo_tout001', 'lo_oout001']);
      assert.deepEqual(await run('t', tx => tx.plans.outcomesById(TN, ['lo_tout001', 'lo_nothere'])), [outcome('lo_tout001', 't')]);
      assert.deepEqual(await run('x', tx => tx.plans.outcomes(TN, { limit: 10 })), [], 'not outside the tenant');
      assert.deepEqual(ids(await run('t', tx => tx.plans.outcomes(TN, { subject: 'chem', limit: 10 }))), []);
    });

    test('a manager imports a framework with its outcomes, once per name and version; codes once in it', async () => {
      const run = await assignmentSchool(make);
      const fw = framework('fw_phys2024', 'o');
      const of = (id: string, code: string) => outcome(id, 'o', { frameworkId: fw.id, code });
      await assert.rejects(
        run('t', tx => tx.plans.addFramework(framework('fw_byteach1', 't'), [])),
        'a teacher imports none',
      );
      await assert.rejects(
        run('o', tx => tx.plans.addFramework(fw, [of('lo_fw00001', 'P.1'), of('lo_fw00002', 'P.1')])),
        'a code once in its framework',
      );
      assert.equal(await run('o', tx => tx.plans.framework(TN, fw.name, fw.version)), null, 'nothing of it was kept');
      await run('o', tx => tx.plans.addFramework(fw, [of('lo_fw00001', 'P.1'), of('lo_fw00002', 'P.2')]));
      assert.deepEqual(await run('l', tx => tx.plans.framework(TN, fw.name, fw.version)), fw);
      await assert.rejects(
        run('o', tx => tx.plans.addFramework(framework('fw_phys2025', 'o'), [])),
        'the same name and version again',
      );
      assert.deepEqual(
        (await run('t', tx => tx.plans.outcomes(TN, { frameworkId: fw.id, limit: 10 }))).map(o => o.code),
        ['P.1', 'P.2'],
      );
      const later = framework('fw_chem2024', 'o', { name: 'Chemistry', importedAt: T0 + 30 });
      await run('o', tx => tx.plans.addFramework(later, []));
      assert.deepEqual(await run('l', tx => tx.plans.frameworks(TN)), [later, fw], 'every member reads them, newest first');
      assert.deepEqual(await run('x', tx => tx.plans.frameworks(TN)), [], 'not outside the tenant');
    });

    test('outcomes are mapped to items and aligned to other outcomes, once; the maps are read both ways', async () => {
      const run = await assignmentSchool(make);
      await run('t', tx => tx.plans.addOutcome(outcome('lo_tout001', 't')));
      await run('t', tx => tx.plans.addOutcome(outcome('lo_tout002', 't', { madeAt: T0 + 12 })));
      const item: OutcomeMap = {
        id: 'om_item0001',
        tenantId: TN,
        outcomeId: 'lo_tout001',
        kind: 'item',
        subject: 'phys',
        item: 'q1',
        target: null,
        madeBy: 't',
        madeAt: T0 + 40,
      };
      const align: OutcomeMap = {
        ...item,
        id: 'om_algn0001',
        kind: 'outcome',
        subject: null,
        item: null,
        target: 'lo_tout002',
        madeAt: T0 + 41,
      };
      await run('t', tx => tx.plans.addMap(item));
      await run('t', tx => tx.plans.addMap(align));
      await assert.rejects(
        run('t', tx => tx.plans.addMap({ ...item, id: 'om_item0002' })),
        'once',
      );
      await assert.rejects(
        run('t', tx => tx.plans.addMap({ ...align, id: 'om_self0001', target: 'lo_tout001' })),
        'not to itself',
      );
      await assert.rejects(
        run('t', tx => tx.plans.addMap({ ...item, id: 'om_none0001', outcomeId: 'lo_nothere' })),
        'a known outcome',
      );
      await assert.rejects(
        run('l', tx => tx.plans.addMap({ ...item, id: 'om_lear0001', item: 'q2', madeBy: 'l' })),
        'a learner maps none',
      );
      assert.deepEqual(await run('l', tx => tx.plans.maps(TN, ['lo_tout002'])), [align]);
      assert.deepEqual(await run('t', tx => tx.plans.maps(TN, ['lo_tout001'])), [item, align]);
    });

    test('a plan: made a draft by a teacher of its class; read by its people, and by its learners once published', async () => {
      const run = await assignmentSchool(make);
      await assert.rejects(
        run('u', tx => tx.plans.createPlan(samplePlan('lp_uplan001', 'u'))),
        'another class’s teacher',
      );
      await assert.rejects(
        run('l', tx => tx.plans.createPlan(samplePlan('lp_lplan001', 'l', { classId: null }))),
        'a learner',
      );
      await assert.rejects(
        run('t', tx => tx.plans.createPlan(samplePlan('lp_tplan001', 'o'))),
        'in someone else’s name',
      );
      await assert.rejects(
        run('t', tx => tx.plans.createPlan(samplePlan('lp_tplan002', 't', { reteachId: 'rt_nothere1' }))),
        'a reteaching lesson of its class',
      );
      await run('t', tx => tx.plans.createPlan(samplePlan('lp_tplan001', 't', { status: 'published', revision: 7 })));
      await run('u', tx => tx.plans.createPlan(samplePlan('lp_uown0001', 'u', { classId: null, updatedAt: T0 + 31 })));
      const mine = await run('t', tx => tx.plans.plan('lp_tplan001'));
      assert.deepEqual(mine, samplePlan('lp_tplan001', 't'), 'a draft at revision 1, whatever was asked');
      assert.equal((await run('o', tx => tx.plans.plan('lp_tplan001')))?.id, 'lp_tplan001', 'a manager');
      assert.equal(await run('l', tx => tx.plans.plan('lp_tplan001')), null, 'not its learners while a draft');
      assert.equal(await run('u', tx => tx.plans.plan('lp_tplan001')), null, 'not another class’s teacher');
      assert.equal(await run('t', tx => tx.plans.plan('lp_uown0001')), null, 'a teacher’s own plan is theirs');
      assert.deepEqual(
        (await run('o', tx => tx.plans.plans(TN, { limit: 10 }))).map(p => p.id),
        ['lp_uown0001', 'lp_tplan001'],
      );
      assert.deepEqual(
        (await run('o', tx => tx.plans.plans(TN, { classId: 'cl_tclass1', limit: 10 }))).map(p => p.id),
        ['lp_tplan001'],
      );

      // a draft changes from the revision read; then it is published once and never changes
      const changed = { ...samplePlan('lp_tplan001', 't'), title: 'Falling bodies, again', updatedAt: T0 + 50 };
      assert.equal(await run('l', tx => tx.plans.savePlan(changed, 1)), false, 'not a learner');
      assert.equal(await run('t', tx => tx.plans.savePlan(changed, 2)), false, 'a stale revision');
      assert.equal(await run('t', tx => tx.plans.savePlan({ ...changed, madeBy: 'u' }, 1)), true);
      const saved = await run('t', tx => tx.plans.plan('lp_tplan001'));
      assert.equal(saved?.revision, 2);
      assert.equal(saved.title, 'Falling bodies, again');
      assert.equal(saved.madeBy, 't', 'who made it stays');
      assert.equal(await run('u', tx => tx.plans.publishPlan('lp_tplan001', T0 + 60, 2)), false, 'not another class’s teacher');
      assert.equal(await run('t', tx => tx.plans.publishPlan('lp_tplan001', T0 + 60, 1)), false, 'a stale revision');
      assert.equal(await run('o', tx => tx.plans.publishPlan('lp_tplan001', T0 + 60, 2)), true);
      const published = await run('l', tx => tx.plans.plan('lp_tplan001'));
      assert.equal(published?.status, 'published', 'its learners read it now');
      assert.equal(published.publishedBy, 'o');
      assert.equal(published.publishedAt, T0 + 60);
      assert.equal(published.revision, 3);
      assert.equal(await run('m', tx => tx.plans.plan('lp_tplan001')), null, 'not another class’s learner');
      assert.equal(await run('o', tx => tx.plans.publishPlan('lp_tplan001', T0 + 70, 3)), false, 'once');
      assert.equal(await run('t', tx => tx.plans.savePlan({ ...changed, title: 'Later' }, 3)), false, 'never changed');
    });

    test('what AI wrote into a plan stays named', async () => {
      const run = await assignmentSchool(make);
      await run('t', tx => tx.plans.createPlan(samplePlan('lp_aiplan01', 't', { aiRef: 'corr-ai-1' })));
      await assert.rejects(run('t', tx => tx.plans.savePlan(samplePlan('lp_aiplan01', 't', { aiRef: null }), 1)));
      assert.equal((await run('t', tx => tx.plans.plan('lp_aiplan01')))?.aiRef, 'corr-ai-1');
    });

    test('an AI draft: publishing it names the person and settles the review item its drafting call left', async () => {
      const run = await assignmentSchool(make);
      const ref = 'corr_plandraft1';
      await run('t', tx => tx.plans.createPlan(samplePlan('lp_aidraft01', 't', { aiRef: ref })));
      await run('t', tx =>
        tx.oversight.enqueue({
          id: 'ov_plandraft1',
          tenantId: TN,
          kind: 'review',
          operation: 'plan.draft_with_ai',
          inputHash: 'c'.repeat(64),
          requestedBy: 't',
          status: 'pending',
          decidedBy: null,
          createdAt: T0,
          decidedAt: null,
          resultRef: ref,
        }),
      );
      assert.deepEqual(
        (await run('o', tx => tx.oversight.pending(TN))).map(i => i.id),
        ['ov_plandraft1'],
      );
      assert.equal(await run('t', tx => tx.plans.publishPlan('lp_aidraft01', T0 + 50, 1)), true);
      assert.equal((await run('t', tx => tx.plans.plan('lp_aidraft01')))?.publishedBy, 't');
      assert.deepEqual(await run('o', tx => tx.oversight.pending(TN)), [], 'the review item is settled');
    });
  });
}

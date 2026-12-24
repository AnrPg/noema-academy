/// <reference types="node" />
/**
 * The LessonPlanStore contract (plan PD2-PLAN, docs/adr/060): every adapter passes it, with the same answers as
 * cloud/sql/institutions/033_lesson_plans.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { draftRefOf } from '../../contracts/planning.ts';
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
  aiRejected: false,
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
      await assert.rejects(
        run('t', tx => tx.plans.addOutcome(outcome('lo_tfw0001', 't', { frameworkId: fw.id, code: 'P.9' }))),
        'a teacher adds no outcome to a framework (S1-09)',
      );
      await assert.rejects(
        run('o', tx => tx.plans.addOutcome(of('lo_ofw0001', 'P.9'))),
        'nor a manager, after its import (S1-09)',
      );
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
      // the time is the database's own clock in Postgres (038), never earlier than the API's
      assert.ok((published.publishedAt ?? 0) >= T0 + 60);
      assert.equal(published.revision, 3);
      assert.equal(await run('m', tx => tx.plans.plan('lp_tplan001')), null, 'not another class’s learner');
      assert.equal(await run('o', tx => tx.plans.publishPlan('lp_tplan001', T0 + 70, 3)), false, 'once');
      assert.equal(await run('t', tx => tx.plans.savePlan({ ...changed, title: 'Later' }, 3)), false, 'never changed');
    });

    test('what AI wrote into a plan stays named, by its own ref only (S1-02)', async () => {
      const run = await assignmentSchool(make);
      await assert.rejects(
        run('t', tx => tx.plans.createPlan(samplePlan('lp_aiplan02', 't', { aiRef: 'corr-ai-1' }))),
        'never a call’s ref',
      );
      await assert.rejects(
        run('t', tx => tx.plans.createPlan(samplePlan('lp_aiplan02', 't', { aiRef: draftRefOf('lp_aiplan01') }))),
        'nor another plan’s',
      );
      await run('t', tx => tx.plans.createPlan(samplePlan('lp_aiplan01', 't', { aiRef: draftRefOf('lp_aiplan01') })));
      await assert.rejects(run('t', tx => tx.plans.savePlan(samplePlan('lp_aiplan01', 't', { aiRef: null }), 1)));
      assert.equal((await run('t', tx => tx.plans.plan('lp_aiplan01')))?.aiRef, 'plan:lp_aiplan01');
      // a person's plan an agent writes into is marked with its own ref
      await run('t', tx => tx.plans.createPlan(samplePlan('lp_aiplan03', 't')));
      await assert.rejects(run('t', tx => tx.plans.savePlan(samplePlan('lp_aiplan03', 't', { aiRef: 'plan:lp_aiplan01' }), 1)));
      assert.equal(await run('t', tx => tx.plans.savePlan(samplePlan('lp_aiplan03', 't', { aiRef: draftRefOf('lp_aiplan03') }), 1)), true);
    });

    const review = (id: string, ref: string, operation = 'plan.draft_with_ai', by = 't') => ({
      id,
      tenantId: TN,
      kind: 'review' as const,
      operation,
      inputHash: id
        .slice(-1)
        .repeat(64)
        .replace(/[^0-9a-f]/g, 'c'),
      requestedBy: by,
      status: 'pending' as const,
      decidedBy: null,
      createdAt: T0,
      decidedAt: null,
      resultRef: ref,
    });

    test('an AI draft: publishing it names the person and settles its own review item, and only that one (S1-02)', async () => {
      const run = await assignmentSchool(make);
      const ref = draftRefOf('lp_aidraft01');
      await run('t', tx => tx.plans.createPlan(samplePlan('lp_aidraft01', 't', { aiRef: ref })));
      await run('t', tx => tx.oversight.enqueue(review('ov_plandraft1', ref)));
      // another operation's item that names the same text is never this draft's
      await run('t', tx => tx.oversight.enqueue(review('ov_assigndr1', ref, 'assign.draft_from_lesson')));
      assert.deepEqual((await run('o', tx => tx.oversight.pending(TN))).map(i => i.id).sort(), ['ov_assigndr1', 'ov_plandraft1']);
      assert.equal(await run('t', tx => tx.plans.publishPlan('lp_aidraft01', T0 + 50, 1)), true);
      assert.equal((await run('t', tx => tx.plans.plan('lp_aidraft01')))?.publishedBy, 't');
      assert.deepEqual(
        (await run('o', tx => tx.oversight.pending(TN))).map(i => i.id),
        ['ov_assigndr1'],
        'its own review item is settled, nothing else',
      );
    });

    test('a manager’s rejection of an AI draft’s review stops it: never published (S1-03)', async () => {
      const run = await assignmentSchool(make);
      const ref = draftRefOf('lp_airejct01');
      await run('t', tx => tx.plans.createPlan(samplePlan('lp_airejct01', 't', { aiRef: ref })));
      await run('t', tx => tx.oversight.enqueue(review('ov_planrejct1', ref)));
      assert.equal(await run('o', tx => tx.oversight.decide(TN, 'ov_planrejct1', 'rejected', T0 + 40)), true);
      const marked = await run('t', tx => tx.plans.plan('lp_airejct01'));
      assert.equal(marked?.aiRejected, true, 'the draft says so');
      assert.equal(marked.revision, 1);
      await assert.rejects(
        run('t', tx => tx.plans.publishPlan('lp_airejct01', T0 + 50, 1)),
        'and is never published',
      );
      assert.equal((await run('t', tx => tx.plans.plan('lp_airejct01')))?.status, 'draft');
      await run('t', tx => tx.plans.savePlan({ ...samplePlan('lp_airejct01', 't', { aiRef: ref }), aiRejected: false }, 1));
      assert.equal((await run('t', tx => tx.plans.plan('lp_airejct01')))?.aiRejected, true, 'an edit never takes the rejection off');
    });

    test('a draft is discarded once: it leaves the lists, its review item is rejected by that person (S1-11)', async () => {
      const run = await assignmentSchool(make);
      const ref = draftRefOf('lp_aidisc001');
      await run('t', tx => tx.plans.createPlan(samplePlan('lp_aidisc001', 't', { aiRef: ref })));
      await run('t', tx => tx.oversight.enqueue(review('ov_plandisc1', ref)));
      assert.equal(await run('l', tx => tx.plans.discardPlan('lp_aidisc001', T0 + 50, 1)), false, 'not a learner');
      assert.equal(await run('t', tx => tx.plans.discardPlan('lp_aidisc001', T0 + 50, 2)), false, 'a stale revision');
      assert.equal(await run('t', tx => tx.plans.discardPlan('lp_aidisc001', T0 + 50, 1)), true);
      const gone = await run('t', tx => tx.plans.plan('lp_aidisc001'));
      assert.equal(gone?.status, 'discarded');
      assert.equal(gone.revision, 2);
      assert.deepEqual(await run('o', tx => tx.oversight.pending(TN)), [], 'its review item is settled');
      assert.deepEqual(await run('o', tx => tx.plans.plans(TN, { limit: 10 })), [], 'it leaves the lists');
      assert.deepEqual(
        (await run('o', tx => tx.plans.plans(TN, { status: 'discarded', limit: 10 }))).map(p => p.id),
        ['lp_aidisc001'],
        'unless asked for',
      );
      assert.equal(await run('t', tx => tx.plans.publishPlan('lp_aidisc001', T0 + 60, 2)), false, 'never published');
      assert.equal(await run('t', tx => tx.plans.discardPlan('lp_aidisc001', T0 + 60, 2)), false, 'discarded once');
      assert.equal(await run('l', tx => tx.plans.plan('lp_aidisc001')), null, 'its learners never read it');
    });

    test('a class’s plan is changed by those who teach the class now; its author only while they do (S1-10)', async () => {
      const run = await assignmentSchool(make);
      // u, an admin for a while, drafts a plan for t's class; once u is a teacher of another class only, it is not theirs
      await run('o', tx => tx.tenancy.setRoles(TN, 'u', ['admin', 'teacher'], T0 + 2));
      await run('u', tx => tx.plans.createPlan(samplePlan('lp_s110aaa1', 'u')));
      await run('o', tx => tx.tenancy.setRoles(TN, 'u', ['teacher'], T0 + 3));
      await run('u', tx => tx.plans.createPlan(samplePlan('lp_s110bbb1', 'u', { classId: null })));
      assert.equal(await run('u', tx => tx.plans.savePlan(samplePlan('lp_s110aaa1', 'u'), 1)), false, 'its author, no longer teaching it');
      assert.equal(await run('u', tx => tx.plans.publishPlan('lp_s110aaa1', T0 + 50, 1)), false, 'nor publishes it');
      assert.equal(await run('t', tx => tx.plans.savePlan(samplePlan('lp_s110aaa1', 'u', { title: 'By t' }), 1)), true, 'a teacher of it');
      assert.equal(await run('u', tx => tx.plans.publishPlan('lp_s110bbb1', T0 + 50, 1)), true, 'a plan for no class: its author');
    });
  });
}

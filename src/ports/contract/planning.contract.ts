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
import type { OutcomeKey } from '../planning.ts';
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
  archivedAt: null,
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

    test('outcomes and plans a page at a time: after a row, in the list’s order, ties broken by id (S1-06)', async () => {
      const run = await assignmentSchool(make);
      const fw = framework('fw_page2024', 'o', { outcomes: 5 });
      await run('o', tx =>
        tx.plans.addFramework(
          fw,
          ['B.2', 'A.1', 'B.10', 'A.2', 'C.1'].map((code, i) =>
            outcome(`lo_fwpage0${String(i)}`, 'o', { frameworkId: fw.id, code, madeAt: T0 + 20 }),
          ),
        ),
      );
      for (const [id, at] of [
        ['lo_own00002', T0 + 12],
        ['lo_own00001', T0 + 12],
        ['lo_own00003', T0 + 11],
      ] as const)
        await run('t', tx => tx.plans.addOutcome(outcome(id, 't', { madeAt: at })));
      const all = (await run('t', tx => tx.plans.outcomes(TN, { limit: 100 }))).map(o => o.id);
      assert.equal(all.length, 8);
      const paged: string[] = [];
      let after: OutcomeKey | undefined;
      for (;;) {
        const page = await run('t', tx => tx.plans.outcomes(TN, { limit: 3, ...(after ? { after } : {}) }));
        paged.push(...page.map(o => o.id));
        const last = page.at(-1);
        if (page.length < 3 || !last) break;
        after = { frameworkId: last.frameworkId ?? '', code: last.code ?? '', madeAt: last.madeAt, id: last.id };
      }
      assert.deepEqual(paged, all, 'the pages together are the list, each row once');
      assert.deepEqual(all.slice(0, 3), ['lo_own00003', 'lo_own00001', 'lo_own00002'], 'no framework first, then by made, then by id');
      for (const [id, at] of [
        ['lp_page0001', T0 + 40],
        ['lp_page0002', T0 + 41],
        ['lp_page0003', T0 + 41],
        ['lp_page0004', T0 + 39],
        ['lp_page0005', T0 + 41],
      ] as const)
        await run('t', tx => tx.plans.createPlan(samplePlan(id, 't', { madeAt: at, updatedAt: at })));
      const plans = (await run('t', tx => tx.plans.plans(TN, { limit: 100 }))).map(p => p.id);
      assert.deepEqual(
        plans,
        ['lp_page0002', 'lp_page0003', 'lp_page0005', 'lp_page0001', 'lp_page0004'],
        'the newest change first, ties by id',
      );
      const first = await run('t', tx => tx.plans.plans(TN, { limit: 2 }));
      const k = first.at(-1);
      assert.ok(k);
      assert.deepEqual(
        (await run('t', tx => tx.plans.plans(TN, { limit: 2, after: { updatedAt: k.updatedAt, id: k.id } }))).map(p => p.id),
        ['lp_page0005', 'lp_page0001'],
        'the next page starts after the last row, also inside a tie',
      );
    });

    test('coverage is counted by the store: plans the person reads, per outcome, published and drafts (S1-13)', async () => {
      const run = await assignmentSchool(make);
      await run('t', tx => tx.plans.addOutcome(outcome('lo_cov00001', 't')));
      await run('t', tx => tx.plans.addOutcome(outcome('lo_cov00002', 't', { madeAt: T0 + 11 })));
      const serving = (id: string, at: number, outcomes: string[]) =>
        samplePlan(id, 't', { outcomes, madeAt: at, updatedAt: at, phases: [] });
      await run('t', tx => tx.plans.createPlan(serving('lp_cov00001', T0 + 40, ['lo_cov00001', 'lo_cov00002'])));
      await run('t', tx => tx.plans.createPlan(serving('lp_cov00002', T0 + 41, ['lo_cov00001'])));
      await run('t', tx => tx.plans.publishPlan('lp_cov00001', T0 + 60, 1));
      const counted = async (who: string, q: { classId?: string } = {}) =>
        Object.fromEntries(
          (await run(who, tx => tx.plans.coverage(TN, ['lo_cov00001', 'lo_cov00002', 'lo_nothere1'], q))).map(c => [
            c.outcomeId,
            `${String(c.published)}/${String(c.drafts)}`,
          ]),
        );
      assert.deepEqual(await counted('t'), { lo_cov00001: '1/1', lo_cov00002: '1/0' });
      assert.deepEqual(await counted('t', { classId: 'cl_other01' }), {}, 'another class’s plans only');
      assert.deepEqual(await counted('l'), { lo_cov00001: '1/0', lo_cov00002: '1/0' }, 'a learner of the class counts the published ones');
      assert.deepEqual(await counted('x'), {}, 'an outsider counts none');
      assert.deepEqual(await run('t', tx => tx.plans.coverage(TN, [], {})), []);
    });

    test('the items placed in a published plan’s phases are found by the store, for the plans the person reads (S2-13)', async () => {
      const run = await assignmentSchool(make);
      await run('t', tx => tx.plans.createPlan(samplePlan('lp_plc00001', 't', { madeAt: T0 + 40, updatedAt: T0 + 40 })));
      const asked = [
        { subject: 'phys', item: 'q1' },
        { subject: 'phys', item: 'q2' },
        { subject: 'chem', item: 'q1' },
      ];
      const found = async (who: string, q: { classId?: string } = {}) =>
        (await run(who, tx => tx.plans.placed(TN, asked, q))).map(i => `${i.subject}/${i.item}`).sort();
      assert.deepEqual(await found('t'), [], 'a draft places nothing');
      await run('t', tx => tx.plans.publishPlan('lp_plc00001', T0 + 60, 1));
      assert.deepEqual(await found('t'), ['phys/q1'], 'the item a published plan’s phase places, once');
      assert.deepEqual(await found('t', { classId: 'cl_other01' }), [], 'another class’s plans only');
      assert.deepEqual(await found('l'), ['phys/q1'], 'a learner of the class reads the published plan');
      assert.deepEqual(await found('x'), [], 'an outsider finds none');
      assert.deepEqual(await run('t', tx => tx.plans.placed(TN, [], {})), []);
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
      // "Mine": the plans a person made, chosen by the store (round 3 S2-3-05)
      assert.deepEqual(
        (await run('o', tx => tx.plans.plans(TN, { madeBy: 'u', limit: 10 }))).map(p => p.id),
        ['lp_uown0001'],
      );
      assert.deepEqual(
        (await run('o', tx => tx.plans.plans(TN, { madeBy: 'o', limit: 10 }))).map(p => p.id),
        [],
        'none of the manager’s',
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
      // another operation's item that names the same text is never this draft's: it names no assignment of its requester
      await assert.rejects(run('t', tx => tx.oversight.enqueue(review('ov_assigndr1', ref, 'assign.draft_from_lesson'))));
      assert.deepEqual((await run('o', tx => tx.oversight.pending(TN))).map(i => i.id).sort(), ['ov_plandraft1']);
      assert.equal(await run('t', tx => tx.plans.publishPlan('lp_aidraft01', T0 + 50, 1)), true);
      assert.equal((await run('t', tx => tx.plans.plan('lp_aidraft01')))?.publishedBy, 't');
      assert.deepEqual(await run('o', tx => tx.oversight.pending(TN)), [], 'its own review item is settled');
    });

    test('a review item names a draft its requester made: another teacher cannot forge one for it (S1R2-02)', async () => {
      const run = await assignmentSchool(make);
      const ref = draftRefOf('lp_aiforge01');
      await run('t', tx => tx.plans.createPlan(samplePlan('lp_aiforge01', 't', { aiRef: ref })));
      await assert.rejects(
        run('u', tx => tx.oversight.enqueue(review('ov_forged001', ref, 'plan.draft_with_ai', 'u'))),
        'a co-teacher queues no review item naming another teacher’s draft',
      );
      await assert.rejects(
        run('t', tx => tx.oversight.enqueue(review('ov_forged002', draftRefOf('lp_nosuch001')))),
        'nor one naming no draft',
      );
      await run('t', tx => tx.oversight.enqueue(review('ov_realitem1', ref)));
      assert.deepEqual(
        (await run('o', tx => tx.oversight.pending(TN))).map(i => i.id),
        ['ov_realitem1'],
      );
      assert.equal(await run('t', tx => tx.plans.publishPlan('lp_aiforge01', T0 + 50, 1)), true);
      assert.deepEqual(await run('o', tx => tx.oversight.pending(TN)), [], 'publishing settles the real item');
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

    test('a draft or a published plan is archived and unarchived; nothing else changes; out of the lists and counts (S3-05)', async () => {
      const run = await assignmentSchool(make);
      await run('t', tx => tx.plans.createPlan(samplePlan('lp_arch0001', 't', { outcomes: ['lo_none001'] })));
      await run('t', tx => tx.plans.createPlan(samplePlan('lp_arch0002', 't', { outcomes: ['lo_none001'] })));
      assert.equal(await run('t', tx => tx.plans.publishPlan('lp_arch0002', T0 + 40, 1)), true);
      assert.equal(await run('l', tx => tx.plans.setArchived('lp_arch0002', T0 + 50)), false, 'not a learner');
      assert.equal(await run('t', tx => tx.plans.setArchived('lp_arch0001', T0 + 50)), true, 'a draft');
      assert.equal(await run('t', tx => tx.plans.setArchived('lp_arch0002', T0 + 50)), true, 'a published plan');
      assert.equal(await run('t', tx => tx.plans.setArchived('lp_arch0002', T0 + 60)), false, 'archived once');
      const a = await run('t', tx => tx.plans.plan('lp_arch0001'));
      const b = await run('t', tx => tx.plans.plan('lp_arch0002'));
      assert.equal(a?.archivedAt, T0 + 50);
      assert.equal(a.revision, 1, 'its revision stays');
      assert.equal(a.updatedAt, T0 + 30, 'and its last change');
      assert.equal(b?.status, 'published', 'a published plan stays published');
      assert.equal(b.revision, 2);
      assert.deepEqual(await run('t', tx => tx.plans.plans(TN, { limit: 10 })), [], 'out of the default list');
      assert.deepEqual(
        (await run('t', tx => tx.plans.plans(TN, { archived: true, limit: 10 }))).map(p => p.id).sort(),
        ['lp_arch0001', 'lp_arch0002'],
        'under Archived',
      );
      // archiving is tidying: a published plan was taught, so it still covers its outcomes and places its items; an
      // archived draft counts nowhere (round 3 S2-3-09)
      assert.deepEqual(
        await run('t', tx => tx.plans.coverage(TN, ['lo_none001'], {})),
        [{ outcomeId: 'lo_none001', published: 1, drafts: 0 }],
        'the archived published plan still covers, the archived draft does not',
      );
      assert.deepEqual(
        await run('t', tx => tx.plans.placed(TN, [{ subject: 'phys', item: 'q1' }], {})),
        [{ subject: 'phys', item: 'q1' }],
        'its items stay placed',
      );
      // a learner's list: archived or not (round 3 S1R3-07)
      assert.deepEqual(
        (await run('l', tx => tx.plans.plans(TN, { status: 'published', archived: null, limit: 10 }))).map(p => p.id),
        ['lp_arch0002'],
        'archived or not, for the learners',
      );
      assert.deepEqual(
        (await run('t', tx => tx.plans.plans(TN, { archived: null, limit: 10 }))).map(p => p.id).sort(),
        ['lp_arch0001', 'lp_arch0002'],
        'both',
      );
      assert.equal(
        await run('t', tx => tx.plans.savePlan(samplePlan('lp_arch0001', 't', { title: 'x' }), 1)),
        false,
        'an archived draft does not change',
      );
      assert.equal(await run('t', tx => tx.plans.publishPlan('lp_arch0001', T0 + 70, 1)), false, 'nor is published');
      assert.equal(await run('t', tx => tx.plans.setArchived('lp_arch0001', null)), true, 'unarchived');
      assert.equal(await run('t', tx => tx.plans.setArchived('lp_arch0001', null)), false, 'once');
      assert.deepEqual(
        (await run('t', tx => tx.plans.plans(TN, { limit: 10 }))).map(p => p.id),
        ['lp_arch0001'],
        'back in the list',
      );
      assert.equal(
        await run('t', tx => tx.plans.savePlan(samplePlan('lp_arch0001', 't', { title: 'Back' }), 1)),
        true,
        'and changes again',
      );
      await run('t', tx => tx.plans.createPlan(samplePlan('lp_arch0003', 't')));
      assert.equal(await run('t', tx => tx.plans.discardPlan('lp_arch0003', T0 + 80, 1)), true);
      assert.equal(await run('t', tx => tx.plans.setArchived('lp_arch0003', T0 + 90)), false, 'a discarded plan is not archived');
    });

    test('a draft never published is deleted from the revision read; its review item is rejected; a published plan is not (S3-05)', async () => {
      const run = await assignmentSchool(make);
      const ref = draftRefOf('lp_aidel0001');
      await run('t', tx => tx.plans.createPlan(samplePlan('lp_aidel0001', 't', { aiRef: ref })));
      await run('t', tx => tx.oversight.enqueue(review('ov_plandel01', ref)));
      assert.equal(await run('l', tx => tx.plans.deletePlan('lp_aidel0001', T0 + 50, 1)), false, 'not a learner');
      assert.equal(await run('t', tx => tx.plans.deletePlan('lp_aidel0001', T0 + 50, 2)), false, 'a stale revision');
      assert.equal(await run('t', tx => tx.plans.deletePlan('lp_aidel0001', T0 + 50, 1)), true);
      assert.equal(await run('o', tx => tx.plans.plan('lp_aidel0001')), null, 'gone');
      assert.deepEqual(await run('o', tx => tx.oversight.pending(TN)), [], 'its review item is settled');
      assert.equal(await run('t', tx => tx.plans.deletePlan('lp_aidel0001', T0 + 60, 1)), false, 'deleted once');
      await run('t', tx => tx.plans.createPlan(samplePlan('lp_pubdel001', 't')));
      assert.equal(await run('t', tx => tx.plans.publishPlan('lp_pubdel001', T0 + 40, 1)), true);
      assert.equal(await run('o', tx => tx.plans.deletePlan('lp_pubdel001', T0 + 50, 2)), false, 'a published plan is never deleted');
      assert.equal((await run('o', tx => tx.plans.plan('lp_pubdel001')))?.status, 'published');
      await run('t', tx => tx.plans.createPlan(samplePlan('lp_archdel01', 't')));
      assert.equal(await run('t', tx => tx.plans.setArchived('lp_archdel01', T0 + 50)), true);
      assert.equal(await run('t', tx => tx.plans.deletePlan('lp_archdel01', T0 + 60, 1)), true, 'an archived draft is deleted too');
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

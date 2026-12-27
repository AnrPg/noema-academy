/// <reference types="node" />
/**
 * The TeacherReflectionStore contract (plan TD1-SIM, docs/adr/099): every adapter passes it, with the same answers as
 * cloud/sql/institutions/061_tdev_reflection.sql and the generated policies. A teacher's reflections and their advisor's
 * suggestions are theirs alone (no other teacher, no manager, not the owner reads them); one reflection per lesson per
 * teacher, recorded again with its revision; one suggestion per week, its outcome written once. `make()` gives a fresh,
 * empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AdvisorSuggestion, Reflection } from '../../contracts/tdev-reflection.ts';
import type { Role } from '../../contracts/tenancy.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2027, 2, 1, 9);
const TN = 'tn_refl001';

async function school(make: TenancyFactory) {
  const run = await make();
  const s = sampleTenant(TN, 'o');
  await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
  const members: [string, Role][] = [
    ['t', 'teacher'],
    ['u', 'teacher'],
    ['h', 'admin'],
    ['l', 'learner'],
  ];
  for (const [personId, role] of members)
    await run('o', tx =>
      tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
    );
  return run;
}

const reflection = (id: string, by: string, over: Partial<Reflection> = {}): Reflection => ({
  id,
  tenantId: TN,
  personId: by,
  classId: 'cl_refl0001',
  lessonId: 'al_refl0001',
  planId: 'lp_refl0001',
  taughtAt: T0,
  subject: 'phys',
  terms: ['retrieval-warm-up'],
  went: 'partly',
  next: 'adjust',
  note: 'The warm-up ran long.',
  createdAt: T0 + 60_000,
  updatedAt: T0 + 60_000,
  revision: 1,
  ...over,
});

const advice = (id: string, by: string, week: string, over: Partial<AdvisorSuggestion> = {}): AdvisorSuggestion => ({
  id,
  tenantId: TN,
  personId: by,
  week,
  weekStart: T0,
  pattern: 'plans_without_retrieval',
  term: 'testing-effect-retrieval-practice',
  axis: 'principle',
  scenarioId: 'retrieval-warm-up',
  evidence: { size: 3, classes: 1 },
  evidenceIds: ['lp_refl0001'],
  engineVersion: 'advisor@1.0.0',
  decision: {
    id: 'dr_20270301000000000_abcdefabcdef',
    agent: { id: 'advisor', version: '1.0.0' },
    policy: 'noema-teacher-development@1.0.0',
    rollout: 'observe_only',
    power: 'inform',
    status: 'observed',
    checks: [{ rule: 'rollout', passed: false }],
    seed: '0123456789abcdef',
    considered: ['plans_without_retrieval'],
    outcome: { measure: 'technique_taken_up', due: '2027-03-15' },
  },
  outcome: null,
  createdAt: T0,
  ...over,
});

export function reflectionContract(name: string, make: TenancyFactory): void {
  describe(`TeacherReflectionStore contract: ${name}`, () => {
    test('a reflection is its teacher’s alone, once per lesson, recorded again with its revision', async () => {
      const run = await school(make);
      assert.equal(await run('t', tx => tx.reflect.saveReflection(reflection('rf_refl0001', 't'), 0)), true);
      assert.equal(
        await run('t', tx => tx.reflect.saveReflection(reflection('rf_refl0002', 't'), 0)),
        false,
        'one reflection per lesson per teacher: a second first save is told, not an error (review R1-11)',
      );
      assert.equal(await run('t', tx => tx.reflect.reflection('rf_refl0002')), null, 'and keeps nothing');
      assert.equal(
        await run('u', tx => tx.reflect.saveReflection(reflection('rf_refl0003', 'u'), 0)),
        true,
        'another teacher has their own',
      );
      await assert.rejects(
        run('t', tx => tx.reflect.saveReflection(reflection('rf_refl0004', 'u', { lessonId: 'al_refl0002' }), 0)),
        'never in another’s name',
      );
      await assert.rejects(
        run('l', tx => tx.reflect.saveReflection(reflection('rf_refl0005', 'l', { lessonId: 'al_refl0003' }), 0)),
        'a learner does not reflect here',
      );
      // a plan taught without a lesson: one per plan
      assert.equal(
        await run('t', tx =>
          tx.reflect.saveReflection(reflection('rf_refl0006', 't', { lessonId: null, classId: null, taughtAt: T0 + 5 }), 0),
        ),
        true,
      );
      assert.equal(
        await run('t', tx => tx.reflect.saveReflection(reflection('rf_refl0007', 't', { lessonId: null, classId: null }), 0)),
        false,
        'one reflection per plan taught without a lesson',
      );
      const got = await run('t', tx => tx.reflect.reflection('rf_refl0001'));
      assert.equal(got?.note, 'The warm-up ran long.');
      assert.deepEqual(got.terms, ['retrieval-warm-up']);
      for (const p of ['u', 'o', 'h', 'l'])
        assert.equal(await run(p, tx => tx.reflect.reflection('rf_refl0001')), null, `${p} does not read it`);
      assert.equal((await run('t', tx => tx.reflect.reflectionOn(TN, 'al_refl0001', null)))?.id, 'rf_refl0001');
      assert.equal((await run('t', tx => tx.reflect.reflectionOn(TN, null, 'lp_refl0001')))?.id, 'rf_refl0006');
      assert.equal((await run('u', tx => tx.reflect.reflectionOn(TN, 'al_refl0001', null)))?.id, 'rf_refl0003');
      assert.equal(await run('h', tx => tx.reflect.reflectionOn(TN, 'al_refl0001', null)), null);

      const again = reflection('rf_refl0001', 't', { went: 'as_planned', next: 'keep', note: null, updatedAt: T0 + 9, revision: 2 });
      assert.equal(await run('t', tx => tx.reflect.saveReflection(again, 1)), true);
      assert.equal(await run('t', tx => tx.reflect.saveReflection({ ...again, revision: 3 }, 1)), false, 'a stale revision');
      assert.equal(await run('o', tx => tx.reflect.saveReflection({ ...again, revision: 3 }, 2)), false, 'another’s looks absent');
      await assert.rejects(
        run('t', tx => tx.reflect.saveReflection({ ...again, lessonId: 'al_refl0009', revision: 3 }, 2)),
        'it keeps its lesson',
      );
      await assert.rejects(
        run('t', tx => tx.reflect.saveReflection({ ...again, revision: 4 }, 2)),
        'the revision moves on by exactly one',
      );
      await assert.rejects(
        run('t', tx => tx.reflect.saveReflection({ ...again, note: 'x'.repeat(501), revision: 3 }, 2)),
        'a note has at most 500 characters',
      );
      const now = await run('t', tx => tx.reflect.reflection('rf_refl0001'));
      assert.equal(now?.went, 'as_planned');
      assert.equal(now.note, null);
      assert.equal(now.revision, 2);
      assert.deepEqual(
        (await run('t', tx => tx.reflect.reflections(TN, { limit: 10 }))).map(r => r.id),
        ['rf_refl0006', 'rf_refl0001'],
        'the latest taught first',
      );
      assert.deepEqual(
        (await run('t', tx => tx.reflect.reflections(TN, { from: T0 + 1, limit: 10 }))).map(r => r.id),
        ['rf_refl0006'],
      );
      assert.deepEqual(
        (await run('t', tx => tx.reflect.reflections(TN, { to: T0 + 1, limit: 10 }))).map(r => r.id),
        ['rf_refl0001'],
      );
      for (const p of ['o', 'h']) assert.deepEqual(await run(p, tx => tx.reflect.reflections(TN, { limit: 10 })), [], `${p} reads none`);
    });

    test('a suggestion: one per week, its teacher’s alone, its outcome written once', async () => {
      const run = await school(make);
      assert.equal(await run('t', tx => tx.reflect.addSuggestion(advice('adv_refl0001', 't', '2027-W09'))), true);
      assert.equal(await run('t', tx => tx.reflect.addSuggestion(advice('adv_refl0002', 't', '2027-W09'))), false, 'one per week');
      assert.equal(
        await run('t', tx => tx.reflect.addSuggestion(advice('adv_refl0003', 't', '2027-W10', { weekStart: T0 + 7 * 86_400_000 }))),
        true,
      );
      assert.equal(await run('u', tx => tx.reflect.addSuggestion(advice('adv_refl0004', 'u', '2027-W09'))), true);
      await assert.rejects(
        run('t', tx => tx.reflect.addSuggestion(advice('adv_refl0005', 'u', '2027-W11'))),
        'never in another’s name',
      );
      const got = await run('t', tx => tx.reflect.suggestion(TN, '2027-W09'));
      assert.equal(got?.id, 'adv_refl0001');
      assert.deepEqual(got.decision, advice('x', 't', 'x').decision);
      assert.deepEqual(got.evidence, { size: 3, classes: 1 });
      assert.equal(got.outcome, null);
      assert.equal((await run('u', tx => tx.reflect.suggestion(TN, '2027-W09')))?.id, 'adv_refl0004');
      for (const p of ['o', 'h', 'l']) {
        assert.equal(await run(p, tx => tx.reflect.suggestion(TN, '2027-W09')), null, `${p} does not read it`);
        assert.deepEqual(await run(p, tx => tx.reflect.suggestions(TN, 10)), [], `${p} reads none`);
      }
      assert.deepEqual(
        (await run('t', tx => tx.reflect.suggestions(TN, 10))).map(s => s.id),
        ['adv_refl0003', 'adv_refl0001'],
      );
      assert.equal(await run('o', tx => tx.reflect.setOutcome('adv_refl0001', { value: 1, at: T0 + 9 })), false, 'not another’s');
      assert.equal(await run('t', tx => tx.reflect.setOutcome('adv_refl0001', { value: 1, at: T0 + 9 })), true);
      assert.equal(await run('t', tx => tx.reflect.setOutcome('adv_refl0001', { value: 0, at: T0 + 10 })), false, 'once');
      assert.deepEqual((await run('t', tx => tx.reflect.suggestion(TN, '2027-W09')))?.outcome, { value: 1, at: T0 + 9 });
    });
  });
}

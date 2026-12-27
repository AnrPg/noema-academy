/// <reference types="node" />
/**
 * The LtiStore and LtiScoreQueue contracts (plan U1-LTI, docs/adr/092): every adapter passes them, with the same answers
 * as cloud/sql/institutions/056_lti.sql and the generated policies. A tenant's managers keep its platforms (one per
 * issuer and client id across every tenant), deployments, links and launches; a person reads their own link and launch;
 * a class's teachers read its course link and line items and queue its scores in their own name; nobody yet finds an
 * active platform by issuer and client id while the switch `lti` is on; a launch's nonce is taken once; the worker
 * claims due scores once per try and finishes only its own claim. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LTI,
  LTI_LIMITS,
  type LaunchFacts,
  type LtiLaunch,
  type LtiLineItem,
  type LtiPlatform,
  type LtiScore,
} from '../../contracts/lti.ts';
import type { LtiRosterDue, LtiScoreQueue } from '../lti.ts';
import type { TenancyFactory } from './tenancy.contract.ts';
import { assignmentSchool, T0, TN } from './assignments.contract.ts';

const platform = (over: Partial<LtiPlatform> = {}): LtiPlatform => ({
  id: 'lp_moodle01',
  tenantId: TN,
  issuer: 'https://lms.example',
  clientId: 'client-1',
  authLoginUrl: 'https://lms.example/auth',
  authTokenUrl: 'https://lms.example/token',
  jwksUrl: 'https://lms.example/jwks',
  tokenAudience: null,
  registeredBy: 'o',
  status: 'active',
  revision: 1,
  createdAt: T0,
  updatedAt: T0,
  ...over,
});

const facts: LaunchFacts = {
  issuer: 'https://lms.example',
  clientId: 'client-1',
  messageType: LTI.message.resourceLink,
  deploymentId: 'dep-1',
  sub: 'u-1',
  role: 'learner',
  roles: [],
  name: null,
  email: null,
  locale: null,
  context: { id: 'ctx-1', title: 'Maths' },
  resourceLinkId: 'rl-1',
  targetLinkUri: 'https://api.example/lti/v1/launch',
  target: null,
  ags: null,
  nrps: null,
  deepLinking: null,
  returnUrl: null,
};
const launch = (id: string, nonce: string, over: Partial<LtiLaunch> = {}): LtiLaunch => ({
  id,
  tenantId: TN,
  platformId: 'lp_moodle01',
  nonce,
  personId: 'l',
  facts,
  createdAt: T0,
  expiresAt: T0 + 600_000,
  usedAt: null,
  classId: null,
  answeredAt: null,
  ...over,
});
const line = (over: Partial<LtiLineItem> = {}): LtiLineItem => ({
  id: 'lli_essay001',
  tenantId: TN,
  platformId: 'lp_moodle01',
  classId: 'cl_tclass1',
  contextId: 'ctx-1',
  assignmentId: 'as_essay001',
  lineItemUrl: null,
  label: 'Essay',
  scoreMaximum: 20,
  createdAt: T0,
  updatedAt: T0,
  ...over,
});
const score = (id: string, over: Partial<LtiScore> = {}): LtiScore => ({
  id,
  tenantId: TN,
  platformId: 'lp_moodle01',
  lineItemId: 'lli_essay001',
  classId: 'cl_tclass1',
  learnerId: 'l',
  userSub: 'u-1',
  score: 7500,
  entryId: 'ge_entry0001',
  status: 'pending',
  attempts: 0,
  nextAt: T0,
  httpStatus: null,
  error: null,
  requestedBy: 't',
  createdAt: T0,
  updatedAt: T0,
  ...over,
});

export function ltiContract(name: string, make: TenancyFactory, queueOf?: () => LtiScoreQueue, dueOf?: () => LtiRosterDue): void {
  describe(`LtiStore contract: ${name}`, () => {
    test('a tenant’s managers keep its platforms and deployments; one platform per issuer and client id', async () => {
      const run = await assignmentSchool(make);
      await assert.rejects(
        run('t', tx => tx.lti.savePlatform(platform({ registeredBy: 't' }), 0)),
        'a teacher registers none',
      );
      await assert.rejects(
        run('o', tx => tx.lti.savePlatform(platform({ registeredBy: 't' }), 0)),
        'nobody registers in another’s name',
      );
      assert.equal(await run('o', tx => tx.lti.savePlatform(platform(), 0)), true);
      assert.equal(await run('o', tx => tx.lti.savePlatform(platform(), 0)), false, 'made once');
      await assert.rejects(
        run('o', tx => tx.lti.savePlatform(platform({ id: 'lp_moodle02' }), 0)),
        (e: { params?: { rule?: string } }) => e.params?.rule === 'issuer_taken',
      );
      assert.equal(await run('o', tx => tx.lti.savePlatform(platform({ revision: 2, status: 'disabled' }), 2)), false, 'a stale revision');
      assert.equal(await run('o', tx => tx.lti.savePlatform(platform({ revision: 2, status: 'disabled' }), 1)), true);
      assert.equal((await run('o', tx => tx.lti.platform(TN, 'lp_moodle01')))?.status, 'disabled');
      assert.equal((await run('t', tx => tx.lti.platform(TN, 'lp_moodle01')))?.id, 'lp_moodle01', 'the staff read it');
      assert.equal(await run('l', tx => tx.lti.platform(TN, 'lp_moodle01')), null, 'a learner reads no platform');
      await run('o', tx => tx.lti.setDeployments(TN, 'lp_moodle01', ['dep-1', 'dep-2'], T0));
      await run('o', tx => tx.lti.setDeployments(TN, 'lp_moodle01', ['dep-2', 'dep-3'], T0 + 1));
      assert.deepEqual(
        (await run('o', tx => tx.lti.deployments(TN, 'lp_moodle01'))).map(d => d.deploymentId),
        ['dep-2', 'dep-3'],
      );
      // nobody yet finds an active platform only, while the switch is on
      assert.equal(await run('anonymous', tx => tx.lti.findPlatform('https://lms.example', 'client-1')), null, 'a disabled platform');
      await run('o', tx => tx.lti.savePlatform(platform({ revision: 3, status: 'active' }), 2));
      const found = await run('anonymous', tx => tx.lti.findPlatform('https://lms.example', 'client-1'));
      assert.equal(found?.platform.id, 'lp_moodle01');
      assert.deepEqual(found.deploymentIds, ['dep-2', 'dep-3']);
      assert.equal(await run('anonymous', tx => tx.lti.findPlatform('https://lms.example', 'client-2')), null);
      assert.equal(
        (await run('anonymous', tx => tx.lti.findPlatform('https://lms.example', null)))?.platform.id,
        'lp_moodle01',
        'the issuer’s only one',
      );
      await run('o', tx => tx.features.setSwitch({ tenantId: TN, feature: 'lti', enabled: false, setBy: 'o', setAt: T0 }));
      assert.equal(await run('anonymous', tx => tx.lti.findPlatform('https://lms.example', 'client-1')), null, 'the switch off');
    });

    test('links: managers keep them; a person reads their own; a class’s teachers read its course link', async () => {
      const run = await assignmentSchool(make);
      await run('o', tx => tx.lti.savePlatform(platform(), 0));
      const u = { tenantId: TN, platformId: 'lp_moodle01', sub: 'u-1', personId: 'l', createdAt: T0, lastLaunchAt: T0 };
      await assert.rejects(run('t', tx => tx.lti.saveUser(u)));
      await run('o', tx => tx.lti.saveUser(u));
      await run('o', tx => tx.lti.saveUser({ ...u, lastLaunchAt: T0 + 5 }));
      assert.equal((await run('l', tx => tx.lti.user('lp_moodle01', 'u-1')))?.lastLaunchAt, T0 + 5);
      assert.equal(await run('m', tx => tx.lti.user('lp_moodle01', 'u-1')), null);
      assert.deepEqual(
        (await run('o', tx => tx.lti.usersOf(TN, 'lp_moodle01', ['l', 'm']))).map(x => x.sub),
        ['u-1'],
      );
      const c = {
        tenantId: TN,
        platformId: 'lp_moodle01',
        contextId: 'ctx-1',
        classId: 'cl_tclass1',
        membershipsUrl: 'https://lms.example/nrps',
        lineItemsUrl: 'https://lms.example/lineitems',
        agsScopes: [LTI.scope.score],
        rosterSync: false,
        rosterLog: [],
        createdAt: T0,
        updatedAt: T0,
      };
      await assert.rejects(run('t', tx => tx.lti.linkContext(c)));
      await run('o', tx => tx.lti.linkContext(c));
      assert.deepEqual(await run('t', tx => tx.lti.contextOfClass(TN, 'cl_tclass1')), c);
      assert.equal(await run('u', tx => tx.lti.contextOfClass(TN, 'cl_tclass1')), null, 'another class’s teacher');
      assert.equal(await run('l', tx => tx.lti.context('lp_moodle01', 'ctx-1')), null, 'a learner');

      // review S1-03: the link is the arbiter; a patch changes only what it names; the log grows at its head
      const again = await run('o', tx => tx.lti.linkContext({ ...c, classId: 'cl_other01', rosterSync: true }));
      assert.equal(again.classId, 'cl_tclass1', 'a second link keeps the first one’s class');
      assert.equal(again.rosterSync, false);
      assert.equal(await run('u', tx => tx.lti.updateContext('lp_moodle01', 'ctx-1', { rosterSync: true, updatedAt: T0 + 1 })), false);
      assert.equal(
        await run('o', tx =>
          tx.lti.updateContext('lp_moodle01', 'ctx-1', { membershipsUrl: 'https://lms.example/nrps2', updatedAt: T0 + 1 }),
        ),
        true,
      );
      await run('o', tx => tx.lti.updateContext('lp_moodle01', 'ctx-1', { rosterSync: true, updatedAt: T0 + 2 }));
      const e = (at: number) => ({ at, trigger: 'manual' as const, joined: 1, left: 0, same: 0, waiting: 0, error: null });
      for (let i = 0; i < LTI_LIMITS.maxRosterLog + 2; i++)
        await run('o', tx => tx.lti.logRoster('lp_moodle01', 'ctx-1', e(T0 + 10 + i), T0 + 10 + i));
      const patched = await run('o', tx => tx.lti.context('lp_moodle01', 'ctx-1'));
      assert.deepEqual(
        [patched?.classId, patched?.membershipsUrl, patched?.lineItemsUrl, patched?.rosterSync],
        ['cl_tclass1', 'https://lms.example/nrps2', 'https://lms.example/lineitems', true],
      );
      assert.equal(patched?.rosterLog.length, LTI_LIMITS.maxRosterLog);
      assert.equal(patched.rosterLog[0]?.at, T0 + 10 + LTI_LIMITS.maxRosterLog + 1, 'newest first');
      // a service given as null is cleared, one left out stays (review 2 S1-R2-14)
      await run('o', tx => tx.lti.updateContext('lp_moodle01', 'ctx-1', { membershipsUrl: null, agsScopes: [], updatedAt: T0 + 40 }));
      const cleared = await run('o', tx => tx.lti.context('lp_moodle01', 'ctx-1'));
      assert.deepEqual(
        [cleared?.membershipsUrl, cleared?.lineItemsUrl, cleared?.agsScopes, cleared?.rosterSync],
        [null, 'https://lms.example/lineitems', [], true],
      );
      await run('o', tx =>
        tx.lti.updateContext('lp_moodle01', 'ctx-1', {
          membershipsUrl: 'https://lms.example/nrps2',
          agsScopes: patched.agsScopes,
          updatedAt: T0 + 41,
        }),
      );

      // line items: a class's teachers make and change them
      await assert.rejects(run('u', tx => tx.lti.saveLineItem(line())));
      await run('t', tx => tx.lti.saveLineItem(line()));
      await run('o', tx => tx.lti.saveLineItem(line({ lineItemUrl: 'https://lms.example/lineitems/7', updatedAt: T0 + 1 })));
      assert.equal(
        (await run('t', tx => tx.lti.lineItem(TN, 'cl_tclass1', 'as_essay001')))?.lineItemUrl,
        'https://lms.example/lineitems/7',
      );
      await assert.rejects(
        run('t', tx => tx.lti.saveLineItem(line({ id: 'lli_essay002' }))),
        'one per assignment',
      );
    });

    test('launches: a nonce once; the person reads and answers their own; one take', async () => {
      const run = await assignmentSchool(make);
      await run('o', tx => tx.lti.savePlatform(platform(), 0));
      await assert.rejects(run('t', tx => tx.lti.addLaunch(launch('ll_launch001', 'n'.repeat(22)))));
      assert.equal(await run('o', tx => tx.lti.addLaunch(launch('ll_launch001', 'n'.repeat(22)))), true);
      assert.equal(await run('o', tx => tx.lti.addLaunch(launch('ll_launch002', 'n'.repeat(22)))), false, 'a replayed nonce');
      const mine = await run('l', tx => tx.lti.launch(TN, 'll_launch001'));
      assert.deepEqual(mine?.facts, facts);
      assert.equal(await run('m', tx => tx.lti.launch(TN, 'll_launch001')), null);
      const taken = { ...launch('ll_launch001', 'n'.repeat(22)), usedAt: T0 + 1, classId: 'cl_tclass1' };
      assert.equal(await run('o', tx => tx.lti.saveLaunch(taken, { usedAt: null, answeredAt: null })), true);
      assert.equal(await run('o', tx => tx.lti.saveLaunch(taken, { usedAt: null, answeredAt: null })), false, 'taken once');
      assert.equal(await run('m', tx => tx.lti.saveLaunch({ ...taken, answeredAt: T0 + 2 }, { usedAt: T0 + 1, answeredAt: null })), false);
      // review S1-18: the person cannot take their own launch for another class, nor change what it says
      await assert.rejects(
        run('l', tx => tx.lti.saveLaunch({ ...taken, classId: 'cl_other01', answeredAt: T0 + 2 }, { usedAt: T0 + 1, answeredAt: null })),
      );
      assert.equal(
        await run('l', tx =>
          tx.lti.saveLaunch({ ...taken, facts: { ...facts, role: 'teacher' }, answeredAt: T0 + 2 }, { usedAt: T0 + 1, answeredAt: null }),
        ),
        true,
      );
      const kept = await run('o', tx => tx.lti.launch(TN, 'll_launch001'));
      assert.equal(kept?.facts.role, 'learner', 'the facts never change');
      assert.equal(kept.classId, 'cl_tclass1');
      // a day later, old launches go when a new one comes
      assert.equal(await run('o', tx => tx.lti.addLaunch(launch('ll_launch003', 'm'.repeat(22), { createdAt: T0 + 90_000_000 }))), true);
      assert.equal(await run('o', tx => tx.lti.launch(TN, 'll_launch001')), null);
    });

    test('scores: queued by a class’s teachers in their own name; the worker claims each try once', async () => {
      const run = await assignmentSchool(make);
      await run('o', tx => tx.lti.savePlatform(platform(), 0));
      await run('o', tx =>
        tx.lti.linkContext({
          tenantId: TN,
          platformId: 'lp_moodle01',
          contextId: 'ctx-1',
          classId: 'cl_tclass1',
          membershipsUrl: null,
          lineItemsUrl: 'https://lms.example/lineitems',
          agsScopes: [],
          rosterSync: false,
          rosterLog: [],
          createdAt: T0,
          updatedAt: T0,
        }),
      );
      await run('t', tx => tx.lti.saveLineItem(line()));
      await assert.rejects(
        run('u', tx => tx.lti.addScores([score('lsc_score001', { requestedBy: 'u' })])),
        'not their class',
      );
      await assert.rejects(
        run('t', tx => tx.lti.addScores([score('lsc_score001', { requestedBy: 'o' })])),
        'not in another’s name',
      );
      await run('t', tx => tx.lti.addScores([score('lsc_score001'), score('lsc_score002', { nextAt: T0 + 10_000 })]));
      assert.equal((await run('t', tx => tx.lti.scores(TN, 'lli_essay001'))).length, 2);
      assert.equal((await run('l', tx => tx.lti.scores(TN, 'lli_essay001'))).length, 0, 'a learner reads none');
      if (!queueOf) return;
      const q = queueOf();
      const due = await q.claim(T0 + 1, 10, 10);
      assert.deepEqual(
        due.map(w => [w.score.id, w.score.attempts, w.lineItemsUrl, w.platform.id]),
        [['lsc_score001', 1, 'https://lms.example/lineitems', 'lp_moodle01']],
      );
      assert.equal((await q.claim(T0 + 2, 10, 10)).length, 0, 'claimed once');
      assert.equal(
        await q.finish('lsc_score001', 2, { status: 'sent', at: T0 + 3, retryAt: null, httpStatus: 200, error: null, lineItemUrl: null }),
        false,
        'not this try',
      );
      assert.equal(
        await q.finish('lsc_score001', 1, {
          status: 'pending',
          at: T0 + 3,
          retryAt: T0 + 60_000,
          httpStatus: 503,
          error: 'unavailable',
          lineItemUrl: 'https://lms.example/lineitems/9',
        }),
        true,
      );
      assert.equal(
        (await run('t', tx => tx.lti.lineItem(TN, 'cl_tclass1', 'as_essay001')))?.lineItemUrl,
        'https://lms.example/lineitems/9',
      );
      // only the platform named (S1-R2-08: a platform that answers is claimed again within the run)
      assert.deepEqual(await q.claim(T0 + 60_000, 10, 10, 'lp_other0001'), [], 'only the platform named');
      // at most one of a platform per claim (S1-12): the oldest due first
      const one = await q.claim(T0 + 60_000, 10, 1, 'lp_moodle01');
      assert.deepEqual(
        one.map(w => [w.score.id, w.score.attempts]),
        [['lsc_score002', 1]],
      );
      // put back untried (its platform stopped answering): due later, the try not counted; once
      assert.equal(await q.release('lsc_score002', 2, T0 + 60_000, T0 + 120_000), false, 'not this try');
      assert.equal(await q.release('lsc_score002', 1, T0 + 60_000, T0 + 120_000), true);
      assert.equal(await q.release('lsc_score002', 1, T0 + 60_000, T0 + 120_000), false, 'once');
      const back = (await run('t', tx => tx.lti.scores(TN, 'lli_essay001'))).find(s => s.id === 'lsc_score002');
      assert.deepEqual([back?.status, back?.attempts, back?.nextAt], ['pending', 0, T0 + 120_000]);
      const again = await q.claim(T0 + 60_000, 10, 10);
      assert.deepEqual(
        again.map(w => [w.score.id, w.score.attempts]),
        [['lsc_score001', 2]],
      );
      assert.deepEqual(
        (await q.claim(T0 + 120_000, 10, 10)).map(w => [w.score.id, w.score.attempts]),
        [['lsc_score002', 1]],
      );
      assert.equal(
        await q.finish('lsc_score001', 2, {
          status: 'sent',
          at: T0 + 60_001,
          retryAt: null,
          httpStatus: 200,
          error: null,
          lineItemUrl: null,
        }),
        true,
      );
      const after = await run('t', tx => tx.lti.scores(TN, 'lli_essay001'));
      assert.equal(after.find(s => s.id === 'lsc_score001')?.status, 'sent');
      // retention (phase-5 review S1-19): a score sent or failed goes a year after; one still waiting stays
      const long = T0 - 400 * 86_400_000;
      await run('t', tx => tx.lti.addScores([score('lsc_score003', { createdAt: long, nextAt: long })]));
      assert.deepEqual(
        (await q.claim(long, 10, 10)).map(w => w.score.id),
        ['lsc_score003'],
      );
      await q.finish('lsc_score003', 1, { status: 'sent', at: long, retryAt: null, httpStatus: 200, error: null, lineItemUrl: null });
      assert.equal((await run('service:retention', tx => tx.retention.sweep(T0)))['lti_scores'], 1);
      assert.deepEqual((await run('t', tx => tx.lti.scores(TN, 'lli_essay001'))).map(s => s.id).sort(), ['lsc_score001', 'lsc_score002']);
    });

    test('a class’s line items and scores; a platform’s health (the managers’)', async () => {
      const run = await assignmentSchool(make);
      await run('o', tx => tx.lti.savePlatform(platform(), 0));
      await run('o', tx =>
        tx.lti.saveUser({ tenantId: TN, platformId: 'lp_moodle01', sub: 'u-1', personId: 'l', createdAt: T0, lastLaunchAt: T0 + 50 }),
      );
      await run('o', tx =>
        tx.lti.linkContext({
          tenantId: TN,
          platformId: 'lp_moodle01',
          contextId: 'ctx-1',
          classId: 'cl_tclass1',
          membershipsUrl: 'https://lms.example/nrps',
          lineItemsUrl: 'https://lms.example/lineitems',
          agsScopes: [],
          rosterSync: true,
          rosterLog: [{ at: T0 + 40, trigger: 'auto', joined: 2, left: 1, same: 3, waiting: 4, error: null }],
          createdAt: T0,
          updatedAt: T0,
        }),
      );
      assert.deepEqual((await run('t', tx => tx.lti.contextOfClass(TN, 'cl_tclass1')))?.rosterLog, [
        { at: T0 + 40, trigger: 'auto', joined: 2, left: 1, same: 3, waiting: 4, error: null },
      ]);
      await run('t', tx => tx.lti.saveLineItem(line()));
      await run('t', tx => tx.lti.saveLineItem(line({ id: 'lli_essay002', assignmentId: 'as_essay002', createdAt: T0 + 1 })));
      assert.deepEqual(
        (await run('t', tx => tx.lti.lineItemsOfClass(TN, 'cl_tclass1'))).map(x => x.id),
        ['lli_essay001', 'lli_essay002'],
      );
      assert.equal((await run('u', tx => tx.lti.lineItemsOfClass(TN, 'cl_tclass1'))).length, 0, 'another class’s teacher');
      await run('t', tx =>
        tx.lti.addScores([
          score('lsc_score001'),
          score('lsc_score002', { lineItemId: 'lli_essay002', createdAt: T0 + 2, status: 'failed' }),
        ]),
      );
      assert.deepEqual(
        (await run('t', tx => tx.lti.scoresOfClass(TN, 'cl_tclass1'))).map(x => x.id),
        ['lsc_score002', 'lsc_score001'],
      );
      assert.equal((await run('l', tx => tx.lti.scoresOfClass(TN, 'cl_tclass1'))).length, 0, 'a learner reads none');
      const h = await run('o', tx => tx.lti.health(TN, 'lp_moodle01', T0 + 10, T0));
      assert.deepEqual(
        [h.people, h.lastLaunchAt, h.courses, h.gradeCourses, h.rosterCourses, h.rosterSyncing, h.lastRosterAt, h.lineItems],
        [1, T0 + 50, 1, 1, 1, 1, T0 + 40, 2],
      );
      assert.deepEqual([h.pending, h.failed, h.sent, h.oldestPendingAt, h.lastSentAt], [1, 1, 0, T0, null]);
      assert.deepEqual(h.gradeClasses, [{ classId: 'cl_tclass1', failed: 1, pending: 1 }], 'the class with refused and waiting grades');
      assert.equal((await run('o', tx => tx.lti.health(TN, 'lp_moodle01', T0 + 60, T0))).people, 0, 'nobody since');
      if (!dueOf) return;
      const due = dueOf();
      assert.deepEqual(await due.due(T0 + 1000, 500, 10), [{ tenantId: TN, classId: 'cl_tclass1', registeredBy: 'o' }]);
      assert.deepEqual(await due.due(T0 + 100, 500, 10), [], 'synced lately');
      const c = await run('o', tx => tx.lti.contextOfClass(TN, 'cl_tclass1'));
      if (c) await run('o', tx => tx.lti.updateContext(c.platformId, c.contextId, { rosterSync: false, updatedAt: T0 + 2 }));
      assert.deepEqual(await due.due(T0 + 1000, 500, 10), [], 'not following the platform');
    });
  });
}

/// <reference types="node" />
/**
 * The CommunityStore contract (plan TD1-SIM, docs/adr/100): every adapter passes it, with the same answers as
 * cloud/sql/institutions/062_tdev_community.sql and the generated policies. Study entries, progress records, the head and
 * badges are the person's alone; an observation is read only by the pair and answered once by its observer; practice
 * groups are open to the teaching staff, one per subject. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Observation, ProgressRecord } from '../../contracts/tdev-community.ts';
import type { Role } from '../../contracts/tenancy.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 26, 9);
const TN = 'tn_tdevc01';

async function school(make: TenancyFactory) {
  const run = await make();
  const s = sampleTenant(TN, 'o');
  await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
  const members: [string, Role][] = [
    ['t', 'teacher'],
    ['u', 'teacher'],
    ['v', 'teacher'],
    ['l', 'learner'],
  ];
  for (const [personId, role] of members)
    await run('o', tx =>
      tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
    );
  return run;
}

const record = (id: string, by: string, unit: string, at: number): ProgressRecord => ({
  id,
  tenantId: TN,
  personId: by,
  unit,
  engine: 'tdev-progress@1',
  computedAt: at,
  through: at,
  state: { completed: 0, minutes: 0, terms: [], scenarios: [] },
  sources: { runs: [], plans: [], studies: [] },
});
const request = (id: string, by: string, observer: string, over: Partial<Observation> = {}): Observation => ({
  id,
  tenantId: TN,
  personId: by,
  observerId: observer,
  kind: 'peer',
  classId: null,
  lessonAt: null,
  classTitle: null,
  planId: null,
  planTitle: null,
  focus: ['feedback', 'climate'],
  rubric: 'common',
  rubricVersion: '1.0.0',
  status: 'requested',
  notes: [],
  comment: null,
  requestedAt: T0,
  answeredAt: null,
  revision: 1,
  ...over,
});

export function communityContract(name: string, make: TenancyFactory): void {
  describe(`CommunityStore contract: ${name}`, () => {
    test('study entries, records, the head and badges are the person’s alone; records keep their history', async () => {
      const run = await school(make);
      await run('t', tx =>
        tx.tdevCommunity.addStudy({ id: 'tst_study01', tenantId: TN, personId: 't', unit: 'wait-time', kind: 'learned', at: T0 }),
      );
      await assert.rejects(
        run('t', tx =>
          tx.tdevCommunity.addStudy({ id: 'tst_study02', tenantId: TN, personId: 'u', unit: 'wait-time', kind: 'learned', at: T0 }),
        ),
        'never in another’s name',
      );
      await assert.rejects(
        run('l', tx =>
          tx.tdevCommunity.addStudy({ id: 'tst_study03', tenantId: TN, personId: 'l', unit: 'wait-time', kind: 'learned', at: T0 }),
        ),
        'a learner does not train',
      );
      assert.deepEqual(
        (await run('t', tx => tx.tdevCommunity.studies(TN))).map(e => e.id),
        ['tst_study01'],
      );
      for (const p of ['u', 'o']) assert.deepEqual(await run(p, tx => tx.tdevCommunity.studies(TN)), [], `${p} reads none`);
      const stamp = await run('t', tx => tx.tdevCommunity.progressStamp(TN, true));
      assert.deepEqual(stamp, { runs: [0, 0], studies: [1, T0], plans: [0, 0] });
      assert.equal((await run('t', tx => tx.tdevCommunity.progressStamp(TN, false))).plans, null);

      await run('t', tx =>
        tx.tdevCommunity.addProgressRecords([record('tpr_rec0001', 't', '', T0), record('tpr_rec0002', 't', 'wait-time', T0)]),
      );
      await run('t', tx =>
        tx.tdevCommunity.addProgressRecords([{ ...record('tpr_rec0003', 't', 'wait-time', T0 + 1), engine: 'tdev-progress@2' }]),
      );
      await assert.rejects(
        run('u', tx => tx.tdevCommunity.addProgressRecords([record('tpr_rec0004', 't', '', T0)])),
        'never another’s',
      );
      const cur = await run('t', tx => tx.tdevCommunity.progressRecords(TN));
      assert.deepEqual(
        cur.map(r => [r.unit, r.id]),
        [
          ['', 'tpr_rec0001'],
          ['wait-time', 'tpr_rec0003'],
        ],
        'the latest per unit',
      );
      assert.deepEqual(
        (await run('t', tx => tx.tdevCommunity.progressHistory(TN, 'wait-time', 10))).map(r => r.engine),
        ['tdev-progress@2', 'tdev-progress@1'],
        'the history, newest first',
      );
      for (const p of ['u', 'o']) assert.deepEqual(await run(p, tx => tx.tdevCommunity.progressRecords(TN)), [], `${p} reads none`);

      const head = { tenantId: TN, personId: 't', engine: 'tdev-progress@1', stamp, refreshedAt: T0 };
      // the fold's lock: held to the end of the transaction, and taken again in the same one without waiting (review R2-01)
      await run('t', async tx => {
        await tx.tdevCommunity.lockProgress(TN);
        await tx.tdevCommunity.lockProgress(TN);
      });
      await run('t', tx => tx.tdevCommunity.saveProgressHead(head));
      await run('t', tx => tx.tdevCommunity.saveProgressHead({ ...head, refreshedAt: T0 + 5 }));
      assert.equal((await run('t', tx => tx.tdevCommunity.progressHead(TN)))?.refreshedAt, T0 + 5);
      assert.deepEqual((await run('t', tx => tx.tdevCommunity.progressHead(TN)))?.stamp, stamp);
      // stored values come back as jsonb gives them: keys shorter first, then bytewise, never in the order written, so a
      // fold compares them by content (review R1-02); the memory adapter does the same, so the tests meet this order too
      assert.deepEqual(Object.keys((await run('t', tx => tx.tdevCommunity.progressHead(TN)))?.stamp ?? {}), ['runs', 'plans', 'studies']);
      assert.deepEqual(Object.keys((await run('t', tx => tx.tdevCommunity.progressRecords(TN)))[0]?.state ?? {}), [
        'terms',
        'minutes',
        'completed',
        'scenarios',
      ]);
      assert.equal(await run('o', tx => tx.tdevCommunity.progressHead(TN)), null);

      const badge = {
        id: 'tbg_badge001',
        tenantId: TN,
        personId: 't',
        unit: 'wait-time',
        criteria: 'tdev-badge@1',
        issuedAt: T0,
        recordId: 'tpr_rec0003',
        credential: { type: ['VerifiableCredential', 'OpenBadgeCredential'] },
      };
      await run('t', tx => tx.tdevCommunity.addBadge(badge));
      await assert.rejects(
        run('t', tx => tx.tdevCommunity.addBadge({ ...badge, id: 'tbg_badge002' })),
        'one per unit and criteria',
      );
      assert.deepEqual(
        (await run('t', tx => tx.tdevCommunity.badges(TN))).map(b => b.credential),
        [badge.credential],
      );
      for (const p of ['u', 'o']) assert.deepEqual(await run(p, tx => tx.tdevCommunity.badges(TN)), [], `${p} reads none`);
    });

    test('an observation is read only by the pair and answered once by the observer', async () => {
      const run = await school(make);
      await run('t', tx => tx.tdevCommunity.addObservation(request('tob_obs0001', 't', 'u')));
      await assert.rejects(
        run('t', tx => tx.tdevCommunity.addObservation(request('tob_obs0002', 'u', 't'))),
        'asked in one’s own name',
      );
      await assert.rejects(
        run('t', tx => tx.tdevCommunity.addObservation(request('tob_obs0003', 't', 't'))),
        'never of oneself',
      );
      await assert.rejects(
        run('t', tx => tx.tdevCommunity.addObservation(request('tob_obs0004', 't', 'u', { status: 'submitted', answeredAt: T0 }))),
        'it starts as a request',
      );
      assert.equal((await run('u', tx => tx.tdevCommunity.observation('tob_obs0001')))?.personId, 't');
      for (const p of ['v', 'o', 'l'])
        assert.equal(await run(p, tx => tx.tdevCommunity.observation('tob_obs0001')), null, `${p} does not read it`);
      assert.deepEqual(await run('o', tx => tx.tdevCommunity.observations(TN, 10)), [], 'not even the owner');
      const answer: Observation = {
        ...request('tob_obs0001', 't', 'u'),
        status: 'submitted',
        notes: [
          { criterion: 'feedback', level: 3, evidence: 'Said what to do next.' },
          { criterion: 'climate', level: 4, evidence: 'Errors were shared.' },
        ],
        comment: 'A good lesson to watch.',
        answeredAt: T0 + 10,
        revision: 2,
      };
      assert.equal(await run('t', tx => tx.tdevCommunity.answerObservation(answer, 1)), false, 'the observed does not answer');
      assert.equal(await run('v', tx => tx.tdevCommunity.answerObservation(answer, 1)), false, 'nor anyone else');
      assert.equal(await run('u', tx => tx.tdevCommunity.answerObservation(answer, 1)), true);
      assert.equal(
        await run('u', tx =>
          tx.tdevCommunity.answerObservation({ ...answer, status: 'declined', notes: [], comment: null, revision: 3 }, 2),
        ),
        false,
        'once',
      );
      assert.deepEqual((await run('t', tx => tx.tdevCommunity.observation('tob_obs0001')))?.notes, answer.notes);
      assert.deepEqual(
        (await run('u', tx => tx.tdevCommunity.observations(TN, 10))).map(o => o.status),
        ['submitted'],
      );
      assert.deepEqual(
        (await run('o', tx => tx.tdevCommunity.colleagues(TN, ['t', 'u', 'l', 'x']))).map(c => c.personId),
        ['t', 'u'],
        'the teaching staff among them',
      );
      assert.deepEqual(await run('l', tx => tx.tdevCommunity.colleagues(TN, ['t'])), [], 'answered only to the teaching staff');
    });

    test('a search of the teaching staff by name: the person left out, learners never, answered only to the staff', async () => {
      const run = await school(make);
      for (const [who, name] of [
        ['t', 'Ana Rossi'],
        ['u', 'Rosa Haddad'],
        ['v', 'Mark Ioannou'],
        ['l', 'Rosie Learner'],
      ] as const)
        await run(who, tx => tx.tenancy.setDisplayName(TN, name, T0 + 1));
      const found = (who: string, q: string, limit = 20) =>
        run(who, tx => tx.tdevCommunity.findColleagues(TN, q, limit)).then(xs => xs.map(c => c.personId));
      assert.deepEqual(await found('v', 'ros'), ['t', 'u'], 'any case, by name; never a learner');
      assert.deepEqual(await found('t', 'ros'), ['u'], 'never the person');
      assert.deepEqual(await found('v', 'ros', 1), ['t'], 'at most the limit');
      assert.deepEqual(await found('v', '   '), [], 'nothing asked, nothing found');
      assert.deepEqual(await found('l', 'ros'), [], 'answered only to the teaching staff');
    });

    test('practice groups: one per subject, open to the teaching staff; a person joins and leaves only themselves', async () => {
      const run = await school(make);
      const g = { id: 'tpg_group01', tenantId: TN, subject: 'Physics', subjectKey: 'physics', createdBy: 't', createdAt: T0 };
      assert.equal(await run('t', tx => tx.tdevCommunity.addGroup(g)), true);
      assert.equal(
        await run('u', tx => tx.tdevCommunity.addGroup({ ...g, id: 'tpg_group02', createdBy: 'u' })),
        false,
        'one per subject: a second start at once is told, not an error (review R1-11)',
      );
      assert.deepEqual(
        (await run('u', tx => tx.tdevCommunity.groups(TN))).map(x => x.id),
        ['tpg_group01'],
        'the first is kept',
      );
      await assert.rejects(
        run('l', tx => tx.tdevCommunity.addGroup({ ...g, id: 'tpg_group03', subjectKey: 'maths', createdBy: 'l' })),
        'not a learner',
      );
      assert.equal(await run('t', tx => tx.tdevCommunity.join({ tenantId: TN, groupId: g.id, personId: 't', joinedAt: T0 })), true);
      assert.equal(
        await run('t', tx => tx.tdevCommunity.join({ tenantId: TN, groupId: g.id, personId: 't', joinedAt: T0 })),
        false,
        'once',
      );
      await assert.rejects(
        run('t', tx => tx.tdevCommunity.join({ tenantId: TN, groupId: g.id, personId: 'u', joinedAt: T0 })),
        'only oneself',
      );
      assert.equal(await run('u', tx => tx.tdevCommunity.join({ tenantId: TN, groupId: g.id, personId: 'u', joinedAt: T0 + 1 })), true);
      assert.deepEqual(
        (await run('v', tx => tx.tdevCommunity.members(TN, g.id))).map(m => m.personId),
        ['t', 'u'],
        'a colleague sees who is in it',
      );
      assert.deepEqual(await run('l', tx => tx.tdevCommunity.members(TN)), [], 'a learner sees nothing');
      assert.deepEqual((await run('l', tx => tx.tdevCommunity.groups(TN))).length, 0);
      assert.equal(await run('u', tx => tx.tdevCommunity.leave(TN, g.id)), true);
      assert.equal(await run('u', tx => tx.tdevCommunity.leave(TN, g.id)), false);
      assert.deepEqual(
        (await run('t', tx => tx.tdevCommunity.members(TN))).map(m => m.personId),
        ['t'],
      );
      assert.deepEqual(
        (await run('o', tx => tx.tdevCommunity.groups(TN))).map(x => x.subject),
        ['Physics'],
      );
      // the person's export holds the groups they started (erasure anonymises their creator) and their memberships
      const mine = await run('t', tx => tx.retention.exportParts(TN, 't'));
      assert.ok(mine);
      assert.deepEqual(
        mine.tdev_practice_groups.map(x => [x['id'], x['subject'], x['createdBy']]),
        [['tpg_group01', 'Physics', 't']],
      );
      assert.deepEqual(
        mine.tdev_group_members.map(x => x['groupId']),
        ['tpg_group01'],
      );
      assert.deepEqual(
        (await run('u', tx => tx.retention.exportParts(TN, 'u')))?.tdev_practice_groups,
        [],
        'not a group one did not start',
      );
    });
  });
}

/// <reference types="node" />
/**
 * The OrgStore contract (plan O1-ORG, docs/adr/049): every adapter passes it, with the same answers as
 * cloud/sql/institutions/026_org.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { OrgSettings } from '../../contracts/org.ts';
import type { Role } from '../../contracts/tenancy.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2027, 0, 4, 10);
const TN = 'tn_orgset01';
const OTHER = 'tn_orgset02';

const settings = (revision: number, over: Partial<OrgSettings> = {}): OrgSettings => ({
  tenantId: TN,
  timeZone: 'Europe/Athens',
  locale: 'el',
  currency: 'EUR',
  lessonMinutes: 60,
  freeCancelHours: 24,
  weekStart: 1,
  subjects: ['Mathematics', 'Physics'],
  terms: [],
  updatedAt: T0 + revision,
  revision,
  ...over,
});

// o owns the tenant, a is its admin, t teaches, l and m learn; x owns another tenant
async function practice(make: TenancyFactory) {
  const run = await make();
  const s = sampleTenant(TN, 'o');
  await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
  const members: [string, Role[]][] = [
    ['a', ['admin']],
    ['t', ['teacher']],
    ['l', ['learner']],
    ['m', ['learner']],
  ];
  for (const [personId, roles] of members)
    await run('o', tx => tx.tenancy.addMembership({ tenantId: TN, personId, roles, status: 'active', createdAt: T0, updatedAt: T0 }));
  const other = sampleTenant(OTHER, 'x');
  await run('x', tx => tx.tenancy.createTenant(other.tenant, other.owner));
  return run;
}

export function orgContract(name: string, make: TenancyFactory): void {
  describe(`OrgStore contract: ${name}`, () => {
    test('settings: none until saved; managers save, from revision 0, one revision at a time; every member reads', async () => {
      const run = await practice(make);
      assert.equal(await run('o', tx => tx.org.settings(TN)), null, 'nothing saved yet');
      await assert.rejects(
        run('t', tx => tx.org.saveSettings(settings(1), 0)),
        'a teacher does not save the settings',
      );
      await assert.rejects(
        run('l', tx => tx.org.saveSettings(settings(1), 0)),
        'nor does a learner',
      );
      await assert.rejects(
        run('x', tx => tx.org.saveSettings(settings(1), 0)),
        'nor the owner of another tenant',
      );
      assert.equal(await run('o', tx => tx.org.saveSettings(settings(1), 0)), true, 'the owner saves the first revision');
      assert.equal(await run('a', tx => tx.org.saveSettings(settings(1), 0)), false, 'a second first save inserts nothing');
      assert.deepEqual(await run('l', tx => tx.org.settings(TN)), settings(1), 'a learner reads them');
      assert.deepEqual(await run('t', tx => tx.org.settings(TN)), settings(1), 'a teacher reads them');
      assert.equal(await run('x', tx => tx.org.settings(TN)), null, 'an outsider reads nothing');

      const next = settings(2, { lessonMinutes: 45, subjects: [] });
      assert.equal(await run('t', tx => tx.org.saveSettings(next, 1)), false, 'a teacher changes nothing');
      assert.equal(await run('a', tx => tx.org.saveSettings(next, 1)), true, 'the admin saves revision 2');
      assert.equal(await run('o', tx => tx.org.saveSettings(settings(2, { lessonMinutes: 90 }), 1)), false, 'from revision 1 again: stale');
      await assert.rejects(
        run('o', tx => tx.org.saveSettings(settings(5), 2)),
        'revision 5 right after 2 is refused',
      );
      assert.deepEqual(await run('m', tx => tx.org.settings(TN)), next);
      assert.equal(await run('x', tx => tx.org.settings(OTHER)), null, 'the other tenant has none of its own');
    });

    test('renamed words: kept with the settings in their order, read back by every member, cleared by an empty list', async () => {
      const run = await practice(make);
      const terms = [
        { term: 'class', locale: 'el', word: 'ομάδα' },
        { term: 'classes', locale: 'el', word: 'ομάδες' },
        { term: 'learner', locale: 'en', word: 'student' },
      ] as const;
      assert.equal(await run('o', tx => tx.org.saveSettings(settings(1, { terms }), 0)), true);
      assert.deepEqual((await run('l', tx => tx.org.settings(TN)))?.terms, terms, 'a learner reads the words');
      assert.deepEqual(await run('t', tx => tx.org.settings(TN)), settings(1, { terms }), 'nothing else moved');
      assert.equal(await run('t', tx => tx.org.saveSettings(settings(2, { terms: [] }), 1)), false, 'a teacher renames nothing');
      assert.equal(await run('a', tx => tx.org.saveSettings(settings(2, { terms: [] }), 1)), true, 'the admin clears them');
      assert.deepEqual((await run('m', tx => tx.org.settings(TN)))?.terms, [], 'the words of the kind again');
    });

    test('role counts: a manager counts the active memberships by role; others count only their own', async () => {
      const run = await practice(make);
      await run('o', tx =>
        tx.tenancy.addMembership({ tenantId: TN, personId: 'q', roles: ['learner'], status: 'invited', createdAt: T0, updatedAt: T0 }),
      );
      assert.deepEqual(
        { ...(await run('o', tx => tx.org.roleCounts(TN))) },
        { owner: 1, admin: 2, teacher: 1, learner: 2 },
        'an invited learner does not count yet',
      );
      assert.deepEqual({ ...(await run('l', tx => tx.org.roleCounts(TN))) }, { learner: 1 }, 'a learner sees only themselves');
      assert.deepEqual({ ...(await run('x', tx => tx.org.roleCounts(TN))) }, {}, 'an outsider sees nobody');
    });
  });
}

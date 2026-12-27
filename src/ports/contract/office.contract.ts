/// <reference types="node" />
/**
 * The OfficeStore contract (plan S1-OFF, docs/adr/088): every adapter passes it, with the same answers as
 * cloud/sql/institutions/052_office_hours.sql and the generated policies. Office hours read by every member and written
 * by their staff member; bookings made in one's own name for oneself or a ward, never two at once for a person, never
 * more than a slot takes; read by their people, the managers and the guardians of a learner under 18 who did not opt
 * out; cancelled by their people; a person's bookings in a range (L4-ICS); a profile's parts read by their audience and
 * its public parts through its link, as nobody; the worker's reminders, once. `make()` gives a fresh, empty unit of work
 * and the worker's port over the same data.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClassSpace } from '../../contracts/classroom.ts';
import type { Invitation } from '../../contracts/enrolment.ts';
import type { Role } from '../../contracts/tenancy.ts';
import {
  DEFAULT_PROFILE_LEVELS,
  type OfficeBooking,
  type OfficeHours,
  type ProfilePartRow,
  type StaffProfile,
} from '../../contracts/office.ts';
import type { OfficeReminders } from '../office.ts';
import type { TenancyUnitOfWork } from '../tenancy.ts';
import { sampleTenant } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 26, 9);
const H = 3_600_000;
const TN = 'tn_office01';
const TODAY = '2026-12-26';

export type OfficeFactory = () => Promise<{ readonly transact: TenancyUnitOfWork; readonly reminders: OfficeReminders }>;

const space = (id: string, by: string): ClassSpace => ({
  id,
  tenantId: TN,
  title: `Class ${id}`,
  unitId: null,
  createdBy: by,
  createdAt: T0,
});
const invite = (id: string, code: string, classId: string, by: string): Invitation => ({
  id,
  tenantId: TN,
  code,
  role: 'learner',
  classId,
  maxUses: 10,
  uses: 0,
  expiresAt: T0 + 86_400_000,
  status: 'active',
  createdBy: by,
  createdAt: T0,
  revokedBy: null,
  revokedAt: null,
});
const hours = (staffId: string, over: Partial<OfficeHours> = {}): OfficeHours => ({
  tenantId: TN,
  staffId,
  unitId: null,
  timeZone: 'Europe/Athens',
  windows: [
    {
      day: 1,
      start: '15:00',
      end: '17:00',
      slotMinutes: 15,
      capacity: 1,
      place: { kind: 'video', resourceId: null, url: 'https://meet.example.org/t' },
    },
  ],
  exceptions: [],
  noticeHours: 0,
  horizonDays: 60,
  publishedAt: T0,
  revision: 1,
  ...over,
});
const booking = (
  id: string,
  staffId: string,
  attendeeId: string,
  bookedBy: string,
  startsAt: number,
  over: Partial<OfficeBooking> = {},
): OfficeBooking => ({
  id,
  tenantId: TN,
  staffId,
  attendeeId,
  bookedBy,
  minorId: null,
  startsAt,
  endsAt: startsAt + H / 4,
  capacity: 1,
  place: { kind: 'video', resourceId: null, url: 'https://meet.example.org/t' },
  note: '',
  status: 'confirmed',
  bookedAt: T0,
  cancelledBy: null,
  cancelledAt: null,
  cause: null,
  reason: '',
  rescheduledFrom: null,
  rescheduledTo: null,
  ...over,
});
const profile = (personId: string, levels: Partial<StaffProfile['levels']>, token: string | null): StaffProfile => ({
  tenantId: TN,
  personId,
  levels: { ...DEFAULT_PROFILE_LEVELS, ...levels },
  values: {
    name: 'Tina T',
    role: { roles: ['teacher'], title: null },
    photo: null,
    subjects: ['Maths'],
    bio: 'I like numbers.',
    email: null,
    phone: null,
    qualifications: [],
    languages: ['en'],
    classes: { term: null, list: [] },
  },
  token,
  publishedAt: T0,
  revision: 1,
});
const rows = (p: StaffProfile): ProfilePartRow[] =>
  (Object.keys(p.levels) as (keyof StaffProfile['levels'])[])
    .filter(k => p.levels[k] !== 'off')
    .sort()
    .map(part => ({
      tenantId: TN,
      personId: p.personId,
      part,
      level: p.levels[part] as ProfilePartRow['level'],
      value: part === 'name' ? p.values.name : part === 'subjects' ? p.values.subjects : part === 'bio' ? p.values.bio : true,
    }));
const TOKEN = 'pp_abcdefghijklmnop0123';

export function officeContract(name: string, make: OfficeFactory): void {
  describe(`OfficeStore contract: ${name}`, () => {
    // o owns the school; t teaches class T (learners l, under 18 with guardian g, and a, an adult); s is office staff;
    // h is a second guardian of l; x is outside
    async function school() {
      const { transact: run, reminders } = await make();
      const s = sampleTenant(TN, 'o', { kind: 'school' });
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      const members: [string, Role][] = [
        ['t', 'teacher'],
        ['s', 'staff'],
        ['l', 'learner'],
        ['a', 'learner'],
        ['g', 'guardian'],
        ['h', 'guardian'],
      ];
      for (const [personId, role] of members)
        await run('o', tx =>
          tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      await run('o', tx =>
        tx.consent.signDpa({
          tenantId: TN,
          textVersion: 'dpa@2026-12-23',
          signedBy: 'o',
          signerName: 'O',
          signerRole: 'Owner',
          signedAt: T0,
        }),
      );
      await run('t', tx => tx.classroom.createSpace(space('cl_tclass1', 't')));
      await run('t', tx => tx.enrolment.createInvitation(invite('iv_tclass1', 'ABCDEFGH', 'cl_tclass1', 't')));
      await run('l', tx => tx.enrolment.accept('ABCDEFGH', 'en_l1', T0 + 1));
      await run('a', tx => tx.enrolment.accept('ABCDEFGH', 'en_a1', T0 + 1));
      for (const g of ['g', 'h'])
        await run('o', tx =>
          tx.access.addRelation({ tenantId: TN, subjectId: g, relation: 'guardian_of', objectId: 'l', createdBy: 'o', createdAt: T0 }),
        );
      return { run, reminders };
    }

    test('office hours: written by their staff member at their revision, read by every member', async () => {
      const { run } = await school();
      assert.equal(await run('t', tx => tx.office.saveOfficeHours(hours('t'), 0)), true);
      assert.equal(await run('t', tx => tx.office.saveOfficeHours(hours('t', { revision: 2 }), 0)), false, 'moved on');
      assert.equal(await run('t', tx => tx.office.saveOfficeHours(hours('t', { revision: 2, noticeHours: 4 }), 1)), true);
      const read = await run('l', tx => tx.office.officeHours(TN, 't'));
      assert.equal(read?.noticeHours, 4);
      assert.equal(read.windows[0]?.place.kind, 'video');
      assert.equal(await run('a', tx => tx.office.officeHours(TN, 's')), null);
      await assert.rejects(
        run('l', tx => tx.office.saveOfficeHours(hours('l'), 0)),
        'a learner keeps no office hours',
      );
      assert.equal(
        await run('s', tx => tx.office.saveOfficeHours(hours('t', { revision: 3 }), 2)).catch(() => false),
        false,
        'not one’s own',
      );
      assert.equal((await run('t', tx => tx.office.officeHours(TN, 't')))?.revision, 2);
    });

    test('a booking: for oneself or a ward, never two at once, never more than the slot takes; its load has no names', async () => {
      const { run } = await school();
      const at = T0 + 30 * H;
      assert.equal(await run('a', tx => tx.office.book(booking('ob_aaaaaa1', 't', 'a', 'a', at))), 'booked');
      assert.equal(
        await run('g', tx => tx.office.book(booking('ob_lllllll1', 't', 'l', 'g', at, { minorId: 'l' }))),
        'full',
        'one-person slot',
      );
      assert.equal(await run('g', tx => tx.office.book(booking('ob_lllllll2', 't', 'l', 'g', at + H / 4, { minorId: 'l' }))), 'booked');
      assert.equal(
        await run('l', tx => tx.office.book(booking('ob_lllllll3', 's', 'l', 'l', at + H / 4))),
        'clash',
        'the learner is busy then',
      );
      await assert.rejects(
        run('a', tx => tx.office.book(booking('ob_aaaaaa2', 't', 'l', 'a', at + H))),
        'not one’s ward',
      );
      await assert.rejects(
        run('x', tx => tx.office.book(booking('ob_xxxxxx1', 't', 'x', 'x', at + H))),
        'not a member',
      );
      // a group slot of 2
      const g2 = { capacity: 2 };
      assert.equal(await run('a', tx => tx.office.book(booking('ob_group01', 's', 'a', 'a', at + 2 * H, g2))), 'booked');
      assert.equal(await run('l', tx => tx.office.book(booking('ob_group02', 's', 'l', 'l', at + 2 * H, g2))), 'booked');
      assert.equal(await run('t', tx => tx.office.book(booking('ob_group03', 's', 't', 't', at + 2 * H, g2))), 'full');
      const load = await run('a', tx => tx.office.load(TN, 's', at, at + 3 * H));
      assert.deepEqual(load, [{ startsAt: at + 2 * H, endsAt: at + 2 * H + H / 4, taken: 2 }]);
    });

    test('who reads a booking: its people, the managers, and a minor’s guardians unless they opted out', async () => {
      const { run } = await school();
      const at = T0 + 30 * H;
      await run('l', tx => tx.office.book(booking('ob_lllllll1', 't', 'l', 'l', at, { minorId: 'l' })));
      const q = { from: T0, to: T0 + 48 * H };
      for (const who of ['t', 'l', 'o', 'g', 'h'])
        assert.deepEqual(
          (await run(who, tx => tx.office.bookings(TN, q))).map(b => b.id),
          ['ob_lllllll1'],
          who,
        );
      for (const who of ['a', 's']) assert.deepEqual(await run(who, tx => tx.office.bookings(TN, q)), [], who);
      await run('h', tx =>
        tx.messaging.setGuardianRules({
          tenantId: TN,
          guardianId: 'h',
          wardId: 'l',
          staffContact: 'school',
          peers: true,
          sees: false,
          updatedAt: T0,
        }),
      );
      assert.deepEqual(await run('h', tx => tx.office.bookings(TN, q)), [], 'opted out');
      assert.equal((await run('g', tx => tx.office.booking(TN, 'ob_lllllll1')))?.attendeeId, 'l');
    });

    test('a person’s bookings in a range (L4-ICS), and cancelling by their people only', async () => {
      const { run } = await school();
      const at = T0 + 30 * H;
      await run('a', tx => tx.office.book(booking('ob_aaaaaa1', 't', 'a', 'a', at)));
      await run('a', tx => tx.office.book(booking('ob_aaaaaa2', 's', 'a', 'a', at + H)));
      const mine = await run('a', tx => tx.office.bookings(TN, { from: at, to: at + 2 * H, personId: 'a' }));
      assert.deepEqual(
        mine.map(b => b.id),
        ['ob_aaaaaa1', 'ob_aaaaaa2'],
      );
      const ts = await run('t', tx => tx.office.bookings(TN, { from: at, to: at + 2 * H, personId: 't' }));
      assert.deepEqual(
        ts.map(b => b.id),
        ['ob_aaaaaa1'],
      );
      assert.deepEqual(await run('t', tx => tx.office.bookings(TN, { from: at + H, to: at + 2 * H, staffId: 't' })), []);
      const c = { at: T0 + H, cause: 'cancelled' as const, reason: 'ill', rescheduledTo: null };
      assert.equal(await run('l', tx => tx.office.cancel(TN, 'ob_aaaaaa1', c)), null, 'not theirs');
      const done = await run('t', tx => tx.office.cancel(TN, 'ob_aaaaaa1', c));
      assert.equal(done?.status, 'cancelled');
      assert.equal(done.cancelledBy, 't');
      assert.equal(await run('a', tx => tx.office.cancel(TN, 'ob_aaaaaa1', c)), null, 'already cancelled');
      assert.deepEqual(
        (await run('a', tx => tx.office.bookings(TN, { from: at, to: at + 2 * H, personId: 'a' }))).map(b => b.id),
        ['ob_aaaaaa2'],
      );
      assert.equal((await run('a', tx => tx.office.bookings(TN, { from: at, to: at + 2 * H, personId: 'a', cancelled: true }))).length, 2);
      assert.equal(
        await run('l', tx => tx.office.book(booking('ob_lllllll1', 't', 'l', 'l', at, { minorId: 'l' }))),
        'booked',
        'the slot is free again',
      );
    });

    test('what the rules know about a ward and a member of the staff, answered only to a guardian of the ward', async () => {
      const { run } = await school();
      const f = await run('g', tx => tx.office.wardFacts(TN, 'l', 't', TODAY));
      assert.equal(f.meMinor, true);
      assert.equal(f.otherTeachesMe, true);
      await assert.rejects(
        run('a', tx => tx.office.wardFacts(TN, 'l', 't', TODAY)),
        'not a guardian of l',
      );
    });

    test('a profile: its settings the person’s alone, its parts read by their audience, its public parts through its link', async () => {
      const { run } = await school();
      const p = profile('t', { subjects: 'school', bio: 'families', officeHours: 'public', name: 'public' }, TOKEN);
      await run('t', tx => tx.office.saveOfficeHours(hours('t'), 0));
      assert.equal(await run('t', tx => tx.office.saveProfile(p, rows(p), 0)), true);
      assert.equal(await run('t', tx => tx.office.saveProfile(p, rows(p), 0)), false, 'moved on');
      assert.equal((await run('t', tx => tx.office.profile(TN)))?.token, TOKEN);
      assert.equal(await run('l', tx => tx.office.profile(TN)), null, 'the settings are the person’s own');
      await assert.rejects(
        run('l', tx => tx.office.saveProfile({ ...profile('l', {}, null) }, [], 0)),
        'a learner has no profile',
      );
      const parts = async (who: string) => (await run(who, tx => tx.office.profileParts(TN, 't'))).map(r => r.part).sort();
      assert.deepEqual(await parts('l'), ['bio', 'name', 'officeHours', 'role', 'subjects']);
      assert.deepEqual(await parts('g'), ['bio', 'name', 'officeHours']);
      assert.deepEqual(await parts('x'), []);
      const pub = await run('anonymous', tx => tx.office.publicProfile(TOKEN));
      assert.deepEqual(pub?.parts.map(r => r.part).sort(), ['name', 'officeHours']);
      assert.equal(pub.officeHours?.windows[0]?.place.url, null, 'no link to the call through the public profile');
      assert.equal(await run('anonymous', tx => tx.office.publicProfile('pp_nothingnothing0000')), null);
      await run('o', tx => tx.features.setSwitch({ tenantId: TN, feature: 'office', enabled: false, setBy: 'o', setAt: T0 }));
      assert.equal(await run('anonymous', tx => tx.office.publicProfile(TOKEN)), null, 'switched off: the link shows nothing');
    });

    test('reminders: once per booking that starts within the time ahead, to its people', async () => {
      const { run, reminders } = await school();
      await run('g', tx => tx.office.book(booking('ob_lllllll1', 't', 'l', 'g', T0 + 2 * H, { minorId: 'l' })));
      await run('a', tx => tx.office.book(booking('ob_aaaaaa1', 't', 'a', 'a', T0 + 50 * H)));
      assert.equal(await reminders.remind(T0, 24 * H, 100), 1);
      assert.equal(await reminders.remind(T0 + 60_000, 24 * H, 100), 0, 'once');
      for (const who of ['l', 'g', 't']) {
        const mine = await run(who, tx => tx.notify.mine(null, 10, false));
        assert.deepEqual(
          mine.filter(n => n.kind === 'office.reminder').map(n => n.params['bookingId']),
          ['ob_lllllll1'],
          who,
        );
      }
      assert.deepEqual(
        (await run('a', tx => tx.notify.mine(null, 10, false))).filter(n => n.kind === 'office.reminder'),
        [],
      );
    });

    test('reminders: never to someone who left or whose erasure is under way (phase-4 review S1-23)', async () => {
      const { run, reminders } = await school();
      await run('g', tx => tx.office.book(booking('ob_lllllll1', 't', 'l', 'g', T0 + 2 * H, { minorId: 'l' })));
      await run('a', tx => tx.office.book(booking('ob_aaaaaa1', 't', 'a', 'a', T0 + 3 * H)));
      await run('o', tx => tx.tenancy.endMembership(TN, 'g', T0 + 10));
      assert.equal(
        await run('a', tx =>
          tx.retention.requestErasure({
            id: 'er_office01',
            tenantId: TN,
            subjectId: 'a',
            requestedBy: 'a',
            status: 'requested',
            createdAt: T0 + 10,
            finishedAt: null,
          }),
        ),
        true,
      );
      assert.equal(await reminders.remind(T0 + 20, 24 * H, 100), 2);
      const got = async (who: string): Promise<unknown[]> =>
        (await run(who, tx => tx.notify.mine(null, 10, false)))
          .filter(n => n.kind === 'office.reminder')
          .map(n => n.params['bookingId'])
          .sort();
      assert.deepEqual(await got('t'), ['ob_aaaaaa1', 'ob_lllllll1'], 'the staff member, still a member');
      assert.deepEqual(await got('l'), ['ob_lllllll1']);
      assert.deepEqual(await got('a'), [], 'whose erasure is under way');
      assert.deepEqual(await got('g'), [], 'who left');
    });
  });
}

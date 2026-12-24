/// <reference types="node" />
/**
 * The TutoringStore contract (plan T1-TUT, docs/adr/042): every adapter passes it, with the same answers as
 * cloud/sql/institutions/019_tutoring.sql and the generated policies. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Availability, Booking, Client } from '../../contracts/tutoring.ts';
import type { Role } from '../../contracts/tenancy.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

export const T0 = Date.UTC(2027, 0, 4, 10);
export const H = 3_600_000;
export const TN = 'tn_tutor01';

export const client = (id: string, learnerId: string, tutorId = 't', over: Partial<Client> = {}): Client => ({
  id,
  tenantId: TN,
  tutorId,
  learnerId,
  name: `Client ${learnerId}`,
  payer: 'learner',
  guardianId: null,
  createdAt: T0,
  ...over,
});
const availability = (tutorId: string): Availability => ({
  tenantId: TN,
  tutorId,
  timeZone: 'Europe/Athens',
  rules: [{ day: 1, start: '16:00', end: '20:00' }],
  lessonMinutes: 60,
  bufferMinutes: 0,
  noticeHours: 0,
  horizonDays: 60,
  freeCancelHours: 24,
  lateCancelPercent: 100,
  setAt: T0,
});
export const booking = (id: string, c: Client, start: number, by: string, hours = 1): Booking => ({
  id,
  tenantId: TN,
  tutorId: c.tutorId,
  clientId: c.id,
  learnerId: c.learnerId,
  startsAt: start,
  endsAt: start + hours * H,
  status: 'confirmed',
  bookedBy: by,
  bookedAt: T0,
  cancelledBy: null,
  cancelledAt: null,
  late: false,
  chargePercent: 0,
  reason: '',
});

// o owns the tenant, t and u tutor, l and m learn, g is l's guardian; x is outside
export async function practice(make: TenancyFactory) {
  const run = await make();
  const s = sampleTenant(TN, 'o');
  await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
  const members: [string, Role][] = [
    ['t', 'teacher'],
    ['u', 'teacher'],
    ['l', 'learner'],
    ['m', 'learner'],
    ['g', 'guardian'],
  ];
  for (const [personId, role] of members)
    await run('o', tx =>
      tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
    );
  await run('o', tx =>
    tx.access.addRelation({ tenantId: TN, subjectId: 'g', relation: 'guardian_of', objectId: 'l', createdBy: 'o', createdAt: T0 }),
  );
  return run;
}

export function tutoringContract(name: string, make: TenancyFactory): void {
  describe(`TutoringStore contract: ${name}`, () => {
    test('clients: a tutor’s own, of learners of the tenant; read by the learner and their guardian; notes are the tutor’s', async () => {
      const run = await practice(make);
      const cl = client('ct_tl00001', 'l', 't', { payer: 'guardian', guardianId: 'g' });
      await assert.rejects(
        run('l', tx => tx.tutoring.addClient(client('ct_byl0001', 'm', 'l'))),
        'a learner tutors nobody',
      );
      await assert.rejects(
        run('t', tx => tx.tutoring.addClient(client('ct_inu0001', 'l', 'u'))),
        'nor in another tutor’s name',
      );
      await assert.rejects(
        run('t', tx => tx.tutoring.addClient(client('ct_tx00001', 'x'))),
        'x is no learner of the tenant',
      );
      await assert.rejects(
        run('t', tx => tx.tutoring.addClient(client('ct_tg00001', 'm', 't', { payer: 'guardian', guardianId: 'g' }))),
        'g is not m’s guardian',
      );
      await run('t', tx => tx.tutoring.addClient(cl));
      await assert.rejects(
        run('t', tx => tx.tutoring.addClient(client('ct_tl00002', 'l'))),
        'once per tutor and learner',
      );
      await run('u', tx => tx.tutoring.addClient(client('ct_ul00001', 'l', 'u')));
      assert.deepEqual(await run('l', tx => tx.tutoring.client('ct_tl00001')), cl);
      assert.equal((await run('g', tx => tx.tutoring.client('ct_tl00001')))?.guardianId, 'g');
      assert.equal(await run('m', tx => tx.tutoring.client('ct_tl00001')), null, 'another learner sees nothing');
      assert.equal(await run('u', tx => tx.tutoring.client('ct_tl00001')), null, 'nor another tutor');
      assert.equal((await run('o', tx => tx.tutoring.clients(TN, 't'))).length, 1, 'a manager reads them');
      await run('t', tx =>
        tx.tutoring.addNote({ id: 'cn_note0001', tenantId: TN, clientId: 'ct_tl00001', tutorId: 't', text: 'Fractions', writtenAt: T0 }),
      );
      await assert.rejects(
        run('u', tx =>
          tx.tutoring.addNote({ id: 'cn_note0002', tenantId: TN, clientId: 'ct_tl00001', tutorId: 'u', text: 'Mine?', writtenAt: T0 }),
        ),
        'a note only on one’s own client',
      );
      assert.deepEqual(
        (await run('t', tx => tx.tutoring.notes('ct_tl00001'))).map(n => n.text),
        ['Fractions'],
      );
      for (const p of ['l', 'g', 'o', 'u']) assert.deepEqual(await run(p, tx => tx.tutoring.notes('ct_tl00001')), [], `${p} reads no note`);
    });

    test('bookings: never two of one tutor at once; cancelled once; busy spans for members only', async () => {
      const run = await practice(make);
      const cl = client('ct_tl00001', 'l');
      const cm = client('ct_tm00001', 'm');
      await run('t', tx => tx.tutoring.addClient(cl));
      await run('t', tx => tx.tutoring.addClient(cm));
      await assert.rejects(
        run('l', tx => tx.tutoring.setAvailability(availability('l'))),
        'a learner sets no availability',
      );
      await run('t', tx => tx.tutoring.setAvailability(availability('t')));
      await run('t', tx => tx.tutoring.setAvailability({ ...availability('t'), lessonMinutes: 45 }));
      assert.equal((await run('m', tx => tx.tutoring.availability(TN, 't')))?.lessonMinutes, 45, 'members read it, replaced');
      assert.equal(await run('x', tx => tx.tutoring.availability(TN, 't')), null);
      const start = T0 + 48 * H;
      assert.equal(await run('l', tx => tx.tutoring.book(booking('bk_l000001', cl, start, 'l'))), true);
      assert.equal(await run('t', tx => tx.tutoring.book(booking('bk_m000001', cm, start + H / 2, 't'))), false, 'overlapping: refused');
      assert.equal(await run('m', tx => tx.tutoring.book(booking('bk_m000002', cm, start - H / 2, 'm'))), false, 'from either side');
      assert.equal(await run('m', tx => tx.tutoring.book(booking('bk_m000003', cm, start + H, 'm'))), true, 'right after: fine');
      await assert.rejects(
        run('m', tx => tx.tutoring.book(booking('bk_m000004', cl, start + 5 * H, 'm'))),
        'm books no lesson of l',
      );
      assert.equal(await run('g', tx => tx.tutoring.book(booking('bk_g000001', cl, start + 5 * H, 'g'))), true, 'l’s guardian books for l');
      assert.deepEqual(
        await run('m', tx => tx.tutoring.busy(TN, 't', start - 24 * H, start + 24 * H)),
        [
          { startsAt: start, endsAt: start + H },
          { startsAt: start + H, endsAt: start + 2 * H },
          { startsAt: start + 5 * H, endsAt: start + 6 * H },
        ],
        'any member sees when the tutor is busy',
      );
      assert.deepEqual(await run('x', tx => tx.tutoring.busy(TN, 't', start - 24 * H, start + 24 * H)), [], 'an outsider does not');
      assert.deepEqual(
        (await run('m', tx => tx.tutoring.bookings(TN, 't', start - 24 * H, start + 24 * H))).map(b => b.id),
        ['bk_m000003'],
        'm sees only m’s',
      );
      assert.equal((await run('t', tx => tx.tutoring.bookings(TN, 't', start - 24 * H, start + 24 * H))).length, 3);
      assert.equal(await run('m', tx => tx.tutoring.cancel('bk_l000001', T0, false, 0, '')), false, 'm cancels no lesson of l');
      await assert.rejects(
        run('l', tx => tx.tutoring.cancel('bk_l000001', T0 + H, false, 50, '')),
        'no share is charged for a cancelling in time',
      );
      assert.equal(await run('l', tx => tx.tutoring.cancel('bk_l000001', T0 + H, true, 50, 'Ill')), true);
      assert.equal(await run('l', tx => tx.tutoring.cancel('bk_l000001', T0 + 2 * H, false, 0, '')), false, 'cancelled once');
      await assert.rejects(
        run('m', tx => tx.tutoring.cancel('bk_m000003', start + H, true, 100, '')),
        'once the lesson started, the learner’s side cancels nothing (S2-05)',
      );
      assert.equal(await run('t', tx => tx.tutoring.cancel('bk_m000003', start + 2 * H, false, 0, 'not held')), true, 'its tutor may');
      const gone = await run('t', tx => tx.tutoring.booking('bk_l000001'));
      assert.equal(gone?.status, 'cancelled');
      assert.equal(gone.cancelledBy, 'l');
      assert.equal(gone.cancelledAt, T0 + H);
      assert.equal(gone.late, true);
      assert.equal(gone.chargePercent, 50, 'the share is kept on the booking (S2-17)');
      assert.equal(gone.reason, 'Ill');
      assert.equal(await run('t', tx => tx.tutoring.book(booking('bk_m000005', cm, start, 't'))), true, 'its time is free again');
    });

    test('a learner’s and a guardian’s own clients, and bookings of several clients at once', async () => {
      const run = await practice(make);
      const cl = client('ct_tl00001', 'l', 't', { payer: 'guardian', guardianId: 'g' });
      const cm = client('ct_tm00001', 'm');
      const ul = client('ct_ul00001', 'l', 'u', { name: 'Lena' });
      for (const [who, c] of [
        ['t', cl],
        ['t', cm],
        ['u', ul],
      ] as const)
        await run(who, tx => tx.tutoring.addClient(c));
      assert.deepEqual((await run('l', tx => tx.tutoring.mine(TN))).map(c => c.id).sort(), ['ct_tl00001', 'ct_ul00001'], 'l’s two');
      assert.deepEqual((await run('g', tx => tx.tutoring.mine(TN))).map(c => c.id).sort(), ['ct_tl00001', 'ct_ul00001'], 'and g’s');
      assert.deepEqual(
        (await run('m', tx => tx.tutoring.mine(TN))).map(c => c.id),
        ['ct_tm00001'],
      );
      assert.deepEqual(await run('o', tx => tx.tutoring.mine(TN)), [], 'a manager reads every client, but none is theirs');
      assert.deepEqual(await run('x', tx => tx.tutoring.mine(TN)), []);
      const start = T0 + 48 * H;
      await run('t', tx => tx.tutoring.book(booking('bk_l000001', cl, start, 't')));
      await run('t', tx => tx.tutoring.book(booking('bk_m000001', cm, start + 2 * H, 't')));
      await run('u', tx => tx.tutoring.book(booking('bk_u000001', ul, start, 'u')));
      const of = (who: string) => run(who, tx => tx.tutoring.bookingsOf(['ct_tl00001', 'ct_tm00001', 'ct_ul00001'], T0, T0 + 99 * H));
      assert.deepEqual(
        (await of('g')).map(b => b.id),
        ['bk_l000001', 'bk_u000001'],
        'g reads l’s, of both tutors',
      );
      assert.deepEqual(
        (await of('m')).map(b => b.id),
        ['bk_m000001'],
      );
      assert.deepEqual(await run('t', tx => tx.tutoring.bookingsOf([], T0, T0 + 99 * H)), []);
      // the next booking of each client, one each (R2-S2-16)
      await run('t', tx => tx.tutoring.book(booking('bk_l000002', cl, start + 24 * H, 't')));
      const next = (who: string, after: number) =>
        run(who, tx => tx.tutoring.nextBookings(['ct_tl00001', 'ct_tm00001', 'ct_ul00001'], after)).then(bs => bs.map(b => b.id));
      assert.deepEqual(await next('t', T0), ['bk_l000001', 'bk_m000001'], 'one per client, the next; the tutor’s own clients');
      assert.deepEqual(await next('g', start + 3 * H), ['bk_l000002'], 'after the first lesson: the next one');
      assert.deepEqual(await run('t', tx => tx.tutoring.nextBookings([], T0)), []);
      assert.deepEqual(
        (await run('t', tx => tx.tutoring.clientsByIds(['ct_tl00001', 'ct_ul00001']))).map(c => c.id),
        ['ct_tl00001'],
        'clients by id, as the person may see them',
      );
      assert.deepEqual(await run('t', tx => tx.tutoring.clientsByIds([])), []);
    });

    test('a tutor busy in another tenant is busy here too, as times only (S2-19)', async () => {
      const run = await practice(make);
      const cl = client('ct_tl00001', 'l');
      await run('t', tx => tx.tutoring.addClient(cl));
      const start = T0 + 48 * H;
      await run('t', tx => tx.tutoring.book(booking('bk_l000001', cl, start, 't')));
      // a second tenant where t also teaches, and its learner k
      const s2 = sampleTenant('tn_tutor02', 'p');
      await run('p', tx => tx.tenancy.createTenant(s2.tenant, s2.owner));
      for (const [personId, role] of [
        ['t', 'teacher'],
        ['k', 'learner'],
      ] as const)
        await run('p', tx =>
          tx.tenancy.addMembership({ tenantId: 'tn_tutor02', personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      assert.deepEqual(
        await run('k', tx => tx.tutoring.busy('tn_tutor02', 't', start - H, start + 2 * H)),
        [{ startsAt: start, endsAt: start + H }],
        'k sees the hour t teaches in the other tenant',
      );
      assert.deepEqual(await run('k', tx => tx.tutoring.busy('tn_tutor02', 'u', start - H, start + 2 * H)), [], 'u is no member there');
    });
  });
}

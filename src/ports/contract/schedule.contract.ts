/// <reference types="node" />
/**
 * The ScheduleStore contract (plan D1-SYL, docs/adr/080): every adapter passes it, with the same answers as
 * cloud/sql/institutions/046_schedule.sql and the generated policies. A syllabus leans on a Roadmap attached to the class
 * and moves on by revision; the class's members read it, its teachers change it; releases are kept one per Roadmap and
 * step; a teacher and a class are never in two active meetings at once; a cancelled meeting gives its room back; every
 * member sees when meetings are held. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Role } from '../../contracts/tenancy.ts';
import type { ContentRelease, Meeting, Syllabus, Timetable } from '../../contracts/schedule.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2027, 0, 4, 7);
const H = 3_600_000;
const TN = 'tn_sched01';
const CL = 'cl_sched01';
const CL2 = 'cl_sched02';
const RM = 'cmaths01';

const syllabus = (by: string, over: Partial<Syllabus> = {}): Syllabus => ({
  tenantId: TN,
  classId: CL,
  roadmapId: RM,
  steps: [
    { stepId: 's1', title: 'Fractions', on: null },
    { stepId: 's2', title: 'Decimals', on: '2027-01-12' },
  ],
  updatedBy: by,
  updatedAt: T0,
  revision: 1,
  ...over,
});
const release = (by: string, stepId: string | null, opensAt: number): ContentRelease => ({
  tenantId: TN,
  classId: CL,
  roadmapId: RM,
  stepId,
  on: '2027-01-11',
  at: '08:00',
  timeZone: 'Europe/Athens',
  opensAt,
  scheduledBy: by,
  scheduledAt: T0,
});
const meeting = (id: string, classId: string, teacherId: string, from: number, over: Partial<Meeting> = {}): Meeting => ({
  id,
  tenantId: TN,
  classId,
  slotId: 'ts_slot0001',
  day: '2027-01-11',
  startsAt: from,
  endsAt: from + H,
  teacherId,
  resourceId: null,
  reservationId: null,
  status: 'active',
  cancelledBy: null,
  cancelledAt: null,
  ...over,
});
const timetable = (by: string): Timetable => ({
  tenantId: TN,
  classId: CL,
  timeZone: 'Europe/Athens',
  from: '2027-01-11',
  until: '2027-06-15',
  slots: [{ id: 'ts_slot0001', weekday: 1, starts: '08:00', ends: '08:45', teacherId: 't', resourceId: null }],
  setBy: by,
  setAt: T0,
  revision: 1,
});

export function scheduleContract(name: string, make: TenancyFactory): void {
  describe(`ScheduleStore contract: ${name}`, () => {
    // o owns a school; t teaches CL (with Roadmap RM attached), u teaches CL2; l learns in CL; m is a learner elsewhere
    async function school() {
      const run = await make();
      const s = sampleTenant(TN, 'o', { kind: 'school', structure: 'units', maxMembers: 3000 });
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      const members: [string, Role][] = [
        ['t', 'teacher'],
        ['u', 'teacher'],
        ['l', 'learner'],
        ['m', 'learner'],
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
      await run('t', tx =>
        tx.classroom.createSpace({ id: CL, tenantId: TN, title: '2B maths', unitId: null, createdBy: 't', createdAt: T0 }),
      );
      await run('u', tx =>
        tx.classroom.createSpace({ id: CL2, tenantId: TN, title: 'Greek A', unitId: null, createdBy: 'u', createdAt: T0 }),
      );
      await run('t', tx =>
        tx.enrolment.createInvitation({
          id: 'iv_sched01',
          tenantId: TN,
          code: 'ABCDEFGH',
          role: 'learner',
          classId: CL,
          maxUses: 10,
          uses: 0,
          expiresAt: T0 + 86_400_000,
          status: 'active',
          createdBy: 't',
          createdAt: T0,
          revokedBy: null,
          revokedAt: null,
        }),
      );
      await run('l', tx => tx.enrolment.accept('ABCDEFGH', 'en_sched01', T0 + 1));
      return run;
    }
    const attach = async (run: Awaited<ReturnType<typeof school>>) =>
      run('t', tx => tx.classroom.attach({ tenantId: TN, classId: CL, roadmapId: RM, title: 'Maths', attachedBy: 't', attachedAt: T0 }));

    test('a syllabus: only of a Roadmap attached to the class; by revision; its members read it, outsiders nothing', async () => {
      const run = await school();
      await assert.rejects(
        run('t', tx => tx.schedule.saveSyllabus(syllabus('t'), 0)),
        'not attached yet',
      );
      await attach(run);
      assert.equal(
        await run('l', tx => tx.schedule.saveSyllabus(syllabus('l'), 0)).catch(() => 'refused'),
        'refused',
        'a learner changes nothing',
      );
      assert.equal(await run('t', tx => tx.schedule.saveSyllabus(syllabus('t'), 0)), true);
      assert.equal(await run('t', tx => tx.schedule.saveSyllabus(syllabus('t'), 0)), false, 'there already');
      const read = await run('l', tx => tx.schedule.syllabus(TN, CL, RM));
      assert.equal(read?.revision, 1);
      assert.deepEqual(read.steps, syllabus('t').steps);
      assert.equal(await run('m', tx => tx.schedule.syllabus(TN, CL, RM)), null, 'a learner of no such class');
      assert.equal(await run('u', tx => tx.schedule.syllabus(TN, CL, RM)), null, 'a teacher of another class');
      const next = syllabus('o', { steps: [{ stepId: 's1', title: 'Fractions', on: '2027-01-11' }], revision: 2 });
      assert.equal(await run('o', tx => tx.schedule.saveSyllabus(next, 2)), false, 'a stale revision');
      assert.equal(await run('o', tx => tx.schedule.saveSyllabus(next, 1)), true, 'a manager changes it');
      const again = await run('t', tx => tx.schedule.syllabi(TN, CL));
      assert.equal(again.length, 1);
      assert.equal(again[0]?.revision, 2);
      assert.equal(again[0].steps[0]?.on, '2027-01-11');
    });

    test('releases: one per Roadmap and step, replaced, dropped; read in the order they open', async () => {
      const run = await school();
      await attach(run);
      await run('t', tx => tx.schedule.saveSyllabus(syllabus('t'), 0));
      await run('t', tx => tx.schedule.saveRelease(release('t', null, T0 + 5 * H)));
      await run('t', tx => tx.schedule.saveRelease(release('t', 's2', T0 + 2 * H)));
      await run('t', tx => tx.schedule.saveRelease(release('t', 's2', T0 + 3 * H)));
      await assert.rejects(
        run('l', tx => tx.schedule.saveRelease(release('l', 's1', T0))),
        'a learner releases nothing',
      );
      const seen = await run('l', tx => tx.schedule.releases(TN, CL));
      assert.deepEqual(
        seen.map(r => `${r.stepId ?? '*'}@${String(r.opensAt - T0)}`),
        [`s2@${String(3 * H)}`, `*@${String(5 * H)}`],
      );
      assert.equal(seen[0]?.on, '2027-01-11');
      assert.equal(seen[0].at, '08:00');
      assert.deepEqual(await run('m', tx => tx.schedule.releases(TN, CL)), []);
      assert.equal(await run('l', tx => tx.schedule.dropRelease(TN, CL, RM, 's2')), false, 'a learner drops nothing');
      assert.equal(await run('t', tx => tx.schedule.dropRelease(TN, CL, RM, 's2')), true);
      assert.equal(await run('t', tx => tx.schedule.dropRelease(TN, CL, RM, 's2')), false, 'gone already');
      assert.equal((await run('t', tx => tx.schedule.releases(TN, CL))).length, 1);
    });

    test('a timetable by revision; meetings never overlap for a teacher or a class; every member sees when they are', async () => {
      const run = await school();
      assert.equal(await run('l', tx => tx.schedule.saveTimetable(timetable('l'), 0)).catch(() => 'refused'), 'refused');
      assert.equal(await run('t', tx => tx.schedule.saveTimetable(timetable('t'), 0)), true);
      assert.equal(await run('t', tx => tx.schedule.saveTimetable(timetable('t'), 0)), false);
      assert.equal((await run('l', tx => tx.schedule.timetable(TN, CL)))?.slots[0]?.starts, '08:00');
      assert.equal(await run('m', tx => tx.schedule.timetable(TN, CL)), null);
      assert.equal(await run('t', tx => tx.schedule.saveTimetable({ ...timetable('t'), until: '2027-06-30' }, 1)), true);
      assert.equal((await run('t', tx => tx.schedule.timetable(TN, CL)))?.revision, 2);

      const at = T0 + 24 * H;
      assert.equal(await run('t', tx => tx.schedule.addMeeting(meeting('mt_a000001', CL, 't', at))), true);
      assert.equal(await run('t', tx => tx.schedule.addMeeting(meeting('mt_a000002', CL, 'o', at + H / 2))), false, 'the class is busy');
      assert.equal(await run('u', tx => tx.schedule.addMeeting(meeting('mt_b000001', CL2, 't', at + H / 2))), false, 'the teacher is busy');
      await assert.rejects(
        run('u', tx => tx.schedule.addMeeting(meeting('mt_b000002', CL, 'u', at + 5 * H))),
        'u does not teach CL',
      );
      assert.equal(await run('o', tx => tx.schedule.addMeeting(meeting('mt_b000003', CL2, 't', at + H))), true, 'back to back is fine');
      await assert.rejects(
        run('l', tx => tx.schedule.addMeeting(meeting('mt_c000001', CL, 't', at + 5 * H))),
        'a learner adds none',
      );
      const all = await run('m', tx => tx.schedule.meetings(TN, {}, at, at + 3 * H));
      assert.deepEqual(
        all.map(m => m.id),
        ['mt_a000001', 'mt_b000003'],
        'any member sees when they are held',
      );
      assert.deepEqual(
        (await run('l', tx => tx.schedule.meetings(TN, { teacherId: 't', classIds: [CL2] }, at, at + 3 * H))).map(m => m.id),
        ['mt_b000003'],
      );
      assert.deepEqual(await run('x', tx => tx.schedule.meetings(TN, {}, at, at + 3 * H)), [], 'an outsider sees none');
    });

    test("cancelling a class's meetings from a moment on gives their rooms back, whoever reserved them", async () => {
      const run = await school();
      await run('o', tx =>
        tx.school.addResource({
          id: 'rs_room0001',
          tenantId: TN,
          unitId: null,
          kind: 'room',
          name: 'Room 1',
          capacity: 30,
          place: { campus: null, building: null, floor: null, plan: null, x: null, y: null },
          createdBy: 'o',
          createdAt: T0,
        }),
      );
      const at = T0 + 24 * H;
      const reserve = (id: string, from: number, by: string) =>
        run(by, tx =>
          tx.school.reserve({
            id,
            tenantId: TN,
            resourceId: 'rs_room0001',
            startsAt: from,
            endsAt: from + H,
            title: '2B maths',
            classId: CL,
            reservedBy: by,
            reservedAt: T0,
            status: 'active',
            cancelledBy: null,
            cancelledAt: null,
          }),
        );
      assert.equal(await reserve('rv_room0001', at, 'o'), true);
      assert.equal(await reserve('rv_room0002', at + 24 * H, 'o'), true);
      const room = { resourceId: 'rs_room0001' };
      await run('o', tx => tx.schedule.addMeeting(meeting('mt_r000001', CL, 't', at, { ...room, reservationId: 'rv_room0001' })));
      await run('o', tx => tx.schedule.addMeeting(meeting('mt_r000002', CL, 't', at + 24 * H, { ...room, reservationId: 'rv_room0002' })));
      assert.deepEqual(
        await run('l', tx => tx.schedule.cancelMeetings(TN, CL, at, 'l', T0 + 2)).catch(() => 'refused'),
        [],
        'a learner cancels none',
      );
      const gone = await run('t', tx => tx.schedule.cancelMeetings(TN, CL, at + H, 't', T0 + 3));
      assert.deepEqual(
        gone.map(m => m.id),
        ['mt_r000002'],
        'only those from the moment on',
      );
      assert.deepEqual(
        (await run('t', tx => tx.schedule.meetings(TN, { resourceIds: ['rs_room0001'] }, at, at + 48 * H))).map(m => m.id),
        ['mt_r000001'],
      );
      const left = await run('t', tx => tx.school.reservations(TN, ['rs_room0001'], at, at + 48 * H));
      assert.deepEqual(
        left.map(r => r.id),
        ['rv_room0001'],
        "the room is free again (o's reservation cancelled by t's change)",
      );
      assert.equal((await run('o', tx => tx.school.reservation(TN, 'rv_room0002')))?.cancelledBy, 't');
      assert.equal(await reserve('rv_room0003', at + 24 * H, 'o'), true, 'and can be taken');
    });
  });
}

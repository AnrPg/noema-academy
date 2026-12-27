/// <reference types="node" />
/**
 * The SchoolStore contract (plan S1-HIER, docs/adr/075, 076): every adapter passes it, with the same answers as
 * cloud/sql/institutions/042_school.sql and the generated policies. The unit tree and its paths, roles given in a unit
 * holding there and below (never above or beside), calendars, branding, rooms with no double booking, a class's staff.
 * `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClassSpace } from '../../contracts/classroom.ts';
import type { Role } from '../../contracts/tenancy.ts';
import type { Branding, CalendarPeriod, OrgUnit, Reservation, Resource, UnitKind, UnitRole } from '../../contracts/school.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 24, 9);
const H = 3_600_000;
const TN = 'tn_school1';

const unit = (id: string, parentId: string | null, kind: UnitKind, over: Partial<OrgUnit> = {}): OrgUnit => ({
  id,
  tenantId: TN,
  parentId,
  kind,
  name: `Unit ${id}`,
  code: null,
  classId: null,
  status: 'active',
  createdBy: 'o',
  createdAt: T0,
  archivedAt: null,
  updatedAt: T0,
  revision: 1,
  ...over,
});
const given = (id: string, unitId: string, personId: string, role: string, by = 'o'): UnitRole => ({
  id,
  tenantId: TN,
  unitId,
  personId,
  role,
  grantedBy: by,
  grantedAt: T0,
  revokedBy: null,
  revokedAt: null,
});
const room = (id: string, unitId: string | null, by = 'o', over: Partial<Resource> = {}): Resource => ({
  id,
  tenantId: TN,
  unitId,
  kind: 'room',
  name: `Room ${id}`,
  capacity: 30,
  place: { campus: 'Main', building: 'A', floor: '1', plan: 'vault:plans/a1', x: 0.2, y: 0.4 },
  createdBy: by,
  createdAt: T0,
  ...over,
});
const booking = (id: string, resourceId: string, from: number, to: number, by: string): Reservation => ({
  id,
  tenantId: TN,
  resourceId,
  startsAt: from,
  endsAt: to,
  title: 'Lesson',
  classId: null,
  reservedBy: by,
  reservedAt: T0,
  status: 'active',
  cancelledBy: null,
  cancelledAt: null,
});
const space = (id: string, by: string): ClassSpace => ({
  id,
  tenantId: TN,
  title: `Class ${id}`,
  unitId: null,
  createdBy: by,
  createdAt: T0,
});

export function schoolContract(name: string, make: TenancyFactory): void {
  describe(`SchoolStore contract: ${name}`, () => {
    // o owns a school; root → upper (section) → maths (department) → c2b (class); upper → lang (department) beside maths.
    // h holds no tenant role beyond teacher; t teaches c2b; s is staff; l learns in c2b; x is outside.
    async function school() {
      const run = await make();
      const s = sampleTenant(TN, 'o', { kind: 'school', structure: 'units', maxMembers: 3000 });
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      const members: [string, Role][] = [
        ['h', 'teacher'],
        ['t', 'teacher'],
        ['s', 'staff'],
        ['l', 'learner'],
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
      await run('t', tx => tx.classroom.createSpace(space('cl_c2b0001', 't')));
      await run('o', async tx => {
        await tx.school.createUnit(unit('ou_root001', null, 'school'));
        await tx.school.createUnit(unit('ou_upper01', 'ou_root001', 'section'));
        await tx.school.createUnit(unit('ou_maths01', 'ou_upper01', 'department'));
        await tx.school.createUnit(unit('ou_lang001', 'ou_upper01', 'department'));
        await tx.school.createUnit(unit('ou_c2b0001', 'ou_maths01', 'class', { classId: 'cl_c2b0001' }));
      });
      return run;
    }

    test('the tree: paths up and down, the class unit, one root; a member reads it, an outsider nothing', async () => {
      const run = await school();
      assert.deepEqual(await run('l', tx => tx.school.ancestors(TN, 'ou_c2b0001')), [
        { unitId: 'ou_c2b0001', depth: 0 },
        { unitId: 'ou_maths01', depth: 1 },
        { unitId: 'ou_upper01', depth: 2 },
        { unitId: 'ou_root001', depth: 3 },
      ]);
      assert.deepEqual((await run('t', tx => tx.school.descendants(TN, 'ou_upper01'))).map(x => `${x.unitId}:${String(x.depth)}`).sort(), [
        'ou_c2b0001:2',
        'ou_lang001:1',
        'ou_maths01:1',
        'ou_upper01:0',
      ]);
      assert.equal((await run('t', tx => tx.school.unitOfClass(TN, 'cl_c2b0001')))?.id, 'ou_c2b0001');
      assert.equal((await run('l', tx => tx.school.units(TN, { archived: false }))).length, 5);
      assert.deepEqual(await run('x', tx => tx.school.units(TN, { archived: false })), []);
      assert.equal(await run('x', tx => tx.school.unit(TN, 'ou_root001')), null);
      await assert.rejects(
        run('o', tx => tx.school.createUnit(unit('ou_root002', null, 'school'))),
        'one root',
      );
      await assert.rejects(
        run('t', tx => tx.school.createUnit(unit('ou_other01', 'ou_root001', 'other', { createdBy: 't' }))),
        'a teacher with no role there',
      );
      await assert.rejects(
        run('o', tx => tx.school.createUnit(unit('ou_under01', 'ou_c2b0001', 'other'))),
        'nothing goes under a class',
      );
    });

    test('a move rewires the paths; a cycle, an archived parent and archiving with live children are refused', async () => {
      const run = await school();
      const maths = await run('o', tx => tx.school.unit(TN, 'ou_maths01'));
      assert.ok(maths);
      await assert.rejects(
        run('o', tx => tx.school.saveUnit({ ...maths, parentId: 'ou_c2b0001', revision: 2 }, 1)),
        'not under itself (and nothing under a class)',
      );
      assert.equal(await run('o', tx => tx.school.saveUnit({ ...maths, parentId: 'ou_lang001', revision: 2 }, 1)), true);
      assert.deepEqual(
        (await run('o', tx => tx.school.ancestors(TN, 'ou_c2b0001'))).map(x => x.unitId),
        ['ou_c2b0001', 'ou_maths01', 'ou_lang001', 'ou_upper01', 'ou_root001'],
      );
      assert.equal(await run('o', tx => tx.school.saveUnit({ ...maths, name: 'stale', revision: 2 }, 1)), false, 'a stale revision');
      const lang = await run('o', tx => tx.school.unit(TN, 'ou_lang001'));
      assert.ok(lang);
      await assert.rejects(
        run('o', tx => tx.school.saveUnit({ ...lang, status: 'archived', archivedAt: T0 + 1, revision: 2 }, 1)),
        'it has active units below',
      );
    });

    test('two moves at once never make a cycle: the second waits for the first, then sees it (S2-10)', async () => {
      const run = await school();
      // maths and languages are siblings: "maths under languages" and "languages under maths" each pass alone
      const maths = await run('o', tx => tx.school.unit(TN, 'ou_maths01'));
      const lang = await run('o', tx => tx.school.unit(TN, 'ou_lang001'));
      assert.ok(maths && lang);
      let release = (): void => undefined;
      const hold = new Promise<void>(r => {
        release = r;
      });
      const first = run('o', async tx => {
        const moved = await tx.school.saveUnit({ ...maths, parentId: 'ou_lang001', revision: maths.revision + 1 }, maths.revision);
        await hold;
        return moved;
      });
      await new Promise(r => setTimeout(r, 30));
      const second = run('o', tx =>
        tx.school.saveUnit({ ...lang, parentId: 'ou_maths01', revision: lang.revision + 1 }, lang.revision),
      ).then(
        moved => ({ moved }),
        (e: unknown) => ({ refused: e }),
      );
      await new Promise(r => setTimeout(r, 60));
      release();
      assert.equal(await first, true);
      const out = await second;
      assert.ok('refused' in out || !out.moved, 'the second move is refused: languages would sit under its own child');
      const up = (await run('o', tx => tx.school.ancestors(TN, 'ou_lang001'))).map(x => x.unitId);
      assert.deepEqual(up, ['ou_lang001', 'ou_upper01', 'ou_root001'], 'the tree is still a tree');
    });

    test('a role given in a unit holds there and below, never above or beside; ended, it holds nowhere', async () => {
      const run = await school();
      await run('o', tx =>
        tx.school.saveRole(
          {
            id: 'rl_head0001',
            tenantId: TN,
            name: 'Head',
            actions: ['unit.manage', 'role.assign'],
            createdBy: 'o',
            createdAt: T0,
            updatedAt: T0,
            revision: 1,
          },
          0,
        ),
      );
      assert.equal((await run('t', tx => tx.school.role(TN, 'rl_head0001')))?.name, 'Head', 'every member reads the roles');
      assert.equal(
        await run('t', tx =>
          tx.school.saveRole(
            {
              id: 'rl_mine0001',
              tenantId: TN,
              name: 'Mine',
              actions: ['unit.manage'],
              createdBy: 't',
              createdAt: T0,
              updatedAt: T0,
              revision: 1,
            },
            0,
          ),
        ).catch(() => false),
        false,
        'a teacher defines no role',
      );
      const r = await run('o', tx => tx.school.assignRole(given('ur_h0000001', 'ou_maths01', 'h', 'rl_head0001')));
      assert.equal(r.added, true);
      const again = await run('o', tx => tx.school.assignRole(given('ur_h0000002', 'ou_maths01', 'h', 'rl_head0001')));
      assert.deepEqual([again.added, again.role.id], [false, 'ur_h0000001'], 'given again: the one in force');
      // h manages maths and below (makes a unit under maths), not upper (above) or lang (beside)
      await run('h', tx => tx.school.createUnit(unit('ou_algeb01', 'ou_maths01', 'other', { createdBy: 'h' })));
      await assert.rejects(
        run('h', tx => tx.school.createUnit(unit('ou_hist001', 'ou_upper01', 'department', { createdBy: 'h' }))),
        'not above',
      );
      await assert.rejects(
        run('h', tx => tx.school.createUnit(unit('ou_greek01', 'ou_lang001', 'other', { createdBy: 'h' }))),
        'not beside',
      );
      // h gives a role below, not beside
      assert.equal((await run('h', tx => tx.school.assignRole(given('ur_t0000001', 'ou_c2b0001', 't', 'teacher', 'h')))).added, true);
      await assert.rejects(run('h', tx => tx.school.assignRole(given('ur_t0000002', 'ou_lang001', 't', 'teacher', 'h'))));
      await assert.rejects(
        run('o', tx => tx.school.assignRole(given('ur_x0000001', 'ou_maths01', 'x', 'teacher'))),
        'only a member',
      );
      await assert.rejects(
        run('o', tx => tx.school.assignRole(given('ur_x0000002', 'ou_maths01', 't', 'rl_nothing1'))),
        'a known role',
      );
      assert.deepEqual(
        (await run('h', tx => tx.school.unitRoles(TN, { personId: 'h' }))).map(g => g.unitId),
        ['ou_maths01'],
      );
      const ended = await run('o', tx => tx.school.revokeRole(TN, 'ur_h0000001', 'o', T0 + 5));
      assert.equal(ended?.revokedAt, T0 + 5);
      assert.equal(await run('o', tx => tx.school.revokeRole(TN, 'ur_h0000001', 'o', T0 + 6)), null, 'ended once');
      await assert.rejects(
        run('h', tx => tx.school.createUnit(unit('ou_algeb02', 'ou_maths01', 'other', { createdBy: 'h' }))),
        'ended: nowhere',
      );
      assert.deepEqual(await run('h', tx => tx.school.unitRoles(TN, { personId: 'h' })), []);
      // one given role by its id (phase-4 review S1-15): its manager and its holder read it, ended too; nobody else, and no
      // other tenant's id finds it
      assert.equal((await run('o', tx => tx.school.unitRole(TN, 'ur_h0000001')))?.revokedAt, T0 + 5);
      assert.equal((await run('h', tx => tx.school.unitRole(TN, 'ur_h0000001')))?.personId, 'h');
      assert.equal(await run('x', tx => tx.school.unitRole(TN, 'ur_h0000001')), null, 'an outsider');
      assert.equal(await run('o', tx => tx.school.unitRole('tn_other01', 'ur_h0000001')), null, 'another tenant');
      assert.equal(await run('o', tx => tx.school.unitRole(TN, 'ur_nothere01')), null);
    });

    test('a learner of a class is a learner of every unit above it, of no unit beside it', async () => {
      const run = await school();
      await run('t', tx =>
        tx.enrolment.createInvitation({
          id: 'iv_c2b0001',
          tenantId: TN,
          code: 'ABCDEFGH',
          role: 'learner',
          classId: 'cl_c2b0001',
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
      assert.equal((await run('l', tx => tx.enrolment.accept('ABCDEFGH', 'en_l00001', T0 + 1))).status, 'enrolled');
      assert.equal(await run('o', tx => tx.school.learnerInUnit(TN, 'ou_upper01', 'l')), true);
      assert.equal(await run('o', tx => tx.school.learnerInUnit(TN, 'ou_lang001', 'l')), false);
    });

    test('a calendar: periods replaced at a revision, one open term, read by every member', async () => {
      const run = await school();
      const p = (
        id: string,
        kind: CalendarPeriod['kind'],
        from: string,
        to: string,
        status: CalendarPeriod['status'] = null,
      ): CalendarPeriod => ({
        id,
        tenantId: TN,
        unitId: 'ou_root001',
        kind,
        name: id,
        startsOn: from,
        endsOn: to,
        colour: '#1f77b4',
        status,
      });
      const cal = { tenantId: TN, unitId: 'ou_root001', schoolDays: [1, 2, 3, 4, 5], updatedBy: 'o', updatedAt: T0, revision: 1 };
      const periods = [
        p('cp_term0001', 'term', '2027-09-01', '2027-12-20', 'planned'),
        p('cp_xmas0001', 'holiday', '2027-12-21', '2028-01-06'),
        p('cp_term0002', 'term', '2028-01-07', '2028-06-15', 'planned'),
      ];
      assert.equal(await run('o', tx => tx.school.saveCalendar(cal, periods, 0)), true);
      assert.equal(await run('o', tx => tx.school.saveCalendar(cal, periods, 0)), false, 'a stale revision');
      assert.equal(
        await run('t', tx => tx.school.saveCalendar({ ...cal, updatedBy: 't', revision: 2 }, periods, 1)).catch(() => false),
        false,
        'a teacher with no role',
      );
      assert.equal((await run('l', tx => tx.school.calendar(TN, 'ou_root001')))?.periods.length, 3);
      assert.equal((await run('l', tx => tx.school.calendars(TN, ['ou_maths01', 'ou_root001']))).length, 1);
      assert.equal(await run('o', tx => tx.school.setTermStatus(TN, 'cp_term0001', 'planned', 'open')), true);
      assert.equal(await run('o', tx => tx.school.setTermStatus(TN, 'cp_term0001', 'planned', 'open')), false, 'not planned any more');
      await assert.rejects(
        run('o', tx => tx.school.setTermStatus(TN, 'cp_term0002', 'planned', 'open')),
        'one open term',
      );
      assert.equal((await run('t', tx => tx.school.period(TN, 'cp_term0001')))?.status, 'open');
    });

    test('branding: a manager keeps it; a verified domain is one tenant’s, the answer says no more', async () => {
      const run = await school();
      const b: Branding = {
        tenantId: TN,
        logo: 'vault:logo.png',
        accent: '#1a4f8b',
        domain: 'school.example.org',
        domainStatus: 'verified',
        domainToken: 'tok_0123456789abcdef',
        domainVerifiedAt: T0,
        updatedBy: 'o',
        updatedAt: T0,
        revision: 1,
      };
      assert.equal(await run('t', tx => tx.school.saveBranding({ ...b, updatedBy: 't' }, 0)).catch(() => false), false);
      assert.equal(await run('o', tx => tx.school.saveBranding(b, 0)), true);
      assert.equal((await run('l', tx => tx.school.branding(TN)))?.accent, '#1a4f8b');
      assert.equal(await run('x', tx => tx.school.branding(TN)), null);
      const other = sampleTenant('tn_other01', 'q');
      await run('q', tx => tx.tenancy.createTenant(other.tenant, other.owner));
      assert.equal(await run('q', tx => tx.school.domainTaken('tn_other01', 'school.example.org')), true);
      assert.equal(await run('q', tx => tx.school.domainTaken('tn_other01', 'elsewhere.example.org')), false);
      assert.equal(await run('o', tx => tx.school.domainTaken(TN, 'school.example.org')), false, 'its own is not taken');
    });

    test('rooms: no double booking (touching is fine); cancelled, the slot is free; the free ones found', async () => {
      const run = await school();
      await run('o', async tx => {
        await tx.school.addResource(room('rs_a000001', null));
        await tx.school.addResource(
          room('rs_b000001', 'ou_maths01', 'o', {
            capacity: 12,
            place: { campus: 'Main', building: 'B', floor: null, plan: null, x: null, y: null },
          }),
        );
      });
      await assert.rejects(
        run('t', tx => tx.school.addResource(room('rs_c000001', null, 't'))),
        'a teacher keeps no rooms',
      );
      // one room by its id (S1-15): the school's members read it; an outsider, or another tenant's id, finds nothing
      assert.equal((await run('t', tx => tx.school.resource(TN, 'rs_b000001')))?.capacity, 12);
      assert.equal(await run('x', tx => tx.school.resource(TN, 'rs_b000001')), null, 'an outsider');
      assert.equal(await run('o', tx => tx.school.resource('tn_other01', 'rs_b000001')), null, 'another tenant');
      assert.equal(await run('o', tx => tx.school.resource(TN, 'rs_c000001')), null, 'one never kept');
      const day = Date.UTC(2027, 2, 1, 8);
      assert.equal(await run('t', tx => tx.school.reserve(booking('rv_1000001', 'rs_a000001', day, day + H, 't'))), true);
      assert.equal(
        await run('s', tx => tx.school.reserve(booking('rv_2000001', 'rs_a000001', day + H / 2, day + 2 * H, 's'))),
        false,
        'it overlaps',
      );
      assert.equal(
        await run('s', tx => tx.school.reserve(booking('rv_3000001', 'rs_a000001', day + H, day + 2 * H, 's'))),
        true,
        'touching',
      );
      assert.equal(
        await run('l', tx => tx.school.reserve(booking('rv_4000001', 'rs_b000001', day, day + H, 'l'))).catch(() => false),
        false,
        'a learner reserves nothing',
      );
      assert.deepEqual(
        (await run('l', tx => tx.school.reservations(TN, ['rs_a000001'], day, day + 3 * H))).map(r => r.id),
        ['rv_1000001', 'rv_3000001'],
      );
      assert.deepEqual(
        (await run('t', tx => tx.school.freeResources(TN, {}, day, day + H))).map(r => r.id),
        ['rs_b000001'],
      );
      assert.deepEqual(
        (await run('t', tx => tx.school.resources(TN, { minCapacity: 20 }))).map(r => r.id),
        ['rs_a000001'],
      );
      assert.deepEqual(
        (await run('t', tx => tx.school.resources(TN, { unitIds: [null] }))).map(r => r.id),
        ['rs_a000001'],
      );
      assert.equal(await run('s', tx => tx.school.cancelReservation(TN, 'rv_1000001', 's', T0 + 1)), null, 'not someone else’s');
      const c = await run('t', tx => tx.school.cancelReservation(TN, 'rv_1000001', 't', T0 + 1));
      assert.equal(c?.status, 'cancelled');
      assert.equal(await run('s', tx => tx.school.reserve(booking('rv_5000001', 'rs_a000001', day, day + H, 's'))), true, 'free again');
    });

    test('a class’s staff: its teacher adds a co-teacher, who then counts as its teacher; added twice changes nothing', async () => {
      const run = await school();
      const a = await run('t', tx =>
        tx.school.addClassStaff({ tenantId: TN, classId: 'cl_c2b0001', personId: 'h', role: 'coteacher', addedBy: 't', addedAt: T0 }),
      );
      assert.equal(a.added, true);
      const b = await run('t', tx =>
        tx.school.addClassStaff({ tenantId: TN, classId: 'cl_c2b0001', personId: 'h', role: 'assistant', addedBy: 't', addedAt: T0 }),
      );
      assert.deepEqual([b.added, b.staff.role], [false, 'coteacher']);
      assert.equal((await run('h', tx => tx.classroom.standing(TN, 'cl_c2b0001'))).teacher, true);
      await assert.rejects(
        run('s', tx =>
          tx.school.addClassStaff({ tenantId: TN, classId: 'cl_c2b0001', personId: 's', role: 'assistant', addedBy: 's', addedAt: T0 }),
        ),
        'staff with no role in the class',
      );
      assert.deepEqual(
        (await run('h', tx => tx.school.classStaff(TN, 'cl_c2b0001'))).map(x => x.personId),
        ['h'],
      );
      assert.deepEqual(await run('x', tx => tx.school.classStaff(TN, 'cl_c2b0001')), [], 'an outsider sees none');
      // several classes in one read (review S2-R2-10): the same rows, by class
      assert.deepEqual(
        (await run('h', tx => tx.school.classStaffIn(TN, ['cl_c2b0001', 'cl_nosuch0001']))).map(x => [x.classId, x.personId]),
        [['cl_c2b0001', 'h']],
      );
      assert.deepEqual(await run('h', tx => tx.school.classStaffIn(TN, [])), []);
      assert.deepEqual(await run('x', tx => tx.school.classStaffIn(TN, ['cl_c2b0001'])), [], 'an outsider sees none');
    });
  });
}

/// <reference types="node" />
/**
 * The ProgrammeStore and CaseLinkStore contract (plan U1-PROG, docs/adr/093 and docs/adr/094): every adapter passes it,
 * with the same answers as cloud/sql/institutions/057_programmes.sql and the generated policies. `make()` gives a fresh,
 * empty unit of work. The race for the last seat runs two units of work at once: exactly one learner gets it.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Application, Enrolment, EnrolmentChange, Intake } from '../../contracts/enrolment.ts';
import type { OutcomeFramework, LearningOutcome } from '../../contracts/planning.ts';
import type { Course, CourseSection, Programme, RegistrationSetting } from '../../contracts/programmes.ts';
import type { Role } from '../../contracts/tenancy.ts';
import type { CaseLink } from '../case-links.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 26, 10);
const TN = 'tn_prog01';

const course = (id: string, code: string, over: Partial<Course> = {}): Course => ({
  id,
  tenantId: TN,
  code,
  title: code + ' title',
  ects: 6,
  prerequisites: [],
  unitId: null,
  components: [],
  status: 'active',
  updatedBy: 's',
  updatedAt: T0,
  revision: 1,
  ...over,
});
const programme = (over: Partial<Programme> = {}): Programme => ({
  id: 'pg_000001',
  tenantId: TN,
  code: 'BSC-PHY',
  name: 'Physics',
  unitId: null,
  ects: 180,
  maxTermEcts: 30,
  courses: [{ courseId: 'co_000001', kind: 'compulsory' }],
  groups: [],
  status: 'active',
  updatedBy: 's',
  updatedAt: T0,
  revision: 1,
  ...over,
});
const intake = (id: string, classId: string, places: number): Intake => ({
  id,
  tenantId: TN,
  name: id,
  unitId: null,
  classId,
  places,
  open: false,
  offerDays: 7,
  updatedBy: 's',
  updatedAt: T0,
  revision: 1,
});
const section = (classId: string, courseId: string, intakeId: string, over: Partial<CourseSection> = {}): CourseSection => ({
  tenantId: TN,
  classId,
  courseId,
  intakeId,
  termId: null,
  offeredBy: 's',
  offeredAt: T0,
  revision: 1,
  ...over,
});
const enrolment = (id: string, person: string, classId: string, at = T0 + 100): Enrolment => ({
  id,
  tenantId: TN,
  personId: person,
  invitationId: null,
  role: 'learner',
  classId,
  from: at,
  until: null,
  state: 'active',
  unitId: null,
  applicationId: null,
  previousId: null,
  suspendedUntil: null,
  revision: 1,
  updatedAt: at,
});
const change = (id: string, by: string, at: number): EnrolmentChange => ({
  id,
  tenantId: TN,
  enrolmentId: '',
  personId: '',
  action: 'drop',
  fromState: 'active',
  toState: 'dropped',
  fromClassId: null,
  toClassId: null,
  nextEnrolmentId: null,
  unitId: null,
  destination: null,
  reasonSealed: 'fe1.k.reason',
  changedBy: by,
  changedAt: at,
});
const waiting = (id: string, classId: string, at: number): Application => ({
  id,
  tenantId: TN,
  intakeId: '',
  kind: 'registration',
  applicantId: '',
  unitId: null,
  classId,
  status: 'waitlisted',
  detailsSealed: 'fe1.k.details',
  submittedAt: at,
  waitlistedAt: at,
  decidedBy: null,
  decidedAt: null,
  decisionSealed: null,
  invitationId: null,
  offerCode: null,
  offerExpiresAt: null,
  learnerId: null,
  enrolmentId: null,
  updatedBy: '',
  updatedAt: at,
  revision: 1,
});

export function programmesContract(name: string, make: TenancyFactory): void {
  describe(`ProgrammeStore contract: ${name}`, () => {
    // o owns the tenant, s is the office (staff), t a teacher, l and m learners; p is outside
    async function school() {
      const run = await make();
      const s = sampleTenant(TN, 'o', { kind: 'university' });
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      for (const [personId, role] of [
        ['s', 'staff'],
        ['t', 'teacher'],
        ['l', 'learner'],
        ['m', 'learner'],
      ] as [string, Role][])
        await run('o', tx =>
          tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      await run('o', tx =>
        tx.consent.signDpa({
          tenantId: TN,
          textVersion: 'dpa@2026-12-26',
          signedBy: 'o',
          signerName: 'O',
          signerRole: 'Owner',
          signedAt: T0,
        }),
      );
      for (const id of ['cl_prog001', 'cl_prog002'])
        await run('t', tx => tx.classroom.createSpace({ id, tenantId: TN, title: id, unitId: null, createdBy: 't', createdAt: T0 }));
      return run;
    }
    /** a school with PHY101 (6 ECTS) and PHY201 (needs PHY101), offered as sections cl_prog001 (1 seat) and cl_prog002 */
    async function offered() {
      const run = await school();
      await run('s', tx => tx.programmes.saveCourse(course('co_000001', 'PHY101'), 0));
      await run('s', tx => tx.programmes.saveCourse(course('co_000002', 'PHY201', { prerequisites: ['co_000001'] }), 0));
      await run('s', tx => tx.enrolment.saveIntake(intake('in_prog001', 'cl_prog001', 1), 0));
      await run('s', tx => tx.enrolment.saveIntake(intake('in_prog002', 'cl_prog002', 5), 0));
      assert.equal(await run('s', tx => tx.programmes.saveSection(section('cl_prog001', 'co_000001', 'in_prog001'), 0)), true);
      assert.equal(await run('s', tx => tx.programmes.saveSection(section('cl_prog002', 'co_000002', 'in_prog002'), 0)), true);
      return run;
    }

    test('the office keeps the catalogue: a code once, the revision read; every member reads it, no one outside', async () => {
      const run = await school();
      assert.equal(await run('s', tx => tx.programmes.saveCourse(course('co_000001', 'PHY101'), 0)), 'ok');
      assert.equal(await run('s', tx => tx.programmes.saveCourse(course('co_000003', 'PHY101'), 0)), 'code_taken');
      assert.equal(await run('s', tx => tx.programmes.saveCourse(course('co_000001', 'PHY101'), 0)), 'stale', 'a new one once');
      await assert.rejects(
        run('t', tx => tx.programmes.saveCourse(course('co_000004', 'PHY104', { updatedBy: 't' }), 0)),
        'a teacher keeps none',
      );
      await assert.rejects(
        run('s', tx => tx.programmes.saveCourse(course('co_000004', 'PHY104', { updatedBy: 'o' }), 0)),
        'it names its writer',
      );
      const v2 = course('co_000001', 'PHY101', { ects: 7.5, revision: 2 });
      assert.equal(await run('s', tx => tx.programmes.saveCourse(v2, 2)), 'stale');
      assert.equal(await run('s', tx => tx.programmes.saveCourse(v2, 1)), 'ok');
      assert.equal((await run('l', tx => tx.programmes.courses(TN)))[0]?.ects, 7.5);
      assert.deepEqual(await run('p', tx => tx.programmes.courses(TN)), []);
      assert.equal(await run('s', tx => tx.programmes.saveProgramme(programme(), 0)), 'ok');
      assert.deepEqual((await run('l', tx => tx.programmes.programmes(TN, ['pg_000001'])))[0]?.courses, [
        { courseId: 'co_000001', kind: 'compulsory' },
      ]);
      assert.equal(await run('s', tx => tx.programmes.saveProgramme(programme({ id: 'pg_000002' }), 0)), 'code_taken');
    });

    test('a course keeps its kinds of work and a programme its elective groups, semesters and groups (docs/adr/103)', async () => {
      const run = await school();
      await run('s', tx => tx.programmes.saveCourse(course('co_000001', 'PHY101', { components: ['lecture', 'lab', 'exam'] }), 0));
      await run('s', tx => tx.programmes.saveCourse(course('co_000002', 'PHY201'), 0));
      assert.deepEqual((await run('l', tx => tx.programmes.courses(TN, ['co_000001'])))[0]?.components, ['lecture', 'lab', 'exam']);
      assert.deepEqual((await run('l', tx => tx.programmes.courses(TN, ['co_000002'])))[0]?.components, []);
      const p = programme({
        courses: [
          { courseId: 'co_000001', kind: 'compulsory', semester: 1 },
          { courseId: 'co_000002', kind: 'elective', semester: 4, group: 'a' },
        ],
        groups: [{ key: 'a', name: 'Electives A', minEcts: 12 }],
      });
      assert.equal(await run('s', tx => tx.programmes.saveProgramme(p, 0)), 'ok');
      const back = (await run('l', tx => tx.programmes.programmes(TN)))[0];
      assert.deepEqual(back?.courses, p.courses);
      assert.deepEqual(back.groups, p.groups);
    });

    test('offerings: any active member reads a section’s title, slots and teachers; one outside reads nothing', async () => {
      const run = await offered();
      await run('t', tx =>
        tx.schedule.saveTimetable(
          {
            tenantId: TN,
            classId: 'cl_prog001',
            timeZone: 'Europe/Athens',
            from: '2027-02-01',
            until: '2027-06-01',
            slots: [{ id: 'ts_prog0001', weekday: 1, starts: '10:00', ends: '12:00', teacherId: 't', resourceId: null }],
            setBy: 't',
            setAt: T0,
            revision: 1,
          },
          0,
        ),
      );
      const seen = await run('m', tx => tx.programmes.offerings(TN, ['cl_prog001', 'cl_prog002', 'cl_nosuch1']));
      const one = seen.find(o => o.classId === 'cl_prog001');
      assert.equal(seen.length, 2, 'only sections');
      assert.equal(one?.title, 'cl_prog001');
      assert.deepEqual(one.slots, [{ weekday: 1, starts: '10:00', ends: '12:00' }]);
      assert.deepEqual(one.teacherIds, ['t']);
      assert.deepEqual(seen.find(o => o.classId === 'cl_prog002')?.teacherIds, ['t'], 'no timetable: who made the class');
      assert.deepEqual(await run('p', tx => tx.programmes.offerings(TN, ['cl_prog001'])), []);
    });

    test('registrations: the office reads every learner’s enrolment in the sections, a learner only their own', async () => {
      const run = await offered();
      assert.equal((await run('l', tx => tx.programmes.enrolInSection(enrolment('en_prog001', 'l', 'cl_prog002'), 5))).status, 'enrolled');
      assert.equal((await run('m', tx => tx.programmes.enrolInSection(enrolment('en_prog002', 'm', 'cl_prog002'), 5))).status, 'enrolled');
      const all = await run('s', tx => tx.programmes.registrations(TN, ['cl_prog001', 'cl_prog002']));
      assert.deepEqual(all.map(e => e.personId).sort(), ['l', 'm']);
      const mine = await run('l', tx => tx.programmes.registrations(TN, ['cl_prog002']));
      assert.deepEqual(
        mine.map(e => e.personId),
        ['l'],
      );
      assert.deepEqual(await run('s', tx => tx.programmes.registrations(TN, [])), []);
    });

    test('admission to a programme: once while it runs; the learner, the office and not another learner read it', async () => {
      const run = await school();
      await run('s', tx => tx.programmes.saveCourse(course('co_000001', 'PHY101'), 0));
      await run('s', tx => tx.programmes.saveProgramme(programme(), 0));
      const m = { tenantId: TN, programmeId: 'pg_000001', personId: 'l', from: T0, until: null, admittedBy: 's' };
      await assert.rejects(
        run('l', tx => tx.programmes.admit({ ...m, admittedBy: 'l' })),
        'a learner admits no one',
      );
      assert.equal(await run('s', tx => tx.programmes.admit(m)), 'admitted');
      assert.equal(await run('s', tx => tx.programmes.admit({ ...m, from: T0 + 1 })), 'already');
      assert.equal((await run('l', tx => tx.programmes.members(TN, 'l'))).length, 1);
      assert.equal((await run('s', tx => tx.programmes.members(TN, 'l'))).length, 1);
      assert.deepEqual(await run('m', tx => tx.programmes.members(TN, 'l')), []);
      // many at once (phase-5 review S1-10), as the asker may see them
      assert.deepEqual(
        (await run('s', tx => tx.programmes.membersOf(TN, ['l', 'm', 'zz']))).map(x => x.personId),
        ['l'],
      );
      assert.deepEqual(
        (await run('l', tx => tx.programmes.membersOf(TN, ['l', 'm']))).map(x => x.personId),
        ['l'],
      );
      assert.deepEqual(await run('m', tx => tx.programmes.membersOf(TN, ['l'])), []);
      assert.deepEqual(await run('s', tx => tx.programmes.membersOf(TN, [])), []);
      // the cohort: every admission the asker may see, by the day admitted (the office: all; a learner: their own)
      await run('s', tx => tx.programmes.admit({ ...m, personId: 'm', from: T0 + 5 }));
      assert.deepEqual(
        (await run('s', tx => tx.programmes.cohort(TN, 'pg_000001'))).map(x => x.personId),
        ['l', 'm'],
      );
      assert.deepEqual(
        (await run('l', tx => tx.programmes.cohort(TN, 'pg_000001'))).map(x => x.personId),
        ['l'],
      );
      assert.deepEqual(await run('s', tx => tx.programmes.cohort(TN, 'pg_000002')), []);
    });

    test('settings of registration: the office sets them per tenant, programme and section; a learner reads them', async () => {
      const run = await offered();
      const w: RegistrationSetting = {
        tenantId: TN,
        key: 'enrolment.window',
        level: 'section',
        target: 'cl_prog001',
        value: { opens: '2026-12-01', closes: '2026-12-31' },
        lock: false,
        setBy: 's',
        setAt: T0,
      };
      await assert.rejects(
        run('t', tx => tx.programmes.putSetting({ ...w, setBy: 't' })),
        'a teacher sets none',
      );
      await run('s', tx => tx.programmes.putSetting(w));
      await run('s', tx => tx.programmes.putSetting({ ...w, value: { opens: '2026-12-02', closes: '2026-12-31' }, setAt: T0 + 1 }));
      const all = await run('l', tx => tx.programmes.settings(TN));
      assert.equal(all.length, 1, 'one per key, level and target');
      assert.deepEqual(all[0]?.value, { opens: '2026-12-02', closes: '2026-12-31' });
      await assert.rejects(
        run('s', tx =>
          tx.programmes.putSetting({ ...w, key: 'enrolment.capacity_policy', level: 'programme', target: 'pg_000001', value: 'hard' }),
        ),
      );
      assert.deepEqual(
        (await run('l', tx => tx.programmes.sections(TN, { courseId: 'co_000002' }))).map(s => s.classId),
        ['cl_prog002'],
      );
    });

    test('registering: the learner themself or the office, once, into a free seat; a teacher registers no one', async () => {
      const run = await offered();
      assert.deepEqual(await run('t', tx => tx.programmes.enrolInSection(enrolment('en_prog001', 'l', 'cl_prog002'), 5)), {
        status: 'refused',
        taken: 0,
      });
      assert.deepEqual(
        await run('m', tx => tx.programmes.enrolInSection(enrolment('en_prog001', 'l', 'cl_prog002'), 5)),
        { status: 'refused', taken: 0 },
        'not for another learner',
      );
      assert.deepEqual(
        await run('o', tx => tx.programmes.enrolInSection(enrolment('en_prog001', 'o', 'cl_prog002'), 5)),
        { status: 'refused', taken: 0 },
        'only a learner',
      );
      assert.deepEqual(await run('l', tx => tx.programmes.enrolInSection(enrolment('en_prog001', 'l', 'cl_prog002'), 5)), {
        status: 'enrolled',
        taken: 0,
      });
      assert.equal((await run('l', tx => tx.programmes.enrolInSection(enrolment('en_prog002', 'l', 'cl_prog002'), 5))).status, 'already');
      assert.deepEqual(await run('s', tx => tx.programmes.enrolInSection(enrolment('en_prog003', 'm', 'cl_prog002'), 5)), {
        status: 'enrolled',
        taken: 1,
      });
      const p = await run('l', tx => tx.programmes.progress(TN, 'l'));
      assert.deepEqual(
        p.courses.map(c => [c.code, c.state, c.completed]),
        [['PHY201', 'active', false]],
      );
      assert.equal(p.ectsEarned, 0);
    });

    test('the last seat: two learners at once, exactly one gets it; the other is told the section is full', async () => {
      const run = await offered();
      const both = await Promise.all([
        run('l', tx => tx.programmes.enrolInSection(enrolment('en_race001', 'l', 'cl_prog001'), 1)),
        run('m', tx => tx.programmes.enrolInSection(enrolment('en_race002', 'm', 'cl_prog001'), 1)),
      ]);
      assert.deepEqual(both.map(r => r.status).sort(), ['enrolled', 'full']);
      assert.equal(await run('s', tx => tx.enrolment.intakeTaken(TN, 'in_prog001', T0 + 200)), 1);
    });

    test('the waitlist of a section is a registration application, once per learner, on the section’s intake', async () => {
      const run = await offered();
      assert.equal(await run('t', tx => tx.programmes.joinWaitlist(waiting('ap_prog001', 'cl_prog001', T0 + 5))), 'refused');
      assert.equal(await run('l', tx => tx.programmes.joinWaitlist(waiting('ap_prog001', 'cl_prog001', T0 + 5))), 'waitlisted');
      assert.equal(await run('l', tx => tx.programmes.joinWaitlist(waiting('ap_prog002', 'cl_prog001', T0 + 6))), 'already');
      const mine = await run('l', tx => tx.enrolment.applications(TN, { intakeId: 'in_prog001' }));
      assert.deepEqual(
        mine.map(a => [a.kind, a.status, a.applicantId, a.intakeId]),
        [['registration', 'waitlisted', 'l', 'in_prog001']],
      );
    });

    test('a seat someone waits for is theirs: a newcomer finds the section full; every member counts who waits (S1-08)', async () => {
      const run = await offered();
      assert.equal(await run('l', tx => tx.programmes.joinWaitlist(waiting('ap_prog001', 'cl_prog001', T0 + 5))), 'waitlisted');
      assert.deepEqual(await run('m', tx => tx.enrolment.intakeSeats(TN, ['in_prog001'], T0 + 6)), [
        { intakeId: 'in_prog001', taken: 0, waiting: 1 },
      ]);
      assert.deepEqual(await run('p', tx => tx.enrolment.intakeSeats(TN, ['in_prog001'], T0 + 6)), [
        { intakeId: 'in_prog001', taken: 0, waiting: 0 },
      ]);
      assert.equal((await run('m', tx => tx.programmes.enrolInSection(enrolment('en_wait002', 'm', 'cl_prog001'), 1))).status, 'full');
      assert.equal(
        (await run('l', tx => tx.programmes.enrolInSection(enrolment('en_wait001', 'l', 'cl_prog001'), 1))).status,
        'enrolled',
        'the one who waits is not behind themself',
      );
    });

    test('a learner’s registrations one at a time: a second waits for the first to end (S1-21)', async () => {
      const run = await offered();
      const order: string[] = [];
      let release = (): void => undefined;
      const held = new Promise<void>(r => (release = r));
      const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
      const first = run('l', async tx => {
        await tx.programmes.lockRegistrations(TN, 'l');
        order.push('first');
        await held;
        order.push('first ends');
      });
      await sleep(50);
      const second = run('s', async tx => {
        await tx.programmes.lockRegistrations(TN, 'l');
        order.push('second');
      });
      await sleep(50);
      release();
      await Promise.all([first, second]);
      assert.deepEqual(order, ['first', 'first ends', 'second']);
    });

    test('dropping: the learner or the office, at the revision read; it ends dropped with a history line', async () => {
      const run = await offered();
      await run('l', tx => tx.programmes.enrolInSection(enrolment('en_drop001', 'l', 'cl_prog002'), 5));
      const e = await run('l', tx => tx.enrolment.enrolment('en_drop001'));
      assert.ok(e);
      const ended = { ...e, until: T0 + 300 };
      assert.equal(
        await run('m', tx => tx.programmes.dropSection(ended, 1, change('ec_drop001', 'm', T0 + 300))),
        false,
        'not another learner',
      );
      assert.equal(
        await run('l', tx => tx.programmes.dropSection(ended, 2, change('ec_drop001', 'l', T0 + 300))),
        false,
        'a stale revision',
      );
      assert.equal(await run('l', tx => tx.programmes.dropSection(ended, 1, change('ec_drop001', 'l', T0 + 300))), true);
      assert.equal(await run('l', tx => tx.programmes.dropSection(ended, 2, change('ec_drop002', 'l', T0 + 301))), false, 'once');
      const after = await run('l', tx => tx.enrolment.enrolment('en_drop001'));
      assert.equal(after?.state, 'dropped');
      assert.equal(after.until, T0 + 300);
      const h = await run('l', tx => tx.enrolment.changes(TN, 'l'));
      assert.deepEqual(
        h.map(c => [c.action, c.fromState, c.toState, c.changedBy, c.reasonSealed]),
        [['drop', 'active', 'dropped', 'l', 'fe1.k.reason']],
      );
      assert.equal(
        await run('s', tx => tx.programmes.enrolInSection(enrolment('en_drop003', 'l', 'cl_prog002', T0 + 400), 5)).then(r => r.status),
        'enrolled',
        'a seat again',
      );
    });

    test('progress: a course is completed when its section’s enrolment ended graduated; its ECTS once', async () => {
      const run = await offered();
      await run('s', tx => tx.programmes.saveProgramme(programme(), 0));
      await run('s', tx =>
        tx.programmes.admit({ tenantId: TN, programmeId: 'pg_000001', personId: 'l', from: T0, until: null, admittedBy: 's' }),
      );
      await run('l', tx => tx.programmes.enrolInSection(enrolment('en_grad001', 'l', 'cl_prog001'), 1));
      const e = await run('s', tx => tx.enrolment.enrolment('en_grad001'));
      assert.ok(e);
      assert.equal(
        await run('s', tx =>
          tx.enrolment.saveEnrolment({ ...e, state: 'graduated', until: T0 + 500, revision: 2, updatedAt: T0 + 500 }, 1),
        ),
        true,
      );
      const p = await run('l', tx => tx.programmes.progress(TN, 'l'));
      assert.deepEqual(
        p.programmes.map(m => m.programmeId),
        ['pg_000001'],
      );
      assert.deepEqual(p.completed, ['co_000001']);
      assert.equal(p.ectsEarned, 6);
      assert.deepEqual((await run('m', tx => tx.programmes.progress(TN, 'l'))).courses, [], 'another learner reads none of it');
      assert.equal((await run('s', tx => tx.programmes.progress(TN, 'l'))).ectsEarned, 6);
    });
  });

  describe(`CaseLinkStore contract: ${name}`, () => {
    test('a manager keeps the CASE identifiers of an import, once per framework; every member reads them', async () => {
      const run = await make();
      const s = sampleTenant(TN, 'o');
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      for (const [personId, role] of [
        ['t', 'teacher'],
        ['l', 'learner'],
      ] as [string, Role][])
        await run('o', tx =>
          tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      const fw: OutcomeFramework = {
        id: 'fw_case0001',
        tenantId: TN,
        name: 'Physics standards',
        version: '2025-01-24',
        source: 'https://example.org/case/doc-1',
        hash: 'a'.repeat(64),
        outcomes: 1,
        importedBy: 'o',
        importedAt: T0,
      };
      const lo: LearningOutcome = {
        id: 'lo_case0001',
        tenantId: TN,
        frameworkId: fw.id,
        code: 'PHY.1',
        text: 'Explains Newton’s second law',
        lang: null,
        subject: null,
        taxonomy: null,
        levels: [],
        release: null,
        madeBy: 'o',
        madeAt: T0,
      };
      await run('o', tx => tx.plans.addFramework(fw, [lo]));
      const base: CaseLink = {
        tenantId: TN,
        frameworkId: fw.id,
        caseId: 'doc-1',
        kind: 'document',
        outcomeId: null,
        parentCaseId: null,
        type: null,
        originCaseId: null,
        destinationCaseId: null,
        changedAt: '2025-01-24T00:00:00Z',
      };
      const item: CaseLink = { ...base, caseId: 'item-1', kind: 'item', outcomeId: 'lo_case0001', parentCaseId: 'doc-1' };
      const assoc: CaseLink = {
        ...base,
        caseId: 'as-1',
        kind: 'association',
        type: 'isChildOf',
        originCaseId: 'item-1',
        destinationCaseId: 'doc-1',
      };
      await assert.rejects(
        run('t', tx => tx.caseLinks.addCaseLinks([base])),
        'a teacher imports none',
      );
      await assert.rejects(
        run('o', tx => tx.caseLinks.addCaseLinks([{ ...base, caseId: 'item-2', kind: 'item' }])),
        'an item names its outcome',
      );
      await run('o', tx => tx.caseLinks.addCaseLinks([base, item, assoc]));
      await assert.rejects(
        run('o', tx => tx.caseLinks.addCaseLinks([base])),
        'once per framework',
      );
      assert.deepEqual(
        (await run('l', tx => tx.caseLinks.caseLinks(TN, { caseIds: ['item-1', 'nothing'] }))).map(l => [
          l.kind,
          l.outcomeId,
          l.parentCaseId,
        ]),
        [['item', 'lo_case0001', 'doc-1']],
      );
      assert.equal((await run('t', tx => tx.caseLinks.caseLinks(TN, { frameworkId: fw.id }))).length, 3);
      assert.deepEqual(await run('p', tx => tx.caseLinks.caseLinks(TN, { frameworkId: fw.id })), []);
    });
  });
}

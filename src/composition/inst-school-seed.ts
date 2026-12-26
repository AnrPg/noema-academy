/**
 * What the phase-4 screens of a school's setup and of enrolment need beyond the demo (src/composition/inst-fake.ts
 * seedDemoSchool), for their tests and screenshots (tests/inst_school.js): a tree of units with the demo class in it and
 * a role, a calendar with overlapping periods, three rooms with reservations, an intake with applications, a sign-in
 * connection and children's cards, a CSV source with one import, and the first learner's record.
 */
import type { DemoSchool, FakeInstitutions } from './inst-fake.ts';

export interface SchoolSeed {
  readonly rootId: string;
  readonly upperId: string;
  readonly scienceId: string;
  readonly roomId: string;
  readonly intakeId: string;
  readonly sourceId: string;
}

/** a CSV of the office: two new learners in a new class, one line that cannot be read */
export const SEED_CSV = [
  'id;role;given_name;family_name;email;grade;class_id;class',
  'L1;learner;Lena;Kara;lena@school.example.org;7;C7A;Year 7 A',
  'L2;learner;Nikos;Papas;nikos@school.example.org;7;C7A;Year 7 A',
  'X1;learner;Bad;Mail;not-an-address;7;C7A;Year 7 A',
].join('\n');

export async function seedSchool(fake: FakeInstitutions, demo: DemoSchool): Promise<SchoolSeed> {
  const o = fake.client(demo.people.owner);
  const tenantId = demo.school.id;
  const root = await o.orgCreateUnit({ tenantId, kind: 'school', name: demo.school.name });
  const lower = await o.orgCreateUnit({ tenantId, parentId: root.id, kind: 'section', name: 'Lower school' });
  const upper = await o.orgCreateUnit({ tenantId, parentId: root.id, kind: 'section', name: 'Upper school' });
  await o.orgCreateUnit({ tenantId, parentId: lower.id, kind: 'other', name: 'Year 7' });
  const science = await o.orgCreateUnit({ tenantId, parentId: upper.id, kind: 'department', name: 'Science department' });
  await o.orgCreateUnit({ tenantId, parentId: upper.id, kind: 'department', name: 'Languages department' });
  await o.orgCreateUnit({ tenantId, parentId: science.id, kind: 'class', name: 'Maths B', classId: demo.classId });
  await o.iamAssignRole({ tenantId, unitId: upper.id, personId: demo.people.teacher, role: 'admin' });
  await o.iamAssignRole({ tenantId, unitId: science.id, personId: demo.people.teacher, role: 'teacher' });
  // the calendar: two terms, Christmas, the mid-terms (inside the spring term) and an event on their first day
  const cal = await o.orgDefineCalendar({
    tenantId,
    unitId: root.id,
    revision: 0,
    schoolDays: [1, 2, 3, 4, 5],
    periods: [
      { kind: 'term', name: 'Autumn term', startsOn: '2026-09-11', endsOn: '2026-12-22', colour: '#cfe3f7' },
      { kind: 'holiday', name: 'Christmas', startsOn: '2026-12-23', endsOn: '2027-01-07', colour: '#f8d4d8' },
      { kind: 'term', name: 'Spring term', startsOn: '2027-01-08', endsOn: '2027-06-15', colour: '#d7efd9' },
      { kind: 'exam_period', name: 'Mid-terms', startsOn: '2027-02-08', endsOn: '2027-02-19', colour: '#fbe3c2' },
      { kind: 'event', name: 'Science fair', startsOn: '2027-02-08', endsOn: '2027-02-08', colour: '#ead8f5' },
    ],
  });
  const spring = cal.periods.find(p => p.name === 'Spring term');
  if (spring) await o.orgOpenTerm({ tenantId, periodId: spring.id });
  // rooms
  const lab = await o.orgAddResource({
    tenantId,
    kind: 'lab',
    name: 'Lab 2',
    capacity: 28,
    place: { campus: 'Main', building: 'A', floor: '1' },
  });
  await o.orgAddResource({ tenantId, kind: 'room', name: 'Room 14', capacity: 30, place: { campus: 'Main', building: 'A', floor: '2' } });
  await o.orgAddResource({ tenantId, kind: 'hall', name: 'Hall', capacity: 200, place: { campus: 'Main', building: 'B', floor: '0' } });
  for (const [day, title] of [
    ['2027-02-02', 'Maths B lab'],
    ['2027-02-04', 'Chemistry 2A'],
  ] as const)
    await o.orgReserveResource({
      tenantId,
      resourceId: lab.id,
      from: `${day}T09:00:00+02:00`,
      to: `${day}T10:00:00+02:00`,
      title,
      classId: demo.classId,
    });
  // an intake of the lower school with four applications: two new, one waitlisted, one offered
  const intake = (await o.enrolSetIntake({ tenantId, name: 'Year 7, 2027', unitId: lower.id, places: 1, open: true, offerDays: 5 })).intake;
  const families = [
    ['Maya Kos', '2015-04-02', 'Lia Kos'],
    ['Theo Andreou', '2015-07-19', 'Anna Andreou'],
    ['Iris Bell', '2015-01-30', 'Tom Bell'],
    ['Nora Hale', '2015-11-11', 'Kim Hale'],
  ] as const;
  const apps = [];
  for (const [name, born, guardian] of families)
    apps.push(
      await fake.client(demo.people.outsider).enrolSubmitApplication({
        tenantId,
        intakeId: intake.id,
        details: {
          learner: { name, dateOfBirth: born, currentSchool: 'Riverside Primary' },
          guardian: { name: guardian, relationship: 'parent', email: 'family@example.org' },
        },
      }),
    );
  const [, , iris, nora] = apps;
  if (nora)
    await o.enrolDecideApplication({
      tenantId,
      applicationId: nora.id,
      decision: 'offer',
      reason: 'Sibling at the school',
      revision: nora.revision,
    });
  if (iris)
    await o.enrolDecideApplication({
      tenantId,
      applicationId: iris.id,
      decision: 'waitlist',
      reason: 'No place left',
      revision: iris.revision,
    });
  // sign-in: a Google connection, and the class's cards for its learners with a name
  await o.iamConfigureSso({
    tenantId,
    kind: 'google',
    name: 'Google Workspace',
    domains: ['demo-school.example.org'],
    defaultRole: 'learner',
  });
  const named = demo.people.learners.slice(0, 5);
  await o.iamIssueChildCredentials({ tenantId, classId: demo.classId, personIds: [...named] });
  // import: the office's CSV, previewed and left to check
  const source = await o.integConnectRosterSource({ tenantId, kind: 'csv', name: 'Office CSV', parentUnitId: lower.id });
  await o.integPreviewRosterImport({ tenantId, sourceId: source.id, csv: SEED_CSV });
  // the first learner's record: details, an accommodation and a guardian
  const ana = demo.people.learners[0] ?? '';
  await o.enrolUpdateRecord({
    tenantId,
    personId: ana,
    part: 'details',
    revision: 0,
    details: {
      legalName: 'Ana Pappa',
      preferredName: 'Ana',
      dateOfBirth: '2011-05-04',
      studentNumber: 'DS-1042',
      email: 'ana@example.org',
    },
  });
  await o.enrolSetAccommodation({
    tenantId,
    personId: ana,
    accommodation: { kind: 'extra_time', extraTimePercent: 25, appliesTo: ['exams'] },
    revision: 0,
  });
  await o.enrolLinkGuardian({
    tenantId,
    learnerId: ana,
    guardianId: demo.people.guardian,
    relationship: 'parent',
    contact: { name: 'Maria Pappa' },
    receivesReports: true,
  });
  return { rootId: root.id, upperId: upper.id, scienceId: science.id, roomId: lab.id, intakeId: intake.id, sourceId: source.id };
}

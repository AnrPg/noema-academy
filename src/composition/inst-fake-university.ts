/**
 * A university for the institutions area without a server (docs/adr/103, the screens of "prog"): its faculty and two
 * departments, a catalogue of courses (ECTS, prerequisites, components; one retired), the BSc in Physics by semester with
 * a group of options, the year's two terms (Autumn 2026 ended, Spring 2027 registered for now) with each term's sections,
 * their timetables and seats, the registration window open, and learners at different points — one who passed two
 * courses in the autumn, did not finish a third and registers now, two in a section that is full, one on its waiting list. A CASE 1.1 package to import (caseDemoPackage). Node only, as inst-fake.ts.
 */
import type { NoemaOpsClient } from '../contracts/generated/ops-sdk.ts';
import type { Role } from '../contracts/tenancy.ts';
import { DPA_VERSION } from '../contracts/consent.ts';
import { DEMO, DEMO_NAMES, type FakeInstitutions } from './inst-fake.ts';

export const DEMO_UNI = Object.freeze({
  registrar: '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0031',
  registrarName: 'Irini Vlachou',
});

export interface DemoUniversity {
  readonly tenantId: string;
  readonly programmeId: string;
  /** course ids by code */
  readonly courses: Readonly<Record<string, string>>;
  /** the section (class id) of a course in the term registered for now (Spring 2027), by code */
  readonly sections: Readonly<Record<string, string>>;
  /** the sections of the term that ended (Autumn 2026), by code: where the learners passed their first courses */
  readonly autumn: Readonly<Record<string, string>>;
  /** the year's two terms (period ids): Autumn 2026, ended; Spring 2027, registered for now */
  readonly terms: { readonly autumn: string; readonly spring: string };
  readonly departments: { readonly physics: string; readonly maths: string };
}

interface CourseSeed {
  readonly code: string;
  readonly title: string;
  readonly ects: number;
  readonly dept: 'physics' | 'maths' | 'chem';
  readonly components: NonNullable<Parameters<NoemaOpsClient['enrolDefineCourse']>[0]['components']>;
  readonly needs?: readonly string[];
  readonly retired?: boolean;
}

const COURSES: readonly CourseSeed[] = [
  { code: 'PHY101', title: 'Mechanics', ects: 6, dept: 'physics', components: ['lecture', 'lab', 'exam'] },
  { code: 'MAT101', title: 'Calculus', ects: 6, dept: 'maths', components: ['lecture', 'tutorial', 'exam'] },
  { code: 'PHY102', title: 'Waves and Optics', ects: 6, dept: 'physics', components: ['lecture', 'lab', 'exam'], needs: ['PHY101'] },
  { code: 'MAT201', title: 'Linear Algebra', ects: 6, dept: 'maths', components: ['lecture', 'coursework', 'exam'], needs: ['MAT101'] },
  {
    code: 'PHY201',
    title: 'Electromagnetism',
    ects: 7.5,
    dept: 'physics',
    components: ['lecture', 'tutorial', 'exam'],
    needs: ['PHY101', 'MAT101'],
  },
  {
    code: 'PHY202',
    title: 'Quantum Physics I',
    ects: 7.5,
    dept: 'physics',
    components: ['lecture', 'tutorial', 'exam'],
    needs: ['PHY201', 'MAT201'],
  },
  { code: 'PHY301', title: 'Computational Physics', ects: 5, dept: 'physics', components: ['lab', 'project'], needs: ['PHY201'] },
  { code: 'PHY390', title: 'Astrophysics Seminar', ects: 5, dept: 'physics', components: ['seminar', 'coursework'] },
  { code: 'MAT310', title: 'Numerical Methods', ects: 5, dept: 'maths', components: ['lecture', 'lab', 'project'], needs: ['MAT201'] },
  { code: 'PHY400', title: 'Thesis', ects: 15, dept: 'physics', components: ['thesis', 'project'], needs: ['PHY202'] },
  { code: 'CHEM100', title: 'General Chemistry', ects: 5, dept: 'chem', components: ['lecture', 'lab', 'exam'], retired: true },
];

/** the programme: each course's kind, semester and group */
const PLAN: readonly { code: string; kind: 'compulsory' | 'elective'; semester: number; group?: string }[] = [
  { code: 'PHY101', kind: 'compulsory', semester: 1 },
  { code: 'MAT101', kind: 'compulsory', semester: 1 },
  { code: 'PHY102', kind: 'compulsory', semester: 2 },
  { code: 'MAT201', kind: 'compulsory', semester: 2 },
  { code: 'PHY201', kind: 'compulsory', semester: 3 },
  { code: 'PHY202', kind: 'compulsory', semester: 4 },
  { code: 'PHY301', kind: 'elective', semester: 5, group: 'options' },
  { code: 'PHY390', kind: 'elective', semester: 5, group: 'options' },
  { code: 'MAT310', kind: 'elective', semester: 6, group: 'options' },
  { code: 'PHY400', kind: 'compulsory', semester: 8 },
];

/** the sections of Spring 2027, the term registered for now: places, weekly slots (weekday 1 = Monday) */
const SECTIONS: readonly { code: string; places: number; slots: readonly [number, string, string][] }[] = [
  {
    code: 'PHY101',
    places: 40,
    slots: [
      [1, '09:00', '11:00'],
      [3, '09:00', '11:00'],
    ],
  },
  {
    code: 'MAT101',
    places: 40,
    slots: [
      [2, '09:00', '11:00'],
      [4, '09:00', '11:00'],
    ],
  },
  {
    code: 'PHY102',
    places: 30,
    slots: [
      [1, '11:00', '13:00'],
      [4, '14:00', '16:00'],
    ],
  },
  {
    code: 'MAT201',
    places: 2,
    slots: [
      [2, '11:00', '13:00'],
      [5, '09:00', '11:00'],
    ],
  },
  {
    code: 'PHY201',
    places: 30,
    slots: [
      [1, '14:00', '16:00'],
      [3, '11:00', '13:00'],
    ],
  },
  { code: 'PHY390', places: 15, slots: [[3, '14:00', '16:00']] },
  { code: 'MAT310', places: 20, slots: [[5, '14:00', '15:30']] },
];

/** the sections of Autumn 2026, the term that ended: where the learners took their first courses */
const AUTUMN: readonly { code: string; places: number; slots: readonly [number, string, string][] }[] = [
  { code: 'PHY101', places: 40, slots: [[1, '09:00', '11:00']] },
  { code: 'MAT101', places: 40, slots: [[2, '09:00', '11:00']] },
  { code: 'PHY390', places: 15, slots: [[4, '14:00', '16:00']] },
];

const iso = (t: number): string => new Date(t).toISOString();
const DAY = 86_400_000;
const day = (t: number): string => iso(t).slice(0, 10);

export async function seedDemoUniversity(fake: FakeInstitutions): Promise<DemoUniversity> {
  const as = (p: string): NoemaOpsClient => fake.client(p);
  const now = fake.now();
  const owner = as(DEMO.owner);
  const uni = await fake
    .client(DEMO.owner, true)
    .orgCreateTenant({ kind: 'university', name: 'Demo University', country: 'GR', ownerId: DEMO.owner });
  const tenantId = uni.id;
  const member = (personId: string, role: Role): Promise<void> =>
    fake.store.transact(DEMO.owner, tx =>
      tx.tenancy.addMembership({ tenantId, personId, roles: [role], status: 'active', createdAt: now, updatedAt: now }),
    );
  await member(DEMO_UNI.registrar, 'staff');
  await member(DEMO.teacher, 'teacher');
  const learners = DEMO.learners.slice(0, 4);
  for (const p of learners) await member(p, 'learner');
  await owner.auditSignDpa({ tenantId, textVersion: DPA_VERSION, signerName: 'Demo Owner', signerRole: 'Owner' });
  for (const p of [DEMO.owner, DEMO.teacher, ...learners]) {
    const name = DEMO_NAMES[p];
    if (name) await as(p).iamSetDisplayName({ tenantId, displayName: name });
  }
  await as(DEMO_UNI.registrar).iamSetDisplayName({ tenantId, displayName: DEMO_UNI.registrarName });
  // the faculty and its departments
  const faculty = await owner.orgCreateUnit({ tenantId, kind: 'school', name: 'Faculty of Sciences' });
  const dept = {
    physics: (await owner.orgCreateUnit({ tenantId, parentId: faculty.id, kind: 'department', name: 'Physics', code: 'PHY' })).id,
    maths: (await owner.orgCreateUnit({ tenantId, parentId: faculty.id, kind: 'department', name: 'Mathematics', code: 'MAT' })).id,
    chem: (await owner.orgCreateUnit({ tenantId, parentId: faculty.id, kind: 'department', name: 'Chemistry', code: 'CHE' })).id,
  };
  // the year's two terms (the fake's clock is 1 February 2027): Autumn has ended, Spring is registered for now. Their names
  // are data, the institution's own words in its calendar, so every language shows them as written: "Kurskatalog · Spring
  // 2027" in German is right, not a missing translation (phase-5 review 2 S2-R2-20; the gates match these names)
  const tree = await owner.orgGetTree({ tenantId });
  const cal = await owner.orgDefineCalendar({
    tenantId,
    unitId: tree.rootId ?? faculty.id,
    revision: 0,
    schoolDays: [1, 2, 3, 4, 5],
    periods: [
      { kind: 'term', name: 'Autumn 2026', startsOn: '2026-09-01', endsOn: '2027-01-31' },
      { kind: 'term', name: 'Spring 2027', startsOn: '2027-02-15', endsOn: '2027-06-30' },
    ],
  });
  const termOf = (name: string): string => cal.periods.find(x => x.name === name)?.id ?? '';
  const terms = { autumn: termOf('Autumn 2026'), spring: termOf('Spring 2027') };
  // the catalogue (by the registrar)
  const office = as(DEMO_UNI.registrar);
  const courses: Record<string, string> = {};
  for (const c of COURSES) {
    const made = await office.enrolDefineCourse({
      tenantId,
      code: c.code,
      title: c.title,
      ects: c.ects,
      unitId: dept[c.dept],
      components: [...c.components],
      prerequisites: (c.needs ?? []).map(x => courses[x] ?? ''),
    });
    courses[c.code] = made.id;
    if (c.retired)
      await office.enrolDefineCourse({
        tenantId,
        courseId: made.id,
        revision: made.revision,
        code: c.code,
        title: c.title,
        ects: c.ects,
        unitId: dept[c.dept],
        components: [...c.components],
        status: 'retired',
      });
  }
  const programme = await office.enrolDefineProgramme({
    tenantId,
    code: 'BSC-PHY',
    name: 'BSc in Physics',
    ects: 240,
    maxTermEcts: 30,
    unitId: dept.physics,
    courses: PLAN.map(x => ({
      courseId: courses[x.code] ?? '',
      kind: x.kind,
      semester: x.semester,
      ...(x.group ? { group: x.group } : {}),
    })),
    groups: [{ key: 'options', name: 'Options', minEcts: 10 }],
  });
  // each term's sections, taught by the demo teacher
  const teacher = as(DEMO.teacher);
  const offer = async (
    list: typeof SECTIONS,
    termId: string,
    name: string,
    from: number,
    until: number,
  ): Promise<Record<string, string>> => {
    const out: Record<string, string> = {};
    for (const s of list) {
      const title = `${s.code} · ${name}`;
      const space = await teacher.classCreateSpace({ tenantId, title });
      out[s.code] = space.id;
      const home = COURSES.find(c => c.code === s.code)?.dept ?? 'physics';
      await owner.orgCreateUnit({ tenantId, parentId: dept[home], kind: 'class', name: title, classId: space.id });
      await office.enrolOfferSection({ tenantId, classId: space.id, courseId: courses[s.code] ?? '', termId, places: s.places });
      await teacher.classSetTimetable({
        tenantId,
        classId: space.id,
        revision: 0,
        from: day(from),
        until: day(until),
        slots: s.slots.map(([weekday, starts, ends]) => ({ weekday, starts, ends })),
      });
    }
    return out;
  };
  const autumn = await offer(AUTUMN, terms.autumn, 'Autumn', now - 150 * DAY, now - DAY);
  const sections = await offer(SECTIONS, terms.spring, 'A', now + 14 * DAY, now + 150 * DAY);
  // the window: open since last week, closing in ten days, drops for two weeks
  await office.enrolSetRegistrationSetting({
    tenantId,
    key: 'enrolment.window',
    level: 'tenant',
    value: { opens: day(now - 7 * DAY), closes: day(now + 10 * DAY), dropUntil: day(now + 14 * DAY) },
  });
  for (const p of learners) await office.enrolAdmitToProgramme({ tenantId, programmeId: programme.id, personId: p });
  // the first learner: passed Mechanics and Calculus in the autumn, did not finish the seminar, registers for
  // Electromagnetism now
  const [ana, ben, chloe, dan] = learners as [string, string, string, string];
  const sectionOf = (code: string): string => sections[code] ?? '';
  const took = async (p: string, code: string, classId = sectionOf(code)): Promise<{ id: string; revision: number }> => {
    const r = await office.enrolEnrolInSection({ tenantId, classId, personId: p });
    if (!r.enrolment) throw new Error(`${code}: ${p} waits`);
    return { id: r.enrolment.id, revision: r.enrolment.revision };
  };
  const passed = async (p: string, code: string): Promise<void> => {
    const e = await took(p, code, autumn[code] ?? '');
    await office.enrolGraduate({ tenantId, enrolmentId: e.id, revision: e.revision, reason: 'Passed' });
  };
  for (const code of ['PHY101', 'MAT101']) await passed(ana, code);
  const seminar = await took(ana, 'PHY390', autumn['PHY390'] ?? '');
  await office.enrolWithdraw({ tenantId, enrolmentId: seminar.id, revision: seminar.revision, reason: 'Did not finish' });
  await took(ana, 'PHY201');
  // the others: Calculus in the autumn, and Linear Algebra's two places taken by Ben and Chloe, Dan waiting
  for (const p of [ben, chloe, dan]) await passed(p, 'MAT101');
  for (const p of [ben, chloe]) await office.enrolEnrolInSection({ tenantId, classId: sectionOf('MAT201'), personId: p });
  await as(dan).enrolEnrolInSection({ tenantId, classId: sectionOf('MAT201') }); // full: Dan joins its waiting list
  await took(ben, 'PHY101');
  await took(dan, 'PHY101');
  return {
    tenantId,
    programmeId: programme.id,
    courses,
    sections,
    autumn,
    terms,
    departments: { physics: dept.physics, maths: dept.maths },
  };
}

/** a CASE 1.1 package (the framework of the BSc's outcomes): a new version of one the university may have imported */
export function caseDemoPackage(version = '2027'): Record<string, unknown> {
  const doc = 'b1c2d3e4-0000-4000-8000-000000000001';
  const item = (n: number, code: string, text: string) => ({
    identifier: `b1c2d3e4-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`,
    CFDocumentURI: { identifier: doc, title: 'BSc Physics outcomes', uri: `https://case.demo-university.test/${doc}` },
    humanCodingScheme: code,
    fullStatement: text,
    uri: `https://case.demo-university.test/items/${String(n)}`,
    lastChangeDateTime: '2027-01-10T00:00:00Z',
  });
  return {
    CFDocument: {
      identifier: doc,
      uri: `https://case.demo-university.test/${doc}`,
      title: 'BSc Physics outcomes',
      creator: 'Demo University',
      version,
      lastChangeDateTime: '2027-01-10T00:00:00Z',
    },
    CFItems: [
      item(1, 'PO1', 'Apply the laws of mechanics and electromagnetism to physical systems.'),
      item(2, 'PO2', 'Use calculus and linear algebra to model physical problems.'),
      item(3, 'PO3', 'Design and carry out an experiment, and analyse its data with stated uncertainty.'),
      item(
        4,
        'PO4',
        version === '2027'
          ? 'Write and run simulations of physical systems, and judge their limits.'
          : 'Write simulations of physical systems.',
      ),
    ],
    CFAssociations: [],
  };
}

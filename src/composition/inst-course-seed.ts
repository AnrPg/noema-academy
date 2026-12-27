/**
 * The demo of the courses and timetable screens (phase 4, docs/adr/078, 080, 081, 085; tests/inst_course.js): the class
 * demo (src/composition/inst-class-seed.ts), and on top of it what those screens show —
 *
 *  · the school's units (the school, Maths B and Physics as its classes) and its calendar: Spring 2027 from today, the
 *    Easter holiday, Autumn 2027 (a term to copy into);
 *  · Maths B's timetable: Monday 12:00–12:45 (a lesson later today, for attendance), Wednesday and Friday; Physics on
 *    Tuesday, by the same teacher;
 *  · Maths B's syllabus: the Roadmap Fractions attached with four steps, spread one a lesson from today, the last one
 *    opening on its day at 08:00;
 *  · the library: the Fractions assignment published, Maths B's course sent for approval (waiting for the owner), and a
 *    draft made from the Roadmap;
 *  · one group of three in Maths B.
 */
import { DEMO, type FakeInstitutions } from './inst-fake.ts';
import { seedClassDemo, type ClassDemo } from './inst-class-seed.ts';

export interface CourseDemo extends ClassDemo {
  readonly rootUnitId: string;
  /** the terms of the calendar, by name */
  readonly terms: Readonly<Record<'spring' | 'autumn', string>>;
  /** the library's items: published, waiting for approval, a draft */
  readonly items: Readonly<Record<'published' | 'waiting' | 'draft', string>>;
  readonly groupId: string;
}

export const COURSE_STEPS = ['Halves and quarters', 'Equivalent fractions', 'Adding fractions', 'Fractions of amounts'] as const;

export async function seedCourseDemo(fake: FakeInstitutions): Promise<CourseDemo> {
  const demo = await seedClassDemo(fake);
  const tenantId = demo.school.id,
    classId = demo.classId;
  const owner = fake.client(DEMO.owner),
    teacher = fake.client(DEMO.teacher);

  const root = await owner.orgCreateUnit({ tenantId, kind: 'school', name: 'Demo School' });
  await owner.orgCreateUnit({ tenantId, parentId: root.id, kind: 'class', name: 'Maths B', classId });
  await owner.orgCreateUnit({ tenantId, parentId: root.id, kind: 'class', name: 'Physics', classId: demo.physicsId });
  const cal = await owner.orgDefineCalendar({
    tenantId,
    unitId: root.id,
    revision: 0,
    periods: [
      { kind: 'term', name: 'Spring 2027', startsOn: '2027-02-01', endsOn: '2027-06-15' },
      { kind: 'holiday', name: 'Easter', startsOn: '2027-04-26', endsOn: '2027-05-07' },
      { kind: 'term', name: 'Autumn 2027', startsOn: '2027-09-13', endsOn: '2027-12-22' },
    ],
  });
  const term = (name: string): string => cal.periods.find(p => p.name === name)?.id ?? '';

  await teacher.classSetTimetable({
    tenantId,
    classId,
    revision: 0,
    from: '2027-02-01',
    until: '2027-06-15',
    slots: [
      { weekday: 1, starts: '12:00', ends: '12:45' },
      { weekday: 3, starts: '10:00', ends: '10:45' },
      { weekday: 5, starts: '09:00', ends: '09:45' },
    ],
  });
  await teacher.classSetTimetable({
    tenantId,
    classId: demo.physicsId,
    revision: 0,
    from: '2027-02-01',
    until: '2027-06-15',
    slots: [{ weekday: 2, starts: '11:00', ends: '11:45' }],
  });

  const syl = await teacher.planAttachRoadmap({
    tenantId,
    classId,
    roadmapId: 'cfractions01',
    revision: 0,
    steps: COURSE_STEPS.map((title, i) => ({ id: `s-step-${String(i + 1)}`, title })),
  });
  await teacher.planScheduleSteps({ tenantId, classId, roadmapId: 'cfractions01', revision: syl.revision, spread: { from: '2027-02-01' } });
  // the last step opens on its day, before school
  await teacher.planScheduleRelease({ tenantId, classId, roadmapId: 'cfractions01', stepId: 's-step-4', on: '2027-02-08', at: '08:00' });

  const pub = (
    await teacher.libraryCreateItem({
      tenantId,
      unitId: root.id,
      title: 'Fractions homework',
      summary: 'Two bank questions',
      from: { assignmentId: demo.assignmentId },
    })
  ).item;
  await teacher.librarySubmitForApproval({ tenantId, itemId: pub.id, version: 1 });
  await owner.libraryApprove({ tenantId, itemId: pub.id, version: 1 });
  await owner.libraryPublish({ tenantId, itemId: pub.id, version: 1 });
  const waiting = (
    await teacher.libraryCreateItem({ tenantId, unitId: root.id, title: 'Maths B, spring', from: { classId, termId: term('Spring 2027') } })
  ).item;
  await teacher.librarySubmitForApproval({ tenantId, itemId: waiting.id, version: 1 });
  const draft = (
    await teacher.libraryCreateItem({ tenantId, unitId: root.id, title: 'Fractions Roadmap', from: { classId, roadmapId: 'cfractions01' } })
  ).item;

  const group = await teacher.classCreateGroup({ tenantId, classId, members: DEMO.learners.slice(0, 3), name: 'Table 1' });
  return {
    ...demo,
    rootUnitId: root.id,
    terms: { spring: term('Spring 2027'), autumn: term('Autumn 2027') },
    items: { published: pub.id, waiting: waiting.id, draft: draft.id },
    groupId: group.id,
  };
}

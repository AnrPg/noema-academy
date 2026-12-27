/**
 * The institutions area's screens of "course" (phase 4, UI-4; docs/adr/078, 080, 081, 085): courses and timetable — the
 * school library and its approvals, a course copied to a new term, a class's dated syllabus, the timetable with the
 * calendar feed, a class's groups, its live lesson (the teacher's control, the learners' view, the projector's board) and
 * its attendance (the tap list, the check-in QR, the summary). The owner's choices: /mnt/…/mockups/phase4/CHOICES.md
 * "Courses & timetable". The elements come with build/inst-course.js (./elements.ts); the words are i18n/inst-course.
 *
 * Where they sit (src/ui/screens/inst/spaces.ts): the library is a sub-tab of Teaching; the timetable has its own section
 * in a workspace (Calendar in a tutor's), sits beside the classes in a learner's school space and under Children in
 * Family; a class's own screens open from its page (their parent), so they belong to Classes.
 */
import type { InstScreenDef } from '../../../../ui/screens/inst/registry.ts';

const STAFF = ['owner', 'admin', 'teacher', 'staff'] as const;
const RUN = ['owner', 'admin', 'teacher'] as const;
const IN_CLASS = ['owner', 'admin', 'teacher', 'staff', 'learner'] as const;

export const COURSE_SCREENS: readonly InstScreenDef[] = [
  {
    id: 'course.library',
    area: 'course',
    path: 'course/library',
    tag: 'noema-inst-course-library',
    title: 'inst.course.lib.title',
    roles: STAFF,
    // opened from the Teaching page's tile (course/teaching.ts), in the Teaching section
    parent: 'teach.home',
    // phase-4 review S3-21: staff who do not teach (a librarian, a coordinator who approves material) have no Teaching
    // page, so for them the library is an entry of its own (the Teaching section, with the library alone)
    nav: { label: 'inst.course.lib.title', icon: 'book', order: 46 },
    shows: ctx => Promise.resolve(!ctx.can('owner', 'admin', 'teacher')),
  },
  {
    id: 'course.timetable',
    area: 'course',
    path: 'course/timetable',
    tag: 'noema-inst-course-timetable',
    title: 'inst.course.tt.title',
    roles: ['owner', 'admin', 'teacher', 'staff', 'learner', 'guardian'],
    nav: { label: 'inst.course.tt.nav', icon: 'today', order: 68, sub: 'inst.course.tt.navSub' },
  },
  {
    id: 'course.copy',
    area: 'course',
    path: 'class/:classId/copy',
    tag: 'noema-inst-course-copy',
    title: 'inst.course.copy.title',
    roles: RUN,
    parent: 'class.space',
  },
  {
    id: 'course.syllabus',
    area: 'course',
    path: 'class/:classId/syllabus',
    tag: 'noema-inst-course-syllabus',
    title: 'inst.course.syl.title',
    roles: IN_CLASS,
    parent: 'class.space',
  },
  {
    id: 'course.groups',
    area: 'course',
    path: 'class/:classId/groups',
    tag: 'noema-inst-course-groups',
    title: 'inst.course.grp.title',
    roles: RUN,
    parent: 'class.space',
  },
  {
    id: 'course.live',
    area: 'course',
    path: 'class/:classId/live',
    tag: 'noema-inst-course-live',
    title: 'inst.course.live.title',
    roles: IN_CLASS,
    parent: 'class.space',
  },
  {
    id: 'course.board',
    area: 'course',
    path: 'class/:classId/live/board',
    tag: 'noema-inst-course-board',
    title: 'inst.course.board.title',
    roles: RUN,
    parent: 'course.live',
  },
  {
    id: 'course.attendance',
    area: 'course',
    path: 'class/:classId/attendance',
    tag: 'noema-inst-course-attendance',
    title: 'inst.course.att.title',
    roles: IN_CLASS,
    parent: 'class.space',
  },
  {
    id: 'course.checkin',
    area: 'course',
    path: 'class/:classId/checkin',
    tag: 'noema-inst-course-checkin',
    title: 'inst.course.in.title',
    roles: ['learner'],
    parent: 'course.attendance',
  },
];

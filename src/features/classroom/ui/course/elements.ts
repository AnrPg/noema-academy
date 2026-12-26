/**
 * The elements of the institutions area's screens of "course" (phase 4): the lazy piece build/inst-course.js
 * (src/composition/inst-course-piece.ts) hands them to the area's frame, which defines them the first time one opens.
 * The screens' entries (paths, roles, nav) are in ./inst.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../../ui/screens/inst/registry.ts';
import { CourseAttendance, CourseCheckIn } from './attendance.ts';
import { CourseCopy } from './copy.ts';
import { CourseGroups } from './groups.ts';
import { CourseLibrary } from './library.ts';
import { CourseBoard, CourseLive } from './live.ts';
import { CourseSyllabus } from './syllabus.ts';
import { CourseTimetable } from './timetable.ts';

export const COURSE_ELEMENTS: InstElements = {
  'noema-inst-course-library': CourseLibrary,
  'noema-inst-course-timetable': CourseTimetable,
  'noema-inst-course-copy': CourseCopy,
  'noema-inst-course-syllabus': CourseSyllabus,
  'noema-inst-course-groups': CourseGroups,
  'noema-inst-course-live': CourseLive,
  'noema-inst-course-board': CourseBoard,
  'noema-inst-course-attendance': CourseAttendance,
  'noema-inst-course-checkin': CourseCheckIn,
};

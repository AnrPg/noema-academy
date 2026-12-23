/**
 * The institutions area's screens of "assign" (docs/adr/054, docs/handoff/ui2-screens.md): assignments: giving work, hand-ins, rubrics and feedback, groups and peer review, Claude’s drafts (docs/adr/035–041).
 * Every screen of this area is listed here; src/composition/inst-screens.ts already lists this module, so a new screen
 * only adds its entry below (and its element, its words in i18n/inst-assign/en.arb, its test). Paths start with 'assign'.
 *
 * Teachers (and the tenant's owner and administrators): a class's assignments, a new one, one assignment (Claude's
 * draft to review and publish, rubric, late policy, groups, peer review), the hand-ins, grading one piece of work.
 * Learners: my assignments, one assignment (hand-in with the device's outbox, feedback, versions, reviews received),
 * a classmate's work to review. The screens are in inst-teach.ts, inst-grade.ts and inst-learn.ts.
 */
import type { Role } from '../../../contracts/tenancy.ts';
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';
import { AssignGrade, AssignWork } from './inst-grade.ts';
import { AssignDo, AssignMine, AssignReview } from './inst-learn.ts';
import { AssignClasses, AssignItem, AssignNew } from './inst-teach.ts';

const TEACH: readonly Role[] = ['owner', 'admin', 'teacher'];
const LEARN: readonly Role[] = ['learner'];
const A = 'assign/c/:classId/:assignmentId';

export const ASSIGN_SCREENS: readonly InstScreenDef[] = [
  {
    id: 'assign.classes',
    area: 'assign',
    path: 'assign',
    tag: 'noema-inst-assign-classes',
    element: AssignClasses,
    title: 'inst.assign.classes.title',
    roles: TEACH,
    nav: { label: 'inst.assign.nav', icon: 'doc', order: 30, sub: 'inst.assign.navSub' },
  },
  {
    id: 'assign.new',
    area: 'assign',
    path: 'assign/new/:classId',
    tag: 'noema-inst-assign-new',
    element: AssignNew,
    title: 'inst.assign.new.title',
    roles: TEACH,
    parent: 'assign.classes',
  },
  {
    id: 'assign.item',
    area: 'assign',
    path: A,
    tag: 'noema-inst-assign-item',
    element: AssignItem,
    title: 'inst.assign.item.title',
    roles: TEACH,
    parent: 'assign.classes',
  },
  {
    id: 'assign.work',
    area: 'assign',
    path: A + '/work',
    tag: 'noema-inst-assign-work',
    element: AssignWork,
    title: 'inst.assign.work.title',
    roles: TEACH,
    parent: 'assign.item',
  },
  {
    id: 'assign.grade',
    area: 'assign',
    path: A + '/work/:learnerId',
    tag: 'noema-inst-assign-grade',
    element: AssignGrade,
    title: 'inst.assign.grade.title',
    roles: TEACH,
    parent: 'assign.work',
  },
  {
    id: 'assign.mine',
    area: 'assign',
    path: 'assign/mine',
    tag: 'noema-inst-assign-mine',
    element: AssignMine,
    title: 'inst.assign.mine.title',
    roles: LEARN,
    nav: { label: 'inst.assign.navMine', icon: 'doc', order: 31, sub: 'inst.assign.navMineSub' },
  },
  {
    id: 'assign.do',
    area: 'assign',
    path: 'assign/mine/:assignmentId',
    tag: 'noema-inst-assign-do',
    element: AssignDo,
    title: 'inst.assign.do.title',
    roles: LEARN,
    parent: 'assign.mine',
  },
  {
    id: 'assign.review',
    area: 'assign',
    path: 'assign/mine/:assignmentId/review/:reviewId',
    tag: 'noema-inst-assign-review',
    element: AssignReview,
    title: 'inst.assign.peer.reviewTitle',
    roles: LEARN,
    parent: 'assign.do',
  },
];

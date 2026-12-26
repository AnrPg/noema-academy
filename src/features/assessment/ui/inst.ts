/**
 * The institutions area's screens of "exam" (phase 4, UI-4; docs/adr/087 exams, 089 marking, 090 the diagnosis after the
 * score is final): the exams of a term and each exam's pages for its staff (section Work & exams), and for a learner their
 * exams (My work) and their released results with appeals and the approved diagnosis (Grades; a guardian's too, in Family).
 * src/composition/inst-screens.ts lists this module; a new screen adds its entry below, its element in inst-elements.ts and
 * its words in i18n/inst-exam/en.arb. Paths start with 'exams'; the fixed ones come before 'exams/:examId'.
 */
import type { Role } from '../../../contracts/tenancy.ts';
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';

const STAFF: readonly Role[] = ['owner', 'admin', 'teacher'];
const LEARNER: readonly Role[] = ['learner'];
const FAMILY: readonly Role[] = ['learner', 'guardian'];

/** a screen of the area: exam.<name> at #/inst/<path>, element noema-inst-exam-<name> */
const screen = (
  name: string,
  path: string,
  title: string,
  roles: readonly Role[],
  more: Pick<InstScreenDef, 'nav' | 'parent'> = {},
): InstScreenDef => ({
  id: 'exam.' + name,
  area: 'exam',
  path,
  tag: 'noema-inst-exam-' + name,
  title: 'inst.exam.ui.' + title,
  roles,
  ...more,
});

export const EXAM_SCREENS: readonly InstScreenDef[] = [
  screen('list', 'exams', 'list.title', STAFF, { nav: { label: 'inst.exam.ui.nav', icon: 'doc', order: 32, sub: 'inst.exam.ui.navSub' } }),
  screen('appeals', 'exams/appeals', 'appeals.title', STAFF, { parent: 'exam.list' }),
  screen('appeal', 'exams/appeals/:appealId', 'appeal.title', STAFF, { parent: 'exam.appeals' }),
  screen('mine', 'exams/mine', 'mine.title', LEARNER, { nav: { label: 'inst.exam.ui.mine.nav', icon: 'doc', order: 33 } }),
  screen('results', 'exams/results', 'results.title', FAMILY, { nav: { label: 'inst.exam.ui.results.nav', icon: 'report', order: 42 } }),
  screen('result', 'exams/:examId/result/:learnerId', 'result.title', FAMILY, { parent: 'exam.results' }),
  screen('exam', 'exams/:examId', 'exam.title', STAFF, { parent: 'exam.list' }),
  screen('blueprint', 'exams/:examId/blueprint', 'blueprint.title', STAFF, { parent: 'exam.exam' }),
  screen('variants', 'exams/:examId/variants', 'variants.title', STAFF, { parent: 'exam.exam' }),
  screen('accom', 'exams/:examId/accommodations', 'accom.title', STAFF, { parent: 'exam.exam' }),
  screen('sheet', 'exams/:examId/sheet', 'sheet.title', STAFF, { parent: 'exam.exam' }),
  screen('marking', 'exams/:examId/marking', 'marking.title', STAFF, { parent: 'exam.exam' }),
  screen('analysis', 'exams/:examId/analysis', 'analysis.title', STAFF, { parent: 'exam.exam' }),
  screen('diagnosis', 'exams/:examId/diagnosis', 'diagnosis.title', STAFF, { parent: 'exam.exam' }),
];

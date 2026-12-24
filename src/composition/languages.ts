/**
 * NoemaCore.languages — the language courses of this device before any course is loaded (src/features/languages): the
 * courses (the library's and the learner's own, with the languages packages added), the languages the learner studies
 * (D21, a:settings.studyLangs, written through engine/themes.js putSettings so it syncs), the languages the app offers,
 * a course's progress from its stored learner state, the course of a language, Today's course.
 *
 *   NoemaCore.languages.courses(acc) · course(acc, id) · study(acc) · setStudy(acc, codes) · offered(acc) · chosen(acc, course)
 *   · studiesAny(acc, course) · progress(acc, course) · last(acc) · setLast(acc, id) · courseFor(acc, code)
 *   · setCourseLang(acc, courseId, code) · today(acc, { lead, current })
 *   NoemaCore.languages.claude — the courses through Claude (src/features/languages/application/course-jobs.ts): records,
 *   content, packages, the task runs, the inbox polling, a new account course, refills
 */
import { docsDevice, pageCourseCloud, pageCourseLlm, pageLangCore, pageLibrary, pageSyncedKv } from '../adapters/browser/lang-courses.ts';
import { courseJobs, type CourseJobs } from '../features/languages/application/course-jobs.ts';
import { coursesService, type CoursesService } from '../features/languages/application/courses.ts';
import type { LibraryCourse } from '../features/languages/domain/courses.ts';
import type { BridgeExtension } from './bridge.ts';
import type { Resolver } from './container.ts';
import { CLOCK, ERRORS, I18N, NOTIFIER, STORAGE } from './tokens.ts';

interface LangGlobals {
  readonly NOEMA_REGISTRY?: { readonly languages?: readonly LibraryCourse[] };
  readonly NoemaThemes?: { putSettings?(patch: Readonly<Record<string, unknown>>, acc: string): void };
}

/** The courses service over the root's storage and clock, the registry and the settings writer of the page. */
export function pageCourses(r: Resolver, g: LangGlobals = globalThis as LangGlobals): CoursesService {
  const kv = r.get(STORAGE).kv;
  return coursesService({
    kv,
    clock: r.get(CLOCK),
    library: () => g.NOEMA_REGISTRY?.languages ?? [],
    putSettings: (acc, patch) => {
      if (g.NoemaThemes?.putSettings) {
        g.NoemaThemes.putSettings(patch, acc);
        return;
      }
      const k = `noema1:${acc}:a:settings`,
        cur = kv.get(k);
      let s: Record<string, unknown> = {};
      try {
        s = cur.ok && cur.value ? (JSON.parse(cur.value) as Record<string, unknown>) : {};
      } catch {
        s = {}; // a value that is not JSON (hand-edited): written anew
      }
      kv.set(k, JSON.stringify({ ...s, ...patch }));
    },
  });
}

/** The courses through Claude over the root's storage, clock, words and errors, and the page's cloud, model and course rules. */
export function pageCourseJobs(r: Resolver, win: Window = globalThis as unknown as Window): CourseJobs {
  const st = r.get(STORAGE),
    i18n = r.get(I18N),
    errors = r.get(ERRORS),
    notifier = r.get(NOTIFIER);
  return courseJobs({
    kv: st.kv,
    synced: pageSyncedKv(win, st.kv),
    device: docsDevice(st.docs),
    cloud: pageCourseCloud(win),
    llm: pageCourseLlm(win),
    library: pageLibrary(win),
    core: () => pageLangCore(win),
    clock: r.get(CLOCK),
    visible: () => win.document.visibilityState === 'visible',
    t: (k, p) => i18n.t(k, p as never),
    errText: e => i18n.err(e),
    toast: (m, ms) => {
      notifier.toast(m, { ms });
    },
    report: (e, where) => {
      errors.report(e, { where, severity: 'warning' });
    },
  });
}

export const languagesBridge: BridgeExtension = {
  name: 'languages',
  build: r => Object.freeze({ ...pageCourses(r), claude: Object.freeze(pageCourseJobs(r)) }),
};

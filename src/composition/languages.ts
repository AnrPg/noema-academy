/**
 * NoemaCore.languages — the language courses of this device before any course is loaded (src/features/languages): the
 * courses (the library's and the learner's own, with the languages packages added), the languages the learner studies
 * (D21, a:settings.studyLangs, written through engine/themes.js putSettings so it syncs), the languages the app offers,
 * a course's progress from its stored learner state, the course of a language, Today's course.
 *
 *   NoemaCore.languages.courses(acc) · course(acc, id) · study(acc) · setStudy(acc, codes) · offered(acc) · chosen(acc, course)
 *   · studiesAny(acc, course) · progress(acc, course) · last(acc) · setLast(acc, id) · courseFor(acc, code)
 *   · setCourseLang(acc, courseId, code) · today(acc, { lead, current })
 *   NoemaCore.languages.runtime() → Promise<NoemaLang>: the course runtime (src/features/languages/domain), the lazy piece
 *   build/langcore.js (src/composition/langcore.ts: window.NoemaLang, its words through NoemaI18n), run the first time a
 *   course opens (src/composition/shell/languages.ts loadLangUI)
 *   NoemaCore.languages.courseJobs — the courses through Claude (src/features/languages/application/course-jobs.ts):
 *   records, content, packages, the task runs, the inbox polling, a new account course, refills (what asks, checks and
 *   polls is NoemaCore.languages.claude below: one instance, so one inbox poll at a time)
 *
 * The services of an open course over the device and the older clients (phase P1, wave 3; they read the course runtime
 * window.NoemaLang at each call):
 *   NoemaCore.languages.speech    the voices, say / sayAll, hear, record, the exercises' caps (application/speech.ts over
 *                                 the browser's speech services, adapters/browser/speech.ts)
 *   NoemaCore.languages.translit  the line in Latin letters under a word and the vowel marks (application/translit.ts)
 *   NoemaCore.languages.claude    the in-lesson Claude: AI-judged answers, the reader's AI text, the tutor's reply,
 *                                 comparison notes, a queue task with the key on this device, a pasted answer, the
 *                                 connector's inbox (application/claude.ts over NoemaLLM and NoemaCloud,
 *                                 adapters/browser/lang-claude.ts)
 *
 * NoemaCore.languages.progress — called (acc, course), a course's progress as above; its members, the courses' progress on
 * the learning log, scheduled by FSRS-6 (ADR 053,
 * src/features/languages/application/progress.ts), opened right after the log (src/composition/shell/learning.ts):
 *
 *   open(acc) → Promise<{ migrated, unknown }> (the old s:lang: records moved into the log, once) · isOpen(acc) · account()
 *   · records(course) → the course's records as langcore toKV wrote them, prefs included (a copy: langcore fromKV reads it)
 *   · saveSettings(course, settings, prefs) → how many changed · migrate(acc) · onChange(f(courses)) → unsubscribe
 *   · live(pred, acc) — which learner the page keeps and its account (src/adapters/lang-legacy/base-learner.ts: L => L === UI.L, () => UI.acc)
 *   · hook — the runtime's ProgressHook (lang-learner.ts), installed into window.NoemaLang by src/composition/langcore-progress.ts
 *   · offlineRecords(acc, course) · offlineSave(acc, course, records) — while it is not open: this device's copy, and every
 *     change made then kept for the next open (P1-R2-01)
 * The s:lang: rows an older app on another device still writes come through the sync (noema:remote): moved in as they come.
 */
import { browserLangInbox, browserLangLlm } from '../adapters/browser/lang-claude.ts';
import { docsDevice, pageCourseCloud, pageCourseLlm, pageLibrary, pageSyncedKv } from '../adapters/browser/lang-courses.ts';
import { browserSpeech } from '../adapters/browser/speech.ts';
import { claudeService, type ClaudeService } from '../features/languages/application/claude.ts';
import { courseJobs, type CourseAi, type CourseJobs, type LangJobsCore } from '../features/languages/application/course-jobs.ts';
import { coursesService, type CoursesService } from '../features/languages/application/courses.ts';
import { speechService, type SpeechService } from '../features/languages/application/speech.ts';
import { translitService, type TranslitService } from '../features/languages/application/translit.ts';
import type * as LangApi from '../features/languages/domain/lang-api.ts';
import { LanguageProgress, progressHook } from '../features/languages/application/progress.ts';
import type { LibraryCourse } from '../features/languages/domain/courses.ts';
import type { ProgressHook } from '../features/languages/domain/lang-learner.ts';
import type { Learner } from '../features/languages/domain/lang-types.ts';
import type { BridgeExtension } from './bridge.ts';
import { token, type Registration, type Resolver } from './container.ts';
import type { NoemaLang } from './langcore-api.ts';
import { CLOCK, ERRORS, I18N, LEARNING, NOTIFIER, STORAGE } from './tokens.ts';
import { randomId } from './sync.ts';

/** The language courses' progress on the learning log of the account in use. */
export const LANG_PROGRESS = token<LanguageProgress>('languages.progress', "the language courses' progress on the learning log (ADR 053)");
export const languageProgress: Registration = c => {
  c.register(
    LANG_PROGRESS,
    r => new LanguageProgress({ log: r.get(LEARNING), kv: r.get(STORAGE).kv, errors: r.get(ERRORS), newId: () => 'lfb-' + randomId() }),
  );
};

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
    progress: () => (r.has(LANG_PROGRESS) ? r.get(LANG_PROGRESS) : null),
    errors: r.get(ERRORS),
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

/** Where build/langcore.js leaves the runtime (src/composition/langcore.ts): window.NoemaLang, the name the course's pages read. */
export const LANG_RUNTIME_KEY = 'NoemaLang';
/** the load of build/langcore.js (registered by the browser root, next to build/app.js) */
export const LANG_RUNTIME = token<() => Promise<NoemaLang>>('languages.runtime', 'the load of build/langcore.js');

/** The course runtime of the page (build/langcore.js sets it: NoemaCore.languages.runtime() loads it before a course opens). */
export function pageLangCore(
  g: { readonly NoemaLang?: typeof LangApi } = globalThis as { NoemaLang?: typeof LangApi },
): () => typeof LangApi {
  return () => {
    const N = g.NoemaLang;
    if (!N) throw new Error('the language runtime is not loaded (NoemaLang)');
    return N;
  };
}

/** The services of an open course: speech, reading help, the in-lesson Claude. */
export function pageLangServices(r: Resolver): { speech: SpeechService; translit: TranslitService; claude: ClaudeService } {
  const clock = r.get(CLOCK),
    core = pageLangCore();
  return {
    speech: speechService({ port: browserSpeech(), clock, core }),
    translit: translitService({ core }),
    claude: claudeService({
      llm: browserLangLlm(),
      inbox: browserLangInbox(),
      clock,
      core,
      report: (where, problem) => r.get(ERRORS).report(problem, { where, severity: 'warning' }),
    }),
  };
}

/** The courses through Claude over the root's storage, clock, words and errors, the page's cloud, the course runtime and
    the in-lesson Claude (`ai`: it asks, checks and polls the connector's inbox). */
export function pageCourseJobs(r: Resolver, ai: ClaudeService, win: Window = globalThis as unknown as Window): CourseJobs {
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
    ai: ai as unknown as CourseAi, // the same records and content, read through the course jobs' own narrower shapes
    library: pageLibrary(win),
    core: () => pageLangCore(win as { readonly NoemaLang?: typeof LangApi })() as unknown as LangJobsCore, // the runtime's P8 rules, as the course jobs type them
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

/** NoemaCore.languages.progress over the root's progress (made on first use: the log is made then too). */
export function progressSurface(r: Resolver, g: { addEventListener?: typeof addEventListener } = globalThis) {
  let made: LanguageProgress | null = null,
    live: (L: Learner) => boolean = () => false,
    account: () => string | null = () => null,
    watching = false;
  const P = (): LanguageProgress => (made ??= r.get(LANG_PROGRESS));
  const errors = r.get(ERRORS);
  let hook: ProgressHook | null = null;
  /** the s:lang: rows of an older app (another device, through the sync): moved into the log as they come */
  const watch = (): void => {
    if (watching || !g.addEventListener) return;
    watching = true;
    g.addEventListener('noema:remote', e => {
      const d = (e as CustomEvent<{ acc?: string; keys?: readonly string[] } | null>).detail,
        acc = d?.acc;
      if (!acc || !P().isOpen(acc) || !(d.keys ?? []).some(k => k.startsWith(`noema1:${acc}:s:lang:`))) return;
      void P()
        .migrate(acc)
        .then(x => {
          if (!x.ok) errors.report(x.error, { where: 'languages.migrate.remote', severity: 'error' });
        });
    });
  };
  return Object.freeze({
    async open(acc: string) {
      watch();
      const x = await P().open(acc);
      if (!x.ok) throw x.error;
      return x.value;
    },
    isOpen: (acc: string) => P().isOpen(acc),
    account: () => P().account,
    /** a copy (the runtime changes what it reads in place) */
    records: (course: string) => structuredClone(P().records(course)),
    saveSettings(course: string, settings: unknown, prefs: unknown) {
      const x = P().saveSettings(course, settings, prefs);
      if (!x.ok) errors.report(x.error, { where: 'languages.progress.settings', severity: 'error' });
      return x.ok ? x.value : 0;
    },
    async migrate(acc: string) {
      const x = await P().migrate(acc);
      if (!x.ok) throw x.error;
      return x.value;
    },
    /** while it is not open (P1-R2-01): the course's records on this device — a copy — and the page's save, kept for the
        next open */
    offlineRecords: (acc: string, course: string) => structuredClone(P().offlineRecords(acc, course)),
    offlineSave(acc: string, course: string, records: Readonly<Record<string, unknown>>) {
      const x = P().offlineSave(acc, course, records);
      if (!x.ok) errors.report(x.error, { where: 'languages.progress.offline', severity: 'error' });
      return x.ok ? x.value : 0;
    },
    onChange: (f: (courses: readonly string[]) => void) => P().onChange(f),
    settled: () => P().settled(),
    /** which learner the page keeps, and the account it is on (its changes kept for the next open while not open) */
    live(pred: (L: Learner) => boolean, acc?: () => string | null) {
      live = pred;
      if (acc) account = acc;
    },
    get hook(): ProgressHook {
      return (hook ??= progressHook(
        P(),
        L => live(L),
        errors,
        () => account(),
      ));
    },
  });
}

/** NoemaCore.languages.progress is both: called, a course's progress for the Languages tab and Today
    (CoursesService.progress(acc, course)); its members, the progress on the learning log (progressSurface). */
export function progressBoth(svc: CoursesService, surface: ReturnType<typeof progressSurface>) {
  const call: CoursesService['progress'] = (acc, course) => svc.progress(acc, course);
  return Object.freeze(Object.defineProperties(call, Object.getOwnPropertyDescriptors(surface)) as typeof call & typeof surface);
}

export const languagesBridge: BridgeExtension = {
  name: 'languages',
  build: r => {
    const svc = pageCourses(r),
      lang = pageLangServices(r);
    return Object.freeze({
      ...svc,
      ...lang,
      courseJobs: Object.freeze(pageCourseJobs(r, lang.claude)),
      progress: progressBoth(svc, progressSurface(r)),
      runtime: (): Promise<NoemaLang> => r.get(LANG_RUNTIME)(),
    });
  },
};

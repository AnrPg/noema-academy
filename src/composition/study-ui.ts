/**
 * The study area's pages on the phase bridge (NoemaCore.studyUi). Their code is the lazy piece build/study.js
 * (src/composition/study-pages.ts): the library waits for `ready()` before it opens a subject (src/composition/library-area.ts), then
 * the engine hands the open subject to `mount(host)`, with the host adapter it builds (src/features/study/ui/host.ts), and
 * from then on draws every study address with `show(hash)`. The words are the app's I18n port, the time its Clock.
 *
 *   await NoemaCore.studyUi.ready(); NoemaCore.studyUi.mount(host) → { app, show(hash), segments }
 *
 * The open subject's page (src/composition/subject-page.ts, src/features/subject) is the piece's too: the loader
 * (src/composition/library-area.ts) opens it (`openSubject()`), then calls `start()`, the subject's one boot. The bridge
 * holds the page, the subject engine and the activities, typed, and hands them on: a module that needs the open subject
 * asks src/composition/engine-scope.ts, which reads `subject()`, `act()` and `area()` (null while no subject is open);
 * the browser suites read the same (`NoemaCore.studyUi.subject()`, `.engine()`, `.act()`). Nothing is on the page by name.
 */
import type { StudyUi } from '../features/study/ui/root.ts';
import type { StudyHost } from '../features/study/ui/host.ts';
import { STUDY_SEGMENTS } from '../features/study/ui/route-table.ts';
import type { AiPort, TutorPort } from '../features/study/ui/parts.ts';
import { NoemaError } from '../kernel/errors.ts';
import type { BridgeExtension } from './bridge.ts';
import { token, type Resolver } from './container.ts';
import type { StudyPiece } from './study-pages.ts';
import type { TutorUi } from './tutor.ts';
import type { EngineHooks, SubjectScope } from './subject-page.ts';
import { CLOCK, ENGINES, ERRORS, I18N, LEARNING, LIFECYCLE, NOTIFIER, RUNTIMES } from './tokens.ts';
import type { ActivitiesEnv } from './activities.ts';
import type { ContentRules } from '../features/activities/application/ports.ts';
import type { EventDraft } from '../features/study/domain/events/event.ts';
import type { Exercise } from '../features/study/domain/pack.ts';
import { activitiesScope, type ActivitiesScope, type StudyAreaScope } from './engine-scope.ts';
import type { InstalledActivities, PageActivities } from './activities.ts';
import type { StudyMounted, SubjectEngine } from './subject-engine.ts';

/** the one load of build/study.js (registered by the browser's composition: src/composition/browser.ts) */
export const STUDY_PIECE = token<() => Promise<StudyPiece>>('core.studyPiece', 'the load of build/study.js');

/** what the activities of the open pack get from the app's core (src/composition/activities.ts) */
function activitiesEnv(
  r: Resolver,
  grade: StudyPiece['gradeAnswer'],
  content: () => ContentRules | null,
  figure: (media: string) => HTMLElement | null,
  scope: ActivitiesScope,
): ActivitiesEnv {
  const errors = r.get(ERRORS);
  return {
    i18n: r.get(I18N),
    clock: r.get(CLOCK),
    errors,
    // the typed runtimes are made with the core's host (src/runtimes/types.ts RuntimeHost: the same shape, typed there)
    runtimes: r.get(RUNTIMES) as unknown as ActivitiesEnv['runtimes'],
    engines: r.get(ENGINES),
    content,
    progress: subject => r.get(LEARNING).progress(subject),
    record: draft => {
      const x = r.get(LEARNING).record(draft as unknown as EventDraft);
      if (!x.ok) errors.report(x.error, { where: 'learning.record.' + draft.type, severity: 'error' });
    },
    grade: (ex, answer) => grade(ex as unknown as Exercise, answer),
    figure,
    scope,
  };
}

/** The open subject as the study area of the frame reads it (src/composition/study-area.ts): built from the objects the
    bridge holds, read when used (the tutor is mounted by the start, the indexes follow the study area's course). */
function studyArea(s: SubjectScope, se: SubjectEngine, acts: InstalledActivities): StudyAreaScope {
  return {
    S: s.S as unknown as StudyAreaScope['S'],
    SUBJ: s.SUBJ,
    ACCOUNT: s.ACCOUNT,
    LOG: s.LOG as unknown as StudyAreaScope['LOG'],
    COURSE: s.COURSE,
    TUTOR: s.TUTOR,
    save: s.save,
    flushSave: s.flushSave,
    learnt: (type, item, data, more) => {
      s.learnt(type, item, data, more);
    },
    setupBanner: s.setupBanner,
    modal: s.modal,
    beep: s.beep,
    confetti: s.confetti,
    errText: s.errText,
    toast: s.toast,
    tE: s.tE,
    uiLang: s.uiLang,
    get FULL_COURSE() {
      return se.FULL_COURSE as unknown as StudyAreaScope['FULL_COURSE'];
    },
    get MEDIA() {
      return se.MEDIA as unknown as StudyAreaScope['MEDIA'];
    },
    get MULTIMEDIA() {
      return se.MULTIMEDIA as unknown as StudyAreaScope['MULTIMEDIA'];
    },
    get TUTOR_UI() {
      if (!se.TUTOR_UI) throw new NoemaError('invariant.failed', 'the tutor is not mounted yet');
      return se.TUTOR_UI;
    },
    followCourse: c => {
      se.followCourse(c as unknown as Parameters<SubjectEngine['followCourse']>[0]);
    },
    get ACT() {
      return acts.act();
    },
    interactiveBlock: acts.block,
    interactiveAsText: acts.asText,
    simWidget: acts.exercise,
  };
}

/** NoemaCore.studyUi as the typed code reads it (src/composition/engine-scope.ts) */
export interface StudyUiBridge {
  /** the open subject's page (null before a subject opens) */
  subject(): SubjectScope | null;
  /** the open subject's engine (null before the study pages are in) */
  engine(): SubjectEngine | null;
  /** the activity core of the open pack, with mount (null before the study pages are in) */
  act(): PageActivities | null;
  /** the open subject as the study area reads it (null before a subject opens) */
  area(): StudyAreaScope | null;
}

/** NoemaCore.studyUi; content: the content checks (NoemaCore.content) */
export const studyUiBridge = (content: (r: Resolver) => ContentRules | null): readonly BridgeExtension[] => [
  {
    name: 'studyUi',
    build: r => {
      let ui: StudyUi | null = null,
        tutor: TutorUi | null = null,
        piece: StudyPiece | null = null,
        subject: SubjectScope | null = null,
        engine: SubjectEngine | null = null,
        acts: InstalledActivities | null = null,
        area: StudyAreaScope | null = null;
      return Object.freeze({
        /** resolves once the study pages' code is in (loads it the first time): the subject engine and the activities are made then */
        ready: (): Promise<void> =>
          r
            .get(STUDY_PIECE)()
            .then(p => {
              if (!piece) {
                const se = p.createSubjectEngine(r.get(I18N)); // src/composition/subject-engine.ts
                engine = se;
                acts = p.installActivities(
                  activitiesEnv(
                    r,
                    p.gradeAnswer,
                    () => content(r),
                    m => ui?.figure({ t: 'figure', media: m, explore: false }) ?? null,
                    activitiesScope(
                      () => subject,
                      id => se.MEDIA[id],
                    ),
                  ),
                );
              }
              piece = p;
            }),
        get loaded(): boolean {
          return piece !== null;
        },
        mount(host: StudyHost & { readonly tutor: TutorPort; readonly ai: AiPort }): StudyUi {
          if (!piece) throw new NoemaError('invariant.failed', 'the study pages are not loaded yet: await NoemaCore.studyUi.ready() first');
          ui = piece.createStudyUi(host, r.get(I18N), r.get(CLOCK));
          return ui;
        },
        /** the first segments of the study addresses (the frame registers them before the pages' code is in) */
        segments: STUDY_SEGMENTS,
        /** opens the page of the subject the loader put on the page (once per page, then start()) → its scope; its hooks
            are the subject engine's */
        openSubject(): SubjectScope {
          if (!piece || !engine || !acts)
            throw new NoemaError('invariant.failed', 'the study pages are not loaded yet: await NoemaCore.studyUi.ready() first');
          const se = engine;
          const hooks: EngineHooks = {
            route: () => {
              se.route();
            },
            fullCourse: () => se.FULL_COURSE,
            study: () => se.STUDY,
            openAccountMenu: tab => {
              se.openAccountMenu(tab);
            },
          };
          subject = piece.openSubjectPage(hooks, {
            errors: r.get(ERRORS),
            clock: r.get(CLOCK),
            lifecycle: r.get(LIFECYCLE),
            notifier: r.get(NOTIFIER),
          });
          area = studyArea(subject, se, acts);
          return subject;
        },
        /** the subject's start, once its page is open (the one boot of the open subject): the
            exercises this app cannot run leave the indexes, the pack's needs are checked, the tutor and then the study area
            (Noema.app.study: src/composition/study-area.ts, src/features/study/ui) are mounted, the subject engine boots, the math is typeset from now on */
        start(): void {
          if (!piece || !engine || !acts || !subject)
            throw new NoemaError('invariant.failed', 'no subject is open: NoemaCore.studyUi.openSubject() first');
          acts.dropUnrunnable();
          acts.checkRequires();
          tutor = piece.mountTutor(engine.tutorHost(), r.get(I18N)); // the tutor (src/composition/tutor.ts): the study area gets its two ports
          engine.TUTOR_UI = tutor;
          const app = (globalThis as { Noema?: { app?: { study?: { mount(): StudyMounted } } } }).Noema?.app?.study;
          if (!app) throw new NoemaError('invariant.failed', 'the study area (src/composition/study-area.ts) is not on the page');
          engine.STUDY = app.mount();
          engine.boot();
          subject.started();
        },
        /** the open subject's page (null before a subject opens) */
        subject: (): SubjectScope | null => subject,
        /** the open subject's engine (null before the study pages are in) */
        engine: (): SubjectEngine | null => engine,
        /** the activity core of the open pack, with mount (null before the study pages are in) */
        act: (): PageActivities | null => acts?.act() ?? null,
        /** the open subject as the study area reads it (null before a subject opens) */
        area: (): StudyAreaScope | null => area,
        /** the tutor mounted on this page (null before a subject opens) */
        currentTutor: (): TutorUi | null => tutor,
        /** the study area mounted on this page (null before a subject opens) */
        current: (): StudyUi | null => ui,
      });
    },
  },
];

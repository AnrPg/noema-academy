/**
 * The study area's pages on the phase bridge (NoemaCore.studyUi). Their code is the lazy piece build/study.js
 * (src/composition/study-pages.ts): the library waits for `ready()` before it opens a subject (src/composition/library-area.ts), then
 * the engine hands the open subject to `mount(host)`, with the host adapter it builds (src/features/study/ui/host.ts), and
 * from then on draws every study address with `show(hash)`. The words are the app's I18n port, the time its Clock.
 *
 *   await NoemaCore.studyUi.ready(); NoemaCore.studyUi.mount(host) → { app, show(hash), segments }
 *
 * The open subject's page (src/composition/subject-page.ts, src/features/subject) is the piece's too: engine/engine.js
 * opens it first thing (`openSubject()` → the names it declares, ENGINE_SCOPE), then calls `start()`, the subject's one boot;
 * a module that needs the open subject (its settings saved now, its state) asks src/composition/engine-scope.ts, which reads
 * `subject()` → that scope, or null while no subject is open.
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
import { gradeAnswer } from './study.ts';
import { activitiesScope, type ActivitiesScope } from './engine-scope.ts';
import type { InstalledActivities } from './activities.ts';
import type { StudyMounted, SubjectEngine } from './subject-engine.ts';

/** the one load of build/study.js (registered by the browser's composition: src/composition/browser.ts) */
export const STUDY_PIECE = token<() => Promise<StudyPiece>>('core.studyPiece', 'the load of build/study.js');

/** what the activities of the open pack get from the app's core (src/composition/activities.ts) */
function activitiesEnv(
  r: Resolver,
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
    grade: (ex, answer) => gradeAnswer(ex as unknown as Exercise, answer),
    figure,
    scope,
  };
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
        acts: InstalledActivities | null = null;
      return Object.freeze({
        /** resolves once the study pages' code is in (loads it the first time): the subject engine and the activities are made then */
        ready: (): Promise<void> =>
          r
            .get(STUDY_PIECE)()
            .then(p => {
              if (!piece) {
                const se = p.installSubjectEngine(r.get(I18N)); // the names the older scripts call (src/composition/subject-engine.ts)
                engine = se;
                acts = p.installActivityGlobals(
                  activitiesEnv(
                    r,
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
        /** opens the page of the subject the loader put on the page (once per page: engine/engine.js, before it declares the
            page's names) → its scope; its hooks are the subject engine's */
        openSubject(): SubjectScope {
          if (!piece || !engine)
            throw new NoemaError('invariant.failed', 'the study pages are not loaded yet: await NoemaCore.studyUi.ready() first');
          const se = engine;
          const hooks: EngineHooks = {
            route: () => {
              se.route();
            },
            fullCourse: () => se.FULL_COURSE,
            study: () => se.STUDY,
            accountSettings: () => se.accountSettings(),
            putAccountSettings: patch => {
              se.putAccountSettings({ ...patch });
            },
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
          return subject;
        },
        /** the subject's start, once engine/engine.js has declared the page's names (the one boot of the open subject): the
            exercises this app cannot run leave the indexes, the pack's needs are checked, the tutor and then the study area
            (engine/app/study.js, src/features/study/ui) are mounted, the subject engine boots, the math is typeset from now on */
        start(): void {
          if (!piece || !engine || !acts || !subject)
            throw new NoemaError('invariant.failed', 'no subject is open: NoemaCore.studyUi.openSubject() first');
          acts.dropUnrunnable();
          acts.checkRequires();
          tutor = piece.mountTutor(engine.tutorHost(), r.get(I18N)); // the tutor (src/composition/tutor.ts): the study area gets its two ports
          engine.TUTOR_UI = tutor;
          const app = (globalThis as { Noema?: { app?: { study?: { mount(): StudyMounted } } } }).Noema?.app?.study;
          if (!app) throw new NoemaError('invariant.failed', 'the study area (engine/app/study.js) is not on the page');
          engine.STUDY = app.mount();
          engine.boot();
          subject.started();
        },
        /** the open subject's page (null before a subject opens) */
        subject: (): SubjectScope | null => subject,
        /** the tutor mounted on this page (null before a subject opens) */
        currentTutor: (): TutorUi | null => tutor,
        /** the study area mounted on this page (null before a subject opens) */
        current: (): StudyUi | null => ui,
      });
    },
  },
];

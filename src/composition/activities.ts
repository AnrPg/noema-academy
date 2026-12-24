/**
 * The activities of the open pack (src/features/activities): the activity core, its typed runtimes (src/runtimes, NoemaCore.runtimes)
 * and the engine library (src/engines, NoemaCore.engines) as its adapters, and the study pages' blocks and sim exercises. Its code is
 * in the study piece (build/study.js); the study bridge (src/composition/study-ui.ts) installs it once that piece is in, before the
 * subject's engine starts.
 *
 * What the older scripts still read by name keeps its name on the page, backed by this code (the phase bridge): ACT (the core,
 * with mount(el, id, ctx)), interactiveBlock, interactiveAsText, simWidget (engine/app/study.js), checkRequires (the suites),
 * ACT.enabled / runtime / hasRuntime / engines (the subject engine, the account pages, the activity author). The subject's start
 * (src/composition/study-ui.ts start()) runs dropUnrunnable and checkRequires. A core lives as long as its pack: a new pack
 * (Noema.pack) gets a new one.
 *
 * What this code needs from the open subject is ONE small interface, ActivitiesScope (src/composition/engine-scope.ts).
 */
import { ACTIVITY_PROTOCOL } from '../features/activities/domain/protocol.ts';
import { createActivityCore, type ActivityCore, type CoreHost } from '../features/activities/application/core.ts';
import type { ActivityLog, ContentRules, EngineCatalog, RuntimeCatalog, RuntimeDef } from '../features/activities/application/ports.ts';
import { activitiesUi, type ActivitiesUi } from '../features/activities/ui/host.ts';
import { pageTheme } from '../features/activities/ui/theme.ts';
import type { SavedState } from '../features/activities/domain/activity.ts';
import type { Clock } from '../ports/clock.ts';
import type { ErrorReporter } from '../ports/error-reporter.ts';
import type { I18n } from '../ports/i18n.ts';
import type { ActivitiesScope } from './engine-scope.ts';

/* i18n-ignore-start */ // names of the page, not text

/** the page around the activities (its globals) */
interface Page {
  Noema?: {
    pack?: { activities?: unknown; requires?: unknown } | null;
    subject?: { id?: string; language?: string; sourceLanguage?: string } | null;
  };
  NOEMA_CONFIG?: Record<string, unknown>;
  NOEMA_ENGINE_BASE?: string;
  NoemaCore?: {
    i18nRuntime?: { fmt?: { number(n: number, o?: Intl.NumberFormatOptions): string } };
  };
  NoemaCurJobs?: { App?: { stale?(): void } };
  NoemaShell?: { workshop?: { available(): boolean; noteCode(subject: string): void; open(p: Readonly<Record<string, unknown>>): void } };
}
const W = (): Page => globalThis as unknown as Page;

/** what the study bridge hands over from the app's core */
export interface ActivitiesEnv {
  readonly i18n: I18n;
  readonly clock: Clock;
  readonly errors: ErrorReporter;
  readonly runtimes: RuntimeCatalog<CoreHost, HTMLElement>;
  readonly engines: EngineCatalog;
  readonly content: () => ContentRules | null;
  /** the learning log: a subject's progress (act, att) and a new event */
  progress(subject: string): {
    readonly act?: Readonly<Record<string, SavedState>>;
    readonly att?: Readonly<Record<string, { id?: string; t0?: number }>>;
  };
  record(draft: { type: string; subject: string; item: string; data: Readonly<Record<string, unknown>> }): void;
  /** the study domain's grade of an answer (NoemaCore.study.grade) */
  grade(ex: Readonly<Record<string, unknown>>, answer: { readonly ok: boolean; readonly score?: number }): { readonly ok: boolean | null };
  /** the study area's figure of a picture (NoemaCore.studyUi.current().figure), or null before it is mounted */
  figure(media: string): HTMLElement | null;
  readonly scope: ActivitiesScope;
}

/** the activities of one pack */
export interface Activities {
  readonly core: ActivityCore<HTMLElement>;
  readonly ui: ActivitiesUi;
}

const rnd32 = (): number => (crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) >>> 0;
const uid = (): string => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');

/** The activities of the pack open now. */
export function createActivities(env: ActivitiesEnv): Activities {
  const subject = (): string => W().Noema?.subject?.id ?? '';
  const log: ActivityLog = {
    saved: key => {
      const s = env.progress(subject()).act?.[key];
      return s && typeof s === 'object' ? s : null;
    },
    attempt: id => env.progress(subject()).att?.[id] ?? null,
    record: (type, item, data) => {
      env.record({ type, subject: subject(), item, data });
    },
  };
  const t = (k: string, v?: Readonly<Record<string, string | number>>): string => env.i18n.t(k, v);
  const core = createActivityCore<HTMLElement>({
    runtimes: () => env.runtimes,
    engines: () => env.engines,
    content: env.content,
    log,
    page: {
      activities: () => W().Noema?.pack?.activities,
      shownIn: () => ({ language: W().Noema?.subject?.language ?? null, sourceLanguage: W().Noema?.subject?.sourceLanguage ?? null }),
      config: k => W().NOEMA_CONFIG?.[k],
      subject,
      setting: k => env.scope.settings()?.[k],
      setSetting: (k, v) => {
        const s = env.scope.settings();
        if (!s) return;
        s[k] = v;
        env.scope.save();
      },
      asset: p => (W().NOEMA_ENGINE_BASE ?? 'engine/') + p.replace(/^\/+/, ''),
      num: (n, o) => {
        const f = W().NoemaCore?.i18nRuntime?.fmt;
        return f ? f.number(n, o) : o?.maximumFractionDigits != null ? n.toFixed(o.maximumFractionDigits) : String(n);
      },
      viewport: () => ({ width: innerWidth, height: innerHeight }),
      theme: pageTheme,
      workshop: () => {
        const w = W().NoemaShell?.workshop;
        if (!w?.available()) return null;
        return {
          noteCode: () => {
            w.noteCode(subject());
          },
          open: p => {
            w.open({ ...p, subjectId: subject() || null, back: location.hash || '#/' });
          },
        };
      },
    },
    time: {
      now: () => env.clock.now(),
      after: (ms, f) => {
        const h = env.clock.setTimeout(f, ms);
        return () => {
          env.clock.clearTimeout(h);
        };
      },
      every: (ms, f) => {
        const h = env.clock.setInterval(f, ms);
        return () => {
          env.clock.clearInterval(h);
        };
      },
      seed: rnd32,
      uid,
    },
    errors: env.errors,
    t,
    warn: (...w) => {
      console.warn(...w);
    },
    protocol: ACTIVITY_PROTOCOL,
    // the sim-spec@1 runtime draws the view of the runtimes built on it (py-module@1, wasm-module@1)
    simView: (rt: RuntimeDef<HTMLElement> | null, box, c, o) => {
      const v = (rt as { view?: (box: HTMLElement, c: unknown, o: unknown) => unknown } | null)?.view;
      return v ? v.call(rt, box, c, o) : null;
    },
  });
  const ui = activitiesUi(core, {
    t,
    grade: (ex, answer) => env.grade(ex, answer),
    figure: m => (env.scope.media(m) ? env.figure(m) : null),
    report: (e, where) => {
      env.errors.report(e, { where, severity: 'debug' });
    },
  });
  return { core, ui };
}

/** the names the older engine calls, on the page (globalThis), backed by the activities of the pack open now */
/** what the subject's start runs (src/composition/study-ui.ts) */
export interface InstalledActivities {
  /** the activities of the pack open now */
  readonly current: () => Activities;
  /** the exercises already indexed (the subject's COURSE, EX, ALL_EX) that this app cannot run leave the indexes; the pack is unchanged */
  dropUnrunnable(): void;
  /** A pack that needs what this app lacks (pack.requires): a newer build of the website may have it — the open tab reloads when
      it comes back to the front (engine/curjobs.js App.stale); meanwhile every activity shows its fallback. → what it lacks */
  checkRequires(): readonly string[];
}

export function installActivityGlobals(env: ActivitiesEnv): InstalledActivities {
  let made: { pack: unknown; a: Activities; act: object } | null = null;
  const fresh = (pack: unknown): NonNullable<typeof made> => {
    const a = createActivities(env);
    // ACT: the core with mount(el, id, ctx) of the page (src/composition/subject-engine.ts, src/features/account, the author, the suites)
    return { pack, a, act: Object.freeze(Object.assign(Object.create(a.core) as object, { mount: a.ui.mount })) };
  };
  const now = (): NonNullable<typeof made> => {
    const pack = W().Noema?.pack ?? null;
    if (made?.pack !== pack) made = fresh(pack);
    return made;
  };
  const current = (): Activities => now().a;
  const dropUnrunnable = (): void => {
    const ix = env.scope.exercises();
    if (!ix) return;
    const { core } = current();
    for (const c of ix.chapters)
      for (const e of core.keepRunnable(c)) {
        Reflect.deleteProperty(ix.byId, e.id);
        const i = ix.all.indexOf(e);
        if (i >= 0) ix.all.splice(i, 1);
      }
  };
  const checkRequires = (): readonly string[] => {
    const lack = current().core.lacks(W().Noema?.pack?.requires);
    if (lack.length) {
      console.warn('[noema] this pack needs', lack.join(', '));
      W().NoemaCurJobs?.App?.stale?.();
    }
    return lack;
  };
  const g = globalThis as Record<string, unknown>;
  const define = (name: string, get: () => unknown): void => {
    Object.defineProperty(g, name, { get, configurable: true, enumerable: false });
  };
  define('ACT', () => now().act);
  const fns: Record<string, (...a: never[]) => unknown> = {
    /** { t: 'interactive', activity, … } with its section in _sec (engine/app/study.js) */
    interactiveBlock: (b: Readonly<Record<string, unknown>>) => current().ui.block(b, typeof b['_sec'] === 'string' ? b['_sec'] : ''),
    interactiveAsText: (b: Readonly<Record<string, unknown>>) => current().ui.asText(b),
    simWidget: (ex: Parameters<ActivitiesUi['exercise']>[0], api: Parameters<ActivitiesUi['exercise']>[1]) =>
      current().ui.exercise(ex, api),
    checkRequires: () => checkRequires(),
  };
  for (const [k, f] of Object.entries(fns)) define(k, () => f);
  // leaving a page: every activity whose element left it is destroyed; a new system theme reaches the running ones
  addEventListener('hashchange', () =>
    setTimeout(() => {
      made?.a.core.sweep();
    }, 0),
  );
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () =>
    setTimeout(() => {
      made?.a.core.retheme();
    }, 50),
  );
  return { current, dropUnrunnable, checkRequires };
}
/* i18n-ignore-end */

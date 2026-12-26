/**
 * THE ROOT OF AREA 5'S SCREENS (build/lang-activities.js, a lazy piece: src/composition/lang-activities.ts starts it): it
 * defines the screens of languages and activities (src/ui/screens/languages-activities.ts) on build/ui.js's Lit and kit
 * (src/composition/ui-shared.ts), picks the services they speak through (the I18n port over the i18n runtime, the system
 * clock, the interface languages) and hands the shell its mount function (NoemaShell.area5, src/composition/area5.ts).
 * Each mount gives the screen the port it needs over what the page has (lang-activities-ports.ts).
 */
import { systemClock } from '../adapters/browser/clock.ts';
import { noemaI18n } from '../adapters/browser/i18n.ts';
import { provideServices, type LocaleInfo, type UiServices } from '../ui/core/services.ts';
import {
  AREA5_ROUTES,
  defineArea5,
  isArea5Part,
  mountArea5,
  mountArea5Part,
  type Area5Ports,
  type PartOptions,
} from '../ui/screens/languages-activities.ts';
import { languagesPort, type CoreForScreens } from './lang-activities-ports.ts';
import { langUiGlobal, legacyLangPortsOf, legacyRuntime, legacyShellOf } from '../adapters/lang-legacy/index.ts';
import type { LegacyShell } from '../adapters/lang-legacy/shell.ts';
import { drawCourseHome } from '../ui/screens/languages/lang-course-home.ts';
import { claudePageOf, legacyNewCourse } from '../adapters/lang-legacy/claude.ts';
import type { CourseRoute, LangScreenPorts } from '../ports/lang-screens/views.ts';
import { mountCourseView } from '../ui/screens/languages/course-views.ts';
import { watchScripts } from '../ui/screens/languages/autolang.ts';
import { watchFramePlain } from '../ui/screens/languages/frame-plain.ts';
import { i18nRuntime } from './page-core.ts';

/** What the older page knows and the screens need: the profile, the open course, the frame's navigation. */
export interface ScreenContext {
  /** the profile: its id and kind (local profiles keep their requests on this device) */
  readonly account: { readonly id?: string | null; readonly kind?: string } | null;
  /** a language course is open (its ports: the legacy adapter, src/adapters/lang-legacy) */
  readonly course?: unknown;
  /** opens an address of the app (the shell's router; else the address bar) */
  readonly go?: (hash: string) => void;
  /** + New language course (through Claude: the course runtime's dialog) */
  readonly createCourse?: () => void;
}
export interface ScreenChrome {
  readonly crumbs: readonly { readonly label: string; readonly href?: string }[];
  readonly back?: string;
  readonly tab?: string;
}
/** What the piece hands the shell. */
export interface ScreensApi {
  has(hash: string): boolean;
  mount(hash: string, host: HTMLElement, ctx: ScreenContext): ScreenChrome | null;
  /** a part of a page that is not a page itself (the strip of languages); false when there is no such part */
  part(name: string, host: HTMLElement, ctx: ScreenContext, options?: object): boolean;
  /** a view of the open course that is a Lit screen (src/ui/screens/languages/course-views.ts) into `host`; false: the
      older runtime draws it */
  view(route: CourseRoute, host: HTMLElement): boolean;
  /** the ports of the open course's views (the legacy adapter, src/adapters/lang-legacy) */
  langPorts(): LangScreenPorts;
  /** the home of all the open course's languages, drawn at once into `host` (the frame tidies it right after); false: a page
      of one language */
  courseHome(host: HTMLElement): boolean;
  /** the open course's page shell: its router, its start (the course runtime's doors, src/adapters/lang-legacy/base.ts) */
  langShell(): LegacyShell;
  /** the course runtime on the page, once: its sheet (the language courses' CSS) and window.NoemaLangUI (base.ts) */
  langUI(): void;
  /** keeps the course drawn into `host` (inside the frame) plain while it redraws itself (languages/frame-plain.ts): the
      course before it stops being watched */
  framePlain(host: HTMLElement): void;
}

/** What the root uses of the i18n runtime (NoemaI18n) for the interface languages. */
interface I18nRuntimeLocales {
  available(): readonly { readonly tag: string; readonly name: string; readonly dir?: string }[];
  use(tag: string): Promise<string>;
}

export interface LangActivitiesOptions {
  readonly win?: Window;
  readonly services?: UiServices;
  readonly core?: CoreForScreens;
  /** the language courses' sheet (src/ui/screens/languages/css, lang-css.ts): put into the page when a course runtime starts */
  readonly langCss?: string;
}

/** The id of the language courses' sheet in the page. */
const LANG_CSS_ID = 'noema-langui-css';

/** The screens' mount function over a page (window, its NoemaCore and NoemaI18n). */
export function langActivities(o: LangActivitiesOptions = {}): ScreensApi {
  const win = o.win ?? window;
  const rt = (): I18nRuntimeLocales | undefined => i18nRuntime<I18nRuntimeLocales>(win);
  const core = (): CoreForScreens => o.core ?? (win as unknown as { NoemaCore: CoreForScreens }).NoemaCore;
  defineArea5(win.customElements);
  const services: UiServices = o.services ?? {
    i18n: noemaI18n(),
    clock: systemClock(),
    locales: {
      list: (): LocaleInfo[] =>
        (rt()?.available() ?? [{ tag: 'en', name: 'English' }]).map(l => ({
          tag: l.tag,
          name: l.name,
          dir: l.dir === 'rtl' ? 'rtl' : 'ltr',
        })),
      use: tag => rt()?.use(tag) ?? Promise.resolve('en'),
    },
  };
  const provided = new WeakSet<HTMLElement>();
  const provide = (host: HTMLElement): void => {
    if (provided.has(host)) return;
    provided.add(host);
    provideServices(host, services);
  };
  let page = false,
    unwatch: (() => void) | null = null;
  /** The open course's ports; the first time, the page's 🔊 (noema-lang-speakers: one for the page, it decorates what the
      course draws) and the observer that marks foreign script in every view (autolang.ts). */
  const coursePorts = (): LangScreenPorts => {
    const P = legacyLangPortsOf(win);
    if (page) return P;
    page = true;
    const doc = win.document;
    if (!doc.querySelector('noema-lang-speakers')) {
      const sp = doc.createElement('noema-lang-speakers') as HTMLElement & { port: LangScreenPorts['speech'] };
      sp.port = P.speech;
      doc.body.append(sp);
    }
    watchScripts(doc, () => {
      const C = legacyRuntime(win).UI.C;
      return C ? { has: code => !!C.lang[code] } : null;
    });
    return P;
  };
  const ports = (ctx: ScreenContext): Area5Ports => ({
    course: () => (ctx.course ? coursePorts().course : null), // the open course: the legacy adapter over its runtime
    languages: () => {
      const svc = core().languages;
      if (!svc) throw new Error('this build has no NoemaCore.languages');
      return languagesPort(svc, ctx, win);
    },
    shell: () => (ctx.course ? coursePorts().shell : null),
    newCourse: () => legacyNewCourse(legacyRuntime(win), ctx.account?.id ?? '', claudePageOf(win)), // the course runtime's languages and the course jobs
  });
  return {
    has: hash => AREA5_ROUTES.match(hash) !== null,
    mount(hash: string, host: HTMLElement, ctx: ScreenContext): ScreenChrome | null {
      const m = AREA5_ROUTES.match(hash);
      if (!m) return null;
      provide(host);
      return mountArea5(m, host, ports(ctx), k => services.i18n.t(k)).chrome;
    },
    part(name: string, host: HTMLElement, ctx: ScreenContext, options?: PartOptions): boolean {
      if (!isArea5Part(name)) return false;
      provide(host);
      mountArea5Part(name, host, ports(ctx), options);
      return true;
    },
    view(route: CourseRoute, host: HTMLElement): boolean {
      provide(host);
      return mountCourseView(route, host, coursePorts());
    },
    langPorts: coursePorts,
    courseHome(host: HTMLElement): boolean {
      provide(host);
      return drawCourseHome(host, coursePorts().shell, (k, p) => services.i18n.t(k, p));
    },
    langShell: () => legacyShellOf(win),
    langUI(): void {
      const doc = win.document;
      if (o.langCss && !doc.getElementById(LANG_CSS_ID)) {
        const st = doc.createElement('style');
        st.id = LANG_CSS_ID;
        st.textContent = o.langCss;
        doc.head.append(st);
      }
      langUiGlobal(win);
    },
    framePlain(host: HTMLElement): void {
      unwatch?.();
      unwatch = watchFramePlain(host);
    },
  };
}

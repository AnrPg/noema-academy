/**
 * The open subject's engine on the page (the port of engine/src/40_views.js and of the account helpers of
 * engine/src/70_account.js): build/study.js makes it before the first subject opens (src/composition/study-ui.ts ready()); the
 * subject's page gets its hooks from it and the subject's start (study-ui.ts start()) mounts the tutor and the study area and
 * boots it. It reads the open subject through src/composition/engine-scope.ts when called.
 *
 *   MEDIA, MULTIMEDIA      the pack's pictures and media, their words in the language the content is shown in
 *   FULL_COURSE            the pack's chapters before the source filter (the inbox, the search's places, the study area)
 *   followCourse(course)   the subject's indexes (COURSE, CH, SEC, EX, PB, ALL_EX) follow the study area's course
 *   STUDY, TUTOR_UI        the study area and the tutor, mounted by the subject's start
 *   tutorHost()            the tutor's host (src/composition/tutor.ts TutorPageHost) for the open subject
 *   boot()                 the drawer, the theme, and the engine attached to the frame (#/engines; the account pages)
 *   route()                draws the page again (the frame's router)
 *   saveBlob(name, blob)   a file to download
 *   openAccountMenu(tab), accountSettings(), putAccountSettings(patch)   the account's pages and settings
 *
 * The names the older scripts still call are on the page too (NAMES below); a name goes when no caller is left (grep engine/
 * src/ tests/).
 */
import type { I18n } from '../ports/i18n.ts';
import {
  cardKey,
  findInPack,
  learnerProfile,
  localizedRegistry,
  MEDIA_WORDS,
  PICTURE_WORDS,
  withCapability,
} from '../features/study/domain/open-subject.ts';
import type { TutorPageHost, TutorUi } from './tutor.ts';
import { engineScope, type EngineChapter, type EngineItem, type EngineScope, type EngineSection } from './engine-scope.ts';

/** the study area as the engine holds it (engine/app/study.js mount()) */
export interface StudyMounted {
  readonly app: { setFilter(f: null): void };
  exerciseText(e: unknown): string;
  sectionText(s: unknown): string;
  chapterOutline(c: unknown): string;
}
interface ShellApi {
  readonly mounted?: boolean;
  /** the pictures of the characters (src/composition/art-door.ts) */
  art?(): { mascot(m: string): string };
  route(): void;
  chrome(c: unknown): void;
  subjectChrome(c: unknown): unknown;
  convos(): void;
  attachEngine(api: Record<string, unknown>): void;
}
interface Community {
  mount(
    box: HTMLElement,
    hash: string,
    onChrome: (c: { crumbs?: readonly { label: string; href?: string }[]; back?: string }) => void,
    o: Record<string, unknown>,
  ): Promise<unknown>;
}
interface AccountUi {
  view(tab: string, body: HTMLElement, page: { close(): void; tutor: TutorUi; openMenu(tab: string): void }): Promise<unknown>;
}
interface Page {
  Noema?: {
    pack?: {
      media?: Record<string, Record<string, unknown>>;
      multimedia?: Record<string, Record<string, unknown>>;
      version?: string;
    } | null;
    preloadedConvos?: readonly unknown[];
    config: { appName?: string };
    kv: { accountKey(k: string): string; get(k: string): string | null; set(k: string, v: string): void };
  };
  NoemaShell?: ShellApi;
  NoemaCore?: {
    community?: Community;
    accountUi?: AccountUi;
    errors: {
      report(e: unknown, o: { where: string; severity: string }): unknown;
      catcher(where: string, o: { severity: string }): (e: unknown) => undefined;
    };
  };
  NoemaThemes?: { current(): string; tutor?(): { pl?: boolean } | null };
}
const W = (): Page & typeof globalThis => globalThis;

/** the engine's scope (engine.js has run) */
function E(): EngineScope {
  const s = engineScope();
  if (!s) throw new Error('the subject engine is not on the page'); // i18n-ignore (a programming error)
  return s;
}
function N(): NonNullable<Page['Noema']> {
  const n = W().Noema;
  if (!n) throw new Error('the page has no Noema core'); // i18n-ignore (a programming error)
  return n;
}

export interface SubjectEngine {
  readonly MEDIA: Record<string, Record<string, unknown>>;
  readonly MULTIMEDIA: Record<string, Record<string, unknown>>;
  readonly FULL_COURSE: EngineChapter[];
  STUDY: StudyMounted | null;
  TUTOR_UI: TutorUi | null;
  followCourse(course: { chapters: EngineChapter[] }): void;
  tutorHost(): TutorPageHost;
  boot(): void;
  route(): void;
  saveBlob(name: string, blob: Blob): void;
  openAccountMenu(tab?: string): void;
  accountSettings(): Record<string, unknown>;
  putAccountSettings(patch: Record<string, unknown>): void;
}

/** the account's pages: the frame's (Me ›, Help) */
const ME_PAGE: Readonly<Record<string, string>> = {
  profile: 'me/profile',
  settings: 'me/ai',
  subjects: 'subjects',
  backup: 'me/data',
  cloud: 'me/data',
  help: 'help',
};

export function createSubjectEngine(i18n: I18n): SubjectEngine {
  let opened: {
    media: Record<string, Record<string, unknown>>;
    multimedia: Record<string, Record<string, unknown>>;
    full: EngineChapter[];
  } | null = null;
  let study: StudyMounted | null = null,
    tutor: TutorUi | null = null;
  const report = (e: unknown, where: string, severity = 'debug'): void => {
    W().NoemaCore?.errors.report(e, { where, severity });
  };
  /** once per engine: the pack's media in the language shown, the whole course with its cards' keys, the capability flags */
  function open(): NonNullable<typeof opened> {
    if (opened) return opened;
    const s = E(),
      pack = N().pack,
      loc = s.SUBJ.sourceLanguage ? (s.SUBJ.language ?? null) : null;
    const full = s.COURSE.slice();
    for (const c of full) c.flashcards.forEach((f, k) => (f._key = cardKey(c.id, f, k)));
    opened = {
      media: localizedRegistry(pack?.media ?? {}, loc, PICTURE_WORDS),
      multimedia: localizedRegistry(pack?.multimedia ?? {}, loc, MEDIA_WORDS),
      full,
    };
    // tell sibling apps (Meletee, a:caps) that card progress is keyed by card id and that #/ex/<id> exists
    for (const flag of ['stableCardIds', 'exerciseRoute']) {
      const kv = N().kv,
        k = kv.accountKey('caps');
      const next = withCapability(kv.get(k), flag);
      if (next) kv.set(k, next);
    }
    return opened;
  }
  const shell = (): ShellApi | null => {
    const X = W().NoemaShell;
    return X?.mounted ? X : null;
  };
  const shellChrome = (c: Record<string, unknown>): void => {
    const X = shell();
    if (X) X.chrome(X.subjectChrome(c));
  };
  const el = (tag: string, cls?: string, text?: string): HTMLElement => {
    const x = document.createElement(tag);
    if (cls) x.className = cls;
    if (text !== undefined) x.textContent = text;
    return x;
  };
  const tutorOf = (): TutorUi => {
    if (!tutor) throw new Error('the tutor is not mounted yet'); // i18n-ignore (a programming error)
    return tutor;
  };
  function openAccountMenu(tab = 'profile'): void {
    tutor?.close();
    document.querySelectorAll('.modal').forEach(m => {
      m.remove();
    });
    location.hash = '#/' + (ME_PAGE[tab] ?? 'me');
  }
  function accountSettings(): Record<string, unknown> {
    const kv = N().kv;
    try {
      const v: unknown = JSON.parse(kv.get(kv.accountKey('settings')) ?? '{}');
      return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
    } catch {
      return {}; // unreadable settings: none
    }
  }
  function putAccountSettings(patch: Record<string, unknown>): void {
    const s = E(),
      kv = N().kv;
    s.flushSave();
    kv.set(kv.accountKey('settings'), JSON.stringify({ ...accountSettings(), ...patch }));
    Object.assign(s.settings(), patch);
    s.seeSettings();
  }

  /* ---------- the tutor's host (src/composition/tutor.ts TutorPageHost) ---------- */
  function tutorHost(): TutorPageHost {
    const s = E(),
      o = open();
    const S = s.SUBJ,
      A = s.ACCOUNT,
      T = s.TUTOR;
    const findFull = (kind: string, id: string): EngineChapter | EngineItem | null => findInPack(o.full, kind, id);
    const fullSec = (x: EngineSection): EngineSection => (x._full ? { ...x, blocks: x._full.blocks } : x);
    const visible = (kind: string, id: string): unknown =>
      kind === 'section'
        ? s.SEC[id]
        : kind === 'chapter'
          ? s.CH[id]
          : kind === 'playbook'
            ? s.PB[id]
            : kind === 'exercise'
              ? findFull('exercise', id)
              : null;
    const learner = learnerProfile(
      typeof accountSettings()['learner'] === 'string' ? (accountSettings()['learner'] as string) : '',
      A.learner ?? '',
      A.name,
    );
    const studyOf = (): StudyMounted => {
      if (!study) throw new Error('the study area is not mounted yet'); // i18n-ignore (a programming error)
      return study;
    };
    return {
      account: { id: A.id, name: A.name || '', kind: A.kind || 'local' },
      subject: () => ({
        id: S.id,
        title: S.title,
        language: S.language ?? 'en',
        math: !!S.features?.math,
        code: !!S.features?.code,
        packVersion: N().pack?.version ?? null,
      }),
      persona: () => ({
        name: T.name,
        avatar: T.avatar,
        domain: T.domain,
        prior: T.prior ?? '',
        examples: T.examples,
        interviewer: T.interviewer,
        simulation: T.simulation,
        terminology: T.terminology,
        examinerRole: T.examinerRole,
      }),
      learner: () => learner,
      course: {
        outlines: () => s.COURSE.map(c => s.chapterOutline(c)),
        section: id => {
          const x = s.SEC[id];
          return x?._ch ? { title: x.title, chapter: x._ch.id, text: s.sectionText(fullSec(x)), mantra: x._ch.mantra ?? '' } : null;
        },
        chapter: id => {
          const c = s.CH[id];
          return c ? { num: c.num ?? '', title: c.title, outline: s.chapterOutline(c) } : null;
        },
        playbook: id => (s.PB[id] ?? null) as ReturnType<TutorPageHost['course']['playbook']>,
      },
      exerciseText: id => {
        const e = findFull('exercise', id);
        return e ? studyOf().exerciseText(e) : null;
      },
      exerciseTextOf: ex => studyOf().exerciseText(ex),
      sectionOf: id => s.EX[id]?.section ?? null,
      filteredOut: (kind, id) => !visible(kind, id) && !!findFull(kind, id),
      showAll: () => {
        studyOf().app.setFilter(null);
      },
      preloaded: (N().preloadedConvos ?? []) as TutorPageHost['preloaded'],
      settings: () => s.settings(),
      save: () => {
        s.save();
      },
      toast: (t, ms) => {
        s.toast(t, ms);
      },
      touchStreak: () => {
        s.touchStreak();
      },
      openSettings: () => {
        openAccountMenu('settings');
      },
      openGuide: () => {
        s.openGuide('gemini');
      },
      drawer: () => document.querySelector<HTMLElement>('aside.drawer'),
      scrim: () => document.querySelector<HTMLElement>('.scrim'),
      face: () => {
        const P = W(),
          A = shell()?.art?.();
        return A && P.NoemaThemes ? A.mascot(P.NoemaThemes.current()) : '';
      },
      tutor: () => ({ name: T.name, avatar: T.avatar, plural: !!W().NoemaThemes?.tutor?.()?.pl }),
      uiLang: () => s.uiLang(),
      appTitle: s.APP_TITLE,
      appName: N().config.appName || 'Noema Academy', // i18n-ignore (the app's name)
    };
  }

  /* ---------- ⚙ #/engines: the engines of activities and requests for new ones (src/features/reports/ui/engines.ts) ---------- */
  function engineHere(e: { id: string; runtime?: boolean | string }): boolean {
    const A = E().ACT;
    if (!A) return false;
    if (e.runtime) return A.hasRuntime(typeof e.runtime === 'string' ? e.runtime : e.id) || A.hasRuntime(e.id); // an engine of the library counts before it is loaded
    return A.engines().includes(e.id);
  }
  function enginesView(): void {
    const s = E(),
      home = '#/subject';
    shellChrome({ sub: true, crumbs: [[i18n.t('engine.engines.title')]], back: home });
    const m = document.querySelector<HTMLElement>('main');
    if (!m) return;
    m.innerHTML = '';
    m.dataset['page'] = '@engine';
    const v = el('div', 'view');
    m.append(v);
    scrollTo({ top: 0 });
    const C = W().NoemaCore?.community;
    if (!C) {
      v.append(el('p', undefined, i18n.t('engine.engines.unavailable')));
      return;
    }
    const box = el('div');
    v.append(box);
    C.mount(
      box,
      location.hash,
      c => {
        if (box.isConnected) shellChrome({ sub: true, crumbs: (c.crumbs ?? []).map(x => [x.label, x.href]), back: c.back });
      },
      { engineHere, subjectId: s.SUBJ.id || null, back: home },
    ).catch((e: unknown) => {
      box.replaceChildren(el('p', undefined, i18n.err(e)));
    });
  }
  /** the engine's own pages of the subject (the frame sends #/engines here; #/author is a page of its own) */
  function enginePage(): void {
    const p = (location.hash || '#/').slice(2).split('/');
    if (innerWidth < 720) tutor?.close();
    if (p[0] === 'engines') enginesView();
  }
  function route(): void {
    W().NoemaShell?.route();
  }

  /* ---------- boot ---------- */
  function boot(): void {
    const s = E(),
      T = tutorOf();
    open();
    s.applyTheme();
    const scrim = el('div', 'scrim');
    scrim.addEventListener('click', () => {
      tutor?.close();
    });
    document.body.append(scrim, el('aside', 'drawer')); // the frame has the top bar, the banner and <main>
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', route); // i18n-ignore
    const X = W().NoemaShell;
    X?.attachEngine({
      route: enginePage,
      locate: (p: unknown) => s.locateItem(p),
      openTutor: () => {
        tutor?.open();
      },
      history: () => {
        W().NoemaShell?.convos();
      },
      resumeConvo: () => {
        tutor?.resumeAsked();
      },
      convoChanged: (id: string, patch: { readonly title?: string } | null) => {
        tutor?.changed(id, patch);
      },
      accView: (tab: string, body: HTMLElement, close: () => void) => {
        const A = W().NoemaCore?.accountUi;
        if (!A || !tutor) return;
        A.view(tab, body, { close, tutor, openMenu: openAccountMenu }).catch((e: unknown) => {
          report(e, 'engine.acc.view', 'error');
          body.append(el('p', undefined, i18n.err(e)));
        });
      },
      retheme: () => {
        tutor?.refresh();
      },
    });
    setTimeout(() => {
      tutor?.resumeAsked();
    }, 300);
    const set = s.settings();
    if (set.apiKey && !set.models.length)
      T.gemini.detect().catch((e: unknown) => {
        report(e, 'engine.views.detect', 'info');
      }); // offline or a bad key: Me › AI says why
  }

  return {
    get MEDIA() {
      return open().media;
    },
    get MULTIMEDIA() {
      return open().multimedia;
    },
    get FULL_COURSE() {
      return open().full;
    },
    get STUDY() {
      return study;
    },
    set STUDY(v) {
      study = v;
    },
    get TUTOR_UI() {
      return tutor;
    },
    set TUTOR_UI(v) {
      tutor = v;
    },
    /** The engine's indexes (COURSE, CH, SEC, EX, PB, ALL_EX) follow the study area's course (the source filter): the tutor,
        the search's places (85_locate.js), the inbox and the activities read them. */
    followCourse(course) {
      const s = E();
      open();
      s.COURSE.length = 0;
      s.ALL_EX.length = 0;
      for (const o of [s.CH, s.SEC, s.EX, s.PB] as Record<string, unknown>[]) for (const k of Object.keys(o)) Reflect.deleteProperty(o, k);
      course.chapters.forEach((c, i) => {
        c._i = i;
        s.COURSE.push(c);
        s.CH[c.id] = c;
        c.sections.forEach((x, j) => {
          x._ch = c;
          x._j = j;
          x._full = x.full;
          s.SEC[x.id] = x;
        });
        c.exercises.forEach(e => {
          e._ch = c;
          s.EX[e.id] = e;
          s.ALL_EX.push(e);
        });
        c.debug.forEach(d => {
          d._ch = c;
          s.PB[d.id] = d;
        });
      });
    },
    tutorHost,
    boot,
    route,
    /** a file to download (the subject's exports, engine/app/study.js) */
    saveBlob(name, blob) {
      const u = URL.createObjectURL(blob),
        a = document.createElement('a');
      a.href = u;
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => {
        URL.revokeObjectURL(u);
      }, 10000);
      E().toast('⬇️ ' + name, 3000); // i18n-ignore (a file name)
    },
    openAccountMenu,
    accountSettings,
    putAccountSettings,
  };
}

/** the names the suites still call (tests/*.js); the subject's start (src/composition/study-ui.ts start()), its page's hooks
    and the study area (src/composition/engine-scope.ts studyAreaScope) use the object itself */
const NAMES = ['MEDIA', 'route', 'openAccountMenu'] as const;

/** Puts the subject engine's names on the page (once): the older scripts call them by name. */
export function installSubjectEngine(i18n: I18n, page: object = globalThis): SubjectEngine {
  const held = (page as { __noemaSubjectEngine?: SubjectEngine }).__noemaSubjectEngine;
  if (held) return held;
  const se = createSubjectEngine(i18n);
  for (const n of NAMES)
    Object.defineProperty(page, n, {
      configurable: true,
      enumerable: false,
      get: (): unknown => Reflect.get(se, n),
      set: (v: unknown) => {
        (se as unknown as Record<string, unknown>)[n] = v;
      },
    });
  Object.defineProperty(page, '__noemaSubjectEngine', { value: se, configurable: true });
  return se;
}

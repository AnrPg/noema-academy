/**
 * THE LANGUAGES TAB IN THE FRAME (docs/LANGUAGES.md §8, docs/NEW_FRAME_AND_LANGUAGES.md; was engine/app/languages.js): which
 * courses there are (NoemaCore.languages, src/features/languages/application/courses.ts), loading a course's data (the
 * account course from the device / the cloud, a library course with the learner's packages and private refills:
 * NoemaCore.languages.courseJobs, course-jobs.ts) and its word profiles, opening a course inside the frame (#/lang/<course or
 * code>/…: the course runtime engine/lang draws it under the frame's top bar), Today's card, the ⋮ of the tab and of a
 * course, the ✨ new language course dialog (a Lit part of area 5: languages/lang-claude.ts) and the 🌍 overlay of the
 * subject picker.
 *
 * What other areas use of it: Noema.app.langAccount · pickLanguage · langCtx (engine/app/library.js),
 * Noema.langCourses() · langData(meta) (the search, src/composition/community-host.ts), Noema.boot.wanted · langBoot ·
 * startLanguage (the start, ui-root.ts), NoemaShell.WORLDS.lang (Today, Me › Me), and window.NoemaLangUI.claude /
 * newCourse once the course runtime is loaded (engine/lang/10_shell.js activateAdded, 99z_frame.js removeAdded, the
 * browser suites).
 */
import type { CourseJobs } from '../../features/languages/application/course-jobs.ts';
import type { CoursesService } from '../../features/languages/application/courses.ts';
import type { CourseInfo } from '../../features/languages/domain/courses.ts';
import type { LangScreenPorts } from '../../ports/lang-screens/views.ts';
import type { Area5Door } from '../area5.ts';
import type { ScreenContext, ScreensApi } from '../lang-activities-root.ts';
import type { Chrome, Host, World } from './host.ts';
import type { Account } from './kv.ts';
import type { AreaBoot, SubjectMeta } from './legacy.ts';
import type { MenuEntry } from './dom.ts';

/** A language course as the start and the lists know it (a subject of kind 'language'). */
export interface LangMeta extends SubjectMeta {
  readonly id: string;
  readonly courseId: string;
  readonly title: string;
  readonly languages: readonly string[];
  readonly kind: 'language';
  readonly account?: boolean;
  /** a library course: its built pack and word profiles */
  readonly path?: string;
  readonly profiles?: string;
}

/** What this module uses of window.Noema (the frame's core, shell/core.ts). */
export interface LangNoema {
  readonly config: Readonly<Record<string, unknown>>;
  readonly registry: {
    readonly languages?: readonly (Record<string, unknown> & { readonly id: string; readonly path?: string; readonly profiles?: string })[];
  };
  readonly kv: { readonly acc: string | null; subj: string | null };
  subject: unknown;
  boot: AreaBoot;
  app?: Record<string, unknown>;
  readonly el: (tag: string, attrs?: Record<string, unknown> | null, ...kids: unknown[]) => HTMLElement;
  readonly tr: (key: string, params?: Record<string, unknown>) => string;
  readonly errMsg: (e: unknown) => string;
  readonly caught: (where: string, severity?: 'warning' | 'info' | 'error') => (e: unknown) => void;
  readonly overlay: (build: (box: HTMLElement, close: () => void) => void, o?: { closable?: boolean }) => () => void;
  readonly brandHead: (title: string, sub?: string | null) => HTMLElement;
  readonly toast: (m: unknown, ms?: number) => void;
  readonly jget: <T>(key: string, fallback: T) => T;
  readonly setCurrent: (acc: string, subj: string | null) => void;
  readonly switchTo: (acc: string, subj: string | null, hash?: string) => void;
  readonly openSubjectPicker?: () => Promise<void>;
  readonly autoBackup: { start(acc: string): Promise<unknown> };
}

interface LangUiGlobal {
  readonly UI?: { id?: string | null; C?: { data: unknown } | null };
  readonly FR?: { host?: unknown };
  start(o: Record<string, unknown>): void;
  render(): void;
  titleOf?(id: string): string | null;
  addProfiles(prof: unknown): void;
  prod?: { openLangTutor?(o: unknown): void; closeLangTutor?(): void };
  claude?: unknown;
  newCourse?: unknown;
}
interface PageGlobals {
  NOEMA_ENGINE_BASE?: string;
  NOEMA_LANGPACKS?: Record<string, unknown>;
  NOEMA_LANGPROFILES?: Record<string, unknown>;
  NoemaLang?: unknown;
  NoemaLangUI?: LangUiGlobal;
  NoemaThemes?: { world(acc: string): string; putSettings(patch: Record<string, unknown>, acc: string): void };
  NoemaShell?: { area5?: Area5Door };
  NoemaCore: {
    languages: CoursesService & { courseJobs: CourseJobs; runtime(): Promise<unknown> };
    errors: { report(e: unknown, o: { where: string; severity?: string }): void };
  };
}
const W = (): Window & PageGlobals => globalThis as unknown as Window & PageGlobals;

const P = 'noema1:';
const LANG_FLAGS: Readonly<Record<string, string>> = {
  ar: '🇸🇦',
  he: '🇮🇱',
  zh: '🇨🇳',
  de: '🇩🇪',
  el: '🇬🇷',
  en: '🇬🇧',
  ru: '🇷🇺',
  tr: '🇹🇷',
  hi: '🇮🇳',
  fr: '🇫🇷',
  es: '🇪🇸',
  it: '🇮🇹',
  ja: '🇯🇵',
};
/** views of a course where the learner reads (the frame's reading width) */
const READING = ['lesson', 'node', 'c', 'w', 'fn', 'read', 'peculiar', 'field', 'cmp'];

/** A classic script once (a failed load is an error with the file's name). */
function loadScript(src: string, tr: LangNoema['tr']): Promise<void> {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => {
      res();
    };
    s.onerror = () => {
      rej(new Error(tr('loader.err.loadScript', { file: src })));
    };
    document.head.append(s);
  });
}
/** A style sheet (a missing one leaves the page as it is). */
function loadCSS(href: string): Promise<void> {
  return new Promise(res => {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = href;
    l.onload = () => {
      res();
    };
    l.onerror = () => {
      res(); // the course draws without its sheet rather than not at all
    };
    document.head.append(l);
  });
}

/** Registers the Languages tab, a course in the frame, Today's card and the course parts of the start. */
export function registerLanguages(shell: Host, N0: unknown): void {
  const N = N0 as LangNoema;
  const CFG = N.config,
    h = shell.h,
    L = shell.L;
  const SHELL = (): boolean => CFG['shell'] !== false;
  const LS = (): CoursesService => W().NoemaCore.languages;
  const jobs = (): CourseJobs => W().NoemaCore.languages.courseJobs;
  const area5 = (): Area5Door => {
    const a = W().NoemaShell?.area5;
    if (!a) throw new Error('the frame has no area 5');
    return a;
  };
  const acc0 = (): string => N.kv.acc ?? '';

  /* ---------------- the courses before any is loaded ---------------- */
  const regOf = (courseId: string) => (N.registry.languages ?? []).find(x => x.id === courseId);
  /** A course as a subject of kind 'language' (its languages with those a package added). */
  function langMeta(id: string, acc = acc0()): LangMeta | null {
    if (!id.startsWith('lang:')) return null;
    const cid = id.slice(5),
      m: CourseInfo | null = LS().course(acc, cid);
    if (!m) return null;
    const reg = m.account ? null : regOf(cid);
    return {
      ...(reg ?? {}),
      id,
      courseId: cid,
      title: m.title,
      languages: m.languages,
      kind: 'language',
      ...(m.account ? { account: true } : {}),
    };
  }
  /** The account's own language courses (made through Claude: records a:langcourse:<id>, docs/LANGUAGES.md §10.1). */
  const langAccount = (acc: string) =>
    LS()
      .courses(acc)
      .filter(m => m.account)
      .map(m => ({ id: m.courseId, title: m.title, languages: m.languages, origin: 'account' }));
  const langCourses = (acc: string): LangMeta[] =>
    LS()
      .courses(acc)
      .map(m => langMeta('lang:' + m.courseId, acc))
      .filter((m): m is LangMeta => !!m);
  /** A new course the learner made: its languages are studied (once the learner has answered). */
  const studyAdd = (acc: string, codes: readonly string[]): void => {
    const st = LS().study(acc);
    if (st && codes.some(c => !st.includes(c))) LS().setStudy(acc, [...st, ...codes]);
  };

  /* ---------------- the course runtime (engine/langui.js) and a course's data ---------------- */
  let langCSS: Promise<void> | null = null;
  const ports = (): LangScreenPorts | null => {
    const api: ScreensApi | null = W().NoemaShell?.area5?.now() ?? null;
    return api ? api.langPorts() : null;
  };
  /** window.NoemaLangUI.claude and .newCourse: the course jobs and the course's Claude port, for the runtime's own callers */
  function exposeLegacy(): void {
    const UIg = W().NoemaLangUI;
    if (!UIg || UIg.claude) return;
    const J = jobs();
    UIg.claude = Object.freeze({
      ...J,
      activateAdded: () => {
        ports()?.claude.activateAdded();
      },
      removeAdded: (code: string) => ports()?.claude.removeAdded(code),
    });
    UIg.newCourse = (acc: string, o: { onCreated?: (r: { id: string; languages: readonly string[] }) => void } = {}) => {
      openNewCourse(acc, r => o.onCreated?.(r));
    };
  }
  async function loadLangUI(): Promise<void> {
    const base = W().NOEMA_ENGINE_BASE ?? 'engine/';
    await (langCSS ??= loadCSS(base + 'langui.css'));
    if (!W().NoemaLang) await W().NoemaCore.languages.runtime(); // the runtime: build/langcore.js (NoemaCore.languages.runtime)
    if (!W().NoemaLangUI) await loadScript(base + 'langui.js', N.tr);
    await area5().load().catch(N.caught('loader.screens')); // the course's new screens (build/lang-activities.js)
    exposeLegacy();
  }
  /** A course's content: an account course from the device / the cloud; a library course with the learner's packages and refills. */
  async function langData(acc: string, meta: LangMeta): Promise<unknown> {
    await loadLangUI();
    const packs = (): Record<string, unknown> => W().NOEMA_LANGPACKS ?? {};
    if (!meta.account && !packs()[meta.courseId] && meta.path) await loadScript(meta.path, N.tr);
    if (meta.account) return jobs().loadCourse(acc, meta.courseId);
    const lib = packs()[meta.courseId];
    if (!lib) throw new Error(N.tr('loader.err.loadScript', { file: meta.path ?? meta.courseId }));
    return jobs().withPatch(acc, meta.courseId, lib as never);
  }
  /** The depth of every word (word profiles), loaded after the course is open; again after the course is opened again. */
  function langProfiles(meta: LangMeta): void {
    const have = (): unknown => W().NOEMA_LANGPROFILES?.[meta.courseId];
    const UIg = (): LangUiGlobal | undefined => W().NoemaLangUI;
    if (have()) {
      UIg()?.addProfiles(have());
      return;
    }
    if (meta.profiles)
      loadScript(meta.profiles, N.tr)
        .then(() => {
          if (UIg()?.UI?.id === meta.courseId) UIg()?.addProfiles(have());
        })
        .catch(N.caught('loader.lang.profiles'));
  }

  /* ---------------- ✨ a new course, the 🌍 overlay ---------------- */
  /** ✨ The new-course dialog (a part of area 5 in its own overlay). */
  function openNewCourse(acc: string, onCreated: (r: { readonly id: string; readonly languages: readonly string[] }) => void): void {
    const host = h('div', { class: 'lj-host' });
    document.body.append(host);
    /* the dialog's box is aria-modal and closes itself on Escape: the overlay stack leaves that Escape to it (overlays.ts
       foreignModal), so the 🌍 picker under it stays open */
    area5()
      .part(
        'lang-new-course',
        host,
        { account: { id: acc } },
        {
          onCreated,
          onClose: () => {
            host.remove();
          },
        },
      )
      .catch((e: unknown) => {
        host.remove();
        N.toast('⚠️ ' + N.errMsg(e), 4000);
        W().NoemaCore.errors.report(e, { where: 'loader.lang.newCourse', severity: 'warning' });
      });
  }
  function langCreate(): void {
    const acc = acc0();
    loadLangUI()
      .then(() => {
        openNewCourse(acc, r => {
          studyAdd(acc, r.languages);
          langOpen(r.id);
        });
      })
      .catch((e: unknown) => {
        N.toast('⚠️ ' + N.errMsg(e), 4000);
      });
  }
  /** 🌍 The language courses of the subject picker (engine/app/library.js): the library's and the learner's own, ✨ a new one. */
  function pickLanguage(acc: string, onPick: (m: LangMeta | null) => void): void {
    const el = N.el,
      tr = N.tr;
    N.overlay(
      (box, close) => {
        const rows = [
          ...(N.registry.languages ?? []).map(m => ({
            id: m.id,
            title: typeof m['title'] === 'string' ? m['title'] : m.id,
            languages: (m['languages'] as string[] | undefined) ?? [],
            mine: false,
          })),
          ...langAccount(acc).map(r => ({ ...r, mine: true })),
        ];
        box.append(
          N.brandHead('🌍 ' + tr('loader.langs.title'), tr('loader.langs.sub')),
          el(
            'div',
            { class: 'noema-chips' },
            ...rows.map(m => {
              const info = LS().course(acc, m.id);
              const flags = (info ? LS().chosen(acc, info) : m.languages).map(c => LANG_FLAGS[c] ?? c).join('');
              return el(
                'button',
                {
                  class: 'noema-chip',
                  'data-course': m.id,
                  onclick: () => {
                    close();
                    onPick(langMeta('lang:' + m.id, acc));
                  },
                },
                el('span', { class: 'e' }, flags),
                el('span', { class: 't' }, m.title),
                m.mine ? el('span', { class: 'o', title: tr('loader.langs.own') }, '🔒') : null,
              );
            }),
          ),
          el(
            'div',
            { class: 'row noema-ovfoot' },
            el(
              'button',
              {
                class: 'btn small ai',
                onclick: () => {
                  loadLangUI()
                    .then(() => {
                      openNewCourse(acc, r => {
                        studyAdd(acc, r.languages);
                        close();
                        onPick(langMeta('lang:' + r.id, acc));
                      });
                    })
                    .catch((e: unknown) => {
                      N.toast('⚠️ ' + N.errMsg(e), 4000);
                    });
                },
              },
              '✨ ' + tr('loader.langs.new'),
            ),
            el('button', { class: 'btn small', onclick: close }, tr('loader.close')),
          ),
        );
      },
      { closable: true },
    );
  }

  /* ---------------- a course: the whole page (shell: false) or inside the frame ---------------- */
  async function startLanguage(acc: Account, meta: LangMeta): Promise<void> {
    N.kv.subj = meta.id;
    N.setCurrent(acc.id, meta.id);
    N.subject = { id: meta.id, title: meta.title, kind: 'language', tutor: {}, hero: {}, features: {} };
    const data = await langData(acc.id, meta).catch((e: unknown) => (e instanceof Error ? e : new Error(String(e))));
    document.body.classList.remove('noema-booting');
    document.getElementById('noema-splash')?.remove();
    if (data instanceof Error) {
      document.body.append(
        h(
          'div',
          { class: 'empty' },
          h('div', { class: 'e' }, '⚠️'),
          h('p', {}, N.errMsg(data)),
          h(
            'button',
            {
              class: 'btn',
              onclick: () => {
                N.switchTo(acc.id, null);
              },
            },
            N.tr('loader.chooseAnother'),
          ),
        ),
      );
      return;
    }
    W().NoemaLangUI?.start({ acc: acc.id, id: meta.courseId, data });
    jobs().startPolling(acc.id);
    langProfiles(meta);
    N.autoBackup.start(acc.id).catch(N.caught('loader.autobackup'));
  }
  const langHash = (id: string): string => '#/lang/' + encodeURIComponent(id);
  /** What the Languages screens get from the page: the profile, the frame's navigation, a new course. */
  const langCtx = (): ScreenContext => ({
    account: { id: acc0() },
    go: x => {
      shell.go(x);
    },
    createCourse: langCreate,
  });
  /** A part of the Languages screens (study-chooser, lang-courses, lang-today) in a new element of its own. */
  function langPart(name: string, options: object): HTMLElement {
    const host = h('div', { class: 'ns-langpart', 'data-part': name });
    area5()
      .part(name, host, langCtx(), options)
      .catch((e: unknown) => {
        W().NoemaCore.errors.report(e, { where: 'loader.screens.' + name });
        host.replaceChildren(h('p', { class: 'ns-muted' }, N.errMsg(e)));
      });
    return host;
  }
  /** The learner opens a course in the frame (Languages tab, Today, a link, ?subject=lang:<id>). */
  const langOpen = (id: string): void => {
    shell.go(langHash(id));
  };
  /** Choose another course: a sheet with every course. */
  function langChooser(): void {
    shell.sheet(L('langOther'), (body, close) => {
      body.append(
        langPart('lang-courses', {
          onPick: (id: string) => {
            close();
            langOpen(id);
          },
        }),
      );
    });
  }
  /** The ⋮ of the Languages tab and of a course: the course's settings and Claude queue, another course, a new one. */
  function langMenu(id: string | null): MenuEntry[] {
    const m = id ? langMeta('lang:' + id) : null,
      out: (MenuEntry | null)[] = [
        m && id ? { label: L('langSettings'), sub: L('langSettingsSub'), icon: 'gear', href: langHash(id) + '/settings' } : null,
        m && id ? { label: L('langClaude'), sub: L('langClaudeSub'), icon: 'spark', href: langHash(id) + '/claude' } : null,
        m ? '-' : null,
        langCourses(acc0()).length > 1 || !m ? { label: L('langOther'), icon: 'book', run: langChooser } : null,
        { label: L('langNew'), sub: L('newLanguageSub'), icon: 'plus', run: langCreate },
        {
          label: L('pickSubject'),
          icon: 'book',
          run: () => {
            void N.openSubjectPicker?.();
          },
        },
      ];
    return out.filter((x): x is MenuEntry => x !== null);
  }
  /** #/lang/<course>/… : the course inside the frame. The course is started once and re-drawn on every address of it. */
  let opening: object | null = null,
    polling = false;
  async function langRoute(parts: readonly string[]): Promise<void> {
    const acc = acc0(),
      page = (c: Chrome, ...kids: Node[]): HTMLElement => shell.page({ tab: 'lang', back: '#/lang', ...c }, ...kids);
    let id = parts[0] ?? '',
      scope: string | null = null,
      meta = langMeta('lang:' + id);
    if (!meta) {
      const m = LS().courseFor(acc, id); // #/lang/<code>: the home of one language
      if (m) {
        scope = id;
        id = m.courseId;
        meta = langMeta('lang:' + id);
      }
    }
    const base = scope ? langHash(scope) : langHash(id),
      key = id + '|' + (scope ?? '');
    if (!meta) {
      document.body.classList.remove('lx-frame');
      page(
        { crumbs: [[L('languages'), '#/lang'], [id]], menu: langMenu(null) },
        h(
          'div',
          { class: 'ns-panel ns-empty' },
          shell.faceEl(undefined, 'breathe'),
          h('p', {}, L('langMissing')),
          h(
            'button',
            {
              class: 'btn primary',
              onclick: () => {
                shell.go('#/lang');
              },
            },
            L('languages'),
          ),
        ),
      );
      return;
    }
    LS().setLast(acc, id);
    N.setCurrent(acc, meta.id); // a reload comes back here; Today's card continues it
    const UIg = W().NoemaLangUI,
      host = shell.main.querySelector<HTMLElement>('.lx-host');
    if (host && host.dataset['course'] === key && UIg?.UI?.id === id && UIg.FR?.host === host) {
      document.body.classList.add('lx', 'lx-frame');
      UIg.render();
      return;
    }
    const title = meta.title;
    const nhost = h('div', { class: 'lx-host', 'data-course': key }, h('div', { class: 'ns-wait' }, shell.faceEl(undefined, 'breathe')));
    page({ crumbs: [[L('languages'), '#/lang'], [title]], back: '#/lang', menu: () => langMenu(id) }, nhost);
    const mine = (opening = {});
    let data: unknown = UIg?.UI?.id === id && UIg.UI.C ? UIg.UI.C.data : null; // the course was open a moment ago (the learner went to another tab): what it holds now
    if (!data) data = await langData(acc, meta).catch((e: unknown) => (e instanceof Error ? e : new Error(String(e))));
    if (opening !== mine || !nhost.isConnected) return; // the learner went elsewhere meanwhile
    if (data instanceof Error) {
      nhost.replaceChildren(
        h(
          'div',
          { class: 'ns-panel ns-empty' },
          h('p', {}, N.errMsg(data)),
          h(
            'button',
            {
              class: 'btn',
              onclick: () => {
                shell.go('#/lang');
              },
            },
            L('languages'),
          ),
        ),
      );
      return;
    }
    document.body.classList.add('lx-frame');
    const courseId = meta.courseId;
    W().NoemaLangUI?.start({
      acc,
      id: courseId,
      data,
      host: nhost,
      base,
      scope,
      onRoute: (r: { view: string; label?: string; home?: boolean; acts?: MenuEntry[] }) => {
        shell.chrome({
          tab: 'lang',
          crumbs: [
            [L('languages'), '#/lang'],
            [W().NoemaLangUI?.titleOf?.(courseId) || title, r.home ? null : base],
            ...(r.label ? [[r.label] as const] : []),
          ],
          back: r.home ? '#/lang' : base,
          menu: () => [...(r.acts ?? []), ...(r.acts?.length ? ['-' as const] : []), ...langMenu(id)],
          menuLabel: L('langMore'),
          reading: READING.includes(r.view),
          tutor: () => W().NoemaLangUI?.prod?.openLangTutor?.({}),
        });
      },
    });
    if (!polling) {
      polling = true;
      jobs().startPolling(acc);
    }
    langProfiles(meta);
  }
  /** Today: continue the course you were in (reviews due, the next lesson), else start the first one. lead: only the course you
      were in (it then stands for the big "continue" when no subject waits); returns whether a card was drawn. */
  function langToday(box: HTMLElement, o: unknown): boolean {
    const lead = !!(o as { lead?: boolean } | null)?.lead;
    const m = LS().today(acc0(), { lead, current: N.jget<{ subj?: string }>(P + 'current', {}).subj ?? null });
    if (!m) return false;
    box.append(langPart('lang-today', { course: m.courseId }));
    return true;
  }
  /** Boot in the frame with a course (?subject=lang:<id>, or the course the learner was in): open it at #/lang/<id>. */
  function langBoot(acc: Account, meta: SubjectMeta, asked: boolean): void {
    const h0 = location.hash,
      want = langHash(meta.courseId ?? meta.id.replace(/^lang:/, ''));
    if (h0.startsWith(want + '/') || h0 === want) return;
    if (!h0 || h0 === '#' || (asked && h0 === '#/')) history.replaceState(null, '', location.pathname + location.search + want);
    const T = W().NoemaThemes;
    if (T?.world(acc.id) === 'know' && location.hash.startsWith('#/lang/')) T.putSettings({ world: 'both' }, acc.id); // a course is open: the Languages tab shows
  }

  /* ---------------- what the other areas use ---------------- */
  Object.assign((N.app ??= {}), { langAccount, pickLanguage, langCtx });
  Object.assign(N, { langCourses: () => langCourses(acc0()), langData: (meta: LangMeta) => langData(acc0(), meta) }); // the search indexes the courses too
  Object.assign(N.boot, {
    wanted: (acc: Account, subs: readonly SubjectMeta[], w: string | null): SubjectMeta | null =>
      subs.find(s => s.id === w) ?? (w?.startsWith('lang:') ? langMeta(w, acc.id) : null),
    langBoot,
    startLanguage: (acc: Account, meta: SubjectMeta) => startLanguage(acc, meta as LangMeta),
  } satisfies Partial<AreaBoot>);
  if (!SHELL()) return;

  const world: World & Record<string, unknown> = {
    route: (args: readonly string[]) => langRoute(args),
    create: langCreate,
    today: langToday,
    menu: () => langMenu(LS().last(acc0())),
    // the page others see (Me › Me, docs/PROFILE.md): the courses the learner has started → [{ id, title, languages: [code], words }]
    studying: () =>
      LS()
        .courses(acc0())
        .map(m => ({ m, p: LS().progress(acc0(), m) }))
        .filter(x => x.p.started)
        .map(({ m, p }) => ({ id: m.courseId, title: m.title, languages: p.langs, words: p.words })),
  };
  shell.registerWorld('lang', world);
  addEventListener('hashchange', () => {
    // leaving a course: the frame's own pages again; a subject's page: that subject is the one a reload reopens
    const hs = location.hash || '#/',
      inCourse = /^#\/lang\/[^/]+/.test(hs),
      UIg = W().NoemaLangUI;
    if (!inCourse) {
      document.body.classList.remove('lx-frame');
      UIg?.prod?.closeLangTutor?.();
      document.querySelector('.lx-pop')?.remove();
      if ((UIg?.FR as { on?: boolean } | undefined)?.on)
        document.title = typeof CFG['appName'] === 'string' ? CFG['appName'] : 'noema-academy';
    }
    const k = hs.replace(/^#\/?/, '').split('/')[0] ?? '',
      s = N.subject as { id?: string; kind?: string } | null;
    if (shell.isSubjectPage(k) && shell.engine && s?.id && s.kind !== 'language' && N.kv.acc) N.setCurrent(N.kv.acc, s.id);
  });

  /* ---------- #/lang: the tab (a Lit screen of area 5: src/ui/screens/languages/languages-page.ts); #/lang/<course or
     code>/…: a course inside the frame (drawn by the course runtime) ---------- */
  /** the languages world now registered (this one, or one that replaced it: NoemaShell.registerWorld('lang', …), e.g. a
      branch's or a test's): the tab and a course go through it */
  interface LangWorld {
    route?: (args: readonly string[], ctx: unknown) => unknown;
    page?: (v: HTMLElement, ctx: unknown) => unknown;
    create?: () => unknown;
    menu?: () => unknown;
  }
  const current = (): LangWorld => (shell.WORLDS['lang'] as LangWorld | undefined) ?? {};
  shell.registerPage('lang', async args => {
    const Wd = current();
    if (args.length && args[0]) {
      if (Wd !== (world as LangWorld) && Wd.route)
        await Wd.route(args, {
          page: (c: Chrome, ...kids: Node[]) => shell.page({ tab: 'lang', back: '#/lang', ...c }, ...kids),
          chrome: (c: Chrome) => {
            shell.chrome({ tab: 'lang', back: '#/lang', ...c });
          },
          h,
          L,
        });
      else await langRoute(args);
      return;
    }
    const own = Wd === (world as LangWorld);
    const menu = (): ReturnType<typeof langMenu> =>
      (own ? langMenu(LS().last(acc0())) : (Wd.menu?.() ?? null)) as ReturnType<typeof langMenu>;
    const v = h('div', { class: 'ns-langpage' }, h('div', { class: 'ns-wait' }, shell.faceEl(undefined, 'breathe')));
    shell.page(
      { tab: 'lang', crumbs: [[L('languages')]], corner: true, menu: menu() },
      h('h1', {}, L('languages')),
      h(
        'div',
        { class: 'row spread' },
        h('span', { class: 'ns-label' }, L('yourLanguages')),
        h(
          'button',
          {
            class: 'btn small ghost',
            onclick: () => {
              if (own) langCreate();
              else void Wd.create?.();
            },
          },
          '+ ' + L('newLanguage'),
        ),
      ),
      v,
    );
    if (!own && Wd.page) {
      // a world that draws its own list
      v.replaceChildren();
      await Wd.page(v, { h, L, open: shell.open });
      return;
    }
    const at = location.hash;
    try {
      const c = await area5().mount('#/lang', v, langCtx());
      if (c && location.hash === at)
        shell.chrome({
          tab: c.tab ?? 'lang',
          crumbs: c.crumbs.map(x => [x.label, x.href ?? null] as const),
          corner: true,
          menu: menu(),
        });
    } catch (e) {
      W().NoemaCore.errors.report(e, { where: 'loader.screens.lang' });
      v.replaceChildren(h('p', { class: 'ns-muted' }, e instanceof Error ? e.message : String(e)));
    }
  });
}

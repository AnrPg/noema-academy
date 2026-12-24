/**
 * The study area (area 2): the open subject's pages in the frame. It registers the subject's pages
 * (NoemaShell.registerPage(…, { subject: true }): the frame draws them once the subject's engine is there, under its top
 * bar) and draws them with the study area's pages (src/features/study/ui, build/study.js; the library waits for
 * NoemaCore.studyUi.ready() before it opens a subject). Their host (src/features/study/ui/host.ts) is the frame's part
 * (NoemaShell.studyFrame) and this adapter over the subject's engine (engine/engine.js: S, the learning log, the tutor, the
 * activities), whose names it reads when the subject opens (Noema.app.study.mount, engine/src/90_boot.js). What the other
 * areas need of it goes through Noema.app.study.
 *
 * The open subject's names (its page, the subject engine, the activity core) come from src/composition/engine-scope.ts
 * studyAreaScope(), the one module that reads them, and only once a subject is open.
 */
import { roadmapBuilder, roadmapDialogs } from './roadmaps-logic.ts';
import type { SubjectChoice } from '../features/roadmaps/domain/dialogs.ts';
import type { Roadmap } from '../features/roadmaps/domain/model.ts';
import type { SourceRegistry } from '../features/study/domain/course.ts';
import type { RecordSubject } from '../features/study/application/learning-record.ts';
import type { XapiExport } from './xapi-door.ts';
import { studyAreaScope } from './engine-scope.ts';
import { levelLadder, nextStep, stepLock, type StepRoadmaps, type SubjectStep } from '../features/study/domain/roadmap-step.ts';
import { NoemaConfirmBox, NoemaFocusClock } from '../features/study/ui/frame-bits.ts';
import type { AiPort, TutorPort } from '../features/study/ui/parts.ts';
import type { MenuEntry, StudyHost } from '../features/study/ui/host.ts';
import type { StudyUi } from '../features/study/ui/root.ts';
import type { AreaShell, LibraryNoema } from './library-area.ts';
import { phase2 } from './shell/learning.ts';
import type { NoemaCoreBridge } from './bridge.ts';

export const STUDY_AREA_ELEMENTS = { 'noema-focus-clock': NoemaFocusClock, 'noema-confirm-box': NoemaConfirmBox } as const;
declare global {
  interface HTMLElementTagNameMap {
    'noema-focus-clock': NoemaFocusClock;
    'noema-confirm-box': NoemaConfirmBox;
  }
}
export function defineStudyArea(registry: CustomElementRegistry = customElements): void {
  for (const [tag, cls] of Object.entries(STUDY_AREA_ELEMENTS)) if (!registry.get(tag)) registry.define(tag, cls);
}

type Json = Record<string, unknown>;

/** What the study area uses of the older globals on window. */
interface Globals {
  NoemaCore: NoemaCoreBridge & {
    studyUi: { segments: readonly string[]; mount(host: StudyHost & { readonly tutor: TutorPort; readonly ai: AiPort }): StudyUi };
    learner?: { study(subject: string): StudyHost['loop'] };
    community?: { search?: { round?(): SearchRound | null; after?(): { label: string; run(): void } | null } };
    viewer: { open(f: unknown): void };
    catalog: { blockIds(b: readonly unknown[]): readonly string[]; trapId(p: unknown): string };
    study: { models: { current(): { levels?: Record<string, { level?: string } | undefined> }; refit(last: unknown): Promise<never> } };
  };
  NoemaSrcFiles?: {
    put(acc: string, sid: string, k: string, f: File): Promise<void>;
    get(acc: string, sid: string, k: string): Promise<{ blob: Blob; name: string; type: string } | null>;
    remove(acc: string, sid: string, k: string): Promise<void>;
    available(acc: string, sid: string, s: unknown): { url?: string; meta?: unknown } | null;
    index(acc: string, sid: string): Readonly<Record<string, { name: string; size: number; cloud: boolean }>>;
    webUrl?(s: unknown): string | null;
    filePage?(s: unknown, p: number): number;
  };
  NoemaReact?: { big(k: string): void; answered?(ok: boolean, o: unknown): void; tick?(s: number): void };
  NoemaArt?: { mascot(m: string): string };
  NoemaThemes?: { current(): string; tutor?(): { pl?: boolean } | undefined };
  SOURCES?: SourceRegistry | null;
}
interface SearchRound {
  i: number;
  back: string;
  steps?: { sj: string; kind: 'ex' | 'cards'; ids?: string[]; keys?: string[]; title: string }[];
}

export function installStudy(win: Window, N: LibraryNoema, shell: AreaShell): void {
  const Z = studyAreaScope;
  const G = (): Globals => win as unknown as Globals;
  const core = () => phase2(G().NoemaCore);
  const APP = (N.app ??= {});
  let ui: StudyUi | null = null; // the study area mounted on the open subject (NoemaCore.studyUi.mount)
  /** a page of the subject: the study area draws its address (an address it does not know: the subject's home) */
  const page = (): void => {
    if (!ui) return;
    if (innerWidth < 720) Z().TUTOR_UI.close();
    if (!ui.show(location.hash || '#/subject')) ui.show('#/subject');
  };
  for (const k of G().NoemaCore.studyUi.segments) shell.registerPage(k, page, { subject: true });

  const node = (): { id: string; node: string } | null => N.node as { id: string; node: string } | null;
  /** the Roadmaps as the rules read them (null: none on the page) */
  const roadmaps = (): StepRoadmaps | null => {
    const CU = roadmapBuilder(win);
    if (!CU || !Z().ACCOUNT.id) return null;
    const acc = Z().ACCOUNT.id;
    const R: StepRoadmaps<Roadmap> = {
      stepsOf: s => CU.stepsOf(acc, s),
      statuses: c => CU.statuses(acc, c),
      order: c => CU.order(c),
      nextUp: c => CU.nextUp(acc, c),
      titleOf: (c, id) => CU.shownNode(c, id)?.title ?? '',
    };
    return R;
  };
  /** the Roadmap step this subject is attached to (its first), or null */
  const stepAt = (): SubjectStep | null => roadmaps()?.stepsOf(Z().SUBJ.id)[0] ?? null;
  const reachedLevel = (): string | null => {
    const at = stepAt();
    try {
      return G().NoemaCore.study.models.current().levels?.[at?.c.id ?? Z().SUBJ.id]?.level ?? null;
    } catch (e) {
      core().errors.report(e, { where: 'study.level', severity: 'info' }); // no read model yet: no level shown
      return null;
    }
  };
  const subjectMeta = async (): Promise<SubjectChoice> => {
    const s = ((await N.subjectsFor?.(Z().ACCOUNT.id)) ?? []).find(x => x.id === Z().SUBJ.id) ?? {
      ...Z().SUBJ,
      origin: (N.subjectMeta as { origin?: string } | null)?.origin,
    };
    return { ...s, title: s.title ?? s.id };
  };
  const L = (k: string): string => shell.L(k);
  /** the learning record's files (NoemaCore.xapi, the lazy piece build/xapi.js) */
  const xapi = (): XapiExport => (G().NoemaCore as unknown as { xapi: XapiExport }).xapi;
  const site = (): string | undefined => N.config['siteUrl'] as string | undefined;
  const ownPack = (): Pick<RecordSubject, 'pack' | 'chapters'> => {
    const p = N.pack as { subject?: unknown; chapters?: unknown } | null;
    return { pack: p?.subject ?? Z().SUBJ, chapters: (p?.chapters ?? Z().COURSE) as RecordSubject['chapters'] };
  };
  const saveBlob = (name: string, blob: Blob): void => {
    const u = URL.createObjectURL(blob),
      a = Object.assign(document.createElement('a'), { href: u, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => {
      URL.revokeObjectURL(u);
    }, 10000);
  };
  /** ⋮ › Export learning record (xAPI) of this subject (src/features/study/application/learning-record.ts) */
  async function exportXAPI(): Promise<void> {
    try {
      const f = await xapi().record({ id: Z().SUBJ.id, ...ownPack(), accountId: Z().ACCOUNT.id, site: site() });
      if (!f) {
        Z().toast(Z().tE('engine.xapi.none'), 3500);
        return;
      }
      saveBlob(f.name, f.blob);
    } catch (e) {
      Z().toast('⚠️ ' + Z().errText(e), 4000);
    }
  }
  /** ⋮ › Course package for an LMS (cmi5) */
  async function exportCmi5(): Promise<void> {
    try {
      const f = await xapi().course({ id: Z().SUBJ.id, ...ownPack(), accountId: Z().ACCOUNT.id, site: site() });
      saveBlob(f.name, f.blob);
    } catch (e) {
      Z().toast('⚠️ ' + Z().errText(e), 4000);
    }
  }
  /** a menu entry's work that waits on something: a failure is told on a toast (a ⋮ item has no other place to show it) */
  const later = (f: () => Promise<unknown>) => (): void => {
    f().catch((e: unknown) => {
      Z().toast('⚠️ ' + Z().errText(e), 4000);
    });
  };
  const call = (name: string, ...a: unknown[]): unknown => (N[name] as ((...x: unknown[]) => unknown) | undefined)?.(...a);
  /** what the other areas add to the subject's ⋮: the Roadmap, editing, the author, the engines, sharing, the exports */
  function subjectActions(): (MenuEntry | null)[] {
    const CM = roadmapDialogs(win),
      at = node();
    return [
      at ? { label: L('openMap'), icon: 'map', run: () => call('curriculumMap', at.id, at.node) } : null,
      CM
        ? {
            label: at ? L('otherStation') : L('putOnMap'),
            sub: L('putOnMapSub'),
            icon: 'path',
            run: later(async () => {
              await CM.attachDialog(Z().ACCOUNT.id, {
                subject: await subjectMeta(),
                onDone: () => {
                  location.reload();
                },
              });
            }),
          }
        : null,
      {
        label: L('editSubject'),
        sub: L('editSubjectSub'),
        icon: 'edit',
        run: later(async () =>
          call('editSubject', await subjectMeta(), {
            onChange: () => {
              location.reload();
            },
          }),
        ),
      },
      { label: Z().tE('engine.author.create'), sub: Z().tE('engine.author.createSub'), icon: 'wrench', href: '#/author' },
      { label: Z().tE('engine.engines.menu'), sub: Z().tE('engine.engines.menuSub'), icon: 'spark', href: '#/engines' },
      // library subjects are everybody's already
      (N.subjectMeta as { origin?: string } | null)?.origin !== 'library'
        ? { label: L('shareSubject'), sub: L('shareSubjectSub'), icon: 'share', run: later(async () => call('share', await subjectMeta())) }
        : null,
      {
        label: L('exportPackage'),
        sub: L('exportPackageSub'),
        icon: 'download',
        run: later(() => call('exportPackage', Z().ACCOUNT.id, N.pack) as Promise<unknown>),
      },
      { label: Z().tE('engine.xapi.export'), sub: Z().tE('engine.xapi.exportSub'), icon: 'download', run: later(exportXAPI) },
      { label: Z().tE('engine.xapi.cmi5'), sub: Z().tE('engine.xapi.cmi5Sub'), icon: 'download', run: later(exportCmi5) },
      { label: L('pickSubject'), icon: 'book', run: later(() => Promise.resolve(call('openSubjectPicker'))) },
    ];
  }
  /** ⏱️ the focus sprint's clock: a small clock next to the frame's ⋮ while it runs */
  function sprintClock(app: StudyUi['app']): void {
    const left = app.sprintLeft;
    let c = document.querySelector('noema-focus-clock');
    if (!c && left !== null) {
      c = document.createElement('noema-focus-clock');
      c.addEventListener('focus-toggle', () => {
        app.toggleSprint();
      });
      shell.setActs([c]);
    }
    if (!c) return;
    if (left === null) {
      c.remove();
      return;
    }
    c.left = left;
  }
  /** a Yes / Cancel question as a promise: → true on Yes, false on Cancel or ✕ */
  function confirmed(text: string): Promise<boolean> {
    return new Promise(ok => {
      Z().modal((b, close) => {
        const q = document.createElement('noema-confirm-box');
        q.text = text;
        q.addEventListener('answer', e => {
          close();
          ok((e as CustomEvent<boolean>).detail);
        });
        b.append(q);
      });
    });
  }
  /** an account record (a:<name>, synced) as the study pages read it: its text, a write, a change from another device */
  function accountRecord(name: string): { read(): string | null; write(v: string): void; onChange(fn: () => void): () => void } {
    const key = (): string => N.kv.accountKey(name);
    return {
      read: () => N.kv.get(key()),
      write: v => {
        N.kv.set(key(), v);
      },
      onChange(fn) {
        const h = (e: Event): void => {
          if (((e as CustomEvent<{ keys?: string[] } | null>).detail?.keys ?? []).some(k => k === key())) fn();
        };
        addEventListener('noema:remote', h);
        return () => {
          removeEventListener('noema:remote', h);
        };
      },
    };
  }
  const loopOf = (): { loop?: NonNullable<StudyHost['loop']> } => {
    const l = G().NoemaCore.learner?.study(Z().SUBJ.id);
    return l ? { loop: l } : {};
  };
  function studyHost(): StudyHost & { readonly tutor: TutorPort; readonly ai: AiPort } {
    const SF = (): Globals['NoemaSrcFiles'] => G().NoemaSrcFiles,
      RX = (): Globals['NoemaReact'] => G().NoemaReact,
      pack = N.pack as { glossary?: unknown; ontology?: unknown; subject?: { levels?: readonly unknown[] } } | null;
    const files = (): NonNullable<Globals['NoemaSrcFiles']> => {
      const f = SF();
      if (!f) throw new Error('files');
      return f;
    };
    const search = (): Globals['NoemaCore']['community'] => G().NoemaCore.community;
    return {
      subject: Z().SUBJ,
      account: { id: Z().ACCOUNT.id, name: Z().ACCOUNT.name ?? '', kind: Z().ACCOUNT.kind ?? 'local' },
      chapters: Z().FULL_COURSE,
      media: Z().MEDIA,
      multimedia: Z().MULTIMEDIA,
      sources: G().SOURCES ?? null,
      lexicon: { glossary: pack?.glossary ?? null, ontology: pack?.ontology ?? null, translated: (N as Json)['glossaryTr'] ?? null }, // docs/GLOSSARY.md
      bookmarks: accountRecord('bookmarks'), // 🔖 a:bookmarks (src/features/bookmarks, docs/BOOKMARKS.md)
      learnerMedia: {
        // 🎬 what the learner adds (src/features/study/ui/learner-media.ts): a:usermedia:<subject>, its files with the subject's files
        ...accountRecord('usermedia:' + Z().SUBJ.id),
        putFile: (k, f) => (SF() ? files().put(Z().ACCOUNT.id, Z().SUBJ.id, k, f) : Promise.reject(new Error('files'))),
        getFile: k =>
          SF()
            ? files()
                .get(Z().ACCOUNT.id, Z().SUBJ.id, k)
                .then(r => r?.blob ?? null)
                .catch(() => null)
            : Promise.resolve(null),
        removeFile: k => (SF() ? files().remove(Z().ACCOUNT.id, Z().SUBJ.id, k) : Promise.resolve()),
      },
      state: Z().S,
      save: Z().save,
      flush: () => {
        Z().flushSave();
      },
      learn: (type, item, data, more) => {
        Z().learnt(type, item, data ?? {}, more ?? {}); // the learning log (10_core.js): S folds it in (more.subject: another subject of the account)
      },
      sharedCards: () => Z().LOG.progress('app:glossary').fc ?? {}, // 📇 one memory per card shared across packs (docs/GLOSSARY.md §3b)
      ...loopOf(), // 🧭 hints in the round, "what happened?", the gym by pattern (src/composition/learner-door.ts)
      addXP(n) {
        // the XP level crossed: the study domain's levels (NoemaCore.study.xp.level)
        const level = (): number => core().study.xp.level(Z().LOG.stats().xp ?? 0).lv;
        const before = N.stats.todayXP(),
          lv0 = level();
        Z().learnt('xp.earned', null, { amount: Math.max(1, Math.round(n)) }, {});
        return { goal: before < Z().S.settings.goal && N.stats.todayXP() >= Z().S.settings.goal, level: level() > lv0 };
      },
      get goal() {
        return Z().S.settings.goal;
      },
      courseChanged: Z().followCourse,
      restorePoint: label =>
        N.backup.restorePoint(Z().ACCOUNT.id, label, { k: 'engine.home.resetPoint', p: { title: Z().SUBJ.title } }).then(() => undefined),
      frame: shell.studyFrame({
        setupBanner: () => Z().setupBanner(),
        modal: Z().modal,
        confirm: confirmed,
        subjectTags: () =>
          [N['langTag'], N['bridgeTag']]
            .map(f => (f as ((s: unknown) => Node | null) | undefined)?.(Z().SUBJ) ?? null)
            .filter((x): x is Node => !!x),
        character: () => {
          const A = G().NoemaArt,
            T = G().NoemaThemes;
          return { face: A && T ? A.mascot(T.current()) : '', name: Z().TUTOR.name, avatar: Z().TUTOR.avatar, plural: !!T?.tutor?.()?.pl };
        },
      }),
      feedback: {
        beep: Z().beep,
        confetti: Z().confetti,
        big: k => RX()?.big(k),
        answered: (ok, o) => RX()?.answered?.(ok, o),
        tick: s => RX()?.tick?.(s),
        xpFloat(n, at) {
          const r = at?.getBoundingClientRect();
          const f = document.createElement('div');
          f.className = 'xpfloat';
          f.style.left = String(r ? r.left + r.width / 2 : innerWidth / 2) + 'px';
          f.style.top = String(r ? r.top : innerHeight / 2) + 'px';
          f.textContent = Z().tE('engine.core.xpFloat', { n });
          document.body.append(f);
          setTimeout(() => {
            f.remove();
          }, 1200);
        },
        get reacts() {
          return !!RX();
        },
      },
      roadmap: {
        station() {
          const at = node(),
            CM = roadmapDialogs(win);
          if (!at || !CM?.nodeInfo) return null;
          const info = CM.nodeInfo(Z().ACCOUNT.id, at);
          if (!info) return null;
          return {
            title: info.c.title || info.c.goal || '',
            mastered: !!info.st?.mastered,
            pass: roadmapBuilder(win)?.PASS ?? 0.8,
          };
        },
        openMap: () => {
          const at = node();
          if (at) call('curriculumMap', at.id, at.node);
        },
        lock: () => {
          const R = roadmaps();
          return R ? stepLock(R, Z().SUBJ.id) : null;
        },
        nextStep: () => {
          const R = roadmaps();
          return R ? nextStep(R, stepAt()) : null;
        },
        ladder: () => {
          const at = stepAt();
          return levelLadder(at?.c.levels?.length ? at.c.levels : pack?.subject?.levels, Z().uiLang());
        },
        reachedLevel,
      },
      activities: {
        block: (b, sid) => Z().interactiveBlock({ ...b, _sec: sid }),
        asText: b => Z().interactiveAsText(b),
        runnable: (ex, ch) => Z().ACT.runnable(ex, ch),
        exercise: (ex, api) => (ex.type === 'sim' ? Z().simWidget(ex, api) : null),
      },
      bridge: {
        section: o => {
          shell.bridge.section(o).catch((e: unknown) => {
            core().errors.report(e, { where: 'study.bridge', severity: 'warning' });
          });
        },
        menuItem: () => shell.bridge.menuItem(),
      }, // 文A (src/features/bridges/ui)
      subjectActions: { menu: subjectActions },
      search: {
        step() {
          const R0 = search()?.search?.round?.(),
            st = R0?.steps?.[R0.i];
          return R0 && st?.sj === Z().SUBJ.id
            ? { kind: st.kind, ...(st.ids ? { ids: st.ids } : {}), ...(st.keys ? { keys: st.keys } : {}), title: st.title, back: R0.back }
            : null;
        },
        after: () => search()?.search?.after?.() ?? null,
        get page() {
          return search()?.search ? '#/search' : '#/subject';
        },
      },
      sourceFiles: {
        available: s => {
          const a = SF()?.available(Z().ACCOUNT.id, Z().SUBJ.id, s);
          return a ? { ...(a.url && !a.meta ? { url: a.url } : {}), stored: !!a.meta } : null;
        },
        index: () => SF()?.index(Z().ACCOUNT.id, Z().SUBJ.id) ?? {},
        webUrl: s => SF()?.webUrl?.(s) ?? null,
        get: id =>
          SF()
            ? files()
                .get(Z().ACCOUNT.id, Z().SUBJ.id, id)
                .catch(() => null)
            : Promise.resolve(null),
        put: (id, f) => files().put(Z().ACCOUNT.id, Z().SUBJ.id, id, f),
        remove: id => files().remove(Z().ACCOUNT.id, Z().SUBJ.id, id),
        filePage: (s, p) => SF()?.filePage?.(s, p) ?? p,
      },
      openFile: f => {
        G().NoemaCore.viewer.open(f); // 👁 (src/features/viewer)
      },
      refitFsrs: last => G().NoemaCore.study.models.refit(last),
      blockIds: blocks => G().NoemaCore.catalog.blockIds(blocks),
      trapId: p => G().NoemaCore.catalog.trapId(p),
      tutor: Z().TUTOR_UI.port, // the tutor (src/composition/tutor.ts): mounted first (90_boot.js)
      ai: Z().TUTOR_UI.ai,
    };
  }

  (APP as Json)['study'] = {
    /** the open subject's engine has booted: its pages from now on (→ the mounted study area) */
    mount(): StudyUi {
      const u = G().NoemaCore.studyUi.mount(studyHost());
      ui = u;
      u.app.onSprint(() => {
        sprintClock(u.app);
      });
      return u;
    },
    /** ⏱️ the 15-minute focus sprint (Today's ⋮) */
    toggleSprint: () => ui?.app.toggleSprint(),
  };
}

/**
 * The library's area of the app (docs/CURRICULUM.md §9, docs/i18n.md §10, docs/SHARING.md): the library's use cases
 * (src/features/library) over the page as it is — the device's store of packs (Noema.idb), the account's records
 * (Noema.kv), the account's cloud storage (engine/cloud.js), the source files (engine/srcfiles.js), the Roadmaps
 * (NoemaCore.roadmaps.curriculum, its dialogs NoemaShell.roadmaps), Claude's picture fetcher (engine/claude.js) — and its screens:
 * Knowledge › Shelf (#/shelf), Me › My subjects (#/subjects), the classic Shelf, the subject picker, a subject's ✏️ and ⋮.
 * It opens a subject (its pack, the translation the learner reads, the engine) and publishes on window.Noema (and
 * Noema.app) every function the other areas and the engine call: their names and arguments are the ones they always were.
 * The one place the library meets those globals.
 */
import { roadmapDialogs, roadmapLogic } from './roadmaps-logic.ts';
import { isCloudAccount } from '../ports/auth.ts';
import { accountRecordKey } from '../ports/storage.ts';
import { createLibrary, type Library } from '../features/library/application/library.ts';
import type { LibraryDeps, Roadmaps, SourceFiles } from '../features/library/application/ports.ts';
import { contentTagOf, localizedSubject, translatedChapters } from '../features/library/domain/locale.ts';
import { isPack, type Pack, type SubjectEntry, type TranslationFile } from '../features/library/domain/model.ts';
import { solvedShare, type Group, type RoadmapView, type ViaStep } from '../features/library/domain/subjects.ts';
import type { TreeRoadmap, TreeRoadmaps } from '../features/library/domain/tree.ts';
import { NoemaEditSubject } from '../features/library/ui/edit-subject.ts';
import type { ChipActions, FrameKit, MenuEntry, SubjectLook } from '../features/library/ui/port.ts';
import { NoemaShelfChips } from '../features/library/ui/shelf-chips.ts';
import { NoemaShelfDialog } from '../features/library/ui/shelf-dialog.ts';
import { NoemaShelfPage } from '../features/library/ui/shelf-page.ts';
import { NoemaSubjectPicker, type PickerRoadmap } from '../features/library/ui/subject-picker.ts';
import { NoemaSubjectsPage } from '../features/library/ui/subjects-page.ts';
import { cmi5Package, xapiRecord, type RecordDeps, type XapiWriter } from '../features/study/application/learning-record.ts';
import type { NoemaCoreBridge } from './bridge.ts';
import { phase2, type Phase2Bridge } from './shell/learning.ts';
import type { BridgeUi } from '../features/bridges/ui/help.ts';
import type { NoemaCoreObject } from './shell/core.ts';
import type { Host } from './shell/host.ts';
import type { Account } from './shell/kv.ts';
import type { NoemaAreas, SubjectMeta } from './shell/legacy.ts';

export const LIBRARY_ELEMENTS = {
  'noema-shelf-chips': NoemaShelfChips,
  'noema-shelf-dialog': NoemaShelfDialog,
  'noema-subject-picker': NoemaSubjectPicker,
  'noema-edit-subject': NoemaEditSubject,
  'noema-shelf-page': NoemaShelfPage,
  'noema-subjects-page': NoemaSubjectsPage,
} as const;
declare global {
  interface HTMLElementTagNameMap {
    'noema-shelf-chips': NoemaShelfChips;
    'noema-shelf-dialog': NoemaShelfDialog;
    'noema-subject-picker': NoemaSubjectPicker;
    'noema-edit-subject': NoemaEditSubject;
    'noema-shelf-page': NoemaShelfPage;
    'noema-subjects-page': NoemaSubjectsPage;
  }
}
export function defineLibraryUi(registry: CustomElementRegistry = customElements): void {
  for (const [tag, cls] of Object.entries(LIBRARY_ELEMENTS)) if (!registry.get(tag)) registry.define(tag, cls);
}

type Json = Record<string, unknown>;
type Fn = (...a: never[]) => unknown;

/** What the library uses of the older globals (each may be missing: a page without the cloud, a test page). */
export interface LibraryGlobals {
  NoemaCloud?: {
    session(): { user: { id: string } } | null;
    downloadPack(id: string): Promise<unknown>;
    uploadPack(p: unknown): Promise<unknown>;
    downloadObject(path: string): Promise<{ json(): Promise<unknown> }>;
    uploadObject(path: string, b: Blob, type: string): Promise<unknown>;
    listObjects(prefix: string): Promise<{ name: string; metadata?: { size?: number } }[] | null>;
    deleteObjects(bucket: string, paths: string[]): Promise<unknown>;
    pullConvos(acc: string): Promise<unknown>;
  };
  NoemaSrcFiles?: SourceFiles & { put?: Fn };
  NoemaCurriculum?: {
    list(
      acc: string,
    ): (RoadmapView & TreeRoadmap & { title?: string; goal?: string; status?: string; shared?: { ended?: boolean } | null })[];
    get(acc: string, id: string): (RoadmapView & { nodes: Record<string, { pack?: unknown } | undefined> }) | null;
    save(acc: string, c: unknown): void;
    stepsOf?(acc: string, subject: string): { c: RoadmapView; nid: string }[];
    order?(c: unknown): string[];
    shownTitle?(c: unknown): string;
    shownNode?(c: unknown, id: string): { title?: string; chapters?: { title?: string }[] } | null;
    summary(acc: string, c: unknown): { mastered: number; total: number; open: number };
    onChange?(f: () => void): () => void;
    Edit?: { detach(acc: string, cid: string, nid: string): void; refreshAssigned?(acc: string, id: string, p: unknown): void };
  };
  NoemaCurMap?: {
    attachDialog?(acc: string, o: { subject: SubjectEntry; onDone?: () => void }): void;
    create(acc: string | null): void;
    importMap(acc: string | null): void;
    progress(acc: string, c: unknown): void;
  };
  NoemaClaude?: { fillWebPictures(p: Pack): Promise<{ embedded?: boolean }> };
  NoemaConvos?: {
    migrateLegacy(acc: string, subs: unknown): Promise<unknown>;
    list(acc: string, o: { subject?: string; includeDeleted: boolean }): Promise<unknown[]>;
  };
  NoemaXAPI?: XapiWriter;
  NoemaReact?: { dayStart(acc: string): void };
  NoemaThemes?: { putSettings(o: Json): void; world?(): string };
  NoemaI18n?: {
    t(k: string, p?: unknown, pref?: unknown): string;
    has(k: string): boolean;
    err(e: unknown): string;
    lang(p?: unknown): string;
    chain?(t: string): string[];
    fmt: { langName(c: string): string };
  };
  NOEMA_PACKS?: Record<string, Pack | undefined>;
  NOEMA_TRANSLATIONS?: Record<string, unknown>;
  NOEMA_ENGINE_BASE?: string;
  NOEMA_VENDOR_BASE?: string;
  SUBJ?: { id?: string };
  COURSE?: unknown;
  SOURCES?: unknown;
  katex?: unknown;
  renderMathInElement?: unknown;
  NoemaCore: NoemaCoreBridge;
}

/** The parts of window.Noema the library reads and writes. */
export type LibraryNoema = NoemaCoreObject &
  NoemaAreas & {
    app?: Json;
    pickAccount(o?: { closable?: boolean }): Promise<Account>;
    [k: string]: unknown;
  };

export interface LibraryArea {
  readonly library: Library;
  /** the subjects of the account as the frame's pages read them (a change drops the list) */
  subjects(force?: boolean): Promise<SubjectEntry[]>;
  dropSubjects(): void;
  /** a subject that just arrived is on the Shelf: say so, and open it */
  landedOpen(s: { id: string; title?: string } | null): void;
  /** 📥 a file to import (the file chooser) */
  importFile(): void;
  /** a subject's ⋮ (study, put it on a Roadmap, edit, share, export, the learning record; with hide: hide / show) */
  subjectMenu(s: SubjectEntry, refresh: () => void, o?: { hide?: boolean }): readonly MenuEntry[];
  look: SubjectLook;
  kit: FrameKit;
}

export type AreaShell = Host & { readonly bridge: BridgeUi };

export function installLibrary(win: Window, N: LibraryNoema, shell: AreaShell): LibraryArea {
  const G = (): LibraryGlobals => win as unknown as LibraryGlobals;
  const core = (): Phase2Bridge => phase2(G().NoemaCore);
  const APP = (N.app ??= {});
  const KV = N.kv;
  const acc0 = (): string => N.account?.id ?? KV.acc ?? '';
  const I = (): LibraryGlobals['NoemaI18n'] => G().NoemaI18n;
  const uiLoc = (): string => I()?.lang(N.uiPref()) ?? 'en';
  const tr = (key: string, params?: Readonly<Record<string, unknown>> | null): string => N.tr(key, params ?? null);
  const L = (k: string, v?: Record<string, unknown>): string => shell.L(k, v);
  const report = (e: unknown, where: string, severity: 'debug' | 'info' | 'warning' | 'error' = 'warning'): void => {
    core().errors.report(e, { where, severity });
  };
  const isCloudAcc = (acc: string): boolean => {
    const s = G().NoemaCloud?.session();
    return isCloudAccount(acc, s?.user);
  };
  const cloud = (): NonNullable<LibraryGlobals['NoemaCloud']> => {
    const c = G().NoemaCloud;
    if (!c) throw new Error('no cloud on this page');
    return c;
  };
  const CU = (): LibraryGlobals['NoemaCurriculum'] => roadmapLogic<LibraryGlobals['NoemaCurriculum']>(win, 'curriculum');
  const CM = (): LibraryGlobals['NoemaCurMap'] => roadmapDialogs<LibraryGlobals['NoemaCurMap']>(win);
  function loadScript(src: string): Promise<void> {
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
  function loadCSS(href: string): Promise<void> {
    return new Promise(res => {
      const l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = href;
      l.onload = () => {
        res();
      };
      l.onerror = () => {
        res();
      };
      document.head.append(l);
    });
  }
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
  const roadmapsOf = (acc: string): Roadmaps | null => {
    const C = CU();
    if (!C) return null;
    return {
      list: () => C.list(acc),
      get: id => C.get(acc, id),
      stepsOf: s => C.stepsOf?.(acc, s) ?? [],
      clearStep: (cid, nid) => {
        const c = C.get(acc, cid),
          n = c?.nodes[nid];
        if (!c || !n) return;
        n.pack = null;
        C.save(acc, c);
      },
      detach: (cid, nid) => {
        C.Edit?.detach(acc, cid, nid);
      },
      refreshAssigned: (id, p) => {
        C.Edit?.refreshAssigned?.(acc, id, p);
      },
    };
  };

  const deps: LibraryDeps = {
    db: {
      get: k => N.idb.get('packs', k),
      put: (k, v) => N.idb.put('packs', k, v),
      del: k => N.idb.del('packs', k),
      entries: p => N.idb.entries('packs', p),
      keys: p => N.idb.keys('packs', p),
    },
    records: {
      key: (name, acc) => KV.accountKey(name, acc),
      get: k => KV.get(k),
      set: (k, v) => {
        KV.set(k, v);
      },
      del: k => {
        KV.del(k);
      },
      keys: p => core().storage.kv.keys(p),
    },
    cloud: {
      signedIn: () => !!G().NoemaCloud?.session(),
      isAccount: isCloudAcc,
      userId: () => G().NoemaCloud?.session()?.user.id ?? null,
      downloadPack: id => cloud().downloadPack(id),
      uploadPack: p => cloud().uploadPack(p),
      downloadJson: path =>
        cloud()
          .downloadObject(path)
          .then(x => x.json()),
      uploadJson: (path, v) => cloud().uploadObject(path, new Blob([JSON.stringify(v)], { type: 'application/json' }), 'application/json'),
      list: async prefix => ((await cloud().listObjects(prefix)) ?? []).map(o => ({ name: o.name, size: o.metadata?.size ?? -1 })),
      deleteObjects: (b, paths) => cloud().deleteObjects(b, [...paths]),
    },
    sourceFiles: () => G().NoemaSrcFiles ?? null,
    roadmaps: roadmapsOf,
    words: {
      t: (k, p) => tr(k, p ?? null),
      locale: () => ({ ui: uiLoc(), chain: I()?.chain?.(uiLoc()) ?? [uiLoc()] }),
      err: e => N.errMsg(e),
      langName: c => I()?.fmt.langName(c) ?? c,
    },
    registry: () => {
      const R = N.registry as { subjects?: SubjectEntry[]; groups?: Group[] };
      return { subjects: R.subjects ?? [], groups: R.groups ?? [] };
    },
    allowed: acc => {
      const a = N.getAccount(acc) as { subjects?: unknown } | null;
      return Array.isArray(a?.subjects) ? new Set(a.subjects as string[]) : null;
    },
    loaded: {
      get: id => {
        const p = G().NOEMA_PACKS?.[id];
        return isPack(p) ? p : undefined;
      },
      drop: id => {
        const P = G().NOEMA_PACKS;
        if (P) Reflect.deleteProperty(P, id);
      },
    },
    libraryTranslation: (id, loc) => G().NOEMA_TRANSLATIONS?.[`${id}|${loc}`],
    loadScript,
    fetchJson: path => fetch(path).then(r => (r.ok ? (r.json() as Promise<unknown>) : null)),
    fillWebPictures: p => {
      const C = G().NoemaClaude;
      return C ? C.fillWebPictures(p).then(r => ({ embedded: !!r.embedded })) : null;
    },
    checkTranslation: async (f: TranslationFile, pack: Pack) => {
      await core().contracts.ready(); // the content checks come with the contracts' validators (build/contracts.js)
      return (
        core() as unknown as { content: { checkTranslation(f: unknown, p: unknown): { errors: string[] } } }
      ).content.checkTranslation(f, pack);
    },
    attachBridge: (acc, f) =>
      (core() as unknown as { bridges: { attach(acc: string, f: unknown): Promise<{ native: string; title: string }> } }).bridges.attach(
        acc,
        f,
      ),
    saveJson: (name, v) => {
      const a = Object.assign(document.createElement('a'), {
        href: URL.createObjectURL(new Blob([JSON.stringify(v)], { type: 'application/json' })),
        download: name,
      });
      a.click();
    },
    oldPackFormats: N.migrate.OLD_FORMATS.packFormats,
    quota: async () => (await navigator.storage.estimate()).quota ?? 0,
    viaStep: () => {
      try {
        return JSON.parse(sessionStorage.getItem('noema-device:viaStep') ?? 'null') as ViaStep | null;
      } catch {
        return null; // no sessionStorage here (blocked site data): the step this tab came from is only a back link, nothing is lost
      }
    },
    sleep: ms => new Promise(r => setTimeout(r, ms)),
    now: () => Date.now(),
    toast: (t, ms) => {
      N.toast(t, ms);
    },
    report: (e, where, severity = 'warning') => {
      core().errors.report(e, { where, severity });
    },
  };
  const lib = createLibrary(deps);

  /* ---------------- what a subject looks like in a list ---------------- */
  /** a small tag with the language of a subject's content, when it is not the interface language */
  function langTagOf(s: SubjectEntry | null | undefined): HTMLElement | null {
    const code = contentTagOf(s, uiLoc());
    if (!code) return null;
    const label = tr('packs.langTag', { lang: I()?.fmt.langName(code) ?? code });
    const el = Object.assign(document.createElement('span'), {
      className: 'noema-langtag',
      title: label,
      textContent: (code.split('-')[0] ?? code).toUpperCase(),
    });
    el.setAttribute('aria-label', label);
    el.dataset['lang'] = code;
    return el;
  }
  const bridgeTag = (s: SubjectEntry | null | undefined, acc: string | null = null): HTMLElement | null => shell.bridge.tag(s, acc);
  const progressOf = (acc: string, s: SubjectEntry): number => {
    const Lg = core().learning;
    if (Lg.account() !== acc || !s.counts?.exercises || !Lg.hasProgress(s.id)) return 0;
    return solvedShare(s.counts.exercises, Lg.progress(s.id).res);
  };
  /** the progress the frame's lists read (the learning log's fold of any account) */
  const subjectPct = (s: SubjectEntry): number => {
    const st = core().learning.progressOf(acc0(), s.id);
    return st ? solvedShare(s.counts?.exercises, st.res) : 0;
  };
  const look: SubjectLook = { langTag: langTagOf, bridgeTag: s => bridgeTag(s), progress: subjectPct };
  const kit: FrameKit = {
    menu: (items, label) => shell.menuButton(items, { label }),
    hint: text => shell.hint(text),
    tipped: (el, text) => {
      shell.tipped(el, text);
    },
    fitting: row => {
      shell.fitting(row);
    },
  };

  /* ---------------- the classic dialogs ---------------- */
  const groupTitle = (g: Group): string =>
    g.id === 'other' ? tr('pick.other') : I()?.has('loader.group.' + g.id) ? tr('loader.group.' + g.id) : (g.title ?? g.id);
  const shareDialog = (_acc: string, s: SubjectEntry): unknown =>
    (core() as unknown as { community: { share(s: unknown): unknown } }).community.share(s);
  function chipActions(acc: string, o: { pick: (s: SubjectEntry) => void; onChange: () => void }): ChipActions {
    const cm = CM(),
      attach = cm?.attachDialog?.bind(cm);
    return {
      groups: deps.registry().groups,
      groupTitle,
      current: () => KV.subj ?? null,
      progress: s => progressOf(acc, s),
      langTag: langTagOf,
      bridgeTag: s => bridgeTag(s, acc),
      plain: t => String(N.plain.text(t)),
      pick: o.pick,
      edit: s => {
        editSubject(acc, s, { onChange: o.onChange });
      },
      share: s => void shareDialog(acc, s),
      toMap: attach
        ? s => {
            attach(acc, { subject: s, onDone: o.onChange });
          }
        : null,
    };
  }
  /** ✏️ Edit a subject: name, description, hide, delete (and share for your own). */
  function editSubject(acc: string, s: SubjectEntry, { onChange }: { onChange?: () => void } = {}): void {
    N.overlay((box, close) => {
      const done = (): void => {
        close();
        onChange?.();
      };
      const el = document.createElement('noema-edit-subject');
      el.port = {
        subject: s,
        overridden: KV.get(KV.accountKey('subjoverride:' + s.id, acc)) != null,
        save: (t, d) => {
          const tt = t.trim(),
            dd = d.trim();
          lib.setOverride(acc, s.id, {
            title: tt === (s._origTitle ?? '') ? '' : tt,
            description: s._origDesc != null && dd === s._origDesc ? '' : dd,
          });
          N.toast('✔ ' + tr('loader.edit.saved'));
          done();
        },
        restore: () => {
          lib.clearOverride(acc, s.id);
          N.toast('↩ ' + tr('loader.edit.restored'));
          done();
        },
        hide: () => {
          lib.setHidden(acc, s.id, true);
          N.toast('🙈 ' + tr('loader.edit.hidden'));
          done();
        },
        remove: async () => {
          if (!confirm(tr('loader.edit.deleteConfirm', { title: s.title ?? s.id }))) return;
          await lib.deleteSubject(acc, s);
          N.toast('🗑 ' + tr('loader.edit.deleted'));
          done();
          if (KV.subj === s.id) N.switchTo(acc, null);
        },
        share: () => {
          close();
          void shareDialog(acc, s);
        },
        close,
      };
      box.append(el);
    });
  }
  /** A subject that just arrived (imported, from 🌍 Explore, shared with you) is on the Shelf: say how to put it on a map. */
  function landed(acc: string, s: { id: string; title?: string } | null): void {
    if (!s || !CM() || !CU() || (CU()?.stepsOf?.(acc, s.id) ?? []).length) return;
    setTimeout(() => {
      N.toast(tr('pick.onShelf', { title: s.title || s.id }), 6000);
    }, 3800);
  }
  /** 📚 The Shelf on its own (from 🧭 Roadmaps and ⚙️ → Subjects on the classic screens): a subject chosen opens. */
  function openShelf(acc: string): void {
    N.overlay(
      (box, close) => {
        const el = document.createElement('noema-shelf-dialog');
        el.port = {
          chips: chipActions(acc, {
            pick: s => {
              close();
              N.switchTo(acc, s.id);
            },
            onChange: () => void el.reload(),
          }),
          load: () => lib.shelf(acc),
          roadmaps: CM() ? () => (N['curricula'] as (() => void) | undefined)?.() : null,
          close,
        };
        box.append(el);
      },
      { closable: true },
    );
  }
  function pickSubject(acc: string, { closable = false }: { closable?: boolean } = {}): Promise<SubjectEntry | null> {
    const a = (N.getAccount(acc) as { name?: string; emoji?: string } | null) ?? { name: acc, emoji: '🙂' };
    const app = APP as {
      claudeGuide?: Fn;
      explore?: Fn;
      langAccount?: (acc: string) => unknown[];
      pickLanguage?: Fn;
      shareRow?: Fn;
      Notes?: { on(f: (l: { kind?: string }[]) => void): void };
    };
    return new Promise(resolve => {
      N.overlay(
        (box, close) => {
          const pick = (s: SubjectEntry): void => {
            close();
            resolve(s);
          };
          const el = document.createElement('noema-subject-picker');
          const SK = `noema1:${acc}:pickShelfOpen`;
          const C = CU();
          el.port = {
            account: { name: a.name ?? acc, ...(a.emoji ? { emoji: a.emoji } : {}) },
            chips: chipActions(acc, { pick, onChange: () => void el.reload() }),
            load: () => lib.shelf(acc),
            languages: ((N.registry as { languages?: unknown[] }).languages ?? []).length > 0 || (app.langAccount?.(acc) ?? []).length > 0,
            pickLanguage: () => {
              (app.pickLanguage as ((acc: string, f: (s: SubjectEntry) => void) => void) | undefined)?.(acc, s => {
                close();
                resolve(s);
              });
            },
            roadmaps: () =>
              C
                ? C.list(acc).map((c): PickerRoadmap => ({
                    id: c.id,
                    title: C.shownTitle?.(c) || c.title || c.goal || '',
                    shared: !!c.shared && !c.shared.ended,
                    summary: c.status === 'ready' ? C.summary(acc, c) : null,
                    open: () => {
                      if (c.status === 'ready' || c.status === 'attach') (N['curriculumMap'] as ((id: string) => void) | undefined)?.(c.id);
                      else CM()?.progress(acc, c);
                    },
                  }))
                : null,
            onRoadmaps: f => C?.onChange?.(f) ?? (() => undefined),
            canMake: !!CM(),
            allRoadmaps: () => (N['curricula'] as (() => void) | undefined)?.(),
            newRoadmap: () => {
              CM()?.create(acc);
            },
            importMap: () => {
              CM()?.importMap(acc);
            },
            onShares: f => {
              app.Notes?.on(all => {
                const pending = all.filter(x => !x.kind);
                f(
                  pending.map(sh =>
                    (app.shareRow as (sh: unknown, o: unknown) => Node)(sh, {
                      onAccepted: (s: SubjectEntry) => {
                        landed(acc, s);
                        pick(s);
                      },
                    }),
                  ),
                );
              });
            },
            shelfOpen: () => {
              const v = core().storage.kv.get(SK);
              return v == null ? null : v === '1';
            },
            rememberShelf: open => {
              core().storage.kv.set(SK, open ? '1' : '0');
            },
            create: () => {
              (app.claudeGuide as (acc: string, o: unknown) => void)(acc, {
                onDone: (s: SubjectEntry) => {
                  landed(acc, s);
                  pick(s);
                },
              });
            },
            explore: () => {
              (app.explore as (acc: string, o: unknown) => void)(acc, {
                onChoose: (s: SubjectEntry) => {
                  landed(acc, s);
                  pick(s);
                },
              });
            },
            importFile: async f => {
              const s = await lib.importPackFile(acc, f);
              if (s) landed(acc, s);
              return s;
            },
            switchProfile: () => {
              close();
              void N.pickAccount({ closable: true }).then(na => {
                N.switchTo(na.id, null);
              });
            },
            close: closable
              ? () => {
                  close();
                  resolve(null);
                }
              : null,
            choose: pick,
            fail: e => {
              N.toast('⚠️ ' + N.errMsg(e), 4000);
            },
          };
          box.append(el);
        },
        { closable },
      );
    });
  }

  /* ---------------- opening a subject: its pack, the translation read, the engine ---------------- */
  async function ensureMath(): Promise<void> {
    if (G().katex && G().renderMathInElement) return;
    const base = G().NOEMA_VENDOR_BASE ?? 'engine/vendor/';
    const load = async (b: string): Promise<void> => {
      await loadCSS(b + 'katex.min.css');
      await loadScript(b + 'katex.min.js');
      await loadScript(b + 'contrib/auto-render.min.js');
    };
    try {
      await load(base + 'katex/');
    } catch {
      await load('https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/').catch((e: unknown) => {
        report(e, 'loader.math', 'warning'); // math rendering unavailable: the formulas stay as text
      });
    }
  }
  let engineBoot: Promise<boolean> | null = null,
    engineScript: Promise<void> | null = null; // engine.js being loaded or loaded (once per page)
  const offSplash = (): void => {
    document.body.classList.remove('noema-booting');
    document.getElementById('noema-splash')?.remove();
  };
  /** Boot the engine on a subject. background: the frame needs the engine's account pages (Me › Profile, AI, Help…) or the
      tutor before any subject was opened: the last subject you studied (else the first) loads quietly, without becoming the
      one you are "in" and without the start-of-day things start() already did. */
  async function openEngine(
    acc: Account,
    subs: readonly SubjectMeta[],
    meta0: SubjectMeta,
    { background = false }: { background?: boolean } = {},
  ): Promise<void> {
    const meta = meta0 as SubjectEntry;
    const C = core() as unknown as {
      contracts: { ready(): Promise<unknown> };
      studyUi: { ready(): Promise<unknown> };
      learning: { migrate(): Promise<unknown> };
    };
    await Promise.all([C.contracts.ready(), C.studyUi.ready()]); // the engine checks content: its checks come with the contracts' validators; the study pages are build/study.js
    KV.subj = meta.id;
    if (!background) N.setCurrent(acc.id, meta.id);
    if (N.migrate.quest(acc.id, meta.id)) await C.learning.migrate(); // Databricks Quest's progress, once its pack is opened (src/composition/shell/migrate.ts)
    N.jset(`noema1:${acc.id}:meta:sessions`, (N.jget<number>(`noema1:${acc.id}:meta:sessions`, 0) || 0) + 1);
    const Cv = G().NoemaConvos;
    if (Cv) {
      await Cv.migrateLegacy(acc.id, subs).catch((e: unknown) => {
        report(e, 'loader.convos.migrate');
      });
      const Cl = G().NoemaCloud;
      if (acc.kind === 'cloud' && Cl)
        await Promise.race([Cl.pullConvos(acc.id), new Promise(r => setTimeout(r, 5000))]).catch((e: unknown) => {
          report(e, 'loader.convos.pull');
        });
      N.preloadedConvos = await Cv.list(acc.id, { subject: meta.id, includeDeleted: false }).catch(() => []);
    }
    let pack: Pack;
    try {
      pack = await lib.getPack(acc.id, meta);
    } catch (e) {
      if (shell.mounted) {
        offSplash();
        shell.noEngine(N.errMsg(e));
        return;
      }
      document.body.append(
        N.el(
          'div',
          { class: 'empty' },
          N.el('div', { class: 'e' }, '⚠️'),
          N.el('p', {}, N.errMsg(e)),
          N.el(
            'button',
            {
              class: 'btn',
              onclick: () => {
                N.switchTo(acc.id, null);
              },
            },
            tr('loader.chooseAnother'),
          ),
        ),
      );
      return;
    }
    const contentLoc = await lib.contentLocale(acc.id, meta, pack); // docs/i18n.md §10
    const own = pack.subject.language || 'en';
    N.pack = pack;
    N.subject = lib.openedSubject(acc.id, pack) as typeof N.subject;
    if (contentLoc) Object.assign(N.subject as Json, { language: contentLoc, sourceLanguage: own }); // the content (and the tutor's replies) in the learner's language
    N.subjectMeta = meta; // where it comes from (origin: library, private, shared, public…), for the subject's ⋮
    try {
      G().NoemaSrcFiles?.wireActivities(acc.id, meta, pack); // h5p@1: each item reads its .h5p file from beside the pack (fetched early)
    } catch (e) {
      report(e, 'loader.activity-files');
    }
    N.node = lib.stepFor(acc.id, meta, pack); // a Roadmap step? (made for it, or 📦 attached to it)
    (N as Json)['glossaryTr'] = contentLoc ? (pack.translations?.[contentLoc]?.glossary ?? null) : null; // the glossary in the language read (docs/GLOSSARY.md)
    const w = G() as unknown as Json;
    w['COURSE'] = contentLoc ? translatedChapters(pack, contentLoc) : pack.chapters;
    w['SOURCES'] = pack.sources ?? { sources: [], chapters: {}, patches: {} };
    const subject = N.subject as Json;
    if (!background) document.title = `${String(subject['title'])} · ${String(N.config['appName'])}`;
    if (!shell.mounted) document.documentElement.lang = (subject['language'] as string | undefined) ?? 'en'; // correct capitals, hyphenation and fonts for the subject's language; in the frame each route sets it
    if (background) N.backgroundEngine = true;
    if ((subject['features'] as Json | undefined)?.['math']) await ensureMath();
    // once per page: engine.js declares top-level constants, so a second copy would throw (a route that asks for the engine
    // while the subject's own engine is still loading waits for that one: Noema.ensureEngine)
    await (engineScript ??= loadScript((G().NOEMA_ENGINE_BASE ?? 'engine/') + 'engine.js').catch((e: unknown) => {
      engineScript = null; // a failed load may be tried again
      throw e;
    }));
    offSplash();
    if (background) return;
    G().NoemaReact?.dayStart(acc.id);
    N.autoBackup.start(acc.id).catch((e: unknown) => {
      report(e, 'loader.autobackup');
    });
  }
  /** The frame asks for an engine when none is open (see openEngine). Resolves true once it is there. */
  function ensureEngine(): Promise<boolean> {
    if (shell.engine) return Promise.resolve(true);
    if (engineScript)
      return engineScript.then(
        () => !!shell.engine,
        () => false,
      ); // the subject's engine is already on its way
    return (engineBoot ??= (async () => {
      const a = N.account;
      if (!a) return false;
      const subs = await lib.subjectsFor(a.id);
      if (!subs.length) return false;
      const last = shell.recent().find(r => subs.some(s => s.id === r.subj));
      const meta = subs.find(s => s.id === last?.subj) ?? subs[0];
      if (!meta) return false;
      await openEngine(a, subs, meta, { background: true });
      return !!shell.engine;
    })()
      .catch((e: unknown) => {
        report(e, 'loader.engine');
        return false;
      })
      .finally(() => {
        engineBoot = null;
      }));
  }

  /* ---------------- this account's subjects, as the frame's pages read them ---------------- */
  let subjCache: SubjectEntry[] | null = null;
  const subjects = async (force = false): Promise<SubjectEntry[]> => {
    if (!subjCache || force) subjCache = await lib.subjectsFor(acc0()).catch(() => []);
    return subjCache;
  };
  const dropSubjects = (): void => {
    subjCache = null;
  };
  /** the subjects whose device copy is known to be the account's file (a restore point needs no copy of those) */
  const confirmedCopies = (acc: string): Promise<Set<string>> => lib.cache.confirmedCopies(acc);
  /** the device said it is full: the older half of this account's copies of cloud subjects leave (never the open one) */
  const freeDeviceSpace = (): Promise<number> => {
    const acc = acc0();
    return acc ? lib.cache.freeSpace(acc, G().SUBJ?.id ?? null) : Promise.resolve(0);
  };

  /* ---------------- the frame's pages ---------------- */
  const open = (id: string, hash?: string): void => {
    shell.open(id, hash);
  };
  const settings = (): Json => N.jget<Json | null>(accountRecordKey(acc0(), 'settings'), {}) ?? {};
  const XL = (k: string): string => I()?.t('engine.xapi.' + k, null, settings()['lang']) ?? k;
  /** a subject's ⋮ › the learning record (xAPI, from the learning log) or the course package for an LMS (cmi5) — the same
      files as the subject's own ⋮ in the engine (src/features/study/application/learning-record.ts) */
  const recordDeps: RecordDeps = {
    writer: () => G().NoemaXAPI ?? null,
    attempts: s => (core().learning as unknown as { xapi(s: string): Promise<{ attempts: unknown; answers: unknown }> }).xapi(s),
    get site() {
      return N.config['siteUrl'] as string | undefined;
    },
    now: () => Date.now(),
  };
  async function exportRecord(s: SubjectEntry, kind: 'xapi' | 'cmi5'): Promise<void> {
    try {
      const p = await lib.loadSubject(acc0(), s.id),
        subj = { ...p.subject, id: s.id, title: p.subject.title ?? s.title },
        chapters = p.chapters;
      const f =
        kind === 'cmi5'
          ? await cmi5Package(recordDeps, { id: s.id, pack: subj, chapters })
          : await xapiRecord(recordDeps, { id: s.id, pack: subj, chapters, account: acc0() });
      if (!f) {
        N.toast(XL('none'), 3500);
        return;
      }
      saveBlob(f.name, f.blob);
      N.toast('⬇️ ' + f.name, 3000); // i18n-ignore (a file name)
    } catch (e) {
      N.toast('⚠️ ' + (I()?.err(e) ?? (e as Error).message), 4000);
    }
  }
  function subjectMenu(s: SubjectEntry, refresh: () => void, { hide = false }: { hide?: boolean } = {}): readonly MenuEntry[] {
    const own = s.origin !== 'library',
      hiddenNow = ((settings()['hiddenSubjects'] as string[] | undefined) ?? []).includes(s.id),
      cm = CM(),
      attach = cm?.attachDialog?.bind(cm);
    return [
      {
        label: L('study'),
        icon: 'play',
        run: () => {
          open(s.id);
        },
      },
      attach
        ? {
            label: L('putOnMap'),
            sub: L('putOnMapSub'),
            icon: 'map',
            run: () => {
              attach(acc0(), { subject: s, onDone: refresh });
            },
          }
        : null,
      {
        label: L('editSubject'),
        sub: L('editSubjectSub'),
        icon: 'edit',
        run: () => {
          editSubject(acc0(), s, { onChange: refresh });
        },
      },
      own ? { label: L('shareSubject'), sub: L('shareSubjectSub'), icon: 'share', run: () => shareDialog(acc0(), s) } : null,
      {
        label: L('exportPackage'),
        sub: L('exportPackageSub'),
        icon: 'download',
        run: async () => {
          try {
            await lib.exportPackage(acc0(), await lib.loadSubject(acc0(), s.id));
          } catch (e) {
            N.toast((e as Error).message, 4000);
          }
        },
      },
      G().NoemaXAPI ? { label: XL('export'), sub: XL('exportSub'), icon: 'download', run: () => exportRecord(s, 'xapi') } : null,
      G().NoemaXAPI ? { label: XL('cmi5'), sub: XL('cmi5Sub'), icon: 'download', run: () => exportRecord(s, 'cmi5') } : null,
      hide
        ? {
            label: L(hiddenNow ? 'subjShow' : 'subjHide'),
            icon: 'eye',
            run: () => {
              const l = new Set((settings()['hiddenSubjects'] as string[] | undefined) ?? []);
              if (hiddenNow) l.delete(s.id);
              else l.add(s.id);
              G().NoemaThemes?.putSettings({ hiddenSubjects: [...l] });
              dropSubjects();
              refresh();
            },
          }
        : null,
    ];
  }
  function landedOpen(s: { id: string; title?: string } | null): void {
    if (!s) return;
    dropSubjects();
    N.toast(L('onShelfNow', { title: s.title || s.id }), 5000);
    open(s.id);
  }
  function importFile(): void {
    const inp = Object.assign(document.createElement('input'), { type: 'file', accept: '.zip,.json,.noemapack' });
    inp.style.display = 'none';
    inp.addEventListener('change', () => {
      const f = inp.files?.[0];
      inp.remove();
      if (!f) return;
      lib.importPackFile(acc0(), f).then(landedOpen, (e: unknown) => {
        N.toast((e as Error).message, 4000);
      });
    });
    document.body.append(inp);
    inp.click();
  }
  const isLang = (s: SubjectEntry): boolean => shell.isLang(s);
  const createWithClaude = (): void => {
    (N['claudeGuide'] as ((o: unknown) => void) | undefined)?.({
      onDone: (s: SubjectEntry) => {
        landedOpen(s);
      },
    });
  };
  /* the Shelf: subjects that teach no step of any Roadmap */
  shell.registerPage('shelf', () => {
    const el = document.createElement('noema-shelf-page');
    el.ctx = shell.ctx();
    el.port = {
      kit,
      look,
      load: async () => (await lib.shelf(acc0()).catch(() => [])).filter(s => !isLang(s)),
      hiddenCount: async () => (await subjects(true)).filter(s => s.hidden).length,
      open,
      go: h => {
        shell.go(h);
      },
      menu: (s, refresh) => subjectMenu(s, refresh),
    };
    shell.screen(
      {
        tab: 'learn',
        crumbs: [[L('knowledge'), '#/learn'], [L('shelf')]],
        back: '#/learn',
        corner: true,
        menu: [
          {
            label: L('fromSources'),
            sub: L('fromSourcesSub'),
            icon: 'upload',
            run: () => (N['fromSources'] as ((a: string) => void) | undefined)?.(acc0()),
          },
          { label: L('importFile'), sub: L('importFileSub'), icon: 'upload', run: importFile },
          { label: L('createClaude'), sub: L('createClaudeSub'), icon: 'spark', run: createWithClaude },
          { label: L('exploreShared'), icon: 'globe', href: '#/explore/subjects' },
          {
            label: L('allSubjects'),
            sub: L('allSubjectsSub'),
            icon: 'book',
            run: () => void (N['openSubjectPicker'] as (() => Promise<void>) | undefined)?.(),
          },
        ],
      },
      el,
    );
  });
  /* My subjects: grouped by Roadmap › station › chapter, every group folded until opened */
  shell.registerPage('subjects', () => {
    const el = document.createElement('noema-subjects-page');
    el.ctx = shell.ctx();
    el.port = {
      kit,
      look,
      load: () => subjects(true),
      roadmaps: (): TreeRoadmaps | null => {
        const C = CU();
        return C
          ? {
              list: () => C.list(acc0()),
              order: c => C.order?.(c) ?? [],
              title: c => C.shownTitle?.(c) ?? '',
              node: (c, id) => C.shownNode?.(c, id) ?? null,
            }
          : null;
      },
      hidden: () => (settings()['hiddenSubjects'] as string[] | undefined) ?? [],
      read: sid => Object.keys(core().learning.progressOf(acc0(), sid)?.read ?? {}),
      open,
      go: h => {
        shell.go(h);
      },
      create: createWithClaude,
      importFile,
      menu: (s, refresh) => subjectMenu(s, refresh, { hide: true }),
    };
    shell.screen({ tab: 'me', crumbs: [[L('mySubjects')]], corner: true }, el);
  });

  /* ---------------- what the other areas and the engine call ---------------- */
  const area: LibraryArea = { library: lib, subjects, dropSubjects, landedOpen, importFile, subjectMenu, look, kit };
  const getPack = (acc: string, meta: SubjectEntry): Promise<Pack> => lib.getPack(acc, meta);
  Object.assign(APP, {
    countPack: lib.countPack,
    embedWebPictures: (acc: string, p: Pack, o?: { wait?: number }) => lib.embedWebPictures(acc, p, o),
    exportPackage: (acc: string, p: Pack) => lib.exportPackage(acc, p),
    getPack,
    inlineTranslations: (acc: string, meta: SubjectEntry | null, p: Pack) => lib.inlineTranslations(acc, meta, p),
    langTag: langTagOf,
    loadCSS,
    loadScript,
    localizedSubject: (s: Json) => localizedSubject(s, deps.words.locale()),
    storeTranslations: (acc: string, p: Pack) => lib.storeTranslations(acc, p),
    subjectsFor: (acc: string, o?: { system?: boolean }) => lib.subjectsFor(acc, o),
    subjects,
    dropSubjects,
    keepCopy: (acc: string, id: string, v: unknown, part?: string, o?: { fromCloud?: boolean }) => lib.cache.keepCopy(acc, id, v, part, o),
    markCopy: (acc: string, id: string, part: string, ok: boolean) => lib.cache.markCopy(acc, id, part, ok),
    forgetFetched: (acc: string, id: string) => {
      lib.forgetFetched(acc, id);
    },
    confirmedCopies,
    freeDeviceSpace,
    importFile,
    landedOpen,
    subjectPct,
    isCloudAcc,
  });
  Object.assign(N, {
    subjectsFor: (acc: string, o?: { system?: boolean }) => lib.subjectsFor(acc, o),
    pickSubject,
    shelf: (acc: string) => lib.shelf(acc),
    loadSubject: (acc: string, id: string) => lib.loadSubject(acc, id),
    stepOf: (acc: string, meta: SubjectEntry, pack: Pack | null) => lib.stepFor(acc, meta, pack),
    importedPacks: (acc: string) => lib.importedPacks(acc),
    importPackFile: (acc: string, f: Blob) => lib.importPackFile(acc, f),
    exportPackage: (acc: string, p: Pack) => lib.exportPackage(acc, p),
    langTag: langTagOf,
    localizedSubject: (s: Json) => localizedSubject(s, deps.words.locale()),
    openShelf: (acc?: string) => {
      openShelf(acc || acc0());
    },
    editSubject: (s: SubjectEntry, o?: { onChange?: () => void }) => {
      editSubject(acc0(), s, o);
    },
    deleteSubject: (s: SubjectEntry) => lib.deleteSubject(acc0(), s),
    unlinkFromStep: (acc: string, id: string, step?: { roadmap: string; node: string | null }) => {
      lib.unlinkFromStep(acc, id, step);
    },
    setHidden: (id: string, h: boolean) => {
      lib.setHidden(acc0(), id, h);
    },
    getPackById: (acc: string, id: string) => getPack(acc, { id, origin: 'imported' }),
    inlineTranslations: (acc: string, pack: Pack) => lib.inlineTranslations(acc, null, pack),
    bridgeTag: (s: SubjectEntry) => bridgeTag(s),
    async openSubjectPicker(): Promise<void> {
      const a = acc0(),
        framed = N.config['shell'] !== false;
      const s = await pickSubject(a, { closable: true });
      if (s?.kind === 'language' && framed && shell.mounted) {
        shell.go('#/lang/' + encodeURIComponent(String(s['courseId'])));
        return;
      }
      if (s && s.id !== N.subject?.id) N.switchTo(a, s.id, framed ? '#/subject' : '');
      else if (s && framed) shell.go('#/subject');
    },
    ensureEngine,
  });
  N.boot.openEngine = openEngine;
  return area;
}

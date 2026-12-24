/**
 * Sharing and Explore in the app (docs/SHARING.md): the 🔔 list (shares and invitations, the updates that wait, the news
 * kept here: src/features/community/application/notes.ts), 🌍 Explore's public subjects (explore.ts), a subject shared or
 * published, and the frame's pages of the community screens (🔎 #/search · 🗄️ #/vault · 👥 #/people #/chat #/group #/join ·
 * 🧭 #/explore · 📚 #/indexed-sources · 🔖 #/bookmarks · ⚑ #/admin/reports · #/profile #/u/<id>: NoemaCore.community draws
 * them) and Discover (#/discover). It publishes on window.Noema (and Noema.app) what the other areas call, with the names and
 * arguments they always had. The one place sharing meets the globals (engine/cloud.js, NoemaCurShare, srcfiles.js).
 */
import { roadmapDialogs, roadmapLogic } from './roadmaps-logic.ts';
import { isCloudAccount } from '../ports/auth.ts';
import { createExplore, type ExploreItem, type KnownSubject } from '../features/community/application/explore.ts';
import { createNotes, createSubjectUpdates } from '../features/community/application/notes.ts';
import type { CommunityDeps, Note, PublicListRow, SharedRoadmaps } from '../features/community/application/ports.ts';
import type { PublicCard, PublicRow } from '../features/community/domain/updates.ts';
import { NoemaDiscover } from '../features/community/ui/discover.ts';
import { localizedSubject } from '../features/library/domain/locale.ts';
import { packInfo } from '../features/library/domain/pack-info.ts';
import type { Pack, SubjectEntry } from '../features/library/domain/model.ts';
import type { AreaShell, LibraryArea, LibraryNoema } from './library-area.ts';
import { KEPT } from './shell/host.ts';
import { phase2 } from './shell/learning.ts';
import type { NoemaCoreBridge } from './bridge.ts';

export const COMMUNITY_AREA_ELEMENTS = { 'noema-discover': NoemaDiscover } as const;
declare global {
  interface HTMLElementTagNameMap {
    'noema-discover': NoemaDiscover;
  }
}
export function defineCommunityArea(registry: CustomElementRegistry = customElements): void {
  for (const [tag, cls] of Object.entries(COMMUNITY_AREA_ELEMENTS)) if (!registry.get(tag)) registry.define(tag, cls);
}

type Json = Record<string, unknown>;
/** What sharing uses of the older globals. */
interface Globals {
  NoemaCloud?: {
    session(): { user: { id: string } } | null;
    incomingShares(): Promise<Note[] | null>;
    downloadShared(id: string): Promise<unknown>;
    answerShare(id: string, yes: boolean): Promise<unknown>;
    listPublic(): Promise<PublicListRow[] | null>;
    publicRows(ids: string[]): Promise<PublicRow[] | null>;
    publicPackUrl(owner: string, id: string): string;
  };
  NoemaCurShare?: {
    invites(): Promise<Note[] | null>;
    updates?(acc: string): Note[];
    onChange?(f: () => void): void;
    join(acc: string, cid: string): Promise<{ id: string; title?: string; goal?: string }>;
    decline(cid: string): Promise<unknown>;
    takeChanges(acc: string, cid: string, ids: string[]): Promise<unknown>;
    download(acc: string, cid: string, nid: string): Promise<unknown>;
    keepStep(acc: string, cid: string, nid: string): void;
  };
  NoemaCurriculum?: {
    stepsOf?(
      acc: string,
      subject: string,
    ): { c: { nodes: Record<string, { pack?: { assigned?: boolean } | null } | undefined> }; nid: string }[];
    domainOf?(s: { group?: string | undefined; title?: string | undefined; description?: string | undefined }): string;
  };
  NoemaCurMap?: { create(acc: string | null): void; importMap(acc: string | null): void };
  NoemaSrcFiles?: { attachShared(acc: string, p: unknown, bucket: string): Promise<{ failed: string[] }> };
  NoemaShell?: { lessonUpdates?: { bell?(acc: string): Note[]; review(r: unknown): void; decline(r: unknown): Promise<unknown> } };
  NoemaThemes?: { world(): string };
  NoemaI18n?: { t(k: string): string; chain?(t: string): string[]; lang(p?: unknown): string };
  NoemaCore: NoemaCoreBridge & { community?: CommunityScreens };
}
/** the community screens (NoemaCore.community, src/composition/community-app.ts) */
interface CommunityScreens {
  mount(el: HTMLElement, hash: string, onChrome: (c: ScreenChrome) => void): Promise<HTMLElement | null>;
  notes: {
    row(el: HTMLElement, item: Note, o: { onAccepted?: (s: Json) => void }): Promise<void>;
    clear(el: HTMLElement): Promise<void>;
    bar(el: HTMLElement): Promise<void>;
  };
  explore(kind: string): Promise<void>;
  share(s: unknown): Promise<void>;
}
interface ScreenChrome {
  readonly tab?: string | null;
  readonly crumbs?: readonly { label: string; href?: string | null }[];
  readonly back?: string | null;
  readonly menu?: readonly unknown[] | null;
}
type ScreenEl = HTMLElement & { screenChrome?: () => ScreenChrome; shownHash?: string };

export function installCommunity(win: Window, N: LibraryNoema, shell: AreaShell, lib: LibraryArea): void {
  const G = (): Globals => win as unknown as Globals;
  const core = () => phase2(G().NoemaCore);
  const APP = (N.app ??= {});
  const acc0 = (): string => N.account?.id ?? N.kv.acc ?? '';
  const tr = (k: string, p?: Readonly<Record<string, unknown>>): string => N.tr(k, p ?? null);
  const L = (k: string, v?: Record<string, unknown>): string => shell.L(k, v);
  const isCloudAcc = (acc: string): boolean => {
    const s = G().NoemaCloud?.session();
    return isCloudAccount(acc, s?.user);
  };
  const cloud = (): NonNullable<Globals['NoemaCloud']> => {
    const c = G().NoemaCloud;
    if (!c) throw new Error('no cloud on this page');
    return c;
  };
  const CS = (): CommunityScreens | null => G().NoemaCore.community ?? null;
  const registry = (): readonly SubjectEntry[] => (N.registry as { subjects?: SubjectEntry[] }).subjects ?? [];
  const locale = () => {
    const ui = G().NoemaI18n?.lang(N.uiPref()) ?? 'en';
    return { ui, chain: G().NoemaI18n?.chain?.(ui) ?? [ui] };
  };
  const json = (k: string): unknown => {
    const s = N.kv.get(k);
    if (s == null) return null;
    try {
      return JSON.parse(s) as unknown;
    } catch {
      return null; // a card that is no JSON reads as missing
    }
  };
  const publicPack = async (owner: string, id: string): Promise<unknown> => {
    const r = await fetch(cloud().publicPackUrl(owner, id));
    if (!r.ok) throw new Error(tr('loader.explore.downloadFailed', { status: r.status }));
    return r.json();
  };
  const sharedRoadmaps = (): SharedRoadmaps | null => {
    const S = roadmapLogic<Globals['NoemaCurShare']>(win, 'share');
    if (!S) return null;
    return {
      invites: () => S.invites(),
      updates: acc => S.updates?.(acc) ?? [],
      onChange: f => S.onChange?.(f),
      join: (acc, c) => S.join(acc, c),
      decline: c => S.decline(c),
      takeChanges: (acc, c, ids) => S.takeChanges(acc, c, [...ids]),
      reviewChanges: (acc, c, onDone) =>
        (APP['reviewChanges'] as ((a: string, c: string, o: unknown) => Promise<unknown>) | undefined)?.(acc, c, { onDone }) ??
        Promise.resolve(),
      download: (acc, c, n) => S.download(acc, c, n),
      keepStep: (acc, c, n) => {
        S.keepStep(acc, c, n);
      },
      assignedSteps: (acc, id) =>
        (roadmapLogic<Globals['NoemaCurriculum']>(win, 'curriculum')?.stepsOf?.(acc, id) ?? []).filter(
          x => x.c.nodes[x.nid]?.pack?.assigned,
        ).length,
    };
  };
  const deps: CommunityDeps = {
    cloud: {
      isAccount: isCloudAcc,
      available: () => !!G().NoemaCloud && !!N.config['supabaseUrl'],
      incomingShares: () => cloud().incomingShares(),
      downloadShared: id => cloud().downloadShared(id),
      answerShare: (id, yes) => cloud().answerShare(id, yes),
      listPublic: () => cloud().listPublic(),
      publicRows: ids => cloud().publicRows([...ids]),
      publicPack,
    },
    sharedRoadmaps,
    lessonUpdates: () => {
      const U = G().NoemaShell?.lessonUpdates;
      return U
        ? {
            bell: acc => U.bell?.(acc) ?? [],
            review: r => {
              U.review(r);
            },
            decline: r => U.decline(r),
          }
        : null;
    },
    news: acc => N.notices.list(acc) as unknown as Note[],
    library: {
      importPack: (acc, p, extra) => lib.library.importPack(acc, p, extra),
      attachSharedFiles: async (acc, p, bucket) => {
        const f = (p as { _sharedFiles?: Json })._sharedFiles,
          SF = G().NoemaSrcFiles;
        if (!f || !Object.keys(f).length || !SF) return null;
        N.toast('📎 ' + tr('loader.files.getting', { n: Object.keys(f).length }), 2500);
        return (await SF.attachShared(acc, { ...(p as Json), sharedFiles: f }, bucket)).failed;
      },
      publicCards: acc =>
        core()
          .storage.kv.keys(`noema1:${acc}:a:packmeta:`)
          .map(k => json(k) as PublicCard | null),
      keepMine: (acc, subject, mark) => {
        const k = N.kv.accountKey('packmeta:' + subject, acc),
          m = json(k) as Json | null;
        if (m) N.kv.set(k, JSON.stringify({ ...m, publicSkip: mark }));
      },
      takenId: id => registry().some(x => x.id === id),
    },
    t: (k, p) => tr(k, p),
    slug: s => N.slugify(s),
    toast: (t, ms) => {
      N.toast(t, ms);
    },
    report: (e, where, severity = 'warning') => {
      core().errors.report(e, { where, severity });
    },
    now: () => new Date().toISOString(),
    every: (ms, f) => {
      const t = setInterval(f, ms);
      return () => {
        clearInterval(t);
      };
    },
    onVisible: f => {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') f();
      });
    },
  };
  const updates = createSubjectUpdates(deps);
  const Notes = createNotes(deps, updates);
  const explore = createExplore({
    ...deps,
    librarySubjects: () => registry().map(s => localizedSubject(s, locale()) as KnownSubject),
    subjectsOf: acc => lib.library.subjectsFor(acc),
    localize: r => {
      const x = localizedSubject(Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined)), locale()) as {
        title?: string;
        description?: string;
        contentLang?: string;
      };
      return x;
    },
    domainOf: s => roadmapLogic<Globals['NoemaCurriculum']>(win, 'curriculum')?.domainOf?.(s) ?? 'other',
    cloudWaitMs: 6000,
    timeout: ms =>
      new Promise((_, rej) =>
        setTimeout(() => {
          rej(new Error(`the cloud did not answer in ${String(ms / 1000)} s`));
        }, ms),
      ),
  });

  /** 🧭 Explore (#/explore/subjects: src/features/sharing/ui/explore.ts). onChoose: who takes the subject studied from there
      (the subject picker's Explore), else it opens */
  let chooseNext: ((s: unknown) => unknown) | null = null;
  function exploreOpen(_acc: string, { onChoose }: { onChoose?: (s: unknown) => unknown } = {}): void {
    chooseNext = onChoose ?? null;
    document.querySelectorAll('.noema-overlay').forEach(o => {
      o.remove(); // the picker it was opened from steps aside
    });
    if (shell.mounted) location.hash = '#/explore/subjects';
    else void CS()?.explore('subjects'); // the classic screens: in a dialog
  }
  /** study a public subject (Explore's row, a person's page): downloaded the first time, then opened */
  async function studyPublic(x: ExploreItem): Promise<unknown> {
    const { study } = await explore.publicSubjects(acc0());
    const choose =
      chooseNext ??
      ((s: unknown) => {
        const id = (s as { id: string }).id;
        if (shell.mounted) shell.open(id);
        else N.switchTo(acc0(), id);
      });
    chooseNext = null;
    return study(x, choose);
  }
  /** 🔗 the share dialog of a subject (src/features/sharing/ui/share.ts) */
  const shareDialog = (_acc: string, s: unknown): Promise<void> | undefined => CS()?.share(s);
  /** 🔔 one of the bell's sharing rows (src/features/sharing/ui/notes.ts), drawn into the box once the screens are there */
  function shareRow(sh: Note, { onAccepted }: { onAccepted?: (s: Json) => void } = {}): HTMLElement {
    const box = document.createElement('div');
    box.className = 'nx-reqwrap';
    CS()
      ?.notes.row(box, sh, onAccepted ? { onAccepted } : {})
      .catch((e: unknown) => {
        core().errors.report(e, { where: 'loader.notes.row', severity: 'error' });
      });
    return box;
  }
  /** 🔔 "Clear all" under the bell's list, when news waits there (null otherwise) */
  function noticesClear(list: readonly Note[]): HTMLElement | null {
    if (!list.some(x => x.kind === 'notice')) return null;
    const box = document.createElement('div');
    CS()
      ?.notes.clear(box)
      .catch((e: unknown) => {
        core().errors.report(e, { where: 'loader.notes.clear', severity: 'error' });
      });
    return box;
  }
  const importPack = (acc: string, p: unknown, extra?: Json) => lib.library.importPack(acc, p, extra);
  const fmtWhen = (d: unknown): string => {
    const O: Intl.DateTimeFormatOptions = {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    };
    const I = (win as unknown as { NoemaI18n?: { fmt: { date(d: unknown, o: unknown): string } } }).NoemaI18n;
    return I ? I.fmt.date(d, O) : new Date(d as string).toLocaleString();
  };

  Object.assign(APP, { Notes, explore: exploreOpen, fmtWhen, importPack, isCloudAcc, shareDialog, shareRow });
  N.notices.onChange(() => Notes.local()); // 🔔 news kept on this device joins the bell's list
  Object.assign(N, {
    importPack,
    explore: () => {
      exploreOpen(acc0());
    },
    publicSubjects: () => explore.publicSubjects(acc0()),
    studyPublic,
    share: (s: unknown) => shareDialog(acc0(), s),
    notes: Notes,
    shareRow,
    noticesClear,
    packInfo: (p: Pack, acc: string) => packInfo(p, (N.getAccount(acc) as { name?: string } | null)?.name ?? ''),
  });
  const boot = N.boot,
    started = boot.started?.bind(boot);
  boot.started = acc => {
    started?.(acc);
    Notes.start(acc.id);
  };

  /* ---------- the community screens (NoemaCore.community: Lit on the UI kit, build/community.js) ----------
     drawn into the page; their tab, crumbs, ← and ⋮ told to the frame as they change */
  const communityChrome = (c: ScreenChrome): void => {
    shell.chrome({
      tab: c.tab ?? null,
      crumbs: (c.crumbs ?? []).map(x => [x.label, x.href ?? null] as const),
      back: c.back ?? null,
      menu: c.menu?.length ? (c.menu.map(it => (it === '-' ? '-' : { ...(it as Json) })) as never) : null,
    });
  };
  function communityPage(tab: string | null, title: string): unknown {
    const at = location.hash,
      was = shell.main.querySelector<ScreenEl>(':scope > .ns-community')?.firstElementChild as ScreenEl | null | undefined;
    // the same address drawn again (the frame redraws on a theme or a world that arrives late): the screen stays as it is
    if (was?.screenChrome && was.shownHash === at) {
      communityChrome(was.screenChrome());
      return KEPT;
    }
    const v = shell.page({ tab, crumbs: [[title]] });
    v.classList.add('ns-community');
    CS()
      ?.mount(v, at, c => {
        if (v.isConnected) communityChrome(c);
      })
      .catch((e: unknown) => {
        core().errors.report(e, { where: 'community.mount', severity: 'error' });
        if (v.isConnected) {
          const p = document.createElement('p');
          p.textContent = e instanceof Error ? e.message : String(e);
          v.replaceChildren(p);
        }
      });
    return null;
  }
  const RL = (k: string): string => G().NoemaI18n?.t('engine.ragLibrary.' + k) ?? k;
  const pages: Record<string, (args: readonly string[]) => unknown> = {
    search: () => communityPage(null, L('sr_search')),
    vault: () => communityPage('vault', L('vault')),
    explore: ([kind]) => communityPage('discover', L(kind === 'subjects' ? 'exploreShared' : 'exploreRoadmaps')),
    // 📚 the indexed study sources (docs/RAG.md §7): src/features/rag/ui
    'indexed-sources': () => communityPage('discover', RL('title')),
    // 🔖 the bookmarks (docs/BOOKMARKS.md): src/features/bookmarks/ui
    bookmarks: () => communityPage(null, L('bm_title')),
    // 🛠️ the admins' pages (#/admin/reports[/<id>]): src/features/reports/ui
    admin: ([what]) => {
      if (what !== 'reports' || !CS()) {
        location.replace('#/');
        return null;
      }
      return communityPage(null, G().NoemaI18n?.t('report.adminTitle') ?? 'Reports');
    },
    // the page others see: mine (#/profile) and somebody's (#/u/<id>): src/features/social/ui/profile.ts, docs/PROFILE.md
    profile: () => communityPage('me', L('me')),
    u: () => communityPage(null, L('me')),
    /* Discover: everything that adds something new */
    discover: () => {
      const el = document.createElement('noema-discover');
      el.ctx = shell.ctx();
      el.port = {
        world: () => G().NoemaThemes?.world() ?? 'know',
        newLanguage: !!(shell.WORLDS['lang'] as { create?: () => void } | undefined)?.create,
        go: h => {
          shell.go(h);
        },
        fromSources: () => (N['fromSources'] as ((a: string) => void) | undefined)?.(acc0()),
        newRoadmap: () => roadmapDialogs<Globals['NoemaCurMap']>(win)?.create(acc0()),
        createWithClaude: () =>
          (N['claudeGuide'] as ((o: unknown) => void) | undefined)?.({
            onDone: (s: { id: string; title?: string }) => {
              lib.landedOpen(s);
            },
          }),
        createLanguage: () => (shell.WORLDS['lang'] as { create?: () => void } | undefined)?.create?.(),
        importFile: () => {
          lib.importFile();
        },
        importMap: () => roadmapDialogs<Globals['NoemaCurMap']>(win)?.importMap(acc0()),
        claudeApp: () => (N['claudeSetupView'] as ((a: string, o: unknown) => void) | undefined)?.(acc0(), { open: 'B' }),
        rag: RL,
      };
      shell.screen({ tab: 'discover', crumbs: [[L('discover')]], corner: true }, el);
    },
  };
  for (const k of ['people', 'chat', 'group', 'join']) pages[k] = () => communityPage('people', L('people'));
  for (const [k, f] of Object.entries(pages)) shell.registerPage(k, f);

  /* ---------- 🔔 the banner under the top bar (src/features/sharing/ui/bar.ts): drawn once a share or an update waits ---------- */
  shell.whenMounted(() => {
    Notes.on(list => {
      if (list.some(x => x.kind !== 'notice'))
        CS()
          ?.notes.bar(shell.share)
          .catch((e: unknown) => {
            core().errors.report(e, { where: 'community.sharebar', severity: 'warning' });
          });
    });
  });
}

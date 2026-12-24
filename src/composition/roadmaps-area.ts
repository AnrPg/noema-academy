/**
 * 🧭 The Roadmaps and ✨ Claude area of the app (it was engine/app/roadmaps.js): it mounts the Roadmap screens of
 * src/features/roadmaps/ui and answers what they ask of each other.
 *
 *   · Knowledge (#/learn: the library, the saved searches below) and a Roadmap's map (#/map/<id>/<step>) as pages of the
 *     frame; on the classic screens (config.shell false) the same screens as full-screen overlays.
 *   · What a screen asks of another one (a new Roadmap, editing a step, opening a subject …) is answered with the dialogs of
 *     NoemaShell.roadmaps (window.NoemaCurMap) and the Roadmap logic (NoemaCurriculum, NoemaCurShare, NoemaCurJobs), read at
 *     every call: those globals are the aliases of NoemaCore.roadmaps (typed code in src/features/roadmaps).
 *   · ✨ Create with Claude, ❓ Set up Claude, and the connector's OAuth consent page (?authorization_id=…), over the Claude
 *     port (claude-ui.ts).
 *
 * What other code calls stays on window.Noema: Noema.curricula(), Noema.curriculumMap(id, step, { app, settings }),
 * Noema.fromSources(acc, { files }), Noema.claudeGuide(opts), Noema.claudeSetupView(acc, { open }), Noema.app.claudeGuide
 * (acc, opts), Noema.app.reviewChanges(acc, id, { onDone }), Noema.boot.connectClaude(id); and Noema.boot.started starts the
 * Roadmap generator and the Claude app's jobs.
 */
import { consentPlan } from '../features/roadmaps/application/claude-guide.ts';
import { shortTitle } from '../features/roadmaps/domain/claude-guide.ts';
import {
  NoemaClaudeGuide,
  NoemaClaudeSetup,
  NoemaOauthConsent,
  NoemaOauthFail,
  NoemaOauthSignIn,
  NoemaOverlayFoot,
  NoemaRoadmapOverlayBar,
  NoemaRoadmapPublic,
  NoemaRoadmapReview,
  NoemaRoadmapShare,
  type ClaudeGuidePort,
  type GuideOptions,
  type NoemaRoadmapMap,
} from '../features/roadmaps/ui/index.ts';
import type { ErrorReporter } from '../ports/error-reporter.ts';
import type { I18n } from '../ports/i18n.ts';
import type { Clock } from '../ports/clock.ts';
import { claudeUiPort, type ClaudeHostNoema } from './claude-ui.ts';
import type { MenuEntry } from './shell/dom.ts';
import type { Host } from './shell/host.ts';
import type { Account } from './shell/kv.ts';
import { community, type AreaBoot } from './shell/legacy.ts';

/* ---------------- what the area uses of the Roadmap logic (engine/*.js globals, read at call time) ---------------- */

interface Step {
  readonly title?: string;
  readonly pack?: { readonly id?: string; readonly title?: string } | null;
  readonly groupPlan?: unknown;
  readonly replan?: unknown;
}
interface Roadmap {
  readonly id: string;
  readonly title?: string;
  readonly goal?: string;
  readonly status?: string;
  readonly provider?: string;
  readonly shared?: { readonly ended?: unknown } | null;
  readonly nodes: Readonly<Record<string, Step | undefined>>;
  readonly remote?: Readonly<Record<string, { readonly by?: string } | undefined>> | null;
}
interface Work {
  readonly toPlan: readonly unknown[];
  readonly steps: readonly unknown[];
  readonly graph: unknown;
  readonly done: boolean;
}
type Done = (id: string | null) => void;
interface Globals {
  NoemaCurriculum?: {
    get(acc: string | null, id: string): Roadmap | null;
    shownTitle(c: Roadmap): string;
    Edit: { detach(acc: string | null, cid: string, nid: string): { error?: unknown } };
    Gen: { start(acc: string | null): void };
  };
  NoemaCurMap?: {
    create(acc: string | null): void;
    importMap(acc: string | null): void;
    progress(acc: string | null, c: Roadmap, o?: { start?: boolean }): void;
    editStep(acc: string | null, cid: string, nid: string | null, o: { mode: string; onDone: Done }): void;
    attachDialog(acc: string | null, o: { cid: string; nid: string }): void;
    replanNow(acc: string | null, cid: string, nid: string): void;
    stepSources(acc: string | null, cid: string, nid: string): void;
    attachMany(acc: string | null, cid: string): void;
    planNow(acc: string | null, cid: string): void;
    setupClaude(acc: string | null): void;
    settings(acc: string | null, cid: string, o: { onGone: () => void }): void;
    exportMap(acc: string | null, cid: string): void;
  };
  NoemaCurShare?: {
    isMember(c: Roadmap): boolean;
    refresh(acc: string | null, cid: string): Promise<unknown>;
    prefetch(acc: string | null, cid: string): Promise<unknown>;
    removeStep(acc: string | null, cid: string, nid: string): Promise<unknown>;
  };
  NoemaCurJobs?: {
    App: { start(acc: string | null): void };
    work(c: Roadmap): Work;
    message(c: Roadmap, o: { count: number }): string;
    growMessage(c: Roadmap): string;
  };
  NoemaLLM?: { pick(acc: string | null, provider: string | undefined): string | null };
}

/** What the area uses of window.Noema (the shell's core, the library's parts). */
export interface RoadmapsNoema extends ClaudeHostNoema {
  account: Account | null;
  readonly kv: ClaudeHostNoema['kv'] & { readonly acc: string | null };
  readonly boot: AreaBoot;
  app?: (NonNullable<ClaudeHostNoema['app']> & Record<string, unknown>) | undefined;
  overlay(build: (box: HTMLElement, close: () => void) => void, o?: { closable?: boolean }): () => void;
  switchTo(acc: string, subj: string | null, hash?: string): void;
  brandHead(title: string, sub?: string | null): HTMLElement;
  openShelf?: ((acc: string | null) => void) | undefined;
}
/** what the area publishes on window.Noema */
export interface RoadmapsPublished {
  curricula(): void;
  curriculumMap(cid: string, focus?: string | null, o?: { app?: boolean; settings?: boolean }): void;
  fromSources(acc?: string | null, o?: { files?: File[] }): void;
  claudeGuide(opts?: GuideOptions): void;
  claudeSetupView(acc: string, opts?: { open?: 'A' | 'B' | 'C' }): HTMLElement;
}

export interface RoadmapsAreaDeps {
  readonly win: Window;
  readonly N: RoadmapsNoema;
  readonly shell: Host;
  readonly i18n: I18n;
  readonly clock: Clock;
  readonly errors: Pick<ErrorReporter, 'report' | 'catcher'>;
  readonly kv: { get(key: string): string | null; set(key: string, value: string): boolean };
  readonly contracts: { ready(): Promise<unknown> };
}

/** the page's map as a list or as the treasure map (a device preference) */
const VIEW_KEY = 'noema-mapview';

/** Installs the area: the frame's pages, the boot steps, and what it publishes on window.Noema (→ that, for the types). */
export function installRoadmapsArea(d: RoadmapsAreaDeps): RoadmapsPublished {
  const { win, N, shell, i18n } = d;
  const G = (): Globals => win as unknown as Globals;
  const CU = (): Globals['NoemaCurriculum'] => G().NoemaCurriculum,
    CM = (): Globals['NoemaCurMap'] => G().NoemaCurMap,
    SH = (): Globals['NoemaCurShare'] => G().NoemaCurShare,
    J = (): Globals['NoemaCurJobs'] => G().NoemaCurJobs;
  const t = (k: string, v?: Record<string, string | number>): string => i18n.t(k, v);
  const acc = (): string | null => N.account?.id ?? N.kv.acc ?? null;
  const framed = (): boolean => shell.mounted;
  const toast = (m: string, ms?: number): void => {
    N.toast(m, ms);
  };
  const caught = (where: string, severity: 'warning' | 'info' = 'warning'): ((e: unknown) => undefined) =>
    d.errors.catcher(where, { severity });
  const APP = (N.app ??= {});

  /** events of a screen → handlers that get the event's detail */
  type Detail = Readonly<Record<string, unknown>>;
  const str = (x: unknown): string => (typeof x === 'string' ? x : '');
  const on = <E extends HTMLElement>(target: E, handlers: Readonly<Record<string, (detail: Detail) => unknown>>): E => {
    for (const [type, f] of Object.entries(handlers))
      target.addEventListener(type, e => {
        f((e as CustomEvent<Detail | null>).detail ?? {});
      });
    return target;
  };
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]>): HTMLElementTagNameMap[K] =>
    Object.assign(win.document.createElement(tag), props);
  const foot = (close: () => void): HTMLElement => new NoemaOverlayFoot(i18n, close).redraw();
  const head = (title: string, sub?: string): HTMLElement => N.brandHead(title, sub);

  /* ---------------- ✨ Claude ---------------- */
  const port: ClaudeGuidePort = claudeUiPort({
    win,
    N,
    i18n,
    clock: d.clock,
    errors: d.errors,
    openRoadmaps: () => {
      openLibrary();
    },
    openGuide: (a, o) => {
      claudeGuide(a, o);
    },
  });
  /** ✨ Create with Claude: the three ways, a job's progress (way A) */
  function claudeGuide(a: string, { onDone, way, preset = null }: GuideOptions = {}): void {
    N.overlay((box, close) => {
      box.classList.add('cg-box');
      box.append(
        new NoemaClaudeGuide(port, {
          acc: a,
          close,
          way,
          preset,
          finish: s => {
            close();
            if (onDone) onDone(s);
            else N.switchTo(a, s.id);
          },
        }),
      );
    });
  }
  /** ❓ Help › Set up Claude: every way (drawn at once, so a caller reads it before it is on the page) */
  const claudeSetupView = (a?: string | null, { open = 'A' }: { open?: 'A' | 'B' | 'C' } = {}): HTMLElement =>
    new NoemaClaudeSetup(port, a ?? N.kv.acc ?? '', open).redraw();

  /** 🔗 The Supabase OAuth 2.1 consent page of the Claude connector: <site>/oauth/consent?authorization_id=… */
  let retried = false;
  async function connectClaude(authId: string): Promise<void> {
    win.document.body.classList.remove('noema-booting');
    win.document.getElementById('noema-splash')?.remove();
    const fail = (msg: string): void => {
      N.overlay(
        box => {
          box.append(new NoemaOauthFail(port, msg));
        },
        { closable: false },
      );
    };
    const cloud = port.cloud();
    if (!cloud || !N.config['supabaseUrl']) {
      fail(t('loader.oauth.noCloud'));
      return;
    }
    if (!cloud.session())
      await new Promise<void>(res => {
        N.overlay(
          (box, close) => {
            box.append(
              new NoemaOauthSignIn(port, () => {
                close();
                res();
              }),
            );
          },
          { closable: false },
        );
      });
    const plan = await consentPlan(cloud, authId, retried);
    if (!plan.ok) {
      fail(t('loader.oauth.invalid', { error: i18n.err(plan.error) }));
      return;
    }
    const p = plan.value;
    if (p.kind === 'signInAgain') {
      retried = true;
      return connectClaude(authId);
    }
    if (p.kind === 'redirect') {
      win.location.assign(p.url);
      return;
    }
    N.overlay(
      box => {
        box.append(new NoemaOauthConsent(port, authId, p.details));
      },
      { closable: false },
    );
  }

  /* ---------------- 🧭 the Roadmap screens ---------------- */
  /** 📖 The step a subject is studied from, in this tab: one subject may teach several steps (the library's stepOf). */
  const viaStep = (a: string | null, cid: string, nid: string, sid: string): void => {
    try {
      if (nid) win.sessionStorage.setItem('noema-device:viaStep', JSON.stringify({ acc: a, sid, id: cid, node: nid }));
      else win.sessionStorage.removeItem('noema-device:viaStep');
    } catch (e) {
      d.errors.report(e, { where: 'shell.map.viaStep', severity: 'info' }); // no sessionStorage (blocked site data): the step this tab came from is only a back link
    }
  };
  /** Opening a subject from a screen: the frame's page, or (classic) the subject itself. */
  const study = (sid: string): void => {
    const a = acc();
    if (framed()) shell.open(sid);
    else if (a) N.switchTo(a, sid);
  };
  /** 💬 What waits for the learner's Claude app on a Roadmap, and how to get it done (the inbox). */
  function showApp(cid: string, step = ''): void {
    N.overlay((box, close) => {
      box.append(
        head('💬 ' + t('roadmap.map.map.appTitle'), t('roadmap.map.map.appLead')),
        on(make('noema-roadmap-inbox', { account: acc() ?? '', roadmapId: cid, step }), {
          'roadmap-setup-claude': () => CM()?.setupClaude(acc()),
        }),
        foot(close),
      );
    });
  }
  /** 📚 From your sources: files — a folder, a .zip, the vault's — into a Roadmap or one subject. */
  function fromSources(a: string | null = acc(), { files = [] }: { files?: File[] } = {}): void {
    N.overlay((box, close) => {
      box.classList.add('cm-srcbox');
      box.append(
        head(t('roadmap.map.src.title')),
        on(make('noema-roadmap-from-sources', { account: a ?? '', files }), {
          'roadmap-made': x => {
            close();
            const id = str(x['roadmap']);
            if (x['next'] === 'progress') {
              const c = CU()?.get(a, id);
              if (c) CM()?.progress(a, c, { start: true });
            } else openMap(id, null, { app: x['next'] === 'app' });
          },
          'roadmap-make-course': x => {
            close();
            claudeGuide(N.account?.id ?? N.kv.acc ?? '', { way: 'A', preset: x['preset'] ?? null });
          },
          'roadmap-setup-claude': () => CM()?.setupClaude(a),
        }),
        foot(close),
      );
    });
  }
  /** 🌍 The Roadmaps others share, for the classic screens (the frame has #/explore). */
  function explore(): void {
    on(NoemaRoadmapPublic.open({ account: acc() ?? '' }), {
      'roadmap-open': x => {
        openMap(str(x['roadmap']));
      },
      'roadmap-library': () => {
        openLibrary();
      },
    });
  }
  /** 🔎 A member takes the owner's changes they want. onDone: taken or kept (not "Not now"). → once the review shows, or
      there was nothing to review. */
  function reviewChanges(a: string, cid: string, { onDone = (): void => undefined }: { onDone?: () => void } = {}): Promise<void> {
    const x = NoemaRoadmapReview.open({ account: a, roadmapId: cid });
    x.addEventListener('roadmap-changes-done', () => {
      onDone();
    });
    return x.ready;
  }
  const share = (a: string | null, cid: string): void => {
    NoemaRoadmapShare.open({ account: a ?? '', roadmapId: cid });
  };
  /** The library's requests. */
  function wireLibrary<E extends HTMLElement>(lib: E, leave: () => void = () => undefined): E {
    return on(lib, {
      'roadmap-open': x => {
        const c = CU()?.get(acc(), str(x['roadmap']));
        if (!c) return;
        leave();
        if (c.status === 'ready' || c.status === 'attach') openMap(c.id);
        else CM()?.progress(acc(), c);
      },
      'roadmap-new': () => {
        leave();
        CM()?.create(acc());
      },
      'roadmap-from-sources': () => {
        leave();
        fromSources();
      },
      'roadmap-import': () => {
        leave();
        CM()?.importMap(acc());
      },
      'roadmap-explore': () => {
        leave();
        if (framed()) shell.go('#/explore');
        else explore();
      },
      'roadmap-shelf': () => {
        leave();
        if (framed()) shell.go('#/shelf');
        else N.openShelf?.(acc());
      },
    });
  }
  /** The map's and its step's requests. leave(): the map gives its place away. */
  function wireMap(m: NoemaRoadmapMap, cid: string, leave: () => void = () => undefined): NoemaRoadmapMap {
    const a = acc();
    return on(m, {
      'roadmap-study': x => {
        leave();
        viaStep(a, cid, str(x['step']), str(x['subject']));
        study(str(x['subject']));
      },
      'roadmap-edit-step': x =>
        CM()?.editStep(a, cid, str(x['step']), {
          mode: str(x['mode']) || 'edit',
          onDone: nid => {
            if (nid === null) m.select(null);
          },
        }),
      'roadmap-attach': x => CM()?.attachDialog(a, { cid, nid: str(x['step']) }),
      'roadmap-detach': x => {
        const nid = str(x['step']),
          C = CU(),
          c = C?.get(a, cid),
          n = c?.nodes[nid],
          pk = n?.pack ?? {};
        if (
          !C ||
          !c ||
          !n ||
          !win.confirm(t('roadmap.map.own.detachConfirm', { title: pk.title || pk.id || '', group: n.groupPlan ? 'yes' : 'no' }))
        )
          return;
        const r = C.Edit.detach(a, cid, nid);
        if (r.error) {
          toast('⚠️ ' + i18n.err(r.error), 5000);
          return;
        }
        if (C.get(a, cid)?.nodes[nid]?.replan && (c.provider === 'claudeapp' || G().NoemaLLM?.pick(a, c.provider)))
          CM()?.replanNow(a, cid, nid);
      },
      'roadmap-replan': x => CM()?.replanNow(a, cid, str(x['step'])),
      'roadmap-sources': x => CM()?.stepSources(a, cid, str(x['step'])),
      'roadmap-remove-shared': async x => {
        const nid = str(x['step']),
          c = CU()?.get(a, cid),
          rx = c?.remote?.[nid],
          who = rx?.by || t('roadmap.map.st.anotherMember');
        if (!c || !rx || !win.confirm(t('roadmap.map.pnl.removeOtherConfirm', { title: c.nodes[nid]?.title || nid, who }))) return;
        try {
          await SH()?.removeStep(a, cid, nid);
          toast('🗑 ' + t('roadmap.map.pnl.removedOther'));
        } catch (e) {
          toast('⚠️ ' + i18n.err(e), 5000);
        }
      },
      'roadmap-show-app': x => {
        showApp(cid, str(x['step']));
      },
      'roadmap-attach-many': () => CM()?.attachMany(a, cid),
      'roadmap-plan-now': () => {
        leave();
        CM()?.planNow(a, cid);
      },
      'roadmap-review-changes': () => reviewChanges(a ?? '', cid),
      'roadmap-share': () => {
        share(a, cid);
      },
      'roadmap-setup-claude': () => CM()?.setupClaude(a),
    });
  }
  /** 👥 who prepared what, the owner's newest map */
  const refreshShared = (a: string | null, c: Roadmap): void => {
    if (c.shared && !c.shared.ended)
      SH()
        ?.refresh(a, c.id)
        .then(() => SH()?.prefetch(a, c.id))
        .catch(caught('shell.map.shared', 'info'));
  };
  /** A map of the classic screens: full screen, ← the Roadmaps and ✕ above it. */
  function mapOverlay(cid: string, focus: string | null, { app = false }: { app?: boolean } = {}): void {
    const c = CU()?.get(acc(), cid);
    if (!c) {
      toast(t('roadmap.map.map.notHere'));
      return;
    }
    refreshShared(acc(), c);
    N.overlay((box, close) => {
      box.classList.add('cm-full');
      box.parentElement?.classList.add('cm-ov');
      const m = wireMap(
        make('noema-roadmap-map', { account: acc() ?? '', roadmapId: cid, view: 'map', focusStep: focus ?? '' }),
        cid,
        close,
      );
      const bar = new NoemaRoadmapOverlayBar(i18n, {
        member: !!SH()?.isMember(c),
        library: () => {
          close();
          libraryOverlay();
        },
        addStep: () => {
          CM()?.editStep(acc(), cid, null, {
            mode: 'add',
            onDone: id => {
              if (id) m.select(id);
            },
          });
        },
        share: () => {
          share(acc(), cid);
        },
        settings: () => {
          CM()?.settings(acc(), cid, {
            onGone: () => {
              close();
              libraryOverlay();
            },
          });
        },
        close,
      });
      box.append(bar, m);
    });
    if (app)
      setTimeout(() => {
        showApp(cid);
      }, 300);
  }
  /** The library of the classic screens. */
  function libraryOverlay(): void {
    N.overlay((box, close) => {
      box.classList.add('cm-lib');
      box.append(wireLibrary(make('noema-roadmap-library', { account: acc() ?? '' }), close), foot(close));
    });
  }
  /** What the frame's next map opens first (the Claude app's inbox, the settings): set before going to #/map/… */
  const mapNext = { app: false, settings: false };
  /** 🧭 the Roadmaps: the frame's page, or the classic overlay */
  function openLibrary(): void {
    if (framed()) shell.go('#/learn');
    else libraryOverlay();
  }
  /** one Roadmap's map */
  function openMap(
    cid: string,
    focus: string | null = null,
    { app = false, settings = false }: { app?: boolean; settings?: boolean } = {},
  ): void {
    if (!framed()) {
      mapOverlay(cid, focus, { app });
      if (settings) CM()?.settings(acc(), cid, { onGone: openLibrary });
      return;
    }
    Object.assign(mapNext, { app, settings });
    shell.go('#/map/' + encodeURIComponent(cid) + (focus ? '/' + encodeURIComponent(focus) : ''));
  }

  /* ---------------- the frame's pages ---------------- */
  const L = shell.L,
    h = shell.h;
  /** Knowledge: the Roadmaps (noema-roadmap-library), the saved searches below */
  shell.registerPage('learn', () => {
    const lib = wireLibrary(make('noema-roadmap-library', { account: acc() ?? '', heading: 2 }));
    const menu: MenuEntry[] = [
      { label: L('newRoadmap'), icon: 'plus', run: () => CM()?.create(acc()) },
      { label: L('importMap'), sub: L('importMapSub'), icon: 'download', run: () => CM()?.importMap(acc()) },
      { label: L('exploreRoadmaps'), icon: 'globe', href: '#/explore' },
      '-',
      { label: L('shelf'), icon: 'shelf', href: '#/shelf' },
    ];
    const v = shell.page({ tab: 'learn', crumbs: [[L('knowledge')]], corner: true, menu }, h('h1', {}, L('knowledge')), lib);
    const nCol = community()?.search.collections().length ?? 0; // saved searches: a quiet link, only when there are some
    if (nCol)
      v.append(
        h(
          'div',
          { class: 'ns-shelf' },
          h(
            'button',
            {
              class: 'ns-shelflink ns-collink',
              onclick: () => {
                shell.go('#/search');
              },
            },
            shell.svg('search'),
            ' ',
            L('sr_collectionsN', { n: nCol }),
          ),
        ),
      );
  });
  const savedView = (): 'list' | 'treasure' => {
    try {
      return d.kv.get(VIEW_KEY) === 'list' ? 'list' : 'treasure';
    } catch (e) {
      d.errors.report(e, { where: 'shell.map.view', severity: 'info' }); // blocked site data: the treasure map
      return 'treasure';
    }
  };
  const remember = (key: string, value: string): void => {
    try {
      d.kv.set(key, value);
    } catch (e) {
      d.errors.report(e, { where: 'shell.map.remember', severity: 'info' }); // blocked site data: not remembered
    }
  };
  /** a Roadmap: its map (noema-roadmap-map) as the whole page, the rest in ⋮ */
  shell.registerPage('map', ([cid = '', nid]) => {
    const a = acc(),
      C = CU(),
      c = C?.get(a, cid);
    if (!C || !c) {
      shell.page({ tab: 'learn', crumbs: [[L('knowledge'), '#/learn']], back: '#/learn' }, h('p', { class: 'ns-muted' }, L('rmMissing')));
      return;
    }
    const member = !!SH()?.isMember(c);
    C.Gen.start(a);
    refreshShared(a, c);
    const m = wireMap(
      make('noema-roadmap-map', {
        account: a ?? '',
        roadmapId: cid,
        view: savedView(),
        focusStep: nid ?? '',
        legendInMenu: true,
        className: 'ns-map',
      }),
      cid,
    );
    m.addEventListener('roadmap-view', e => {
      remember(VIEW_KEY, (e as CustomEvent<{ view?: string }>).detail.view === 'list' ? 'list' : 'map');
    });
    const copy = (text: string, done: string): void => {
      win.navigator.clipboard.writeText(text).then(
        () => {
          toast(done, 4000);
        },
        () => {
          win.prompt(t('roadmap.map.copyThis'), text); // no clipboard here: the text to copy by hand
        },
      );
    };
    const now = (): Roadmap => C.get(a, cid) ?? c;
    const settings = (): void => {
      CM()?.settings(a, cid, {
        onGone: () => {
          shell.go('#/learn');
        },
      });
    };
    const menu = (): MenuEntry[] => {
      const cur = now(),
        w = J()?.work(cur) ?? { toPlan: [], steps: [], graph: false, done: true },
        waiting = w.toPlan.length + w.steps.length + (w.graph ? 1 : 0);
      return [
        cur.provider === 'claudeapp' && !w.done
          ? {
              label: L('copyForClaude'),
              sub: L('copyForClaudeSub', { n: waiting }),
              icon: 'chat',
              run: () => {
                remember('noema:appUsed:' + (a ?? ''), '1');
                copy(J()?.message(now(), { count: 1 }) ?? '', L('copiedForClaude'));
              },
            }
          : null,
        member
          ? null
          : {
              label: L('addStep'),
              icon: 'plus',
              run: () =>
                CM()?.editStep(a, cid, null, {
                  mode: 'add',
                  onDone: id => {
                    if (id) m.select(id);
                  },
                }),
            },
        member || w.graph
          ? null
          : {
              label: L('addPart'),
              sub: L('addPartSub'),
              icon: 'chat',
              run: () => {
                copy(J()?.growMessage(now()) ?? '', '📋 ' + L('addPartCopied'));
              },
            },
        member
          ? null
          : {
              label: cur.shared && !cur.shared.ended ? L('sharing') : L('share'),
              sub: L('shareRmSub'),
              icon: 'people',
              run: () => {
                share(a, cid);
              },
            },
        cur.provider === 'claudeapp'
          ? {
              label: L('claudeApp'),
              sub: L('claudeAppMapSub'),
              icon: 'chat',
              run: () => {
                showApp(cid);
              },
            }
          : null,
        {
          label: m.view === 'list' ? L('showAsMap') : L('showAsList'),
          icon: m.view === 'list' ? 'map' : 'list',
          run: () => {
            m.setView(m.view === 'list' ? 'treasure' : 'list');
          },
        },
        { label: L('rmSettings'), sub: L('rmSettingsSubAll'), icon: 'gear', run: settings },
        { label: L('exportJson'), icon: 'download', run: () => CM()?.exportMap(a, cid) },
        '-',
        {
          label: L('mapSigns'),
          icon: 'help',
          run: () => {
            m.showLegend();
          },
        },
      ];
    };
    shell.page(
      {
        tab: 'learn',
        crumbs: [[L('knowledge'), '#/learn'], [shortTitle(C.shownTitle(c) || c.title || c.goal || '')]],
        back: '#/learn',
        cls: 'ns-mapview',
        menu,
        menuLabel: L('mapMenu'),
      },
      m,
    );
    win.document.body.classList.add('ns-mapmode');
    const next = { ...mapNext };
    Object.assign(mapNext, { app: false, settings: false });
    if (next.app)
      setTimeout(() => {
        showApp(cid);
      }, 300);
    if (next.settings) setTimeout(settings, 100);
  });

  /* ---------------- the start, and what other code calls ---------------- */
  N.boot.connectClaude = connectClaude;
  const started = N.boot.started?.bind(N.boot);
  // prepares the next Roadmap steps in the background, and the jobs of the Claude app (they check what they make: the contracts first)
  N.boot.started = a => {
    started?.(a);
    d.contracts
      .ready()
      .then(() => {
        CU()?.Gen.start(a.id);
        J()?.App.start(a.id);
      })
      .catch(caught('loader.curriculum.start'));
  };
  Object.assign(APP, {
    claudeGuide: (a: string, o?: GuideOptions) => {
      claudeGuide(a, o);
    },
    reviewChanges,
  });
  return {
    curricula: openLibrary,
    curriculumMap: openMap,
    fromSources,
    claudeGuide: opts => {
      claudeGuide(N.account?.id ?? N.kv.acc ?? '', opts);
    },
    claudeSetupView,
  };
}

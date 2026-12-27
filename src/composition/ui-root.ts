/**
 * THE APP'S UI ROOT (phase 3; src/composition/ui.ts is its entry, built to build/ui.js and loaded right after
 * build/app.js (with the i18n runtime)): it publishes the phase bridge's UI half — window.Noema (the app's core for the
 * older screens), window.NoemaThemes (the character on the page) and window.NoemaShell (the frame's host) — dresses the
 * page in the learner's character at once, hands NoemaCore.notify the kit's toaster, and, once the page has loaded,
 * starts the app: who is learning, the account's language, the frame and its router, the subject's engine.
 *
 * The Roadmaps and Claude area is installed here (roadmaps-area.ts). The other areas' screens still live in engine/app/*.js
 * and the engine modules; they add their parts to window.Noema and register their pages with NoemaShell.registerPage while
 * the page loads (docs/ARCHITECTURE.md §6.3).
 */
import { area5Door, type Area5Door } from './area5.ts';
import { lessonUpdatesDoor } from './lesson-updates-door.ts';
import { instDoor } from './inst-door.ts';
import { pageBridgeUi } from './bridges-ui.ts';
import { pageTranslationUi } from './translation-ui.ts';
import type { BridgeUi } from '../features/bridges/ui/help.ts';
import type { TranslationUi } from '../features/translation/ui/mt.ts';
import { systemClock } from '../adapters/browser/clock.ts';
import { noemaI18n } from '../adapters/browser/i18n.ts';
import { CHARACTER_GROUPS, isCharacter, type CharacterGroup, type World } from '../features/shell/domain/characters.ts';
import { medals } from '../features/shell/domain/progress.ts';
import { provideServices, type UiServices } from '../ui/core/services.ts';
import { defineUi } from '../ui/index.ts';
import { holdModal } from '../ui/core/modal-layers.ts';
import type { PickerAccount, PickerData } from '../ui/screens/shell/account-picker.ts';
import { defineShell } from '../ui/screens/shell/index.ts';
import { defineRoadmapsUi, provideRoadmapsData } from '../features/roadmaps/ui/index.ts';
import type { RoadmapDialogs } from '../features/roadmaps/ui/dialogs/index.ts';
import type { BellItem } from '../ui/screens/shell/notices.ts';
import type { ProgressModel } from '../ui/screens/shell/progress.ts';
import type { CharacterInfo, SettingsData } from '../ui/screens/shell/settings.ts';
import type { TodayData, TodayModel } from '../ui/screens/shell/today.ts';
import type { NoemaCoreBridge } from './bridge.ts';
import { registerAuthorPage } from './shell/author-page.ts';
import { registerLanguages } from './shell/languages.ts';
import { registerWorkshopPage, type WorkshopDoor } from './shell/workshop-page.ts';
import { forgetAccountTools, toolTasksOn, toolsPage } from './shell/tools-page.ts';
import { advancedPage, streamsOn } from './shell/advanced-page.ts';
import { devicesPage } from './shell/devices-page.ts';
import { createCore, sha256, type NoemaCoreObject } from './shell/core.ts';
import { guardDom, h, type MenuEntry } from './shell/dom.ts';
import { createHost, type Host, type HostCore, type Recent } from './shell/host.ts';
import { P, jsonOf, putJson, type Account } from './shell/kv.ts';
import { phase2, settingsCopy } from './shell/learning.ts';
import { learningProgressData, nextStepData, type LearnerUiDeps } from './shell/learner-ui.ts';
import { roadmapBuilder } from './roadmaps-logic.ts';
import { cloudOf, i18nRt, legacy, type AreaBoot, type NoemaAreas, type SubjectMeta } from './shell/legacy.ts';
import { createThemes, type Themes } from './shell/themes.ts';
import { roadmapDialogsDoor } from './roadmap-dialogs-door.ts';
import { legacyRoadmapsData } from './roadmaps-ui.ts';
import { installRoadmapsArea, type RoadmapsPublished } from './roadmaps-area.ts';
import { artDoor } from './art-door.ts';
import { i18nRuntime } from './page-core.ts';
import type { ShellArt } from '../ui/screens/shell/base.ts';
import { createReactions, type Reactions } from '../features/shell/ui/reactions.ts';
import type { Art } from '../ui/art/types.ts';
import { engineSettings } from './engine-scope.ts';
import { runtimeLocales, type I18nRuntimeLocales } from './ui-locales.ts';
import { defineLibraryUi, installLibrary, type LibraryNoema } from './library-area.ts';
import { defineCommunityArea, installCommunity } from './community-area.ts';
import { defineStudyArea, installStudy } from './study-area.ts';

export interface App {
  readonly Noema: NoemaCoreObject & NoemaAreas & AppExtras;
  readonly themes: Themes;
  readonly shell: Host & {
    readonly area5: Area5Door;
    readonly mt: TranslationUi;
    readonly bridge: BridgeUi;
    readonly roadmaps: RoadmapDialogs;
    readonly workshop: WorkshopDoor;
    /** the character's reactions (src/features/shell/ui/reactions.ts) */
    readonly react: Reactions;
    /** the pictures of the characters (empty until build/art.js is in, src/composition/art-door.ts) */
    art(): ShellArt;
  };
  /** the pictures of the characters for the older screens (window.NoemaArt, src/composition/art-door.ts) */
  readonly art: Art;
  start(): Promise<void>;
}
interface AppExtras extends Partial<RoadmapsPublished> {
  pickAccount(o?: { closable?: boolean }): Promise<Account>;
  openAccountPicker(): Promise<void>;
  ensureEngine?(): Promise<boolean>;
  openSubjectPicker?(): Promise<void>;
}

const DEV_HOST = /^(localhost|127\.0\.0\.1|\[::1\])$/;

/** Publishes the bridge's UI half on the page and wires the frame; start() runs the app (once the page has loaded). */
export function createApp(win: Window = window): App {
  const W = legacy;
  const core = phase2((win as unknown as { NoemaCore: NoemaCoreBridge }).NoemaCore);
  guardDom();
  // 🌐 the translation of shared texts and 文A language help: their screens over NoemaCore.mt / NoemaCore.bridges (NoemaShell.mt, .bridge)
  const uiScript = (document.currentScript as HTMLScriptElement | null)?.src;
  const mt = pageTranslationUi(win as never),
    bridge = pageBridgeUi(win as never),
    // 💬→📖 a chat with the tutor used to improve a lesson (docs/LESSON_UPDATES.md)
    lessonUpdates = lessonUpdatesDoor(win as never, (document.currentScript as HTMLScriptElement | null)?.src);
  // 🧭 the Roadmap screens' data port (roadmaps-ui.ts) and the Roadmap dialogs (NoemaShell.roadmaps, alias window.NoemaCurMap)
  const roadmapsData = legacyRoadmapsData(win),
    roadmaps = roadmapDialogsDoor(roadmapsData, noemaI18n(), { customElements: win.customElements }, uiScript, (e, where) => {
      core.errors.report(e, { where, severity: 'warning' });
    });
  // the pictures of the characters (build/art.js) load from now on, beside the rest of the page; start() waits for them
  const art = artDoor((document.currentScript as HTMLScriptElement | null)?.src);
  art.load().catch(() => undefined); // a failure here is tried again and reported by start(), which waits for the pictures
  const N = createCore(core) as NoemaCoreObject & NoemaAreas & AppExtras;
  const session = {
    get: (): unknown => {
      try {
        return JSON.parse(sessionStorage.getItem('noema-preview') ?? 'null');
      } catch {
        return null;
      }
    },
    set: (p: { m: string; until: number } | null): void => {
      try {
        if (p) sessionStorage.setItem('noema-preview', JSON.stringify(p));
        else sessionStorage.removeItem('noema-preview');
      } catch (e) {
        // no sessionStorage (blocked site data): the try lasts until the page reloads
        core.errors.report(e, { where: 'shell.preview', severity: 'info' });
      }
    },
  };
  const themes = createThemes({
    kv: core.storage.kv,
    account: () => N.account?.id ?? N.kv.acc ?? jsonOf<{ acc?: string }>(core.storage.kv, P + 'current', {}).acc ?? null,
    write: (k, v) => {
      N.kv.set(k, v);
    },
    config: () => W().NOEMA_CONFIG ?? {},
    now: () => Date.now(),
    i18n: () => i18nRt() ?? null,
    session,
    root: document.documentElement,
    setInterval: (f, ms) => {
      const t = setInterval(f, ms);
      return () => {
        clearInterval(t);
      };
    },
  });
  // a character chosen on another device (the sync brings a:settings) or in another tab: this page wears it at once
  addEventListener('noema:remote', e => {
    themes.remoteChange((e as CustomEvent<{ keys?: string[] } | null>).detail?.keys ?? []);
  });
  addEventListener('storage', (e: StorageEvent) => {
    themes.remoteChange([e.key]);
  });

  const SHELL = (): boolean => N.config['shell'] !== false;
  const L = (k: string, v?: Record<string, unknown>): string => shell.L(k, v);
  const acc = (): string | null => N.account?.id ?? null;
  const settings = (): Record<string, unknown> => themes.settings();
  const subjects = async (system = false): Promise<SubjectMeta[]> => {
    const a = acc();
    return a && N.subjectsFor ? N.subjectsFor(a, { system }).catch(() => []) : [];
  };
  /** the learner's state in a subject: the learning log's fold (read only) */
  const stateOf = (sid: string) => core.learning.progressOf(acc() ?? '', sid);
  const S = core.study;
  /* ---------------- the learning loop (NoemaCore.learner): Today's next step, Progress's skills and how one learns ---------------- */
  // the helpers read a subject's pack: the open one or a library pack already on the page, else the copy this device keeps
  core.learner.content(subject => {
    const lib = (W() as { NOEMA_PACKS?: Record<string, { chapters?: unknown }> }).NOEMA_PACKS?.[subject];
    const open = N.subject?.id === subject ? (N.pack as { chapters?: unknown } | null) : null;
    return Promise.resolve(lib ?? open ?? null);
  });
  let continueNow: (() => void) | null = null;
  const learnerUi = (review: (kind: 'review' | 'gym') => void): LearnerUiDeps => ({
    core,
    titles: async () => new Map((await subjects(true)).map(s => [s.id, s.title ?? s.id] as const)),
    review,
    continueOpen: () => continueNow,
    openSubject: (id, place) => {
      shell.open(id, place === 'gym' ? '#/mistakes' : (place ?? '#/subject'));
    },
  });

  /* ---------------- 🔔 the bell: what the notifier moved off the screen waits here, with shares and updates ---------------- */
  core.notify.onOverflow(items => {
    N.notices.keep(acc() ?? N.kv.acc, items);
  });
  const bellList = (): readonly BellItem[] => N.notes?.pending ?? N.notices.list(acc());
  const bell: HostCore['bell'] = {
    count(f) {
      if (N.notes)
        N.notes.on(list => {
          f(list.length);
        });
      else {
        f(N.notices.list(acc()).length);
        N.notices.onChange(() => {
          f(N.notices.list(acc()).length);
        });
      }
    },
    open(sheet) {
      sheet(L('notifications'), body => {
        const list = document.createElement('noema-bell-list');
        list.data = {
          row: x =>
            N.shareRow?.(x, {
              onAccepted: s => {
                shell.layer.replaceChildren();
                if (confirm(L('openNow', { title: s.title }))) {
                  if (s.kind === 'curriculum' && s.curriculum) shell.go('#/map/' + encodeURIComponent(s.curriculum));
                  else shell.open(s.id);
                }
              },
            }) ?? h('div'),
          dismiss: id => {
            N.notices.dismiss(acc(), id);
          },
          clear: () => {
            N.notices.clear(acc());
          },
          ago: at => i18nRt()?.fmt.ago(at) ?? '',
          empty: N.account?.kind === 'cloud' ? L('nothingNew') : L('notesNeedCloud'),
        };
        list.items = bellList();
        body.append(list);
        const redraw = (): void => {
          if (list.isConnected) list.items = bellList();
        };
        if (N.notes) N.notes.on(redraw);
        N.notices.onChange(redraw);
      });
    },
  };

  /* ---------------- the frame's host ---------------- */
  const shell = createHost({
    kv: core.storage.kv,
    art: () => art.shell(),
    themes,
    account: () => N.account,
    subject: () => N.subject,
    subjectsFor: a => N.subjectsFor?.(a) ?? Promise.resolve([]),
    switchTo: (a, s, hash) => {
      N.switchTo(a, s, hash);
    },
    ensureEngine: () => N.ensureEngine?.() ?? Promise.resolve(false),
    toast: (t, ms) => {
      N.toast(t, ms);
    },
    bell,
    backgroundEngine: () => N.backgroundEngine,
    foreground: () => {
      N.backgroundEngine = false;
      const a = acc(),
        s = N.subject?.id;
      if (a && s) N.setCurrent(a, s);
    },
  });
  N.framed(() => shell.mounted);
  // the character's reactions (src/features/shell): NoemaShell.react, the API engine/react.js had
  const react = createReactions({
    doc: document,
    character: () => themes.current(),
    game: () => themes.game(),
    tone: () => themes.tone(),
    mascot: m => art.legacy.mascot(m),
    item: (m, rot, fill) => art.legacy.item(m, 0, 0, rot, fill, 1),
    say: (k, v) => shell.L('rx.' + k, v),
    now: () => core.clock.now(),
    random: () => Math.random(),
    today: () => core.clock.today(),
    kv: {
      get: k => core.storage.kv.get(k),
      set: (k, v) => {
        core.storage.kv.set(k, v);
      },
    },
    streak: () => N.stats.streakNow(),
    report: (where, e) => {
      core.errors.report(e, { where, severity: 'warning' });
    },
  });

  /* ---------------- 🧭 the Roadmaps and ✨ Claude (roadmaps-area.ts): Knowledge, a map, the Claude guides, the consent ---------------- */
  Object.assign(
    N,
    installRoadmapsArea({
      win,
      N,
      shell,
      i18n: noemaI18n(),
      clock: systemClock(),
      errors: core.errors,
      kv: core.storage.kv,
      contracts: core.contracts,
    }),
  );

  /* ---------------- who is learning (the first-login overlay) ---------------- */
  const pickerData = (): PickerData => ({
    appName: String(N.config['appName']),
    accounts: () => N.accounts(),
    checkPin: async (a, pin) => (await sha256(a.id + ':' + pin)) === a.pin,
    create: async ({ name, emoji, pin }) => {
      const id = N.newProfileId(name);
      const a: Account = { id, name, emoji, kind: 'local', pin: pin ? await sha256(id + ':' + pin) : null, created: Date.now() };
      N.saveLocalAccount(a);
      return N.getAccount(id) ?? a;
    },
    cloud: !!N.config['supabaseUrl'] && !!cloudOf() && !cloudOf()?.session(),
    signIn: async (email, pw) => {
      await cloudOf()?.signIn(email, pw);
      return N.cloudAccount();
    },
    signUp: async (email, pw, name) => {
      const r = await cloudOf()?.signUp(email, pw, name);
      return r?.session ? N.cloudAccount() : null;
    },
    recover: async email => {
      await cloudOf()?.recover(email);
    },
    providers: async () => (await cloudOf()?.providers()) ?? [],
    signInWith: async provider => {
      await cloudOf()?.signInWith(provider);
    },
    oauthError: () => cloudOf()?.takeOAuthError(),
    toast: t => {
      N.toast(t);
    },
    err: e => N.errMsg(e),
  });
  function pickAccount({ closable = false }: { closable?: boolean } = {}): Promise<Account> {
    return new Promise(resolve => {
      N.overlay(
        (box, close) => {
          const p = document.createElement('noema-account-picker');
          p.data = pickerData();
          p.addEventListener('noema-account', e => {
            const a = (e as CustomEvent<PickerAccount>).detail;
            close();
            resolve(N.getAccount(a.id) ?? a);
          });
          box.append(p);
        },
        { closable },
      );
    });
  }
  N.pickAccount = pickAccount;
  N.openAccountPicker = async () => {
    const a = await pickAccount({ closable: true });
    if (a.id !== N.account?.id) N.switchTo(a.id, null);
  };

  /* ---------------- "in use on another device" (NoemaCore.sync.lease, src/features/sync) ----------------
     Shown while another tab or device is being used right now. Nothing is saved here meanwhile, so the two can never undo
     each other's progress; "Use here" pauses the other one and brings in what it did. */
  let inUse: HTMLElement | null = null,
    releaseInUse: (() => void) | null = null;
  function showInUse(holder: { sameDevice?: boolean; os?: string; br?: string } | null, unsynced: boolean): void {
    const where = holder?.sameDevice
      ? N.tr('inuse.otherTab')
      : holder?.os
        ? N.tr('loader.inuse.device', { os: holder.os, browser: holder.br || 'none' })
        : N.tr('inuse.otherDevice');
    const cover = document.createElement('noema-in-use');
    cover.className = 'noema-ovbox noema-inuse';
    cover.data = {
      where,
      unsynced,
      take: async () => {
        const st = await core.sync.lease.check({ take: true });
        if (st === 'mine') {
          N.toast(N.tr('inuse.continued'));
          return true;
        }
        N.toast(N.tr('inuse.offline'), 4000);
        return false;
      },
    };
    if (!inUse) {
      inUse = h('div', { class: 'noema-overlay noema-inuse-ov', role: 'dialog', 'aria-modal': 'true' });
      document.body.append(inUse);
      releaseInUse = holdModal(inUse, { everything: true }); // keys and taps can't reach the app underneath (an open dialog included)
    }
    inUse.replaceChildren(cover);
  }
  function hideInUse(): void {
    if (!inUse) return;
    const o = inUse;
    inUse = null;
    releaseInUse?.();
    releaseInUse = null;
    o.classList.add('out');
    setTimeout(() => {
      o.remove();
    }, 250);
  }
  let watchingInUse = false;
  function watchInUse(): void {
    if (watchingInUse) return;
    watchingInUse = true;
    core.sync.lease.onChange((state, holder) => {
      N.kv.frozen = state === 'other' ? N.kv.acc : null; // paused: this device saves nothing
      if (state === 'other') showInUse(holder, !!core.sync.status().pending);
      else hideInUse();
    });
  }

  /* ---------------- the learning log: the account's log open, a:settings its copy (shell/learning.ts) ---------------- */
  const learning = settingsCopy(core, N.kv);

  /* ---------------- the shell's pages ---------------- */
  const fmtDate = shell.fmtDate;
  const ago = (t: number): string => {
    const d = Math.round((Date.now() - t) / 864e5);
    return d <= 0 ? (i18nRt()?.fmt.lower(L('today')) ?? L('today').toLowerCase()) : d === 1 ? L('yesterday') : L('daysAgo', { n: d });
  };
  const fits = (s: SubjectMeta): boolean => {
    const w = themes.world();
    return w === 'both' || (w === 'lang') === shell.isLang(s);
  };
  function reviewGo(kind: 'review' | 'gym', per: readonly { s: SubjectMeta; fc: number; pb: number; wr: number }[]): void {
    const list = per.filter(x => (kind === 'gym' ? x.wr : x.fc + x.pb));
    const dest = (x: { fc: number }): string => (kind === 'gym' ? '#/mistakes' : x.fc ? '#/cards' : '#/drills');
    const one = list[0];
    if (!one) {
      if (shell.engine) shell.go(kind === 'gym' ? '#/mistakes' : '#/cards');
      else shell.tip(kind === 'gym' ? L('gymNone') : L('reviewNone'));
      return;
    }
    if (list.length === 1) {
      shell.open(one.s.id, dest(one));
      return;
    }
    shell.sheet(kind === 'gym' ? L('gym') : L('review'), body => {
      body.append(
        h('p', { class: 'ns-muted' }, L('pickWhere')),
        h(
          'div',
          { class: 'ns-list' },
          ...list.map(x =>
            h(
              'button',
              {
                class: 'ns-item',
                onclick: () => {
                  shell.layer.replaceChildren();
                  shell.open(x.s.id, dest(x));
                },
              },
              shell.icoTxt(x.s.emoji || (x.s.title || '?').trim()[0]?.toUpperCase(), 4, 'emo'),
              h(
                'span',
                { class: 't' },
                h('b', {}, x.s.title),
                h('small', {}, kind === 'gym' ? L('gymSub', { n: x.wr }) : L('reviewSub', { fc: x.fc, pb: x.pb })),
              ),
              shell.chev(),
            ),
          ),
        ),
      );
    });
  }
  /** what is due and what was wrong in each subject that has any: the study domain's (NoemaCore.study) */
  const dueBySubject = (subs: readonly SubjectMeta[]): { s: SubjectMeta; fc: number; pb: number; wr: number }[] => {
    const out: { s: SubjectMeta; fc: number; pb: number; wr: number }[] = [];
    for (const s of subs) {
      if (!fits(s)) continue;
      const st = stateOf(s.id);
      if (!st) continue;
      const d = { fc: S.cards.countDue(st.fc), pb: S.cards.countDue(st.pb) },
        wr = S.practice.countMistakes(st.res);
      if (d.fc + d.pb + wr) out.push({ s, ...d, wr });
    }
    return out;
  };
  const todayData = (): TodayData => {
    let per: { s: SubjectMeta; fc: number; pb: number; wr: number }[] = [];
    const world = shell.WORLDS['lang'];
    const w = themes.world();
    const langToday = w !== 'know' && world?.today ? world.today.bind(world) : null;
    return {
      async model(): Promise<TodayModel> {
        const subs = await subjects();
        const byId = Object.fromEntries(subs.map(s => [s.id, s]));
        const CU = roadmapBuilder(W());
        const a = acc();
        let rec: Recent[] = shell.recent().filter(r => byId[r.subj] && fits(byId[r.subj] as SubjectMeta));
        const open = N.subject;
        if (!rec.length && open?.id && fits(open)) rec = [{ subj: open.id, title: open.title ?? '', emoji: open.emoji ?? '' }];
        const hid = shell.hiddenToday(),
          anyRec = rec.length > 0;
        rec = rec.filter(r => !hid.includes(r.subj));
        const r0 = rec[0];
        let cont: TodayModel['cont'] = null;
        if (r0) {
          const s = byId[r0.subj],
            rm = r0.cid ? CU?.get(a, r0.cid) : null;
          cont = {
            hideId: r0.subj,
            emoji: s?.emoji ?? null,
            icon: rm ? 'map' : 'book',
            where: rm ? rm.title || rm.goal || '' : s?.title || r0.title || '',
            title: r0.secTitle || s?.title || r0.title || '',
            chapter: r0.chNum ? { n: r0.chNum, of: r0.chOf ?? 0 } : null,
            section: r0.secNum ? { n: r0.secNum, of: r0.secOf ?? 0 } : null,
            start: !r0.sid,
            step: rm && r0.node ? rm.nodes[r0.node]?.title || r0.node : null,
            open: () => {
              shell.open(r0.subj, r0.sid ? '#/s/' + r0.sid : '#/subject');
            },
          };
        }
        let firstMap: TodayModel['firstMap'] = null,
          welcome = false;
        if (!r0 && !anyRec && CU) {
          const all = CU.list(a),
            curs = all.filter(c => !hid.includes('map:' + c.id));
          const c = curs[0];
          if (c) {
            const nx = CU.nextUp(a, c)[0];
            firstMap = {
              hideId: 'map:' + c.id,
              icon: 'map',
              where: CU.shownTitle(c),
              title: nx ? (CU.shownNode(c, nx)?.title ?? '') : L('openMap'),
              next: true,
              open: () => {
                shell.go('#/map/' + encodeURIComponent(c.id) + (nx ? '/' + encodeURIComponent(nx) : ''));
              },
            };
          } else welcome = !all.length; // every Roadmap's suggestion closed for today: nothing
        } else if (!r0 && !anyRec) welcome = true;
        const elsewhere = rec.slice(1, 4).map(r => {
          const s = byId[r.subj];
          return {
            title: s?.title || r.title || '',
            emoji: s?.emoji ?? null,
            tone: ((s?.title || '').length % 4) + 1,
            sub: [r.chNum ? L('chOf', { n: r.chNum, of: r.chOf }) : null, r.at ? L('lastSeen', { when: ago(r.at) }) : null]
              .filter(Boolean)
              .join(' · '),
            open: () => {
              shell.open(r.subj, r.sid ? '#/s/' + r.sid : '#/subject');
            },
          };
        });
        per = dueBySubject(subs);
        let dfc = 0,
          dpb = 0,
          wrong = 0;
        for (const x of per) {
          dfc += x.fc;
          dpb += x.pb;
          wrong += x.wr;
        }
        // what Today's "continue" opens is also where the next step "next chapter" leads
        continueNow = cont
          ? () => {
              cont.open();
            }
          : firstMap
            ? () => {
                firstMap.open();
              }
            : null;
        return {
          name: N.account?.name ?? '',
          date: fmtDate(Date.now(), { weekday: 'long', day: 'numeric', month: 'long' }),
          hour: new Date().getHours(),
          xp: N.stats.todayXP(),
          goal: Number(settings()['goal']) || 120,
          cont,
          firstMap,
          welcome,
          elsewhere,
          due: { fc: dfc, pb: dpb, wrong },
          streak: N.stats.streakNow(),
        };
      },
      hide: id => {
        shell.hideToday(id);
      },
      lang: langToday
        ? (box, lead) => {
            const n0 = box.children.length;
            const led = langToday(box, { h: shell.h, L, open: shell.open, go: shell.go, ...(lead ? { lead: true } : {}) });
            return led === true || (led === undefined && box.children.length > n0);
          }
        : null,
      langOnly: w === 'lang',
      review: kind => {
        reviewGo(kind, per);
      },
      newRoadmap: () => {
        const a = acc();
        if (a) roadmaps.create(a);
      },
      tip: t => {
        shell.tip(t);
      },
      next: nextStepData(
        learnerUi(kind => {
          reviewGo(kind, per);
        }),
      ),
    };
  };
  shell.registerPage('', () => {
    const el = document.createElement('noema-today');
    el.ctx = shell.ctx();
    el.data = todayData();
    shell.screen(
      {
        tab: 'today',
        crumbs: [[L('today')]],
        menu: [
          { label: L('pickSubject'), icon: 'book', run: () => void N.openSubjectPicker?.() },
          {
            label: L('newRoadmap'),
            icon: 'map',
            run: () => {
              const a = acc();
              if (a) roadmaps.create(a);
            },
          },
          shell.engine
            ? { label: L('focusSprint'), sub: L('focusSprintSub'), icon: 'clock', run: () => N.app?.study?.toggleSprint() }
            : null,
          { label: L('switchProfile'), icon: 'user', run: () => void N.openAccountPicker() },
        ],
      },
      el,
    );
  });

  async function progressModel(): Promise<ProgressModel> {
    const m = themes.current(),
      tx = themes.text(m),
      st = N.stats.get(),
      sn = N.stats.streakNow(),
      day = core.clock.today();
    const days = [...Array(7).keys()].map(i => {
      const k = core.day.add(day, i - 6),
        [y = 0, mo = 1, dd = 1] = k.split('-').map(Number);
      return { label: fmtDate(new Date(y, mo - 1, dd, 12), { weekday: 'narrow' }), xp: st.xpDay[k] ?? 0 };
    });
    const subs = await subjects();
    let done = 0,
      fcN = 0,
      boss = 0;
    for (const s of subs) {
      const x = stateOf(s.id);
      if (!x) continue;
      done += S.progress.chaptersDone(s.chapters ?? s.meta?.chapters ?? [], x.read, x.boss);
      fcN += Object.keys(x.fc).length;
      boss += Object.keys(x.boss).length;
    }
    // the collection: this week's chapters shine
    const wk = core.day.weekStart(day),
      ck = `${P}${acc() ?? ''}:meta:collweekch`,
      cw = jsonOf<{ week?: string; base?: number } | null>(core.storage.kv, ck, null);
    const base = cw?.week === wk ? (cw.base ?? done) : done;
    if (cw?.week !== wk) putJson(core.storage.kv, ck, { week: wk, base: done });
    const CU = roadmapBuilder(W());
    const mastered = (CU?.list(acc()) ?? []).reduce((n, c) => n + (c.status === 'ready' ? (CU?.summary(acc(), c).mastered ?? 0) : 0), 0);
    const med = medals({ mastered, fcN, sn, boss, xp: st.xp });
    // a new treasure: a celebration
    const mk = `${P}${acc() ?? ''}:meta:medals`,
      was = jsonOf<number | null>(core.storage.kv, mk, null),
      found = med.filter(x => x.found).length;
    putJson(core.storage.kv, mk, found);
    if (was != null && found > was) react.big('medal');
    return {
      level: S.xp.level(st.xp),
      xp: st.xp,
      streak: sn,
      days,
      goal: Number(settings()['goal']) || 120,
      chapters: done,
      fresh: Math.max(0, done - base),
      medals: med,
      place: tx.place,
      coll: tx.coll,
      item: tx.item,
    };
  }
  shell.registerPage('progress', () => {
    const el = document.createElement('noema-progress-page');
    el.ctx = shell.ctx();
    el.data = {
      model: progressModel,
      // the person's credentials, for life (docs/adr/103): with the institutions area on and a cloud session
      ...(instOn && cloudOf()?.session()
        ? {
            credentials: {
              href: '#/credentials',
              label: i18nRt()?.t('inst.creds.wallet.pageTitle') ?? '',
              sub: i18nRt()?.t('inst.creds.wallet.linkSub') ?? '',
            },
          }
        : {}),
      learning: learningProgressData(
        learnerUi(kind => {
          void subjects().then(subs => {
            reviewGo(kind, dueBySubject(subs));
          });
        }),
      ),
    };
    shell.screen({ tab: 'progress', crumbs: [[L('progress')]], corner: true }, el);
  });

  /* ---------- Settings ---------- */
  const groups = (): Readonly<Record<CharacterGroup, readonly CharacterInfo[]>> => {
    const info = (k: string): CharacterInfo => {
      const t = themes.text(k);
      return { id: k, tutor: shell.tv(k).tutor, title: t.name, world: t.world };
    };
    return {
      animals: CHARACTER_GROUPS.animals.map(info),
      tales: CHARACTER_GROUPS.tales.map(info),
      grown: CHARACTER_GROUPS.grown.map(info),
    };
  };
  /** account settings (a:settings, synced), and the open subject's copy (S.settings) kept in step */
  const putS = (patch: Record<string, unknown>): void => {
    const live = engineSettings(); // the open subject's copy of the settings (engine scope)
    if (live) {
      Object.assign(live.settings, patch);
      try {
        live.flushSave();
      } catch (e) {
        core.errors.report(e, { where: 'shell.settings.save', severity: 'error' });
      }
    }
    themes.putSettings(patch);
  };
  const I = () => i18nRt();
  /** an engine.* word (i18n/engine) */
  const tW = (k: string): string => I()?.t(k) ?? k;
  const myAvatar = (): string | null =>
    jsonOf<{ avatar?: string | null } | null>(core.storage.kv, `${P}${acc() ?? ''}:a:mypage`, null)?.avatar ?? null;
  async function logOut(): Promise<void> {
    const a = N.account,
      C = cloudOf();
    if (a?.kind === 'cloud') {
      if (!confirm(L('logOutQ', { name: a.name || a.email || '' }))) return;
      await C?.push(a.id).catch(core.errors.catcher('shell.logout.push', { severity: 'warning' }));
      // false: the person chose to stay signed in (hand-ins still waiting on this device: NoemaCore.cloud signOut, src/composition/cloud.ts)
      if ((await C?.signOut().catch(core.errors.catcher('shell.logout.signout', { severity: 'info' }))) === false) return;
    }
    // the account's linked tools leave this device with it, a local profile's too (Settings › Accounts says so; review 2 U1)
    if (a?.id) await forgetAccountTools(a.id);
    N.jset(P + 'current', { loggedOut: true });
    history.replaceState(null, '', location.pathname);
    location.reload();
  }
  const settingsData = (): SettingsData => {
    const a = N.account;
    return {
      name: a?.name ?? '',
      sub: a?.kind === 'cloud' ? (a.email ?? '') : L('localProfile'),
      avatar: myAvatar(),
      emoji: a?.emoji || (a?.name || '?').trim()[0]?.toUpperCase() || '?',
      groups,
      owned: () => themes.owned(),
      locked: () => themes.locked(),
      canChange: () => themes.canChange(),
      chosen: () => isCharacter(themes.settings()['character']),
      freeUntil: () => themes.freeUntil(),
      nextChangeAt: () => themes.nextChangeAt(),
      changedAt: () => Number(themes.settings()['characterAt']) || 0,
      preview: () => themes.preview(),
      startPreview: m => {
        themes.startPreview(m);
      },
      endPreview: () => {
        themes.endPreview();
      },
      choose: (m, force) => themes.choose(m, { force: !!force }),
      wear: m => {
        if (isCharacter(m)) themes.apply(m);
      },
      celebrate: t => react.big('level', t),
      toast: (t, ms) => {
        N.toast(t, ms);
      },
      date: t => fmtDate(t),
      world: () => themes.world(),
      setWorld: (w: World) => {
        themes.putSettings({ world: w });
        shell.drawTabs();
      },
      ...(toolTasksOn() ? { accounts: { title: tW('engine.act.tool.set.accounts'), sub: tW('engine.act.tool.set.accountsSub') } } : {}),
      ...(toolTasksOn()
        ? { devices: { title: tW('engine.act.tool.local.devices.title'), sub: tW('engine.act.tool.local.devices.itemSub') } }
        : {}),
      ...(streamsOn() ? { advanced: { title: tW('engine.act.tool.adv.title'), sub: tW('engine.act.tool.adv.itemSub') } } : {}),
      workshop: {
        value: () => {
          const v = settings()['workshop'];
          return v === 'on' || v === 'off' ? v : 'auto';
        },
        set: v => {
          themes.putSettings({ workshop: v === 'auto' ? undefined : v });
          workshop.redraw();
        },
        words: {
          title: tW('engine.workshop.setting'),
          sub: tW('engine.workshop.settingSub'),
          auto: tW('engine.workshop.settingAuto'),
          on: tW('engine.workshop.settingOn'),
          off: tW('engine.workshop.settingOff'),
        },
      },
      game: () => themes.game(),
      setGame: g => {
        themes.putSettings({ game: g });
      },
      settings: () => ({ ...settings(), ...(engineSettings()?.settings ?? {}) }),
      put: putS,
      locales: () => {
        const rt = I();
        if (!rt) return [];
        const cur = settings()['lang'];
        const on = new Set(rt.available().map(x => x.tag));
        return rt.LOCALES.filter(x => on.has(x.tag) || x.tag === cur).map(x => [x.tag, `${x.name} · ${x.tag}`] as const);
      },
      browserLocaleName: () => I()?.LOCALES.find(x => x.tag === I()?.browser())?.name ?? 'English',
      localeName: () => {
        const l = I()?.lang(settings()['lang']) ?? 'en';
        return I()?.LOCALES.find(x => x.tag === l)?.name ?? l;
      },
      natives: () => {
        // the supported natives = NoemaLang.SUPPORTED_NATIVES (one source of truth) = the UI locales' languages
        const list = W().NoemaLang?.SUPPORTED_NATIVES ?? [
          ...new Set((I()?.LOCALES ?? []).filter(x => !x.pseudo).map(x => x.tag.split('-')[0] ?? x.tag)),
        ];
        const l = I()?.lang(settings()['lang']) ?? 'en';
        const name = (c: string): string => {
          try {
            return new Intl.DisplayNames([l, 'en'], { type: 'language' }).of(c) ?? c;
          } catch {
            return c;
          }
        };
        return list.map(c => [c, name(c)] as const).sort((x, y) => I()?.fmt.compare(x[1], y[1]) ?? x[1].localeCompare(y[1]));
      },
      mtPanel: () => mt.panel(acc()), // 🌐 machine translation of shared texts (src/features/translation, docs/i18n.md §11)
      reload: () => {
        location.reload();
      },
      activity: () => {
        (W() as { NoemaShell?: { convos?: () => void } }).NoemaShell?.convos?.();
      },
      switchProfile: () => void N.openAccountPicker(),
      logOut: () => void logOut(),
      tipped: (el, text) => {
        shell.tipped(el, text);
      },
    };
  };
  const ME_VIEWS: Readonly<Record<string, string>> = {
    profile: 'profile',
    ai: 'settings',
    backup: 'backup',
    cloud: 'cloud',
    help: 'help',
    data: 'cloud',
  };
  /** the account pages the engine draws (Me › Profile, AI, Data, Help): its views, hosted in the frame */
  function mePage(sec: string): void {
    const titles: Readonly<Record<string, string>> = {
      profile: L('profile'),
      ai: L('aiTitle'),
      backup: L('backup'),
      cloud: L('data'),
      data: L('data'),
      help: L('help'),
    };
    const crumbs: [string, string?][] = sec === 'help' ? [[titles[sec] ?? '']] : [[L('settings'), '#/me'], [titles[sec] ?? '']];
    const v = shell.page({ tab: 'me', crumbs, back: sec === 'help' ? null : '#/me' }, h('h1', {}, titles[sec]));
    const E = shell.engine;
    if (!E?.accView) {
      // these pages live in the engine: load it quietly (no subject is opened), else say what is missing
      const wait = h('div', { class: 'ns-wait' }, shell.faceEl(undefined, 'breathe'));
      v.append(wait);
      void Promise.resolve(N.ensureEngine?.() ?? false).then(ok => {
        if (!wait.isConnected) return;
        if (ok && shell.engine?.accView) shell.route();
        else
          wait.replaceWith(
            h(
              'div',
              { class: 'ns-panel' },
              h('p', {}, L('needSubject')),
              h('button', { class: 'btn primary', onclick: () => void N.openSubjectPicker?.() }, L('pickSubject')),
            ),
          );
      });
      return;
    }
    const body = h('div', { class: 'accbody ns-accbody' });
    v.append(body);
    const close = (): void => {
      shell.go(sec === 'help' ? '#/' : '#/me');
    };
    if (sec === 'data') {
      E.accView('cloud', body, close);
      const b2 = h('div', { class: 'accbody ns-accbody' });
      v.append(h('h2', { class: 'ns-h2' }, L('backup')), b2);
      E.accView('backup', b2, close);
      return;
    }
    E.accView(ME_VIEWS[sec] ?? sec, body, close, sec === 'ai' ? { only: 'ai' } : {});
  }
  shell.registerPage('me', ([sec, sub]) => {
    if (sec === 'tools') {
      toolsPage(
        shell,
        {
          L,
          settings,
          put: putS,
          subjectTitle: id => {
            const m = (N.registry.subjects ?? []).find(x => (x as { id?: unknown }).id === id) as { title?: unknown } | undefined;
            return typeof m?.title === 'string' ? m.title : null;
          },
        },
        sub ? decodeURIComponent(sub) : null,
      );
      return;
    }
    if (sec === 'advanced') {
      advancedPage(shell, { L, settings, put: putS });
      return;
    }
    if (sec === 'devices') {
      devicesPage(shell, {
        L,
        settings,
        put: putS,
        subjectTitle: id => {
          const m = (N.registry.subjects ?? []).find(x => (x as { id?: unknown }).id === id) as { title?: unknown } | undefined;
          return typeof m?.title === 'string' ? m.title : null;
        },
      });
      return;
    }
    if (sec === 'look') {
      const el = document.createElement('noema-look');
      el.ctx = shell.ctx();
      el.data = settingsData();
      shell.screen({ tab: 'me', crumbs: [[L('myAccount'), '#/me'], [L('look')]], back: '#/me' }, el);
      return;
    }
    if (sec === 'subjects' || sec === 'help') {
      location.replace('#/' + sec); // their own places since 2026-10-11 (Me ▾)
      return;
    }
    if (sec && ME_VIEWS[sec]) {
      mePage(sec);
      return;
    }
    const el = document.createElement('noema-settings');
    el.ctx = shell.ctx();
    el.data = settingsData();
    shell.screen({ tab: 'me', crumbs: [[L('settings')]] }, el);
  });
  shell.registerPage('help', () => {
    mePage('help');
  });
  shell.registerPage('character', () => {
    const el = document.createElement('noema-characters');
    el.ctx = shell.ctx();
    el.data = settingsData();
    shell.screen({ tab: 'me', crumbs: [[L('myAccount'), '#/me'], [L('character')]], back: '#/me' }, el);
  });
  // #/author: the activity author (its code loads on the first visit: build/author.js)
  registerAuthorPage(shell, N);
  // #/playground: the code workshop and its tab for the learners it makes sense for (its code loads on the first visit: build/workshop.js)
  const workshop = registerWorkshopPage(
    shell,
    {
      kv: N.kv,
      config: N.config,
      registry: N.registry,
      get subject() {
        return N.subject;
      },
      get account() {
        return N.account;
      },
      settings,
    },
    uiScript,
  );
  // #/inst: the institutions area when the site switches it on (docs/adr/054; its code loads on the first visit: build/inst.js)
  const instOn = instDoor(win, uiScript, shell);
  // the Languages tab, a language course inside the frame, its part of the start and of Today (was engine/app/languages.js)
  registerLanguages(shell, N);
  // the 5-minute try's bar, above the top bar
  const bar = document.createElement('noema-preview-bar');
  shell.preview.append(bar);
  themes.onChange(() => {
    bar.ctx = shell.ctx();
    bar.data = settingsData();
    if (win.customElements.get('noema-preview-bar')) win.customElements.upgrade(bar);
    if (bar instanceof HTMLElement && 'requestUpdate' in bar) bar.requestUpdate(); // (the first apply runs before the elements are defined)
  });

  /* ---------- Me ▾ ---------- */
  const RL = shell.RL;
  shell.configure({
    meMenu: (): readonly MenuEntry[] => [
      { label: L('me'), sub: L('menuMeSub'), icon: 'user', href: '#/profile' },
      { label: L('settings'), sub: L('settingsSub'), icon: 'gear', href: '#/me' },
      { label: L('help'), sub: L('helpSub'), icon: 'help', href: '#/help' },
      { label: L('mySubjects'), sub: L('subjectsSub'), icon: 'book', href: '#/subjects' },
      // with no space of an institution yet, the way into one (an invitation's code; docs/adr/073)
      instOn && !shell.spacesAny() ? { label: L('joinInst'), sub: L('joinInstSub'), icon: 'school', href: '#/inst' } : null,
      // anyone, a learner too, may open their own tutoring practice (docs/adr/107)
      instOn && N.account?.kind === 'cloud' && !shell.spacesTeach()
        ? { label: L('startTeaching'), sub: L('startTeachingSub'), icon: 'school', href: '#/inst/admin/start' }
        : null,
      shell.reports.admin
        ? {
            label: RL('adminTitle'),
            sub: RL('adminSub'),
            icon: 'list',
            href: '#/admin/reports',
            badge: shell.reports.fresh ? String(shell.reports.fresh) : null,
            tone: 5,
          }
        : null,
      '-',
      { label: L('switchAccount'), icon: 'people', run: () => void N.openAccountPicker() },
      { label: L('logOut'), icon: 'logout', run: () => void logOut() },
    ],
    plainWatch: root => {
      N.plain.watch(root);
    },
    onMounted: () => {
      bar.ctx = shell.ctx();
      bar.data = settingsData();
      // the first time: what do you want to learn, and who comes with you
      const cfg = W().NOEMA_CONFIG ?? {};
      if (cfg['onboarding'] === false || settings()['onboarded'] || !acc()) return;
      // a page for anyone (the public check a QR code leads to) shows its answer, and a space of an institution (a launch
      // from a learning platform) its own page: the questions about My learning wait until the person goes there (review 1 S2-01)
      if (!shell.asksFirstRun(location.hash)) {
        const later = (): void => {
          if (!shell.asksFirstRun(location.hash)) return;
          removeEventListener('hashchange', later);
          if (!settings()['onboarded']) firstRun();
        };
        addEventListener('hashchange', later);
        return;
      }
      firstRun();
    },
  });
  /** the first time: what do you want to learn, and who comes with you */
  function firstRun(): void {
    const onb = document.createElement('noema-onboarding');
    onb.ctx = shell.ctx();
    onb.data = settingsData();
    onb.addEventListener('noema-onboarded', () => {
      shell.layer.replaceChildren();
      shell.route();
      setTimeout(() => react.big('hello'), 400);
    });
    shell.layer.replaceChildren(onb);
  }

  /* ---------------- the start ---------------- */
  const uiServices = (): UiServices => ({
    i18n: noemaI18n(),
    clock: systemClock(),
    locales: runtimeLocales(() => i18nRuntime<I18nRuntimeLocales>(win)),
  });
  const offSplash = (): void => {
    document.body.classList.remove('noema-booting');
    document.getElementById('noema-splash')?.remove();
  };
  const race = <T>(p: Promise<T>, ms: number): Promise<T | undefined> => Promise.race([p, new Promise<undefined>(r => setTimeout(r, ms))]);
  /** #/ui-kit on a development page (localhost): the kit's demo instead of the app; leaving it reloads the page */
  function uiKit(): boolean {
    if (!/^#\/ui-kit(?:[/?]|$)/.test(location.hash) || !DEV_HOST.test(location.hostname)) return false;
    document.body.append(Object.assign(document.createElement('script'), { src: 'build/ui-kit.js' }));
    return true;
  }
  async function start(): Promise<void> {
    if (uiKit()) return;
    document.body.classList.add('noema-booting');
    // the faces, landscapes and icons before the first element draws (the 5-minute try's bar, the pickers, the frame)
    await art.load().catch(core.errors.catcher('loader.art', { severity: 'warning' }));
    defineUi(win.customElements);
    defineShell(win.customElements);
    defineRoadmapsUi(win.customElements);
    defineLibraryUi(win.customElements);
    defineCommunityArea(win.customElements);
    defineStudyArea(win.customElements);
    win.customElements.upgrade(shell.preview); // the 5-minute try's bar was made before its element was defined
    const I18 = I();
    if (I18) await race(I18.ready, 4000).catch((e: unknown) => core.errors.report(e, { where: 'loader.i18n.ready', severity: 'warning' }));
    // the account's keys into memory from IndexedDB (src/adapters/browser/kv-mirror.ts): nothing reads an account before
    await core.storage.ready().catch(core.errors.catcher('loader.storage.ready', { severity: 'warning' }));
    // and the browser is asked to keep the site's data under storage pressure (Safari evicts unpersisted sites)
    void core.storage.persist().catch(core.errors.catcher('loader.storage.persist', { severity: 'info' }));
    // the data of the app's earlier versions on this device (its keys, its database), once (shell/migrate.ts)
    N.migrate.prefix();
    N.migrate.deviceJunk();
    await N.migrate.idb().catch(core.errors.catcher('loader.migrate.idb', { severity: 'warning' }));
    const services = uiServices();
    provideServices(document.body, services);
    provideRoadmapsData(document.body, roadmapsData); // the Roadmap screens' data port (roadmaps-ui.ts)
    const toaster = document.createElement('noema-toaster');
    document.body.append(toaster);
    await toaster.updateComplete;
    (core as unknown as { toasts: { use(s: unknown): void } }).toasts.use(toaster); // NoemaCore.notify draws on the kit's toaster from now on
    // the data contracts' validators and the content checks (build/contracts.js): nothing opens a subject or a course before
    // they are in; on Today they load after the first screen is drawn (the learning log's own contract is in build/app.js)
    let contractsLoad: Promise<void> | null = null;
    const contractsIn = (): Promise<void> =>
      (contractsLoad ??= core.contracts.ready().catch(core.errors.catcher('loader.contracts', { severity: 'warning' })));
    // a subject will open (a link, the last session): its contracts load beside the rest of the start
    if (new URLSearchParams(location.search).get('subject') || N.jget<{ subj?: string }>(P + 'current', {}).subj) void contractsIn();
    const C = cloudOf();
    if (N.config['supabaseUrl'] && (N.config['supabaseKey'] || N.config['supabaseAnonKey']) && C)
      await C.init(N.config).catch(core.errors.catcher('loader.cloud.init', { severity: 'warning' }));
    const url = new URLSearchParams(location.search);
    const boot: AreaBoot = N.boot;
    const authz = url.get('authorization_id');
    if (authz && boot.connectClaude) {
      await boot.connectClaude(authz); // the OAuth consent of the Claude connector
      return;
    }
    const cur = N.jget<{ acc?: string; subj?: string; loggedOut?: boolean; skipPicker?: boolean }>(P + 'current', {});
    const accs = N.accounts();
    // after Log out (Me ▾) the list of profiles, even with only one
    // back from Google with a session: that account, whatever profile was open before (like the e-mail sign-in)
    const outside = C?.takeSignedIn() ? N.cloudAccount() : null;
    const found = outside ?? N.getAccount(url.get('account') || cur.acc);
    const a = found ?? (accs.length === 1 && !cur.loggedOut && accs[0] ? accs[0] : await pickAccount());
    N.kv.acc = a.id;
    N.account = a;
    await learning.open(a.id);
    N.geminiKey.migrate(a.id); // before the first pull, so a synced a:settings never replaces the only copy of the key
    if (a.kind === 'cloud' && C) {
      // the sync starts (its first pull, the lease; already in the pickers: curricula and shares change keys there)
      watchInUse();
      C.startAutoSync(a.id);
      await race(core.sync.ready(), 7000); // what the other devices did, before the first screen (offline: the local copy)
    }
    if (I18) {
      const st = settings();
      await race(I18.use(st['lang'], st['numerals'] ? { digits: { 'ar-EG': st['numerals'] } } : {}), 4000).catch(
        core.errors.catcher('loader.i18n.use', { severity: 'warning' }),
      );
      const md = document.querySelector<HTMLMetaElement>('meta[name="description"]');
      if (md) md.content = N.tr('loader.meta.description'); // index.html has no words of its own before the scripts run
    }
    boot.started?.(a);
    const subs = await subjects();
    const wanted = url.get('subject') || (cur.acc === a.id ? (cur.subj ?? null) : null);
    // a subject the app opens itself (Today's micro-lessons) is in no list, yet opens when asked for
    let meta =
      boot.wanted?.(a, subs, wanted) ??
      subs.find(s => s.id === wanted) ??
      (wanted ? (await subjects(true)).find(s => s.id === wanted) : undefined) ??
      null;
    const ask = (settings()['askSubjectOnStart'] as boolean | undefined) ?? !!N.config['askSubjectOnStart'];
    // a page for anyone (the public check a QR code leads to) or a space of an institution opens in the frame as it is:
    // no subject picker in front of it, whatever the config says (review 1 S2-01)
    const quiet = !meta && !shell.asksFirstRun(location.hash);
    // the frame opens on Today and needs no subject; the picker at start stays for whoever asked for it (Me › Profile)
    const picked =
      !quiet && ((!meta && !SHELL()) || (ask && !cur.skipPicker && !url.get('subject'))) ? ((await N.pickSubject?.(a.id)) ?? null) : null;
    meta = picked ?? meta;
    // a language course (docs/LANGUAGES.md §8) always opens inside the frame, at #/lang/<course>
    const course = meta?.kind === 'language' ? meta : null;
    if (course) {
      await contractsIn();
      boot.langBoot?.(a, course, url.get('subject') === course.id);
    }
    // a subject's pages and a language course are the frame's whatever the config says (shell: false keeps the classic
    // screens only for a start with no subject)
    if (SHELL() || meta || quiet) {
      // a subject chosen at the start (or any subject with shell: false, which has no Today) opens on its home, not on Today
      if (meta && !course && (picked || !SHELL()) && /^#?\/?$/.test(location.hash))
        history.replaceState(history.state, '', location.pathname + location.search + '#/subject');
      shell.mount({ engine: !!meta && !course });
      offSplash();
    }
    if (!meta || course) {
      if (SHELL() || course) {
        void contractsIn();
        react.dayStart(a.id);
        N.autoBackup.start(a.id).catch(core.errors.catcher('loader.autobackup', { severity: 'warning' }));
      }
      return;
    }
    await contractsIn();
    await boot.openEngine?.(a, subs, meta);
  }
  themes.apply(); // the first screen already wears the learner's character
  // the screens of area 5 (languages and activities): a lazy piece next to this script, on its Lit and kit
  const area5 = area5Door((document.currentScript as HTMLScriptElement | null)?.src);
  const host = Object.assign(shell, { area5, mt, bridge, lessonUpdates, roadmaps, workshop, react, art: () => art.shell() });
  // the areas of the app on the frame (docs/ARCHITECTURE.md §6.3): the library, sharing and Explore, the study area
  const library = installLibrary(win, N as unknown as LibraryNoema, host);
  installCommunity(win, N as unknown as LibraryNoema, host, library);
  installStudy(win, N as unknown as LibraryNoema, host);
  return { Noema: N, themes, shell: host, art: art.legacy, start };
}

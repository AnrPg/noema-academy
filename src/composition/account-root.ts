/**
 * The account pages wired to the page (build/account.js): the account's use cases over the browser's adapters
 * (src/adapters/browser/account-data.ts), and their environment (src/features/account/ui/env.ts) from the open subject's
 * engine scope (src/composition/engine-scope.ts), the tutor the engine mounted, and the page's globals (Noema, NoemaClaude,
 * NoemaCurriculum, NoemaArt, NoemaI18n, NoemaCore, NoemaShell — each read when it is used).
 */
import { browserAutoBackup, browserBackup, browserCloud, browserProfiles } from '../adapters/browser/account-data.ts';
import { createAccountData } from '../features/account/application/account-data.ts';
import type { AccountEnv, ClaudeKeys, DeviceSpace, PyService } from '../features/account/ui/env.ts';
import { accountView } from '../features/account/ui/index.ts';
import { engineScope, type EngineScope } from './engine-scope.ts';
import type { TutorUi } from './tutor.ts';

/** what the engine hands the account pages: how to leave the page, and its tutor (the Gemini helpers, the chat's languages) */
export interface AccountPage {
  close(): void;
  readonly tutor: Pick<TutorUi, 'gemini' | 'chatLangs' | 'chatLangIs'>;
  /** opens another tab of the account menu (the subject engine's openAccountMenu, src/composition/subject-engine.ts) */
  openMenu(tab: string): void;
}
export interface AccountPiece {
  view(tab: string, body: HTMLElement, page: AccountPage): void;
}

interface Page {
  Noema?: {
    config: { askSubjectOnStart?: boolean };
    kv: { accountKey(k: string): string; get(k: string): string | null; set(k: string, v: string): void; del(k: string): void };
    stats: { get(): { bySubject?: Record<string, number> } };
    subjectsFor(acc: string): Promise<readonly { id: string; title?: string }[]>;
    openAccountPicker(): void;
    openSubjectPicker(): void;
    claudeGuide?(): void;
    claudeSetupView?(acc: string): HTMLElement;
  };
  NoemaCurriculum?: {
    stepsOf?(acc: string, sid: string): readonly { c: { nodes: Record<string, { title?: string }> }; nid: string }[];
    shownNode(c: unknown, nid: string): { title?: string } | null;
  };
  NoemaCore?: {
    i18nRuntime?: { fmt?: { list?(items: readonly string[]): string; langName?(code: string): string } };
    ai?: { claude?: ClaudeKeys; llm?: { langLabel?(code: string): string } };
    clock: { now(): number };
    storage?: Partial<DeviceSpace>;
    runtimes?: { checks?: { embed?: { PROVIDERS?: readonly { id: string; name: string }[] } } };
    errors: { report(e: unknown, o: { where: string; severity: string }): unknown };
  };
  NoemaShell?: { route(): void; art?(): { svg(key: string, cls?: string): string } };
}
const W = (): Page => globalThis as unknown as Page;

function noema(): NonNullable<Page['Noema']> {
  const n = W().Noema;
  if (!n) throw new Error('the page has no Noema core'); // i18n-ignore (a programming error)
  return n;
}

/** the environment of the account pages for the open subject's engine */
export function accountEnv(s: EngineScope, page: AccountPage): AccountEnv {
  const report = (e: unknown, where: string): void => {
    W().NoemaCore?.errors.report(e, { where, severity: 'warning' });
  };
  const data = createAccountData({
    backup: browserBackup(),
    autoBackup: browserAutoBackup(),
    cloud: browserCloud(),
    profiles: browserProfiles(),
    now: () => W().NoemaCore?.clock.now() ?? Date.now(),
    report,
  });
  const kv = {
    get: (k: string) => noema().kv.get(noema().kv.accountKey(k)),
    set: (k: string, v: string) => {
      noema().kv.set(noema().kv.accountKey(k), v);
    },
    del: (k: string) => {
      noema().kv.del(noema().kv.accountKey(k));
    },
  };
  const accountSettings = (): Record<string, unknown> => {
    try {
      const v: unknown = JSON.parse(kv.get('settings') ?? '{}');
      return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
    } catch {
      return {}; // unreadable settings: none
    }
  };
  return {
    data,
    account: () => s.ACCOUNT,
    subject: () => ({ id: s.SUBJ.id, title: s.SUBJ.title, language: s.SUBJ.language ?? 'en' }),
    settings: () => s.settings(),
    save: () => {
      s.save();
    },
    flushSave: () => {
      s.flushSave();
    },
    accountSettings,
    putAccountSettings: patch => {
      s.flushSave();
      kv.set('settings', JSON.stringify({ ...accountSettings(), ...patch }));
      Object.assign(s.settings(), patch);
      s.seeSettings();
    },
    kv,
    askSubjectOnStartDefault: () => !!noema().config.askSubjectOnStart,
    xpBySubject: () => noema().stats.get().bySubject ?? {},
    subjectsFor: acc => noema().subjectsFor(acc),
    stepTitle: (acc, sid) => {
      const C = W().NoemaCurriculum,
        st = C?.stepsOf?.(acc, sid)[0];
      return C && st?.c.nodes[st.nid]?.title ? (C.shownNode(st.c, st.nid)?.title ?? null) : null;
    },
    toast: (t, ms) => {
      s.toast(t, ms);
    },
    confirm: (t, yes) => {
      s.confirmBox(
        t,
        () =>
          void Promise.resolve(yes()).catch((e: unknown) => {
            report(e, 'account.confirm');
          }),
      );
    },
    modal: b => s.modal(b),
    tip: (t, within) => s.tip(t, { within: !!within }),
    guideBody: (id, compact) => s.guideBody(id, { compact: !!compact }),
    guideButton: (id, label) => s.guideBtn(id, label),
    openGuide: id => {
      s.openGuide(id);
    },
    guides: () => s.guides().map(([id, g]) => ({ id, icon: g.icon, title: g.title })),
    art: key => W().NoemaShell?.art?.().svg(key, 'i') ?? '',
    uiLang: () => s.uiLang(),
    langName: code => W().NoemaCore?.i18nRuntime?.fmt?.langName?.(code) ?? W().NoemaCore?.ai?.llm?.langLabel?.(code) ?? code,
    gemini: page.tutor.gemini,
    chatLangs: () => page.tutor.chatLangs(),
    chatLangIs: v => page.tutor.chatLangIs(v),
    claude: () => W().NoemaCore?.ai?.claude ?? null,
    claudeGuide: () => {
      noema().claudeGuide?.();
    },
    claudeSetupView: noema().claudeSetupView ? (acc: string) => (noema().claudeSetupView as (a: string) => HTMLElement)(acc) : null,
    close: () => {
      page.close();
    },
    openAccountPicker: () => {
      noema().openAccountPicker();
    },
    openSubjectPicker: () => {
      noema().openSubjectPicker();
    },
    openMenu: tab => {
      page.openMenu(tab);
    },
    route: () => {
      W().NoemaShell?.route();
    },
    reload: ms => {
      if (ms)
        setTimeout(() => {
          location.reload();
        }, ms);
      else location.reload();
    },
    embedProviders: () => W().NoemaCore?.runtimes?.checks?.embed?.PROVIDERS ?? [],
    listFormat: items => W().NoemaCore?.i18nRuntime?.fmt?.list?.(items) ?? items.join(', '),
    space: () => {
      const st = W().NoemaCore?.storage;
      return st?.estimate && st.persist ? (st as DeviceSpace) : null;
    },
    python: () => {
      const A = s.ACT,
        ID = 'py-module@1'; // i18n-ignore
      return {
        enabled: !!A?.enabled(ID),
        service: async () => (A ? (((await A.runtime(ID)) as { py?: PyService } | null)?.py ?? null) : null),
      };
    },
    report,
  };
}

export function accountPiece(): AccountPiece {
  return {
    view(tab, body, page) {
      const s = engineScope();
      if (!s) throw new Error('the account pages need the subject engine'); // i18n-ignore (a programming error)
      accountView(tab, body, accountEnv(s, page));
    },
  };
}

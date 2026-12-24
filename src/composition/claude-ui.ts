/**
 * The Claude screens' port (src/features/roadmaps/ui/claude-parts.ts ClaudeGuidePort) over the app as it is today: the
 * Claude API's jobs (engine/claude.js, window.NoemaCore?.ai?.claude), the source files (engine/srcfiles.js, NoemaCore.sourceFiles) and the
 * cloud's sign-in and OAuth consent (engine/cloud.js, NoemaCloud) — read at every call, so phase P4 swaps this file when
 * those globals become TypeScript — and the pack import of the library (Noema.app.importPack). The one place the Claude
 * screens meet those globals.
 */
import type { ClaudeApi, CloudAuth, SourceFiles } from '../features/roadmaps/application/claude-guide.ts';
import type { JobPack } from '../features/roadmaps/domain/claude-guide.ts';
import type { ClaudeGuidePort, GuideOptions } from '../features/roadmaps/ui/index.ts';
import type { Clock } from '../ports/clock.ts';
import type { ErrorReporter } from '../ports/error-reporter.ts';
import type { I18n } from '../ports/i18n.ts';

/** What the port uses of the page's globals. */
interface Globals {
  NoemaCore?: {
    cloud?: CloudAuth;
    sourceFiles?: SourceFiles;
    ai?: { claude?: ClaudeApi };
  };
}
/** What the port uses of window.Noema (the shell's core and the library's area). */
export interface ClaudeHostNoema {
  readonly config: Readonly<Record<string, unknown>>;
  readonly registry: { readonly subjects?: readonly { readonly id: string }[] };
  readonly kv: { accountKey(name: string, acc?: string | null): string };
  jget<T>(key: string, fallback: T): T;
  jset(key: string, value: unknown): boolean;
  toast(text: string, ms?: number): void;
  readonly app?: { importPack?(acc: string, pack: JobPack, o: { via: string }): Promise<{ id: string; title: string }> } | undefined;
}

export interface ClaudeUiDeps {
  readonly win: Window;
  readonly N: ClaudeHostNoema;
  readonly i18n: I18n;
  readonly clock: Clock;
  readonly errors: Pick<ErrorReporter, 'report'>;
  /** 🧭 the Roadmaps (the frame's #/learn, or the classic overlay) */
  openRoadmaps(): void;
  /** ✨ Create with Claude */
  openGuide(acc: string, o: GuideOptions): void;
}

export function claudeUiPort(d: ClaudeUiDeps): ClaudeGuidePort {
  const G = (): Globals => d.win as unknown as Globals;
  const site = (): string => {
    const url = d.N.config['siteUrl'];
    return typeof url === 'string' ? url.replace(/\/$/, '') : '';
  };
  const key = (name: string, acc: string): string => d.N.kv.accountKey(name, acc);
  return {
    i18n: d.i18n,
    clock: d.clock,
    claude: () => G().NoemaCore?.ai?.claude ?? null,
    files: () => G().NoemaCore?.sourceFiles ?? null,
    cloud: () => G().NoemaCore?.cloud ?? null,
    mcpUrl: () => (site() ? site() + '/mcp' : ''),
    skillUrl: () => '/downloads/noema-pack-builder.zip', // the app is served over http(s): the site's own path
    prefs: {
      budget: acc => d.N.jget<number>(key('claudeBudget', acc), 15),
      setBudget: (acc, dollars) => {
        d.N.jset(key('claudeBudget', acc), dollars);
      },
      model: acc => d.N.jget<string | null>(key('claudeModel', acc), null),
      setModel: (acc, model) => {
        d.N.jset(key('claudeModel', acc), model);
      },
    },
    subjectTaken: id => (d.N.registry.subjects ?? []).some(s => s.id === id),
    importPack: (acc, pack) => {
      const lib = d.N.app;
      if (!lib?.importPack) return Promise.reject(new Error('the library is not on the page (Noema.app.importPack)'));
      return lib.importPack(acc, pack, { via: 'claude-api' });
    },
    toast: (text, ms) => {
      d.N.toast(text, ms);
    },
    confirm: text => d.win.confirm(text),
    copy: async text => {
      try {
        await d.win.navigator.clipboard.writeText(text);
        return true;
      } catch {
        d.win.prompt(d.i18n.t('loader.copyThis'), text); // no clipboard here (an insecure page, a refusal): the text to copy by hand
        return false;
      }
    },
    openRoadmaps: () => {
      d.openRoadmaps();
    },
    openGuide: (acc, o) => {
      d.openGuide(acc, o);
    },
    navigate: url => {
      d.win.location.assign(url);
    },
    appHref: () => d.win.location.pathname,
    wakeLock: async () => {
      const nav = d.win.navigator;
      if (!('wakeLock' in nav)) return null;
      try {
        return await nav.wakeLock.request('screen');
      } catch (e) {
        d.errors.report(e, { where: 'loader.claude.wakeLock', severity: 'info' }); // a hidden tab or a refusal: the screen may sleep
        return null;
      }
    },
    report: (e, where) => {
      d.errors.report(e, { where, severity: 'warning' });
    },
  };
}

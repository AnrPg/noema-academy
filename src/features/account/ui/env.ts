/**
 * What the account pages (src/features/account/ui) get from the page: the account's data (the use cases over the ports,
 * src/features/account/application) and the open subject's toolkit — its settings and their save, the setup guides and
 * ⓘ tips, the modal, the Gemini and Claude helpers, the language choices of the AI conversations. The composition fills it
 * (src/composition/account-env.ts) from the page's globals and the subject engine's scope; the tests fill it with fakes.
 */
import type { AccountData } from '../application/account-data.ts';

/** the open account (a profile of this device, or a cloud account) */
export interface AccountInfo {
  readonly id: string;
  readonly name: string;
  readonly emoji?: string;
  readonly kind: string;
  readonly pin?: string | null;
  readonly learner?: string;
  readonly created?: number;
}
/** the page's copy of the account's settings that the AI pages change (the subject engine's S.settings): written in place */
export interface AiSettings {
  apiKey?: string | undefined;
  model?: string | undefined;
  models: string[];
  chatLang?: string | undefined;
}
/** the Claude helper of the page (NoemaCore.ai.claude, src/composition/ai.ts) as the AI page uses it */
export interface ClaudeKeys {
  readonly Key: {
    get(acc: string): string;
    set(acc: string, key: string, remember: boolean): void;
    forget(acc: string): void;
    remembered(acc: string): boolean;
    looksValid(key: string): boolean;
  };
  models(key: string): Promise<readonly { readonly id: string; readonly name: string }[]>;
  defaultModel(list: readonly { readonly id: string; readonly name: string }[]): string;
}
/** the device's storage (NoemaCore.storage) */
export interface DeviceSpace {
  estimate(): Promise<{ readonly usage?: number | null; readonly quota?: number | null; readonly persisted?: boolean } | null>;
  persist(): Promise<boolean>;
}
/** py-module@1's offline service (src/runtimes/py-module) as Settings › Data uses it */
export interface PyNeed {
  readonly missing: number;
  readonly files: number;
  readonly bytes: number;
  readonly missingBytes: number;
}
export interface PyService {
  _manifest(): Promise<{ readonly wheels?: Readonly<Record<string, unknown>> }>;
  need(parts: readonly string[]): Promise<PyNeed>;
  status(): Promise<{
    readonly groups?: Readonly<Record<string, { readonly bytes: number; readonly ready: boolean }>>;
    readonly persisted?: boolean;
  }>;
  prepareOffline(o: {
    readonly include: readonly string[];
    readonly onProgress: (d: { readonly bytes: number; readonly totalBytes: number }) => void;
    readonly force: boolean;
  }): Promise<{ readonly ok: boolean; readonly failed?: readonly unknown[]; readonly code?: string }>;
}

export interface AccountEnv {
  readonly data: AccountData;
  account(): AccountInfo;
  /** the subject the engine has open */
  subject(): { readonly id: string; readonly title: string; readonly language: string };
  /** the page's settings (written in place, then save()) and the account's settings as stored */
  settings(): AiSettings;
  save(): void;
  flushSave(): void;
  accountSettings(): Readonly<Record<string, unknown>>;
  putAccountSettings(patch: Readonly<Record<string, unknown>>): void;
  /** the account's own keys (a:<key>, JSON) */
  readonly kv: { get(key: string): string | null; set(key: string, value: string): void; del(key: string): void };
  /** the site's default for "ask which subject on start" */
  askSubjectOnStartDefault(): boolean;
  /** XP per subject */
  xpBySubject(): Readonly<Record<string, number>>;
  subjectsFor(acc: string): Promise<readonly { readonly id: string; readonly title?: string }[]>;
  /** the Roadmap step a subject was made for (its shown title), when it has one */
  stepTitle(acc: string, sid: string): string | null;
  /* the page's toolkit */
  toast(text: string, ms?: number): void;
  confirm(text: string, onYes: () => void | Promise<void>): void;
  /** a modal box the caller fills (the engine's .modal .box) */
  modal(build: (box: HTMLElement, close: () => void) => void): () => void;
  /** a ⓘ tip (within: inside another control, the summary of a section) */
  tip(text: string, within?: boolean): HTMLElement;
  guideBody(id: string, compact?: boolean): HTMLElement;
  guideButton(id: string, label: string): HTMLElement;
  openGuide(id: string): void;
  /** the setup guides in their order: id, icon, title */
  guides(): readonly { readonly id: string; readonly icon: string; readonly title: string }[];
  /** a line icon of the frame (src/ui/art) as SVG markup */
  art(key: string): string;
  /** the language of the menus now; a language's name in it */
  uiLang(): string;
  langName(code: string): string;
  /* the AI */
  readonly gemini: { detect(): Promise<string[]>; test(prompt: string): Promise<string>; readonly fallbackModels: readonly string[] };
  chatLangs(): readonly (readonly [string, string])[];
  chatLangIs(v: string): boolean;
  claude(): ClaudeKeys | null;
  claudeGuide(): void;
  /** ✨ Set up Claude's numbered steps (engine/app/roadmaps.js), when the page has them */
  readonly claudeSetupView: ((acc: string) => HTMLElement) | null;
  /* the page */
  /** leaves the account page (to Settings, or home from Help) */
  close(): void;
  openAccountPicker(): void;
  openSubjectPicker(): void;
  openMenu(tab: string): void;
  /** draw the page again */
  route(): void;
  reload(afterMs?: number): void;
  /** the outside activities let open without asking (their providers' names) */
  embedProviders(): readonly { readonly id: string; readonly name: string }[];
  listFormat(items: readonly string[]): string;
  space(): DeviceSpace | null;
  /** Python for activities: is the runtime on, and its offline service */
  python(): { readonly enabled: boolean; service(): Promise<PyService | null> };
  /** a failure that is shown no further (reported) */
  report(e: unknown, where: string): void;
}

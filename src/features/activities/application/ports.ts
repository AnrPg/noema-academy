/**
 * What the activity core needs from the rest of the app (docs/INTERACTIVE.md, docs/adr/001 §4 "ports & adapters"). The typed
 * runtimes (src/runtimes) and the engine library (src/engines) are driven adapters the composition hands in through the two
 * catalogs; the session's box is drawn by the UI (src/features/activities/ui) through SessionView. Shapes only: this layer never
 * imports a runtime, an engine, the DOM or the clock.
 */
import type { ErrorReporter } from '../../../ports/error-reporter.ts';
import type { ActivityItem, InitState, SavedState, ShownIn } from '../domain/activity.ts';
import type { ActivityResult } from '../domain/grading.ts';
import type { InMessage, OutMessage, Verdict } from '../domain/protocol.ts';

/* i18n-ignore-start */ // type names, not text

/** the core's handle on a running activity (what a runtime's mount() returns) */
export interface RuntimePort {
  send(type: string, payload?: unknown, extra?: unknown): void;
  close(): void;
  /** the values the checks grader reads (sim-spec@1) */
  values?(): unknown;
  /** after Check (an exercise): what the activity shows then */
  reveal?(): void;
}

/** what the core hands a runtime's mount() */
export interface MountContext {
  readonly act: ActivityItem;
  readonly init: Readonly<Record<string, unknown>> | null;
  readonly title: string;
  onMessage(message: unknown): void;
  onFail(code: string): void;
  onLive?(): void;
}

/** a runtime ready to mount (src/runtimes/types.ts ActivityRuntime; Box: the element the UI gives it) */
export interface RuntimeDef<Box = never> {
  readonly id: string;
  readonly version: number;
  mount(box: Box, ctx: MountContext): RuntimePort;
  waits?(act: ActivityItem): boolean;
  failText?(code: string, act?: ActivityItem): { readonly text: string; readonly restart: boolean } | null;
  available?(): boolean;
  unavailable?(): string | null;
  readonly engines?: readonly EngineDef[];
  readonly autoHeight?: boolean;
}

/** an engine of sim-spec@1: { id: 'name@N', check?(spec) → problems, create(spec, {seed, task}) → { run(inputs) → outputs } } */
export interface EngineDef {
  readonly id: string;
  check?(spec: never): unknown;
  create(spec: never, opts?: never): unknown;
  readonly workerSource?: string;
}

/** the typed runtimes (src/runtimes/library.ts RuntimeLibrary): known at once by their manifests, their code loaded on demand */
export interface RuntimeCatalog<Host, Box> {
  ids(): readonly string[];
  has(id: string): boolean;
  isOn(id: string, flags: Readonly<Record<string, unknown>>): boolean;
  available(id: string): boolean;
  unavailableNote(id: string): string | null;
  engines(): readonly string[];
  engineOwner(engine: string): string | null;
  load(id: string): Promise<{ create(host: Host): RuntimeDef<Box> | null }>;
}

/** the expression language as the core uses it */
export interface ExprLanguage {
  evaluate(src: string, env: Readonly<Record<string, unknown>>): unknown;
  compile(src: string): unknown;
}

/** the engine library (src/engines/library.ts EngineLibrary): its engines known at once, loaded when an activity needs one */
export interface EngineCatalog {
  readonly expr: ExprLanguage;
  readonly catalog: { readonly LIBRARY: readonly string[] };
  ids(): readonly string[];
  has(id: string): boolean;
  loaded(id: string): unknown;
  load(ids: readonly string[]): Promise<unknown>;
  engine(id: string): EngineDef | null;
}

/** the content checks (src/features/content), as the core reads them: the types an app knows and what an activity requires */
export interface ContentRules {
  readonly TYPES?: ReadonlySet<string>;
  needRequires?(items: readonly ActivityItem[], parts: Readonly<Record<string, unknown>>): readonly string[];
}

/** the learning log of the open subject: the explorers' states (S.act) and the last attempts (S.att) */
export interface ActivityLog {
  saved(key: string): SavedState | null;
  attempt(exerciseId: string): { readonly id?: string; readonly t0?: number } | null;
  record(type: 'activity.saved' | 'activity.attempted', item: string, data: Readonly<Record<string, unknown>>): void;
}

/** the page around the core: the open pack, the deployment's settings, the learner's settings */
export interface ActivityPage {
  /** pack.activities of the open pack */
  activities(): unknown;
  /** the language the content is shown in */
  shownIn(): ShownIn;
  /** NOEMA_CONFIG[key] */
  config(key: string): unknown;
  /** the open subject's id, or '' (the course a tool task's choice belongs to: tool-task@1, LocalStack or my AWS, once per subject) */
  subject?(): string;
  /** one of the learner's settings (S.settings) */
  setting(key: string): unknown;
  /** changes one setting and saves it */
  setSetting(key: string, value: unknown): void;
  /** the URL of one of the app's own files under engine/ */
  asset(path: string): string;
  /** a number in the learner's format */
  num(n: number, o?: Intl.NumberFormatOptions): string;
  /** the screen's size (how many activities run at once, how tall a resize may go) */
  viewport(): { readonly width: number; readonly height: number };
  /** the app's design tokens now (init / theme) */
  theme(): Readonly<Record<string, unknown>>;
  /** the code workshop (#/playground, src/composition/shell/workshop-page.ts), only where the frame has it */
  workshop?(): ActivityWorkshop | null;
}

/** the code workshop as the activities reach it */
export interface ActivityWorkshop {
  /** the open pack has a coding activity: the learner may want the workshop (its tab shows) */
  noteCode(): void;
  /** code@1's "Open in workshop": the activity's own project (the app adds the subject and the address to come back to) */
  open(payload: Readonly<Record<string, unknown>>): void;
}

/** a button of the session's bar */
export interface BarButton {
  readonly label: string;
  /** primary: Start; ghost: Restart and full screen while it runs; plain: Restart after a stop */
  readonly kind: 'primary' | 'ghost' | 'plain';
  run(): void;
}

/** what the session shows (the UI draws it): the box the runtime mounts into, the bar, the note, the screen reader's line */
export interface SessionView<Box> {
  readonly box: Box;
  /** the box shows the fallback: the picture, the text, and why (the note; empty or null: the note stays) */
  fallback(o: { readonly media: string | null; readonly text: string; readonly why: string | null }): void;
  /** the box is emptied: teardown (it keeps showing that it is a fallback), loading (no longer a fallback), running (a runtime
      runs there now) */
  clear(how: 'teardown' | 'loading' | 'running'): void;
  /** the box's size; a field left out stays */
  size(o: { readonly height?: string; readonly aspectRatio?: string }): void;
  note(text: string): void;
  announce(text: string): void;
  bar(buttons: readonly BarButton[]): void;
  /** the element the session shows in (the page's suites look for it) */
  readonly root?: unknown;
  /** is the view still on the page? */
  connected(): boolean;
  /** full screen: null where the page cannot */
  readonly fullscreen: { toggle(): void } | null;
  /** calls back when the view comes into view or leaves it; null where the page cannot tell (it then starts at once) */
  watch(seen: (visible: boolean) => void): (() => void) | null;
}

/** the timers, the clock and the random numbers of the session */
export interface SessionTime {
  now(): number;
  after(ms: number, f: () => void): () => void;
  every(ms: number, f: () => void): () => void;
  /** a random 32-bit seed */
  seed(): number;
  /** a random attempt id */
  uid(): string;
}

/** what the core needs, all of it */
export interface ActivityDeps<Host, Box> {
  readonly runtimes: () => RuntimeCatalog<Host, Box> | null;
  readonly engines: () => EngineCatalog | null;
  readonly content: () => ContentRules | null;
  readonly log: ActivityLog;
  readonly page: ActivityPage;
  readonly time: SessionTime;
  readonly errors: Pick<ErrorReporter, 'report'>;
  /** the app's words (engine.act.* keys) */
  t(key: string, vars?: Readonly<Record<string, string | number>>): string;
  /** a problem the learner need not see */
  warn(...what: readonly unknown[]): void;
  /** the protocol (domain/protocol.ts): in the core's deps so the runtimes get the same layer */
  readonly protocol: {
    check(raw: unknown): Verdict;
    out(type: string, payload?: Readonly<Record<string, unknown>> | null, extra?: Readonly<Record<string, unknown>> | null): OutMessage;
  };
  /** the sim-spec@1 view the runtimes built on it draw with, from the registered sim-spec@1 runtime (null where it is not here) */
  readonly simView?: (rt: RuntimeDef<Box> | null, box: Box, c: unknown, o: unknown) => unknown;
}

export type { InMessage, InitState, ActivityResult };
/* i18n-ignore-end */

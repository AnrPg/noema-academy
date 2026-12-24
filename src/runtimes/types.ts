/* The activity runtimes as plugins of the microkernel (kind 'runtime'; docs/ARCHITECTURE.md §6.4). A runtime shows one item of
   pack.activities (html-app@1, sim-spec@1, py-module@1, h5p@1, wasm-module@1, external-embed@1) in a box the activity core gives it,
   and speaks the activity protocol (docs/INTERACTIVE.md §8) with the core through a port. It never reaches the app's globals: what
   it needs from the app (words, the protocol's envelope, the learner's settings, the deployment's switches) comes in a RuntimeHost
   the core hands it when the runtime is created. */
import type { TerminalGateway } from '../ports/terminal.ts';
import type { StreamClient, StreamGateway } from '../ports/stream.ts';
import type { StreamKind } from '../contracts/streams.ts';
import type { ServerCall } from './code/types.ts';
import type { PluginManifest } from '../plugins/index.ts';
import type { ComputeHost } from './compute.ts';
import type { ToolGateway, ToolLinks } from '../ports/tool.ts';

/** a message of the activity protocol (out() of src/features/activities/domain/protocol.ts): what the core reads from a runtime */
export interface ProtocolMessage {
  readonly p: string;
  readonly v: number;
  readonly type: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly [extra: string]: unknown;
}

/** what the protocol's anti-corruption layer (ACTP.check of the core) says of a message a frame sent */
export type ProtocolCheck =
  | {
      readonly ok: true;
      readonly msg: {
        readonly type: string;
        readonly id?: string;
        readonly re?: string;
        readonly payload: Readonly<Record<string, unknown>>;
      };
    }
  | { readonly ok: false; readonly why: string; readonly ignore?: boolean; readonly version?: boolean };

/** what a runtime gets from the app (the activity core builds it) */
export interface RuntimeHost {
  /** the app's words (engine.act.* keys of i18n/engine) */
  t(key: string, vars?: Readonly<Record<string, string | number>>): string;
  /** a message of the activity protocol in its envelope */
  message(type: string, payload?: Readonly<Record<string, unknown>>, extra?: Readonly<Record<string, unknown>>): ProtocolMessage;
  /** one of the learner's account settings (S.settings) */
  setting(key: string): unknown;
  /** changes one account setting and saves it */
  setSetting(key: string, value: unknown): void;
  /** the deployment's switches of the runtimes (NOEMA_CONFIG.activities) */
  flags(): Readonly<Record<string, unknown>>;
  /** a problem the learner need not see (the console) */
  warn(...what: readonly unknown[]): void;
  /** the time now (ms) */
  now(): number;
  /** a message a frame sent, checked by the protocol's rules (shape, size, the payload of its type) */
  check(raw: unknown): ProtocolCheck;
  /** the URL of one of the app's own files under engine/ (the H5P player), as the page reaches it */
  asset(path: string): string;
  /** the engines, the expression language, the content checks of sim-spec@1 and the pack's parts (compute.ts) */
  readonly compute: ComputeHost;
  /** the open pack's activities items by id (ACT.ITEMS) */
  items(): Readonly<Record<string, unknown>>;
  /** the expression language (NoemaCore.engines.expr), or null where it is not loaded */
  expr(): ExprCheck | null;
  /** another runtime as it is registered now (wasm-module@1 shows its own spec with sim-spec@1), or null */
  loadedRuntime(id: string): ActivityRuntime | null;
  /** one of the deployment's settings (NOEMA_CONFIG[key]: py-module@1 reads 'py') */
  config(key: string): unknown;
  /** a number in the learner's format */
  num(n: number, opts?: Intl.NumberFormatOptions): string;
  /** the sim-spec@1 view for a runtime that computes the outputs itself (py-module@1), or null where sim-spec@1 is not here */
  simView(box: HTMLElement, ctx: SimViewContext, opts: SimViewOptions): SimView | null;
  /** the code workshop (#/playground; docs/INTERACTIVE_CODE.md "The code workshop"), only where the app has it (the frame): code@1's
      "Open in workshop" opens the activity's own project there, made from these files the first time; the app adds the
      subject and the address of the exercise to come back to */
  openWorkshop?(payload: WorkshopPayload): void;
  /** the tools of tool-task@1 (docs/TOOL_TASKS.md, ADR 057), only where the app wires them (src/composition/tool-tasks.ts): it
      prepares, checks and resets a task in the real software, on the device or through our API */
  readonly tools?: ToolGateway;
  /** the learner's linked tools and their choice per course (tool-task@1's linking helper, the course's choice, ⋮ Manage) */
  readonly toolLinks?: ToolLinks;
  /** the open subject's id (the course a choice belongs to), or null */
  subject?(): string | null;
  /** the terminal workspaces of tool-task@1's terminal@1 (docs/TOOL_TASKS.md §19, ADR 072 "Phase 4b"): code.open_workspace and
      the terminal's WebSocket through our API, only where the app has an API */
  readonly terminals?: TerminalGateway | null;
  /** the terminal on the screen (xterm.js in build/terminal.js, loaded the first time a terminal task opens) */
  readonly terminalScreen?: (() => Promise<TerminalScreen>) | null;
  /** the desktop workspaces of tool-task@1's desktop@1 (docs/TOOL_TASKS.md §20): workspace.open, the streams' tickets and
      the ICE servers through our API, only where the app has an API */
  readonly streams?: StreamGateway | null;
  /** a stream's client on the screen (Selkies in build/tools.js; KasmVNC's noVNC in build/vnc.js, loaded the first time) */
  readonly streamClient?: ((kind: StreamKind) => Promise<StreamClient>) | null;
  /** code.run_server through our API (src/adapters/device/code-server.ts), for code@1's server languages (docs/INTERACTIVE_CODE.md
      "The server runner: the screens"); missing or null where this app has no API: those languages then say they need a
      connection */
  readonly runServer?: ServerCall | null;
}

/** what code@1 hands the workshop: the activity, its language and the learner's files as they are now */
export interface WorkshopPayload {
  readonly activityId: string;
  /** the activity's title in the learner's language */
  readonly title?: string;
  readonly language: string;
  readonly files: Readonly<Record<string, string>>;
  readonly entry: string;
  /** sql: the tables and rows (sql.setup), as the project's setup.sql */
  readonly sqlSetup?: string;
  /** what the Input box holds */
  readonly stdin?: string;
  /** code run before the program (python, javascript, typescript) */
  readonly setup?: string;
  /** python: the packages the activity offers */
  readonly packages?: readonly string[];
}

/** what the sim-spec@1 view gets from the runtime that hosts it */
export interface SimViewContext {
  readonly act: ActivityItem;
  readonly init: ActivityInit | null;
  onMessage(message: ProtocolMessage): void;
  onFail(code: string): void;
}
/** the engine of a hosted sim-spec@1 view: it computes the outputs of the latest inputs */
export interface SimViewRunner {
  run(inputs: unknown, done: (outputs: unknown) => void): void;
  measure(): void;
  close(): void;
}
export interface SimViewOptions {
  readonly engine: { readonly id: string };
  /** the options of the spec's check (py-module@1: { python: true }) */
  readonly check: Readonly<Record<string, unknown>>;
  readonly runner: () => SimViewRunner;
  /** more state saved beside the controls' values */
  readonly stateExtra: () => Readonly<Record<string, unknown>>;
  /** once the spec has passed its check: the runtime adds its own parts to the view's root */
  readonly decorate: (root: HTMLElement) => void;
}
export interface SimView {
  send(type: string, payload?: unknown, extra?: unknown): void;
  close(): void;
  values(): unknown;
  reveal?(): void;
  saveSoon?(): void;
}

/** the expression language as a runtime's checks use it */
export interface ExprCheck {
  check(src: string, opts?: { readonly vars?: readonly string[] }): readonly { readonly msg: string }[];
}

/** an engine of sim-spec@1 that a runtime brings (wasm@1), in the shape the activity core registers (ACT.registerEngine) */
export interface SimEngineDef {
  readonly id: string;
  check?(spec: Readonly<Record<string, unknown>>): readonly string[];
  /** on the page: the spec's expressions compiled once → the inputs of each run */
  prepare?(
    spec: Readonly<Record<string, unknown>>,
    compile: (src: string) => (env: Readonly<Record<string, unknown>>) => unknown,
  ): (env: Readonly<Record<string, unknown>>) => unknown;
  create(spec: Readonly<Record<string, unknown>>, opts?: unknown): { run(inputs: unknown): unknown };
  /** the engine's code as text for its Worker (self.noemaEngine = { create }) */
  readonly workerSource?: string;
}

/** an item of pack.activities as the runtime reads it: untrusted data, checked before use */
export type ActivityItem = Readonly<Record<string, unknown>> & { readonly id: string; readonly runtime: string };

/** what the core sends in init (docs/INTERACTIVE.md §8.2); a runtime reads only what it needs */
export interface ActivityInit {
  readonly activityId?: string;
  readonly exerciseId?: string | null;
  readonly strings?: Readonly<Record<string, unknown>>;
  readonly [field: string]: unknown;
}

/** what the core hands mount() */
export interface MountContext {
  readonly act: ActivityItem;
  readonly init: ActivityInit | null;
  readonly title: string;
  /** a message to the core (checked there by the protocol's anti-corruption layer, as if it came from a frame) */
  onMessage(message: ProtocolMessage): void;
  /** the activity cannot run: a failure code (the core shows the fallback, with failText's words when the runtime has them) */
  onFail(code: string): void;
  /** a runtime that waited (waits()) is now live */
  onLive?(): void;
}

/** what mount() returns: the core's handle on the running activity */
export interface RuntimePort {
  send(type: string, payload?: unknown, extra?: unknown): void;
  close(): void;
  /** the values the checks grader reads (sim-spec@1) */
  values?(): unknown;
  /** after Check (an exercise): what the activity shows then */
  reveal?(): void;
}

/** a runtime's own words for a failure code; restart: the core offers Restart */
export interface FailText {
  readonly text: string;
  readonly restart: boolean;
}

/** a runtime ready for the activity core (ACT.registerRuntime) */
export interface ActivityRuntime {
  readonly id: string;
  readonly version: number;
  mount(box: HTMLElement, ctx: MountContext): RuntimePort;
  /** true while the item shows only a card and holds no live slot (the core waits for onLive) */
  waits?(act: ActivityItem): boolean;
  /** its own words for a failure code (else the core's), for the item that failed */
  failText?(code: string, act?: ActivityItem): FailText | null;
  available?(): boolean;
  unavailable?(): string | null;
  /** the engines of sim-spec@1 it brings (the core registers them when the runtime is made) */
  readonly engines?: readonly SimEngineDef[];
  /** it renders in the app's DOM and takes the height it needs */
  readonly autoHeight?: boolean;
  readonly startTimeoutMs?: number;
}

/** the code of a runtime: made for one host; null when the deployment has it off */
export interface RuntimeModule {
  create(host: RuntimeHost): ActivityRuntime | null;
}

/** where a runtime can run, known before its code is loaded: 'website' = the site over http(s) with a service worker's cache,
    Workers and WebAssembly; note: the key of the words the fallback shows elsewhere */
export interface RuntimeAvailability {
  readonly where: 'website';
  readonly note: string;
}

/** 'on': on unless config.js switches it off; 'opt-in': off unless config.js sets it to true */
export type RuntimeSwitch = 'on' | 'opt-in';

/** a runtime as the registry knows it before its code is loaded */
export interface RuntimePlugin {
  readonly manifest: PluginManifest;
  readonly switch: RuntimeSwitch;
  /** the engines of sim-spec@1 it brings (src/runtimes/manifests.ts) */
  readonly engines: readonly string[];
  /** where it can run at all, when not everywhere (manifests.ts availableHere) */
  readonly available?: RuntimeAvailability;
  readonly entry: () => Promise<RuntimeModule>;
}

/** a terminal drawn in a box (build/terminal.js: xterm.js with its fit add-on) */
export interface TerminalView {
  /** the shell's output */
  write(bytes: Uint8Array | string): void;
  /** what the learner types (keys, a paste) */
  onData(l: (text: string) => void): void;
  /** the terminal's size in characters changed (the box changed) */
  onResize(l: (cols: number, rows: number) => void): void;
  /** fits the terminal to its box → its size */
  fit(): { readonly cols: number; readonly rows: number };
  /** puts text at the prompt as a paste would (never with Enter) */
  paste(text: string): void;
  focus(): void;
  clear(): void;
  dispose(): void;
}
export interface TerminalScreen {
  mount(box: HTMLElement, o: { readonly label: string }): TerminalView;
}

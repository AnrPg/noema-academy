/**
 * The Tool port (docs/adr/057-tool-tasks.md, docs/TOOL_TASKS.md): how Noema sees inside the real software a learner works in
 * (AWS, later Blender, Excel, Databricks…). Every tool's adapter answers the same six calls, like every device fits the
 * same socket: describe, prepare, observe, check, highlight (where the tool allows it) and reset. An adapter is
 * deterministic code: no AI, no learner code. Its formats stop at its anti-corruption layer: what it hands back is the
 * snapshot of src/contracts/tool-task.ts (plain JSON), never a credential.
 *
 * The contract suite every adapter passes: src/ports/contract/tool.contract.ts.
 */
import type { AsyncResult, Result } from '../kernel/result.ts';
import type { Assertion, ToolCheckReport, ToolCredential, ToolDescriptor, ToolEnvironment, ToolSnapshot } from '../contracts/tool-task.ts';
import type { ToolQuery } from '../contracts/tool-sql.ts';
import type { ProbeTargets, WorkspaceBlob } from '../contracts/workspaces.ts';

export type { ToolCredential } from '../contracts/tool-task.ts';

/** where one call reaches the tool */
export interface ToolSession {
  readonly environment: ToolEnvironment;
  /** the tool's region, when it has regions (AWS: "eu-central-1") */
  readonly region?: string;
  /** the learner's own credential (environments "real" and "free-account"); none for LocalStack */
  readonly credential?: ToolCredential;
  /** the learner's own host, for a tool whose hosts differ per learner (describe().learnerHost: a Databricks workspace, a
      Foundry stack); the adapter refuses one that is not of the tool's apiHosts (hostProblem) */
  readonly host?: string;
  /** where inside the tool to look (describe().scopePattern: the Foundry folder or project of the task's datasets; the
      learner's workspace id for terminal@1) */
  readonly scope?: string;
  /** whose workspace it must be (describe().workspace: terminal@1): the owner key of the person who asks (a keyed hash of
      their id, src/features/code-runner/application/ticket.ts ownerKey); set by the server, never by the device */
  readonly owner?: string;
  /** the task's fixed read-only queries (describe().queries: Databricks SQL), checked by queryProblems before they come here */
  readonly queries?: readonly ToolQuery[];
  /** what a workspace image's own probe reads (blender@1, wireshark@1: workspace.probe of the PUBLISHED task, set by the
      server; never the device's) */
  readonly probe?: ProbeTargets;
  /** the probe target the answer's saved line names (savedTargetOf of the PUBLISHED task: the learner's work, not a starting
      file, when the task names one; review 2 Q1); none: the first target */
  readonly savedTarget?: string;
  /** a workspace tool (desktop@1, blender@1, wireshark@1): the home-relative files whose sha256 the assertions read
      (files[path=…].sha256), which its probe hashes before the others (review P11) */
  readonly hashFirst?: readonly string[];
  /** environment companion (docs/adr/083): the probe's nonce — the server's single-use one for a published task
      (learn.tool_nonce), else the device's own random one; 32 hex */
  readonly nonce?: string;
  /** environment companion: the task folder on the learner's computer, a folder they granted and the task's folder inside it
      (src/contracts/companion.ts localTaskFolder); Blender's targets are relative to it */
  readonly local?: { readonly grant: string; readonly folder: string };
  /** environment companion, on our API: the probe's line the learner's device sent (learn.check_tool_task probeLine). The
      adapter parses it with the nonce instead of asking a Companion: the server never reaches the learner's computer */
  readonly line?: string;
  /** a call that takes longer is stopped */
  readonly signal?: AbortSignal;
  /** the top-level keys of describe().observes to read (review T7: only what the task's assertions name); none: all of them */
  readonly parts?: readonly string[];
  /** when the observation must be over (epoch ms, the adapter's clock): an adapter shares the time out between its parts and
      queries, and a part that cannot finish in time is left out as `partial` (code dependency.timeout) */
  readonly until?: number;
}

/** what prepare() made, so that reset() removes exactly that and nothing the learner made */
export interface PrepareReceipt {
  readonly tool: string;
  readonly created: readonly { readonly kind: string; readonly id: string }[];
}
export interface ResetReport {
  readonly removed: readonly { readonly kind: string; readonly id: string }[];
  /** what was already gone */
  readonly missing: readonly { readonly kind: string; readonly id: string }[];
  /** what it left because removing it would remove what the learner made too (a bucket they put their own files in) */
  readonly kept: readonly { readonly kind: string; readonly id: string }[];
}

/** where the learner should look: a resource of the tool (its kind and id), shown by the tool itself where it can */
export interface HighlightTarget {
  readonly kind: string;
  readonly id: string;
}

export interface Tool {
  /** what it is, what it can see and create (its catalogue entry, src/contracts/tool-task.ts TOOL_CATALOG) */
  describe(): ToolDescriptor;
  /** make the task's starting state from a declarative spec (the item's "prepare"); doing it twice changes nothing */
  prepare(spec: Readonly<Record<string, unknown>>, session: ToolSession): AsyncResult<PrepareReceipt>;
  /** a snapshot of the tool's state, as plain JSON (the keys of describe().observes) */
  observe(session: ToolSession): AsyncResult<ToolSnapshot>;
  /** the task's assertions over a snapshot: pure, the same engine everywhere (evaluate of src/contracts/tool-task.ts); `now`:
      the caller's clock, which bounds the time all the patterns of the check share (PATTERN_LIM.checkMs, review U2) */
  check(
    assertions: readonly Assertion[],
    snapshot: ToolSnapshot,
    opts?: { readonly hintsUsed?: number; readonly pass?: number; readonly now?: () => number },
  ): Result<ToolCheckReport>;
  /** show the learner where to look, inside the tool (only tools that can: channel A plugins, the browser extension) */
  highlight?(target: HighlightTarget, session: ToolSession): AsyncResult<boolean>;
  /** remove what prepare() made (as its receipt lists it); twice changes nothing; what the learner made stays */
  reset(receipt: PrepareReceipt, session: ToolSession): AsyncResult<ResetReport>;
}

/** the tools a deployment has, by id (src/composition/tools.ts) */
export interface ToolRegistry {
  get(id: string): Tool | null;
  ids(): readonly string[];
}

/** a check as the activity asks for it: the composition decides where it runs (the device, or our API for a real account) */
export interface ToolCheckRequest {
  readonly activityId: string;
  readonly tool: string;
  readonly environment: ToolEnvironment;
  readonly region?: string;
  readonly host?: string;
  readonly scope?: string;
  readonly queries?: readonly ToolQuery[];
  /** the published pack the task comes from (its publisher and subject): the server reads the checks from it where it can */
  readonly publisher?: string;
  readonly subject?: string;
  /** the version of the device's copy of that pack (its "version"), so the server can say when the published one differs */
  readonly packVersion?: string;
  /** environment companion (docs/adr/083): the task folder on the learner's computer and what Blender's probe reads there,
      from the device's copy of the task (the Companion runs the probe; a published grade is the server's, from the line) */
  readonly local?: { readonly grant: string; readonly folder: string; readonly targets?: readonly string[]; readonly savedTarget?: string };
  readonly assertions: readonly Assertion[];
  readonly hintsUsed: number;
  /** a link's test: one assertion, only its part read, no event and no audit (learn.check_tool_task probe, review T19) */
  readonly probe?: boolean;
  readonly pass?: number;
}

/** a tool task as its published pack holds it: what the server grades with instead of what the device sends */
export interface PublishedToolTask {
  readonly tool: string;
  /** where its author lets the learner work (its "environments", the default first; absent in the pack: the tool's default
      only): learn.check_tool_task refuses any other (rule tool.where, reason not-offered; phase 6 review 1, C2) */
  readonly environments?: readonly string[];
  readonly assertions: readonly Assertion[];
  readonly pass?: number;
  readonly queries?: readonly ToolQuery[];
  /** how many hints its steps have in all: the most a learner can have used (the server clamps hintsUsed to it) */
  readonly hints?: number;
  /** the sha256 of the pack file it was read from (the provenance of the check) */
  readonly packSha256: string;
  /** the pack's own version (its "version"), when it has one: the device compares it with its copy's (review U6) */
  readonly packVersion?: string;
  /** a workspace task (terminal@1, desktop@1): the image, starting files and folder its pack names. code.open_workspace opens
      these, never what the device sends, for a task of a published pack (docs/adr/072 "Review 1: who may open a workspace") */
  readonly workspace?: {
    readonly image: string;
    readonly files?: Readonly<Record<string, string>>;
    readonly cwd?: string;
    /** phase 5: the binary starting files (published at <publisher>/<subject>/tool-files/<sha256>, uploaded after the open) */
    readonly blobs?: Readonly<Record<string, WorkspaceBlob>>;
    /** phase 5: the file the desktop's program opens at start */
    readonly open?: string;
    /** phase 5: what the image's probe reads (learn.check_tool_task passes these, never the device's) */
    readonly probe?: ProbeTargets;
  };
  /** a task on the learner's own computer (environment companion, docs/adr/084): its folder's name, its starting files, the
      file the program opens, what Blender's probe reads (relative to the task folder), the program's oldest version */
  readonly local?: {
    readonly folder?: string;
    readonly blobs?: Readonly<Record<string, WorkspaceBlob>>;
    readonly open?: string;
    readonly probe?: ProbeTargets;
    readonly minVersion?: string;
  };
}

/** where the server finds a published tool task (docs/adr/057 "Assertions from the published pack"): the public pack of a
    publisher's subject. null: no such pack or no such activity in it (an unpublished or local pack) */
export interface ToolTaskSource {
  find(ref: { readonly publisher: string; readonly subject: string; readonly activityId: string }): AsyncResult<PublishedToolTask | null>;
}

/** what the tool-task@1 runtime gets from the app (RuntimeHost.tools) */
export interface ToolGateway {
  /** can this tool be reached in this environment here (an adapter on the device, or our API with a saved credential)? */
  available(tool: string, environment: ToolEnvironment): boolean;
  prepare(
    activityId: string,
    tool: string,
    environment: ToolEnvironment,
    spec: Readonly<Record<string, unknown>>,
  ): AsyncResult<PrepareReceipt>;
  check(req: ToolCheckRequest): AsyncResult<ToolCheckReport>;
  reset(tool: string, environment: ToolEnvironment, receipt: PrepareReceipt): AsyncResult<ResetReport>;
}

/** one tool's link on this device as screens show it: never its secret (docs/TOOL_TASKS.md §16) */
export interface ToolLinkInfo {
  readonly tool: string;
  readonly kind: ToolCredential['kind'];
  /** the key as it may be shown: an access key's id, or a token's first and last characters ("dapi…3f9a") */
  readonly label: string;
  /** the learner's own host (a Databricks workspace, a Foundry stack) */
  readonly host?: string;
  /** where inside the tool to look (a Foundry folder) */
  readonly scope?: string;
  /** a Microsoft Entra app's tenant (Fabric) */
  readonly tenant?: string;
  readonly linkedAt: number;
  /** when the token stops working, when it says so itself (a JWT's exp) */
  readonly expiresAt?: number;
  readonly lastUsedAt?: number;
  /** the tasks it checked (activity ids, the last 50) */
  readonly usedBy: readonly string[];
}

/** what the learner gives to link a tool */
export interface ToolLinkInput {
  readonly credential: ToolCredential;
  readonly host?: string;
  readonly scope?: string;
}

/** where a learner does one tool's tasks in a course: the free emulator, their own account (asked once per subject), the
    program on their own computer through the Companion, or a workspace on our server (docs/adr/084; the owner's pick M5 A:
    a course whose tasks run on this computer or on our server asks once, as the AWS place does) */
export type ToolPlace = 'emulator' | 'account' | 'computer' | 'server';
export const TOOL_PLACES: readonly ToolPlace[] = ['emulator', 'account', 'computer', 'server'];

/** the learner's linked tools on this device and their choices (RuntimeHost.toolLinks; Settings › Accounts, docs/UI_MAP.md).
    The secrets stay in DeviceSecrets (src/ports/device-secrets.ts), encrypted; they leave the device only in the header of a
    check through our API. Opening Settings › Accounts is navigation, not a verb of this port: the runtime's own option
    (createToolTaskRuntime's `manage`, src/composition/tools-piece.ts; review 2 U15). */
export interface ToolLinks {
  list(): Promise<readonly ToolLinkInfo[]>;
  /** is there a link for this tool now (from what was read last; list() reads again) */
  has(tool: string): boolean;
  /** tests the input against the tool (one read-only observation through our API) and keeps it only when the tool answers */
  link(tool: string, input: ToolLinkInput): AsyncResult<ToolLinkInfo>;
  /** tests the kept link again */
  test(tool: string): AsyncResult<ToolLinkInfo>;
  /** forgets the link and wipes its secret from this device */
  unlink(tool: string): Promise<void>;
  /** LocalStack's endpoint on this device (default http://localhost:4566) */
  localstack(): string;
  /** a new endpoint: false when it is not an http(s) origin */
  setLocalstack(url: string): Promise<boolean>;
  /** the course's choice for a tool, or null when the learner has not chosen */
  place(subject: string, tool: string): ToolPlace | null;
  setPlace(subject: string, tool: string, place: ToolPlace | null): void;
  /** every course's choices: subject → tool → place */
  places(): Readonly<Record<string, Readonly<Record<string, ToolPlace>>>>;
  /** can a check through our API run here at all (the deployment's API address)? */
  remote(): boolean;
}

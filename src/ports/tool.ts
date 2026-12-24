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

export type { ToolCredential } from '../contracts/tool-task.ts';

/** where one call reaches the tool */
export interface ToolSession {
  readonly environment: ToolEnvironment;
  /** the tool's region, when it has regions (AWS: "eu-central-1") */
  readonly region?: string;
  /** the learner's own credential (environments "real" and "free-account"); none for LocalStack */
  readonly credential?: ToolCredential;
  /** a call that takes longer is stopped */
  readonly signal?: AbortSignal;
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
  /** the task's assertions over a snapshot: pure, the same engine everywhere (evaluate of src/contracts/tool-task.ts) */
  check(
    assertions: readonly Assertion[],
    snapshot: ToolSnapshot,
    opts?: { readonly hintsUsed?: number; readonly pass?: number },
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
  readonly assertions: readonly Assertion[];
  readonly hintsUsed: number;
  readonly pass?: number;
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

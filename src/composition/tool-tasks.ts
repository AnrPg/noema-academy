/**
 * The tools of tool-task@1 (docs/adr/057): one adapter per tool of the catalogue (src/contracts/tool-task.ts TOOL_CATALOG), and
 * the gateway the tool-task@1 runtime gets (RuntimeHost.tools). The gateway decides where a check runs, by the catalogue:
 *   · an environment observed on the device (LocalStack): the adapter here observes, the shared engine checks;
 *   · an environment observed through our API (the learner's real or free account): the operation learn.check_tool_task,
 *     with the learner's credential, which the device keeps encrypted and sends for that call only (`remote`).
 * A new tool is one line in TOOL_ADAPTERS and its adapter folder; tool-tasks.test.ts keeps TOOL_ADAPTERS and the catalogue in step.
 */
import type { Tool, ToolRegistry } from '../ports/tool.ts';
import { awsTool } from '../adapters/aws/tool.ts';
import type { AwsFetch } from '../adapters/aws/client.ts';
import { databricksTool } from '../adapters/databricks/tool.ts';
import { fabricTool } from '../adapters/fabric/tool.ts';
import { foundryTool } from '../adapters/foundry/tool.ts';
import { desktopTool, terminalTool } from '../adapters/terminal/tool.ts';
import { blenderTool } from '../adapters/blender/tool.ts';
import { wiresharkTool } from '../adapters/wireshark/tool.ts';
import { fusionTool } from '../adapters/fusion/tool.ts';
import type { WorkspaceRunner } from '../ports/workspaces.ts';
import type { Companion } from '../ports/companion.ts';

export interface ToolDeps {
  /** the server's: src/adapters/tool-http/pinned-fetch.ts (public addresses only, no redirect) */
  readonly fetch: AwsFetch;
  readonly now: () => number;
  /** LocalStack's endpoint (config.js NOEMA_CONFIG.tools.localstack, or the learner's workspace) */
  readonly localstackUrl?: string;
  /** the server runner's workspaces (terminal@1, docs/adr/072 "Phase 4b"); none: a terminal task answers runner.unavailable */
  readonly workspaces?: WorkspaceRunner | null;
  /** the Noema Companion on the learner's computer (the device: fusion@1, blender@1 in environment companion, docs/adr/083);
      none on our API, where the device's probe line comes in the session */
  readonly companion?: Companion | null;
}

/** the adapter of each tool id */
export const TOOL_ADAPTERS: Readonly<Record<string, (d: ToolDeps) => Tool>> = Object.freeze({
  'aws@1': d => awsTool({ fetch: d.fetch, now: d.now, ...(d.localstackUrl ? { localstackUrl: d.localstackUrl } : {}) }),
  'databricks@1': d => databricksTool({ fetch: d.fetch, now: d.now }),
  'fabric@1': d => fabricTool({ fetch: d.fetch, now: d.now }),
  'foundry@1': d => foundryTool({ fetch: d.fetch, now: d.now }),
  'terminal@1': d => terminalTool({ runner: d.workspaces ?? null, now: d.now }),
  'desktop@1': d => desktopTool({ runner: d.workspaces ?? null, now: d.now }),
  'blender@1': d => blenderTool({ runner: d.workspaces ?? null, now: d.now, companion: d.companion ?? null }),
  'wireshark@1': d => wiresharkTool({ runner: d.workspaces ?? null, now: d.now }),
  'fusion@1': d => fusionTool({ companion: d.companion ?? null, now: d.now }),
});

export function createToolRegistry(d: ToolDeps, extra: readonly Tool[] = []): ToolRegistry {
  const made = new Map<string, Tool>();
  for (const t of extra) made.set(t.describe().id, t);
  return {
    get(id) {
      const have = made.get(id);
      if (have) return have;
      const make = Object.prototype.hasOwnProperty.call(TOOL_ADAPTERS, id) ? TOOL_ADAPTERS[id] : undefined;
      if (!make) return null;
      const t = make(d);
      made.set(id, t);
      return t;
    },
    ids: () => [...new Set([...Object.keys(TOOL_ADAPTERS), ...made.keys()])].sort(),
  };
}

// the gateway (where a check runs) is its own module, so that the device bundles it without the server's adapters
export { createToolGateway, type GatewayDeps } from './tool-tasks-gateway.ts';

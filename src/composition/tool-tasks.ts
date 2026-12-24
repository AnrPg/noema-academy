/**
 * The tools of tool-task@1 (docs/adr/057): one adapter per tool of the catalogue (src/contracts/tool-task.ts TOOL_CATALOG), and
 * the gateway the tool-task@1 runtime gets (RuntimeHost.tools). The gateway decides where a check runs, by the catalogue:
 *   · an environment observed on the device (LocalStack): the adapter here observes, the shared engine checks;
 *   · an environment observed through our API (the learner's real or free account): the operation learn.check_tool_task,
 *     with the learner's credential, which the device keeps encrypted and sends for that call only (`remote`).
 * A new tool is one line in TOOL_ADAPTERS and its adapter folder; tool-tasks.test.ts keeps TOOL_ADAPTERS and the catalogue in step.
 */
import { NoemaError } from '../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../kernel/result.ts';
import { TOOL_CATALOG, type ToolCheckReport, type ToolEnvironment } from '../contracts/tool-task.ts';
import type { PrepareReceipt, ResetReport, Tool, ToolCheckRequest, ToolGateway, ToolRegistry } from '../ports/tool.ts';
import { awsTool } from '../adapters/aws/tool.ts';
import type { AwsFetch } from '../adapters/aws/client.ts';
import { databricksTool } from '../adapters/databricks/tool.ts';
import { fabricTool } from '../adapters/fabric/tool.ts';
import { foundryTool } from '../adapters/foundry/tool.ts';

export interface ToolDeps {
  /** the server's: src/adapters/tool-http/pinned-fetch.ts (public addresses only, no redirect) */
  readonly fetch: AwsFetch;
  readonly now: () => number;
  /** LocalStack's endpoint (config.js NOEMA_CONFIG.tools.localstack, or the learner's workspace) */
  readonly localstackUrl?: string;
}

/** the adapter of each tool id */
export const TOOL_ADAPTERS: Readonly<Record<string, (d: ToolDeps) => Tool>> = Object.freeze({
  'aws@1': d => awsTool({ fetch: d.fetch, now: d.now, ...(d.localstackUrl ? { localstackUrl: d.localstackUrl } : {}) }),
  'databricks@1': d => databricksTool({ fetch: d.fetch, now: d.now }),
  'fabric@1': d => fabricTool({ fetch: d.fetch, now: d.now }),
  'foundry@1': d => foundryTool({ fetch: d.fetch, now: d.now }),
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

export interface GatewayDeps {
  readonly registry: ToolRegistry;
  /** the check through our API for an environment observed there; null where the app has no account or no API */
  readonly remote: ((req: ToolCheckRequest) => AsyncResult<ToolCheckReport>) | null;
  /** has the learner saved a credential for this tool on this device? */
  readonly hasCredential: (tool: string) => boolean;
}

export function createToolGateway(d: GatewayDeps): ToolGateway {
  const envOf = (tool: string, environment: ToolEnvironment) => {
    const t = d.registry.get(tool);
    const e =
      t?.describe().environments.find(x => x.id === environment) ?? TOOL_CATALOG[tool]?.environments.find(x => x.id === environment);
    return { tool: t, env: e ?? null };
  };
  const unknown = (tool: string, environment: string): NoemaError =>
    new NoemaError('plugin.unknown', `no tool ${tool} in ${environment} here`, { params: { tool, environment } });
  return {
    available(tool, environment) {
      const { tool: t, env } = envOf(tool, environment);
      if (!t || !env) return false;
      return env.where === 'device' ? true : d.remote !== null && (!env.credential || d.hasCredential(tool));
    },
    async prepare(_activityId, tool, environment, spec): AsyncResult<PrepareReceipt> {
      const { tool: t, env } = envOf(tool, environment);
      if (!t || !env) return err(unknown(tool, environment));
      // a real account is prepared by the learner, step by step, as the task says: Noema creates nothing there by itself
      if (env.where !== 'device') return ok({ tool, created: [] });
      return t.prepare(spec, { environment });
    },
    async check(req): AsyncResult<ToolCheckReport> {
      const { tool: t, env } = envOf(req.tool, req.environment);
      if (!t || !env) return err(unknown(req.tool, req.environment));
      if (env.where === 'api') {
        if (!d.remote) return err(new NoemaError('dependency.unavailable', 'checks of a real account need the app’s account and our API'));
        if (env.credential && !d.hasCredential(req.tool))
          return err(new NoemaError('tool.credential_missing', 'link your own account first'));
        return d.remote(req);
      }
      const o = await t.observe({
        environment: req.environment,
        ...(req.region ? { region: req.region } : {}),
        ...(req.host ? { host: req.host } : {}),
        ...(req.scope ? { scope: req.scope } : {}),
        ...(req.queries ? { queries: req.queries } : {}),
      });
      if (!o.ok) return o;
      return t.check(req.assertions, o.value, { hintsUsed: req.hintsUsed, ...(req.pass !== undefined ? { pass: req.pass } : {}) });
    },
    async reset(tool, environment, receipt): AsyncResult<ResetReport> {
      const { tool: t, env } = envOf(tool, environment);
      if (!t || !env) return err(unknown(tool, environment));
      if (env.where !== 'device') return ok({ removed: [], missing: [], kept: [...receipt.created] });
      return t.reset(receipt, { environment });
    },
  };
}

/**
 * The gateway of tool-task@1 (docs/adr/057): where a check runs, by the tool's catalogue entry (src/contracts/tool-task.ts):
 *   · an environment observed on the device (LocalStack): the registry's adapter observes, the shared engine checks;
 *   · an environment observed through our API (the learner's real or free account): `remote`, with the learner's credential,
 *     which the device keeps encrypted and sends for that call only. No adapter of that tool is needed on the device;
 *   · the program on the learner's own computer (environment companion, docs/adr/083): `local`, which asks the Companion for
 *     the probe's line and grades it on the device, or, for a published task while online, sends the line to our API.
 *     Noema prepares and removes nothing there (phase 6a).
 * A report also carries the snapshot's `partial` (the parts the tool could not read) and `observedAt`, as the server's answer does.
 * Used by the device (src/composition/tool-tasks-device.ts) and by the server's tests (src/composition/tool-tasks.ts).
 */
import { NoemaError } from '../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../kernel/result.ts';
import { TOOL_CATALOG, type ToolCheckReport, type ToolEnvironment } from '../contracts/tool-task.ts';
import type { PrepareReceipt, ResetReport, ToolCheckRequest, ToolGateway, ToolRegistry } from '../ports/tool.ts';

export interface GatewayDeps {
  readonly registry: ToolRegistry;
  /** the check through our API for an environment observed there; null where the app has no account or no API */
  readonly remote: ((req: ToolCheckRequest) => AsyncResult<ToolCheckReport>) | null;
  /** has the learner saved a credential for this tool on this device? */
  readonly hasCredential: (tool: string) => boolean;
  /** the check of an environment observed by the Companion; none where the device has no Companion */
  readonly local?: ((req: ToolCheckRequest) => AsyncResult<ToolCheckReport>) | null;
  /** is the Companion paired here and does it have this tool's program (its status, cached: available() is synchronous)? */
  readonly hasLocal?: (tool: string) => boolean;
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
      if (!env) return false;
      if (env.where === 'companion') return !!d.local && (d.hasLocal?.(tool) ?? false);
      return env.where === 'device' ? !!t : d.remote !== null && (!env.credential || d.hasCredential(tool));
    },
    async prepare(_activityId, tool, environment, spec): AsyncResult<PrepareReceipt> {
      const { tool: t, env } = envOf(tool, environment);
      if (!env) return err(unknown(tool, environment));
      // a real account is prepared by the learner, step by step, as the task says: Noema creates nothing there by itself
      if (env.where !== 'device') return ok({ tool, created: [] });
      if (!t) return err(unknown(tool, environment));
      return t.prepare(spec, { environment });
    },
    async check(req): AsyncResult<ToolCheckReport> {
      const { tool: t, env } = envOf(req.tool, req.environment);
      if (!env) return err(unknown(req.tool, req.environment));
      // the learner's own computer: the Companion takes the snapshot
      if (env.where === 'companion')
        return d.local ? d.local(req) : err(new NoemaError('companion.absent', 'no Companion on this computer'));
      // an account is observed by our API: the device needs no adapter of that tool
      if (env.where === 'api') {
        if (!d.remote) return err(new NoemaError('dependency.unavailable', 'checks of a real account need the app’s account and our API'));
        if (env.credential && !d.hasCredential(req.tool))
          return err(new NoemaError('tool.credential_missing', 'link your own account first'));
        return d.remote(req);
      }
      if (!t) return err(unknown(req.tool, req.environment));
      const o = await t.observe({
        environment: req.environment,
        ...(req.region ? { region: req.region } : {}),
        ...(req.host ? { host: req.host } : {}),
        ...(req.scope ? { scope: req.scope } : {}),
        ...(req.queries ? { queries: req.queries } : {}),
      });
      if (!o.ok) return o;
      const graded = t.check(req.assertions, o.value, { hintsUsed: req.hintsUsed, ...(req.pass !== undefined ? { pass: req.pass } : {}) });
      // what the tool could not read, and when it looked, go with the report (the screens say why a condition was not read)
      if (!graded.ok) return graded;
      return ok({
        ...graded.value,
        ...(o.value.partial?.length ? { partial: o.value.partial } : {}),
        observedAt: new Date(o.value.at).toISOString(),
      } as ToolCheckReport);
    },
    async reset(tool, environment, receipt): AsyncResult<ResetReport> {
      const { tool: t, env } = envOf(tool, environment);
      if (!env) return err(unknown(tool, environment));
      if (env.where !== 'device') return ok({ removed: [], missing: [], kept: [...receipt.created] });
      if (!t) return err(unknown(tool, environment));
      return t.reset(receipt, { environment });
    },
  };
}

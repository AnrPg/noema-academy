/**
 * The tools of tool-task@1 on the learner's device (docs/adr/057, docs/TOOL_TASKS.md §6 and §16): the gateway the runtime gets
 * (RuntimeHost.tools) and the learner's linked tools (RuntimeHost.toolLinks, Settings › Data and sync › Linked tools), made once
 * per page by the runtimes' piece (src/composition/runtimes.ts).
 *   · LocalStack is observed here, by the AWS adapter, at the endpoint the learner set (Linked tools › AWS; default
 *     http://localhost:4566), with LocalStack's own keys test/test;
 *   · an account is checked through our API (learn.check_tool_task): the key, read from DeviceSecrets for that one call, goes in
 *     the Noema-Tool-Credential header, never in the input; the host and scope kept with it go in the input.
 * The other tools' adapters (Databricks, Fabric, Foundry) run on the server only: the device never calls their APIs itself.
 */
import { NoemaError } from '../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../kernel/result.ts';
import { encodeToolCredential, type ToolCheckReport, type ToolCredential } from '../contracts/tool-task.ts';
import type { DeviceSecrets } from '../ports/device-secrets.ts';
import type { Tool, ToolCheckRequest, ToolGateway, ToolRegistry } from '../ports/tool.ts';
import { awsTool } from '../adapters/aws/tool.ts';
import type { AwsFetch } from '../adapters/aws/client.ts';
import { createToolGateway } from './tool-tasks-gateway.ts';
import { createToolLinks, type ToolLinksImpl } from './tool-links.ts';

/** the check through our API as a call: input and the credential's header → the report (an HTTP transport's callWith) */
export type RemoteCall = (input: Readonly<Record<string, unknown>>, headers: Readonly<Record<string, string>>) => Promise<unknown>;

export interface DeviceToolsDeps {
  readonly fetch: AwsFetch;
  readonly now: () => number;
  readonly secrets: DeviceSecrets;
  readonly account: () => string;
  readonly settings: { get(key: string): unknown; set(key: string, value: unknown): void };
  /** learn.check_tool_task through our API; null where the deployment has none (config apiUrl) */
  readonly call: RemoteCall | null;
  readonly manage?: (tool?: string) => void;
  /** more adapters (a test's fake tool) */
  readonly extra?: readonly Tool[];
}

export interface DeviceTools {
  readonly gateway: ToolGateway;
  readonly links: ToolLinksImpl;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** the report of learn.check_tool_task's answer, or null when it is not one */
function reportOf(v: unknown): ToolCheckReport | null {
  if (
    !isObj(v) ||
    typeof v.score !== 'number' ||
    typeof v.passed !== 'boolean' ||
    typeof v.detail !== 'string' ||
    !Array.isArray(v.results)
  )
    return null;
  return { score: v.score, passed: v.passed, detail: v.detail, results: v.results as ToolCheckReport['results'] };
}

export function createDeviceTools(d: DeviceToolsDeps): DeviceTools {
  const remote = d.call
    ? async (req: ToolCheckRequest, credential: ToolCredential): AsyncResult<ToolCheckReport> => {
        const call = d.call;
        if (!call) return err(new NoemaError('dependency.unavailable', 'no API here'));
        const input: Record<string, unknown> = {
          activityId: req.activityId,
          tool: req.tool,
          environment: req.environment,
          assertions: req.assertions,
          hintsUsed: req.hintsUsed,
          ...(req.region ? { region: req.region } : {}),
          ...(req.host ? { host: req.host } : {}),
          ...(req.scope ? { scope: req.scope } : {}),
          ...(req.queries?.length ? { queries: req.queries } : {}),
          ...(req.publisher ? { publisher: req.publisher } : {}),
          ...(req.subject ? { subject: req.subject } : {}),
          ...(req.pass !== undefined ? { pass: req.pass } : {}),
        };
        try {
          const r = reportOf(await call(input, { 'noema-tool-credential': encodeToolCredential(credential) }));
          return r ? ok(r) : err(new NoemaError('dependency.unavailable', 'the check did not answer with a report'));
        } catch (e) {
          return err(e instanceof NoemaError ? e : new NoemaError('dependency.unavailable', 'the check did not answer', { cause: e }));
        }
      }
    : null;
  const links = createToolLinks({
    secrets: d.secrets,
    account: d.account,
    now: d.now,
    remote,
    settings: d.settings,
    ...(d.manage ? { manage: d.manage } : {}),
  });
  // the AWS adapter at the learner's LocalStack: made again when the endpoint changes
  let aws: { url: string; tool: Tool } | null = null;
  const extra = new Map((d.extra ?? []).map(t => [t.describe().id, t] as const));
  const registry: ToolRegistry = {
    get(id) {
      const x = extra.get(id);
      if (x) return x;
      if (id !== 'aws@1') return null;
      const url = links.localstack();
      if (aws?.url !== url) aws = { url, tool: awsTool({ fetch: d.fetch, now: d.now, localstackUrl: url }) };
      return aws.tool;
    },
    ids: () => [...new Set(['aws@1', ...extra.keys()])].sort(),
  };
  const gateway = createToolGateway({
    registry,
    remote: remote
      ? async req => {
          const k = await links.credential(req.tool);
          if (!k) return err(new NoemaError('tool.credential_missing', 'link your own account first'));
          const r = await remote({ ...req, ...(k.host ? { host: k.host } : {}), ...(k.scope ? { scope: k.scope } : {}) }, k.credential);
          if (r.ok) await links.touch(req.tool, req.activityId);
          return r;
        }
      : null,
    hasCredential: tool => links.has(tool),
  });
  return { gateway, links };
}

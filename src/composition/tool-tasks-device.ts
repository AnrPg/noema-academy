/**
 * The tools of tool-task@1 on the learner's device (docs/adr/057, docs/TOOL_TASKS.md §6 and §16): the gateway the runtime gets
 * (RuntimeHost.tools) and the learner's linked tools (RuntimeHost.toolLinks, Settings › Accounts), made once
 * per page by the tools' piece (src/composition/tools-piece.ts, build/tools.js).
 *   · LocalStack is observed here, by the AWS adapter, at the endpoint the learner set (Settings › Accounts › AWS; default
 *     http://localhost:4566), with LocalStack's own keys test/test. When it does not answer, a second look without CORS
 *     (`reachable`) tells "not running" from "running, but refusing this site" (LocalStack's own origin check, review T5);
 *   · an account is checked through our API (learn.check_tool_task): the key, read from DeviceSecrets for that one call, goes in
 *     the Noema-Tool-Credential header, never in the input; the host and scope kept with it go in the input; so do the publisher
 *     and subject of the published pack the open course comes from (`published`, review T3), so that the server grades with the
 *     pack's checks, not the device's, and the version of the device's copy (packVersion, review 2 U6): an answer whose
 *     pack.differs is set comes back as the report's `packDiffers`, and the runtime asks the learner to update the course.
 * A report keeps what the tool could not read (`partial`) and when it looked (`observedAt`), for the screens (review T9), and
 * for a program's task the saved file the check read (`saved`: “Checked <file> as saved at <time>”, Q2 A of phase 5). A
 * refused key is told apart from a permission the key lacks (params.refused = 'key', review T10).
 * The other tools' adapters (Databricks, Fabric, Foundry) run on the server only: the device never calls their APIs itself.
 */
import { NoemaError } from '../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../kernel/result.ts';
import { TOOL_CATALOG, encodeToolCredential, type ToolCheckReport, type ToolCredential } from '../contracts/tool-task.ts';
import type { DeviceSecrets } from '../ports/device-secrets.ts';
import type { ToolPlaces } from '../ports/tool-places.ts';
import type { Tool, ToolCheckRequest, ToolGateway, ToolRegistry } from '../ports/tool.ts';
import { awsTool } from '../adapters/aws/tool.ts';
import { credentialRefused as awsKeyRefused, type AwsFetch } from '../adapters/aws/client.ts';
import { credentialRefused as restKeyRefused } from '../adapters/tool-http/rest.ts';
import { createToolGateway } from './tool-tasks-gateway.ts';
import { createToolLinks, type ToolLinksImpl } from './tool-links.ts';

/** the check through our API as a call: input and the credential's header → the report (an HTTP transport's callWith) */
export type RemoteCall = (input: Readonly<Record<string, unknown>>, headers: Readonly<Record<string, string>>) => Promise<unknown>;

/** the published pack the open course comes from (a course added from Explore: its publisher's id and the published id) */
export interface PublishedRef {
  readonly publisher: string;
  readonly subject: string;
  /** the version of the device's copy of the pack (its "version"): the server answers pack.differs when the published one is
      another (review 2 U6) */
  readonly version?: string;
}

export interface DeviceToolsDeps {
  readonly fetch: AwsFetch;
  readonly now: () => number;
  readonly secrets: DeviceSecrets;
  /** the open account, or null */
  readonly account: () => string | null;
  readonly places: ToolPlaces;
  /** learn.check_tool_task through our API; null where the deployment has none (config apiUrl) */
  readonly call: RemoteCall | null;
  /** the published pack of the open course, or null (a local, own or library pack) */
  readonly published?: () => PublishedRef | null;
  /** does anything answer at this URL at all (a look without CORS: an opaque answer is enough)? */
  readonly reachable?: (url: string) => Promise<boolean>;
  /** more adapters (a test's fake tool) */
  readonly extra?: readonly Tool[];
}

export interface DeviceTools {
  readonly gateway: ToolGateway;
  readonly links: ToolLinksImpl;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const PUBLISHER_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** the report of learn.check_tool_task's answer, with what the tool could not read, when it looked, and whether the published
    pack it was graded with differs from the device's copy (`packDiffers`); null when it is not one */
export function reportOf(v: unknown): ToolCheckReport | null {
  if (
    !isObj(v) ||
    typeof v.score !== 'number' ||
    typeof v.passed !== 'boolean' ||
    typeof v.detail !== 'string' ||
    !Array.isArray(v.results)
  )
    return null;
  const partial = Array.isArray(v.partial)
    ? v.partial.filter((p): p is { key: string; code: string } => isObj(p) && typeof p.key === 'string' && typeof p.code === 'string')
    : [];
  return {
    score: v.score,
    passed: v.passed,
    detail: v.detail,
    results: v.results as ToolCheckReport['results'],
    ...(partial.length ? { partial: partial.map(p => ({ key: p.key, code: p.code })) } : {}),
    ...(typeof v.observedAt === 'string' ? { observedAt: v.observedAt } : {}),
    // a published grade whose pack is not the device's copy (review 2 U6): the course has a newer version
    ...(isObj(v.pack) && v.pack.differs === true ? { packDiffers: true } : {}),
    // a program's task (blender@1, wireshark@1): the saved file the check read and when it was saved (Q2 A of phase 5)
    ...(isObj(v.saved) && typeof v.saved.file === 'string' && v.saved.file && v.saved.file.length <= 256
      ? {
          saved: {
            file: v.saved.file,
            ...(typeof v.saved.at === 'string' ? { at: v.saved.at } : {}),
            ...(v.saved.problem === 'missing' || v.saved.problem === 'unreadable' || v.saved.problem === 'too-big'
              ? { problem: v.saved.problem }
              : {}),
          },
        }
      : {}),
  };
}

/** a refusal of the key itself (wrong, revoked or expired), told apart from a permission the key lacks */
export function markKeyRefused(e: NoemaError): NoemaError {
  if (e.code !== 'tool.denied' || e.params.refused === 'key') return e;
  const key = awsKeyRefused(e) || restKeyRefused(e) || e.status === 401;
  return key
    ? new NoemaError('tool.denied', e.message, {
        params: { ...e.params, refused: 'key' },
        ...(e.status !== undefined ? { status: e.status } : {}),
      })
    : e;
}

export function createDeviceTools(d: DeviceToolsDeps): DeviceTools {
  const remote = d.call
    ? async (req: ToolCheckRequest, credential: ToolCredential | null): AsyncResult<ToolCheckReport> => {
        const call = d.call;
        if (!call) return err(new NoemaError('dependency.unavailable', 'no API here'));
        // a link's test is a probe: never a course's task, so it names no published pack (the server refuses both)
        const pub: PublishedRef | null = req.probe
          ? null
          : req.publisher && req.subject
            ? { publisher: req.publisher, subject: req.subject, ...(req.packVersion ? { version: req.packVersion } : {}) }
            : (d.published?.() ?? null);
        const named = !!pub && PUBLISHER_RE.test(pub.publisher) && !!pub.subject;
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
          ...(named ? { publisher: pub.publisher, subject: pub.subject } : {}),
          ...(named && pub.version ? { packVersion: pub.version } : {}),
          ...(req.pass !== undefined ? { pass: req.pass } : {}),
          ...(req.probe ? { probe: true } : {}),
        };
        try {
          // a tool without a credential (terminal@1: the learner's own workspace on our runner) sends no key
          const r = reportOf(await call(input, credential ? { 'noema-tool-credential': encodeToolCredential(credential) } : {}));
          return r ? ok(r) : err(new NoemaError('dependency.unavailable', 'the check did not answer with a report'));
        } catch (e) {
          return err(
            markKeyRefused(
              e instanceof NoemaError ? e : new NoemaError('dependency.unavailable', 'the check did not answer', { cause: e }),
            ),
          );
        }
      }
    : null;
  const links = createToolLinks({
    secrets: d.secrets,
    account: d.account,
    now: d.now,
    remote,
    places: d.places,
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
  const inner = createToolGateway({
    registry,
    remote: remote
      ? async req => {
          if (TOOL_CATALOG[req.tool]?.environments.find(e => e.id === req.environment)?.credential === false) return remote(req, null);
          const k = await links.credential(req.tool);
          if (!k) return err(new NoemaError('tool.credential_missing', 'link your own account first'));
          const r = await remote({ ...req, ...(k.host ? { host: k.host } : {}), ...(k.scope ? { scope: k.scope } : {}) }, k.credential);
          if (r.ok) await links.touch(req.tool, req.activityId).catch(() => undefined);
          return r;
        }
      : null,
    hasCredential: tool => links.has(tool),
  });
  /** LocalStack did not answer: running but refusing this site's origin, or not there at all? */
  const why = async <T>(r: Awaited<AsyncResult<T>>, tool: string, environment: string): Promise<Awaited<AsyncResult<T>>> => {
    if (r.ok || r.error.code !== 'tool.unreachable' || tool !== 'aws@1' || environment !== 'localstack' || !d.reachable) return r;
    const url = links.localstack();
    const up = await d.reachable(`${url}/_localstack/health`).catch(() => false);
    return up
      ? err(
          new NoemaError('tool.unreachable', 'LocalStack answers, but not to this site (its CORS origin check)', {
            params: { rule: 'cors', url },
          }),
        )
      : r;
  };
  const gateway: ToolGateway = {
    available: (tool, environment) => inner.available(tool, environment),
    prepare: async (activityId, tool, environment, spec) =>
      why(await inner.prepare(activityId, tool, environment, spec), tool, environment),
    check: async req => why(await inner.check(req), req.tool, req.environment),
    reset: async (tool, environment, receipt) => why(await inner.reset(tool, environment, receipt), tool, environment),
  };
  return { gateway, links };
}

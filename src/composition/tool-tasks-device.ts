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
 *
 * The program on the learner's own computer (environment companion: fusion@1, blender@1; docs/adr/083, 084) is observed by
 * the Noema Companion (the Companion port, `companion`). Its status and programs are read at most every 10 s (available() is
 * synchronous: the last reading answers, and a stale one is read again behind it) and kept for the screens (`local`). A check
 * of a published task while online asks learn.tool_nonce for a single-use nonce, has the Companion run the probe with it and
 * sends the line to learn.check_tool_task, which grades it with the published checks (observedOn learner-device); any other
 * check (a local or own pack, or offline) parses the line here with the same parser and grades it with the device's checks
 * (assertionsFrom device). The Companion is never asked before the browser may reach it: its status says `unasked` until a
 * click of the learner asks (the screens of phase 6, W11).
 */
import { NoemaError } from '../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../kernel/result.ts';
import {
  TOOL_CATALOG,
  encodeToolCredential,
  parsePath,
  readSavedFile,
  type Assertion,
  type ToolCheckReport,
  type ToolCredential,
  type ToolDescriptor,
} from '../contracts/tool-task.ts';
import {
  COMPANION_LIM,
  LOCAL_NONCE_RE,
  LOCAL_PROBES,
  PUBLISHER_RE,
  companionFileExtOk,
  type LocalProgram,
} from '../contracts/companion.ts';
import type { Companion, CompanionStatus } from '../ports/companion.ts';
import type { ToolSession } from '../ports/tool.ts';
import { fusionTool } from '../adapters/fusion/tool.ts';
import { companionProbeTool, localProbeRequest, randomNonce } from '../adapters/companion-probe/tool.ts';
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
  /** the Noema Companion on this computer (src/adapters/companion-http); none: no task on the computer can be checked */
  readonly companion?: Companion | null;
  /** learn.tool_nonce through our API; null where the deployment has none */
  readonly nonceCall?: ((input: Readonly<Record<string, unknown>>) => Promise<unknown>) | null;
  /** a fresh nonce of 32 hex (default: the platform's crypto) */
  readonly nonce?: () => string;
}

/** what the device last read of the Companion (the screens of phase 6 show it) */
export interface LocalState {
  readonly status: CompanionStatus;
  readonly programs: readonly LocalProgram[];
  readonly at: number;
}
export interface LocalTools {
  readonly companion: Companion;
  /** the last reading, or null before the first */
  state(): LocalState | null;
  /** reads the Companion's status and programs again; `ask` from the learner's click (the browser may ask for its permission) */
  refresh(opts?: { readonly ask?: boolean }): Promise<LocalState>;
  /** puts a task's starting files into its folder on the computer (phase 6 review 1, C3): each of `req.blobs` — the
      device copy's local.blobs of the task — downloaded by the Companion from the packs host under the PUBLISHED pack's
      publisher and subject (the host serves only the published pack's hashes, sha256 checked: an older device copy whose
      blob the published pack no longer has fails as unavailable; review 2 D13), never replacing a file there (the
      learner's work stays) → the paths placed now, the paths that were there already, and the paths the Helper would not
      write (`refused`: an extension it does not write, review 2 D2; the others are still placed, and the learner is told
      to put these there). A course that is not published (an own or local pack) has no files the Companion may fetch:
      refused (input.constraint, rule tool.published, reason unnamed), so the screen says where to put them */
  startFiles(req: LocalStartFiles): AsyncResult<{
    readonly placed: readonly string[];
    readonly kept: readonly string[];
    readonly refused: readonly { readonly path: string; readonly code: string }[];
  }>;
}
/** the task folder and the starting files to put there */
export interface LocalStartFiles {
  readonly grant: string;
  readonly folder: string;
  readonly blobs: Readonly<Record<string, { readonly sha256: string; readonly bytes: number }>>;
}

export interface DeviceTools {
  readonly gateway: ToolGateway;
  readonly links: ToolLinksImpl;
  /** the Companion on this computer and what was read of it; null where there is none */
  readonly local: LocalTools | null;
}

/** the top-level keys of the snapshot the assertions read */
const partsOf = (as: readonly Assertion[]): string[] => {
  const out = new Set<string>();
  for (const a of as) {
    const p = parsePath(a.path);
    if (p.ok && p.path[0]) out.add(p.path[0].key);
  }
  return [...out].sort();
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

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
    ...(readSavedFile(v.saved) ? { saved: readSavedFile(v.saved) } : {}),
    // the learner's computer (docs/adr/083): where the snapshot was taken
    ...(v.observedOn === 'learner-device' ? { observedOn: 'learner-device' } : {}),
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
  // the tools of the learner's computer (environment companion): Fusion, and Blender there (its workspace is the server's)
  const nonce = d.nonce ?? randomNonce;
  const localTools = new Map<string, Tool>(
    d.companion
      ? [
          ['fusion@1', fusionTool({ companion: d.companion, now: d.now, nonce })],
          ['blender@1', companionProbeTool({ companion: d.companion, now: d.now, nonce }, TOOL_CATALOG['blender@1'] as ToolDescriptor)],
        ]
      : [],
  );
  const registry: ToolRegistry = {
    get(id) {
      const x = extra.get(id) ?? localTools.get(id);
      if (x) return x;
      if (id !== 'aws@1') return null;
      const url = links.localstack();
      if (aws?.url !== url) aws = { url, tool: awsTool({ fetch: d.fetch, now: d.now, localstackUrl: url }) };
      return aws.tool;
    },
    ids: () => [...new Set(['aws@1', ...extra.keys(), ...localTools.keys()])].sort(),
  };

  /* ---------- the Companion on this computer ---------- */
  let localState: LocalState | null = null;
  let reading: Promise<LocalState> | null = null;
  const local: LocalTools | null = d.companion
    ? {
        companion: d.companion,
        state: () => localState,
        refresh(opts) {
          const companion = d.companion;
          if (!companion) return Promise.reject(new Error('no Companion'));
          if (reading && !opts?.ask) return reading;
          const run = (async (): Promise<LocalState> => {
            const st = await companion.status(opts?.ask ? { ask: true } : {});
            const status: CompanionStatus = st.ok ? st.value : { state: 'absent' };
            const ps = status.state === 'paired' ? await companion.programs() : null;
            localState = { status, programs: ps?.ok ? ps.value : [], at: d.now() };
            return localState;
          })();
          reading = run;
          return run.finally(() => {
            if (reading === run) reading = null;
          });
        },
        async startFiles(req) {
          const companion = d.companion;
          if (!companion) return err(new NoemaError('companion.absent', 'no Companion on this computer'));
          const pub = d.published?.() ?? null;
          if (!pub || !PUBLISHER_RE.test(pub.publisher) || !pub.subject)
            return err(
              new NoemaError('input.constraint', 'only a published course’s starting files can be downloaded', {
                params: { rule: 'tool.published', reason: 'unnamed' },
              }),
            );
          const placed: string[] = [];
          const kept: string[] = [];
          const refused: { path: string; code: string }[] = [];
          for (const [path, b] of Object.entries(req.blobs)) {
            // a file the Helper does not write (COMPANION_FILE_EXTS): never asked, the learner puts it there (review 2 D2)
            if (!companionFileExtOk(path)) {
              refused.push({ path, code: 'input.invalid' });
              continue;
            }
            const r = await companion.fetchFile({
              grant: req.grant,
              folder: req.folder,
              path,
              publisher: pub.publisher,
              subject: pub.subject,
              sha256: b.sha256,
              bytes: b.bytes,
            });
            if (r.ok) placed.push(path);
            else if (r.error.code === 'input.constraint' && r.error.params['rule'] === 'companion.exists') kept.push(path);
            // this one file refused (an older Helper's narrower list: bad_request): go on with the others
            else if (r.error.code === 'input.invalid' && r.error.params['path'] === '/') refused.push({ path, code: r.error.code });
            else return r;
          }
          return ok({ placed, kept, refused });
        },
      }
    : null;
  /** is the Companion paired with the tool's program found, as last read (a stale reading is read again behind it) */
  const hasLocal = (tool: string): boolean => {
    if (!local) return false;
    if (!localState || d.now() - localState.at > COMPANION_LIM.statusCacheMs)
      // read in the background: available() answers from the last reading (a failed read keeps it)
      void local.refresh().catch(() => undefined);
    const program = LOCAL_PROBES[tool]?.program;
    return localState?.status.state === 'paired' && !!program && localState.programs.some(p => p.id === program && p.found);
  };
  /** "<tool>|<activity>" whose last published grade said the device's copy differs from the published pack */
  const outdatedCopies = new Set<string>();
  /** a check on the learner's computer: the server's grade of a published task while online, else the device's */
  const localCheck = async (req: ToolCheckRequest): AsyncResult<ToolCheckReport> => {
    const companion = d.companion;
    const t = registry.get(req.tool);
    const probe = LOCAL_PROBES[req.tool];
    if (!companion) return err(new NoemaError('companion.absent', 'no Companion on this computer'));
    if (!t || !probe) return err(new NoemaError('plugin.unknown', `no tool ${req.tool} on this computer`, { params: { tool: req.tool } }));
    const desc = t.describe();
    // the device's copy of a published course was found older than the published pack: the probe reads every part, so the
    // published checks on parts the copy never names are graded, not "not found" (review C19); the first check that finds
    // it out reads them all again at once (review 2 C19)
    let whole = outdatedCopies.has(`${req.tool}|${req.activityId}`);
    const sessionOf = (all: boolean): ToolSession => ({
      environment: 'companion',
      ...(all ? {} : { parts: partsOf(req.assertions) }),
      until: d.now() + probe.ms,
      ...(req.local
        ? {
            local: { grant: req.local.grant, folder: req.local.folder },
            ...(req.local.targets?.length ? { probe: { targets: req.local.targets } } : {}),
            ...(req.local.savedTarget ? { savedTarget: req.local.savedTarget } : {}),
          }
        : {}),
    });
    let session = sessionOf(whole);
    const pub: PublishedRef | null =
      req.publisher && req.subject
        ? { publisher: req.publisher, subject: req.subject, ...(req.packVersion ? { version: req.packVersion } : {}) }
        : (d.published?.() ?? null);
    const named = !!pub && PUBLISHER_RE.test(pub.publisher) && !!pub.subject;
    let line: { readonly text: string; readonly nonce: string } | null = null;
    // a published grade: one try, and one more reading every part when the server says the device's copy differs
    if (named && d.call && d.nonceCall)
      for (let round = 0; round < 2; round++) {
        let issued: string | null = null;
        try {
          const v = await d.nonceCall({ activityId: req.activityId, publisher: pub.publisher, subject: pub.subject });
          issued = isObj(v) && typeof v.nonce === 'string' && LOCAL_NONCE_RE.test(v.nonce) ? v.nonce : null;
        } catch (e) {
          // offline (no answer at all): the device grades with its copy; any refusal of the server is said as it is
          const ne = e instanceof NoemaError ? e : null;
          if (ne && ne.code !== 'dependency.unavailable') return err(ne);
        }
        if (issued) {
          const lreq = localProbeRequest(desc, session, issued, d.now());
          if (!lreq) return err(new NoemaError('plugin.unknown', `no local probe for ${req.tool}`));
          if (desc.id === 'blender@1' && !lreq.folder)
            return err(
              new NoemaError('input.invalid', `${desc.id} on this computer needs the task folder (a granted folder)`, {
                params: { path: '/local' },
              }),
            );
          const r = await companion.observe(lreq);
          if (!r.ok) return r;
          line = { text: r.value, nonce: issued };
          const call = d.call;
          try {
            const rep = reportOf(
              await call(
                {
                  activityId: req.activityId,
                  tool: req.tool,
                  environment: 'companion',
                  assertions: req.assertions,
                  hintsUsed: req.hintsUsed,
                  publisher: pub.publisher,
                  subject: pub.subject,
                  ...(pub.version ? { packVersion: pub.version } : {}),
                  ...(req.pass !== undefined ? { pass: req.pass } : {}),
                  probeLine: r.value,
                  nonce: issued,
                },
                {},
              ),
            );
            if (rep) {
              const differs = (rep as { packDiffers?: unknown }).packDiffers === true;
              if (differs) outdatedCopies.add(`${req.tool}|${req.activityId}`);
              else outdatedCopies.delete(`${req.tool}|${req.activityId}`);
              // the copy's parts were read and the published checks may read others: read every part now, with a new nonce
              if (differs && !whole) {
                whole = true;
                session = sessionOf(true);
                line = null;
                continue;
              }
              return ok(rep);
            }
            return err(new NoemaError('dependency.unavailable', 'the check did not answer with a report'));
          } catch (e) {
            const ne = e instanceof NoemaError ? e : null;
            // offline after the probe ran: the line is graded here with the device's copy (a published grade waits for
            // the next check online)
            if (ne && ne.code !== 'dependency.unavailable') return err(ne);
          }
        }
        // offline: the device grades below
        break;
      }
    // the device's grade: a local or own pack, or offline
    const o = await t.observe(line ? { ...session, line: line.text, nonce: line.nonce } : session);
    if (!o.ok) return o;
    const graded = t.check(req.assertions, o.value, { hintsUsed: req.hintsUsed, ...(req.pass !== undefined ? { pass: req.pass } : {}) });
    if (!graded.ok) return graded;
    return ok({
      ...graded.value,
      ...(o.value.partial?.length ? { partial: o.value.partial } : {}),
      observedAt: new Date(o.value.at).toISOString(),
      ...(o.value.saved ? { saved: o.value.saved } : {}),
      assertionsFrom: 'device',
      observedOn: 'learner-device',
    } as ToolCheckReport);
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
    local: d.companion ? localCheck : null,
    hasLocal,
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
  return { gateway, links, local };
}

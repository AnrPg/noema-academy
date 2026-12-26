/* noema-academy — tool-task@1 and the Tool port's shared data (docs/adr/057-tool-tasks.md, docs/TOOL_TASKS.md).

   A tool task is an activity in which the learner works in the REAL software (AWS, Blender, Excel…) and Noema watches: a
   Tool adapter takes a snapshot of the tool's state (plain JSON), and the item's checks — declarative assertions — are
   evaluated over that snapshot. No code of the learner or of the author runs to grade: an assertion is data, read by the
   pure engine below, the same on the device, on our API and in the tools. No AI is asked: the assertions decide.

   This module is pure (no I/O) so that the content checks (src/features/content), the runtime (src/runtimes/tool-task),
   the adapters (src/adapters/*) and the API's handler share one engine and one catalogue of tools. */
import { fromBase64, toBase64, utf8Bytes, utf8Text } from '../kernel/bytes.ts';
import { PATTERN_LIM, compilePattern } from './tool-pattern.ts';
import { BLENDER_PATHS } from './probe-blender.ts';
import { WIRESHARK_PATHS } from './probe-wireshark.ts';
import { FUSION_PATHS } from './probe-fusion.ts';

/** the runtime id of a tool task */
export const TOOL_TASK = 'tool-task@1';

/** where the learner does the task: a local emulator (LocalStack), their own real account, a free account of the vendor, a
    workspace of our server runner (a terminal: terminal@1, docs/adr/072 "Phase 4b"; a streamed desktop: desktop@1), or the
    program on the learner's own computer, observed by the Noema Companion (fusion@1, blender@1: docs/adr/083, 084) */
export type ToolEnvironment = 'localstack' | 'real' | 'free-account' | 'workspace' | 'companion';
export const TOOL_ENVIRONMENTS: readonly ToolEnvironment[] = ['localstack', 'real', 'free-account', 'workspace', 'companion'];

/** how Noema sees inside the tool (the design doc's five channels; A–C are exact and graded, D–E come later) */
export type ToolChannel = 'A' | 'B' | 'C' | 'D' | 'E';
/** the channels whose checks are exact and graded like sim-spec@1's checks (owner's rule) */
export const GRADED_CHANNELS: readonly ToolChannel[] = ['A', 'B', 'C'];

/** what a learner's step may cost in an environment: nothing, the vendor's free tier (a card may be asked), or money */
export type ToolCost = 'none' | 'free-tier' | 'paid';
export const TOOL_COSTS: readonly ToolCost[] = ['none', 'free-tier', 'paid'];

/** where the observation of an environment runs: in the learner's browser, through our API, or by the Noema Companion on the
    learner's computer (docs/adr/083: the page asks it for the probe's line; a published task's line is graded by our API) */
export type ToolWhere = 'device' | 'api' | 'companion';

/** a program on the learner's own computer (environment `companion`, docs/adr/084): which programs the Companion drives for
    the tool, and the systems it runs on (Fusion: Windows and macOS only) */
export interface ToolLocal {
  readonly programs: readonly ('fusion' | 'blender')[];
  readonly os: readonly ('windows' | 'mac' | 'linux')[];
}

/** what the catalogue knows of a tool before its adapter is loaded (data only; the adapter is src/adapters/<tool>) */
export interface ToolDescriptor {
  /** "<name>@<major>" */
  readonly id: string;
  /** the channel its checks come from */
  readonly channel: ToolChannel;
  /** the environments it supports, the default first; for each: where it is observed, what a step there may cost, and
      whether it needs the learner's own credential */
  readonly environments: readonly {
    readonly id: ToolEnvironment;
    readonly where: ToolWhere;
    readonly cost: ToolCost;
    readonly credential: boolean;
  }[];
  /** the top-level keys of its snapshot (the first part of every assertion's path) */
  readonly observes: readonly string[];
  /** the keys a task's "prepare" may hold (what the tool can create before the task starts) */
  readonly prepares: readonly string[];
  /** the hosts its adapter may reach on our API (never a URL the learner or the author gives); {region} is filled in */
  readonly apiHosts: readonly string[];
  /** the learner names their own host (a Databricks workspace, a Foundry stack): it must match one of apiHosts, where a
      leading "*." stands for one or more DNS labels (hostProblem below); the server also refuses a name that resolves to a
      private address (docs/adr/057 "Hosts that differ per learner") */
  readonly learnerHost?: boolean;
  /** the learner names where to look inside the tool (a Foundry folder or project): the scope must match this pattern */
  readonly scopePattern?: string;
  /** the tool can run fixed read-only queries the author declares (Databricks SQL): how many a task may declare and how
      many rows each keeps (src/contracts/tool-sql.ts) */
  readonly queries?: { readonly max: number; readonly rows: number };
  /** the key paths of its snapshot, from the top (lists are not written; "*" is any key): an assertion's path and its
      [key=value] filters must follow one of them (pathShapeProblem). A tool without paths is checked on its first key only */
  readonly paths?: readonly string[];
  /** the tool is a terminal workspace of the server runner (terminal@1): its `scope` is the learner's own workspace id, which
      the server checks is theirs (the session's `owner`), and the task's "workspace" names its image and files */
  readonly workspace?: boolean;
  /** the workspace is a desktop whose program is streamed as a picture (desktop@1: Selkies or KasmVNC, docs/TOOL_TASKS.md
      §20); its task's "workspace.image" is one of DESKTOP_IMAGE_IDS (src/contracts/streams.ts) */
  readonly desktop?: boolean;
  /** the workspace images its tasks may name (WORKSPACE_IMAGES ids, phase 5: blender@1 → blender); none: any of its kind */
  readonly images?: readonly string[];
  /** the tool's program can run on the learner's own computer, observed by the Companion (environment `companion`) */
  readonly local?: ToolLocal;
}

/** every tool a pack may name (tool-task@1 "tool"); src/composition/tools.ts registers an adapter for each, and a test
    keeps them in step */
export const TOOL_CATALOG: Readonly<Record<string, ToolDescriptor>> = Object.freeze({
  'aws@1': Object.freeze({
    id: 'aws@1',
    channel: 'B',
    environments: Object.freeze([
      Object.freeze({ id: 'localstack' as const, where: 'device' as const, cost: 'none' as const, credential: false }),
      Object.freeze({ id: 'real' as const, where: 'api' as const, cost: 'paid' as const, credential: true }),
      Object.freeze({ id: 'free-account' as const, where: 'api' as const, cost: 'free-tier' as const, credential: true }),
    ]),
    observes: Object.freeze(['s3', 'iam', 'lambda', 'dynamodb']),
    prepares: Object.freeze(['buckets', 'tables', 'users']),
    apiHosts: Object.freeze([
      'iam.amazonaws.com',
      's3.{region}.amazonaws.com',
      '*.s3.{region}.amazonaws.com',
      'lambda.{region}.amazonaws.com',
      'dynamodb.{region}.amazonaws.com',
    ]),
  }),
  // Databricks (docs/TOOL_TASKS.md §10): the learner's own workspace (Free Edition, or a paid one), observed through the REST
  // API with their personal access token; no emulator, so Noema prepares nothing and removes nothing
  'databricks@1': Object.freeze({
    id: 'databricks@1',
    channel: 'B',
    environments: Object.freeze([
      Object.freeze({ id: 'free-account' as const, where: 'api' as const, cost: 'none' as const, credential: true }),
      Object.freeze({ id: 'real' as const, where: 'api' as const, cost: 'paid' as const, credential: true }),
    ]),
    observes: Object.freeze(['unity', 'warehouses', 'jobs', 'clusters', 'workspace', 'sql']),
    prepares: Object.freeze([]),
    apiHosts: Object.freeze(['*.cloud.databricks.com', '*.azuredatabricks.net', '*.gcp.databricks.com']),
    learnerHost: true,
    queries: Object.freeze({ max: 5, rows: 50 }),
    paths: Object.freeze([
      'unity.catalogs.name',
      'unity.catalogs.type',
      'unity.catalogs.comment',
      'unity.catalogs.schemas.name',
      'unity.catalogs.schemas.comment',
      'unity.catalogs.schemas.tables.name',
      'unity.catalogs.schemas.tables.type',
      'unity.catalogs.schemas.tables.format',
      'unity.catalogs.schemas.tables.comment',
      'unity.catalogs.schemas.tables.columns.name',
      'unity.catalogs.schemas.tables.columns.type',
      'unity.catalogs.schemas.tables.columns.nullable',
      'unity.catalogs.schemas.tables.columns.position',
      'unity.catalogs.schemas.tables.properties.key',
      'unity.catalogs.schemas.tables.properties.value',
      'warehouses.name',
      'warehouses.state',
      'warehouses.size',
      'warehouses.type',
      'warehouses.serverless',
      'warehouses.autoStopMins',
      'jobs.name',
      'jobs.tasks.key',
      'jobs.tasks.kind',
      'jobs.tasks.notebook',
      'jobs.tasks.dependsOn',
      'jobs.schedule.cron',
      'jobs.schedule.timezone',
      'jobs.schedule.paused',
      'clusters.name',
      'clusters.state',
      'clusters.sparkVersion',
      'clusters.nodeType',
      'clusters.workers',
      'clusters.autoterminationMinutes',
      'workspace.objects.path',
      'workspace.objects.type',
      'workspace.objects.language',
      'sql.warehouse',
      'sql.results.id',
      'sql.results.state',
      'sql.results.columns',
      'sql.results.rowCount',
      'sql.results.truncated',
      'sql.results.rows.*',
    ]),
  }),
  // Microsoft Fabric (docs/TOOL_TASKS.md §11): the learner's tenant (a trial capacity, or a paid one), observed through the
  // Fabric REST API with a Microsoft Entra token (an app's client credentials, or a delegated token)
  'fabric@1': Object.freeze({
    id: 'fabric@1',
    channel: 'B',
    environments: Object.freeze([
      Object.freeze({ id: 'free-account' as const, where: 'api' as const, cost: 'free-tier' as const, credential: true }),
      Object.freeze({ id: 'real' as const, where: 'api' as const, cost: 'paid' as const, credential: true }),
    ]),
    observes: Object.freeze(['workspaces']),
    prepares: Object.freeze([]),
    apiHosts: Object.freeze(['api.fabric.microsoft.com', 'login.microsoftonline.com']),
    paths: Object.freeze([
      'workspaces.name',
      'workspaces.type',
      'workspaces.capacity',
      'workspaces.items.name',
      'workspaces.items.type',
      'workspaces.items.description',
      'workspaces.items.tables.name',
      'workspaces.items.tables.type',
      'workspaces.items.tables.format',
    ]),
  }),
  // Palantir Foundry (docs/TOOL_TASKS.md §12): the learner's stack (the free Developer Tier, or an organisation's), observed
  // through the public platform APIs (v2) with a token; datasets are looked for in the folder or project the learner names
  'foundry@1': Object.freeze({
    id: 'foundry@1',
    channel: 'B',
    environments: Object.freeze([
      Object.freeze({ id: 'free-account' as const, where: 'api' as const, cost: 'free-tier' as const, credential: true }),
      Object.freeze({ id: 'real' as const, where: 'api' as const, cost: 'paid' as const, credential: true }),
    ]),
    observes: Object.freeze(['ontologies', 'datasets']),
    prepares: Object.freeze([]),
    apiHosts: Object.freeze(['*.palantirfoundry.com', '*.palantirfoundry.co.uk']),
    learnerHost: true,
    scopePattern: '^ri\\.compass\\.main\\.folder\\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
    paths: Object.freeze([
      'ontologies.apiName',
      'ontologies.displayName',
      'ontologies.objectTypes.apiName',
      'ontologies.objectTypes.displayName',
      'ontologies.objectTypes.status',
      'ontologies.objectTypes.primaryKey',
      'ontologies.objectTypes.properties.apiName',
      'ontologies.objectTypes.properties.dataType',
      'datasets.name',
      'datasets.path',
      'datasets.branches.name',
      'datasets.schema.name',
      'datasets.schema.type',
      'datasets.schema.nullable',
    ]),
  }),
  // a terminal workspace (docs/TOOL_TASKS.md §19, docs/adr/072 "Phase 4b"): a small Linux machine of the learner's own on
  // our server runner (bash, git…), observed by a fixed read-only probe the runner runs inside it; nothing costs anything
  'terminal@1': Object.freeze({
    id: 'terminal@1',
    channel: 'C',
    environments: Object.freeze([
      Object.freeze({ id: 'workspace' as const, where: 'api' as const, cost: 'none' as const, credential: false }),
    ]),
    observes: Object.freeze(['files', 'history', 'git']),
    prepares: Object.freeze([]),
    apiHosts: Object.freeze([]),
    scopePattern: '^[a-z0-9]{20}$',
    workspace: true,
    paths: Object.freeze([
      'files.path',
      'files.type',
      'files.size',
      'history.command',
      'history.exit',
      'history.cwd',
      'git.repos.path',
      'git.repos.branch',
      'git.repos.branches',
      'git.repos.commitCount',
      'git.repos.commits.id',
      'git.repos.commits.message',
      'git.repos.tree',
      'git.repos.staged',
      'git.repos.modified',
      'git.repos.untracked',
      'git.repos.clean',
    ]),
  }),
  // a desktop workspace (docs/TOOL_TASKS.md §20): a program with windows (Blender; later Wireshark…) on our server runner,
  // streamed into the task as a picture; observed like terminal@1, by the runner's read-only probe of the files it saved
  'desktop@1': Object.freeze({
    id: 'desktop@1',
    channel: 'C',
    environments: Object.freeze([
      Object.freeze({ id: 'workspace' as const, where: 'api' as const, cost: 'none' as const, credential: false }),
    ]),
    observes: Object.freeze(['files']),
    prepares: Object.freeze([]),
    apiHosts: Object.freeze([]),
    scopePattern: '^[a-z0-9]{20}$',
    workspace: true,
    desktop: true,
    paths: Object.freeze(['files.path', 'files.type', 'files.size', 'files.sha256']),
  }),
  // Blender (docs/TOOL_TASKS.md §21, docs/adr/072 "Phase 5"): the real Blender in a streamed desktop of its own image, checked
  // by the image's probe of the saved .blend files and renders (src/contracts/probe-blender.ts) and the common file probe
  'blender@1': Object.freeze({
    id: 'blender@1',
    channel: 'C',
    // phase 6 (docs/adr/084): the same task in the learner's own Blender (4.2 LTS or later), observed by the same probe file
    // that the Companion runs; one parser and one list of paths, so an author writes one task for both
    environments: Object.freeze([
      Object.freeze({ id: 'workspace' as const, where: 'api' as const, cost: 'none' as const, credential: false }),
      Object.freeze({ id: 'companion' as const, where: 'companion' as const, cost: 'none' as const, credential: false }),
    ]),
    observes: Object.freeze(['files', 'blender']),
    prepares: Object.freeze([]),
    apiHosts: Object.freeze([]),
    scopePattern: '^[a-z0-9]{20}$',
    workspace: true,
    desktop: true,
    images: Object.freeze(['blender']),
    local: Object.freeze({
      programs: Object.freeze(['blender' as const]),
      os: Object.freeze(['windows' as const, 'mac' as const, 'linux' as const]),
    }),
    paths: Object.freeze(['files.path', 'files.type', 'files.size', 'files.sha256', ...BLENDER_PATHS]),
  }),
  // Wireshark (docs/TOOL_TASKS.md §22): Debian's Wireshark 4.4 in a streamed desktop, no live capture; checked by the image's
  // probe of the profiles, the captures under the home and the task's dissections (src/contracts/probe-wireshark.ts)
  'wireshark@1': Object.freeze({
    id: 'wireshark@1',
    channel: 'C',
    environments: Object.freeze([
      Object.freeze({ id: 'workspace' as const, where: 'api' as const, cost: 'none' as const, credential: false }),
    ]),
    observes: Object.freeze(['files', 'wireshark', 'captures']),
    prepares: Object.freeze([]),
    apiHosts: Object.freeze([]),
    scopePattern: '^[a-z0-9]{20}$',
    workspace: true,
    desktop: true,
    images: Object.freeze(['wireshark']),
    paths: Object.freeze(['files.path', 'files.type', 'files.size', 'files.sha256', ...WIRESHARK_PATHS]),
  }),
  // Autodesk Fusion (docs/TOOL_TASKS.md §24, docs/adr/084): the learner's own Fusion on Windows or macOS, signed in with their
  // own Autodesk account; the Companion asks our read-only add-in NoemaBridge for the open design (channel A: a plugin inside
  // the tool); Noema prepares nothing and highlights nothing in phase 6a
  'fusion@1': Object.freeze({
    id: 'fusion@1',
    channel: 'A',
    environments: Object.freeze([
      Object.freeze({ id: 'companion' as const, where: 'companion' as const, cost: 'none' as const, credential: false }),
    ]),
    observes: Object.freeze(['fusion']),
    prepares: Object.freeze([]),
    apiHosts: Object.freeze([]),
    local: Object.freeze({ programs: Object.freeze(['fusion' as const]), os: Object.freeze(['windows' as const, 'mac' as const]) }),
    paths: FUSION_PATHS,
  }),
});

export const TOOL_ID_RE = /^[a-z][a-z0-9-]{0,30}@[1-9][0-9]{0,2}$/;

/* ---------- snapshots ---------- */

/** a JSON value (what a snapshot holds) */
export type Json = null | boolean | number | string | readonly Json[] | { readonly [k: string]: Json };

/** what observe() returns: the tool's state as plain JSON, never a credential */
export interface ToolSnapshot {
  readonly tool: string;
  readonly environment: ToolEnvironment;
  /** epoch ms */
  readonly at: number;
  readonly data: { readonly [k: string]: Json };
  /** a part the tool could not read (a service the credential may not list): its key and why; the rest is still exact */
  readonly partial?: readonly { readonly key: string; readonly code: string }[];
  /** a program's task (blender@1, wireshark@1): the saved file its probe read, the learner's work among the task's targets
      (Q2 A of phase 5; review 2 Q1) */
  readonly saved?: SavedFile;
}

/** why a saved file could not be read: missing (not saved yet), unreadable (not a file of the program, or one that crashed
    the probe's program), too-big (over what the probe opens), not-read (the probe ran out of its time or bytes before it:
    review 2 P13, a check again reads it, as the captures read already are kept) */
export type SavedProblem = 'missing' | 'unreadable' | 'too-big' | 'not-read';
export const SAVED_PROBLEMS: readonly SavedProblem[] = ['missing', 'unreadable', 'too-big', 'not-read'];
/** the saved file a check read (ToolSnapshot.saved, learn.check_tool_task's `saved`): its home-relative path, when it was
    saved (ISO 8601), or why it could not be read; `others`, the task's other probe targets that could not be read (review 2
    P13), at most 7 */
export interface SavedFile {
  readonly file: string;
  readonly at?: string;
  readonly problem?: SavedProblem;
  readonly others?: readonly { readonly file: string; readonly problem: SavedProblem }[];
  /** the design open in the program was read, not a saved file (fusion@1: `file` is the document's name, `at` the time of the
      check; docs/adr/084, O5 of the phase 6 plan) */
  readonly live?: true;
  /** live: the open design has changes that are not saved */
  readonly modified?: true;
}

/** a SavedFile from an answer (learn.check_tool_task's `saved`, read by the device and the page), or undefined when it is not
    one: a file of at most 256 characters, a time that parses, known problems only, at most 7 others */
export function readSavedFile(v: unknown): SavedFile | undefined {
  const o = (x: unknown): x is Readonly<Record<string, unknown>> => x !== null && typeof x === 'object' && !Array.isArray(x);
  const fileOk = (f: unknown): f is string => typeof f === 'string' && f.length > 0 && f.length <= 256;
  const problemOk = (p: unknown): p is SavedProblem => typeof p === 'string' && (SAVED_PROBLEMS as readonly string[]).includes(p);
  if (!o(v) || !fileOk(v['file'])) return undefined;
  const at = typeof v['at'] === 'string' && Number.isFinite(Date.parse(v['at'])) ? v['at'] : undefined;
  const others = Array.isArray(v['others'])
    ? (v['others'] as unknown[])
        .filter((x): x is { file: string; problem: SavedProblem } => o(x) && fileOk(x['file']) && problemOk(x['problem']))
        .slice(0, 7)
        .map(x => ({ file: x.file, problem: x.problem }))
    : [];
  return {
    file: v['file'],
    ...(at ? { at } : {}),
    ...(problemOk(v['problem']) ? { problem: v['problem'] } : {}),
    ...(others.length ? { others } : {}),
    ...(v['live'] === true ? { live: true as const } : {}),
    ...(v['live'] === true && v['modified'] === true ? { modified: true as const } : {}),
  };
}

/* ---------- assertions ---------- */

export type AssertionOp = 'exists' | 'absent' | 'equals' | 'matches' | 'range' | 'count' | 'includes';
export const ASSERTION_OPS: readonly AssertionOp[] = ['exists', 'absent', 'equals', 'matches', 'range', 'count', 'includes'];

/** one rule of a task, over the snapshot (docs/TOOL_TASKS.md §3) */
export interface Assertion {
  /** unique in its task; steps name the assertions that close them */
  readonly id: string;
  /** a key of the activity's string tables: what the learner sees beside ✓ / ✗ */
  readonly label?: string;
  readonly weight?: number;
  /** the path of the values (the path language below) */
  readonly path: string;
  readonly op: AssertionOp;
  /** equals: the value; includes: a value the array must hold */
  readonly value?: Json;
  /** matches: a pattern of the linear-time subset of regular expressions (src/contracts/tool-pattern.ts; ≤ 200 characters) */
  readonly pattern?: string;
  /** range: the bounds of every number selected; count: the bounds of how many values the path selects */
  readonly min?: number;
  readonly max?: number;
  /** equals, matches, range, includes: every value selected must pass ("all", the default) or one of them ("any") */
  readonly quantifier?: 'all' | 'any';
}

export const TOOL_LIM = Object.freeze({
  assertions: 40,
  path: 200,
  segments: 12,
  pattern: 200,
  /** "matches" assertions of one task (review U2): each runs over every value its path selects */
  patterns: 10,
  /** a string value is matched on its first characters only */
  matchChars: 1024,
  steps: 20,
  hints: 5,
  /** what an observation keeps of one list (buckets, objects, functions…) */
  listItems: 200,
});

export const ASSERTION_ID_RE = /^[a-z][a-z0-9-]{0,40}$/;

/* ---------- the path language ---------- */

/** one step of a path: a key, then filters ([3], [-1], [*], [name=value]) */
export interface PathSegment {
  readonly key: string;
  readonly filters: readonly PathFilter[];
}
export type PathFilter =
  | { readonly kind: 'index'; readonly index: number }
  | { readonly kind: 'all' }
  | { readonly kind: 'where'; readonly key: string; readonly value: string };

const IDENT = /^[A-Za-z_][A-Za-z0-9_-]{0,63}/;

/** parsePath("s3.buckets[name=logs].versioning") → the segments, or why it is not a path. Grammar: segment ('.' segment)*;
    segment = key filter*; key = a letter or _ then letters, digits, _ or -; filter = [n] | [-n] | [*] | [key=value] where
    value is plain text without ] or a "quoted" text ( \" and \\ inside). */
export function parsePath(src: string): { ok: true; path: readonly PathSegment[] } | { ok: false; why: string } {
  if (typeof src !== 'string' || !src) return { ok: false, why: 'a path is a non-empty text' };
  if (src.length > TOOL_LIM.path) return { ok: false, why: `a path has at most ${String(TOOL_LIM.path)} characters` };
  const out: PathSegment[] = [];
  let i = 0;
  while (i < src.length) {
    const m = IDENT.exec(src.slice(i));
    if (!m) return { ok: false, why: `a key is expected at character ${String(i + 1)}` };
    const key = m[0];
    i += key.length;
    const filters: PathFilter[] = [];
    while (src[i] === '[') {
      i++;
      if (src[i] === '*' && src[i + 1] === ']') {
        filters.push({ kind: 'all' });
        i += 2;
        continue;
      }
      const num = /^-?\d{1,6}(?=\])/.exec(src.slice(i));
      if (num) {
        filters.push({ kind: 'index', index: Number(num[0]) });
        i += num[0].length + 1;
        continue;
      }
      const k = IDENT.exec(src.slice(i));
      if (!k || src[i + k[0].length] !== '=') return { ok: false, why: `a filter is [n], [*] or [key=value] (character ${String(i + 1)})` };
      i += k[0].length + 1;
      let value = '';
      if (src[i] === '"') {
        i++;
        let closed = false;
        while (i < src.length) {
          const c = src[i] ?? '';
          if (c === '\\' && (src[i + 1] === '"' || src[i + 1] === '\\')) {
            value += src[i + 1] ?? '';
            i += 2;
          } else if (c === '"') {
            closed = true;
            i++;
            break;
          } else {
            value += c;
            i++;
          }
        }
        if (!closed || src[i] !== ']') return { ok: false, why: 'a quoted value is closed by " then ]' };
        i++;
      } else {
        const end = src.indexOf(']', i);
        if (end < 0) return { ok: false, why: 'a filter is closed by ]' };
        value = src.slice(i, end);
        if (!value) return { ok: false, why: `[${k[0]}=] needs a value` };
        i = end + 1;
      }
      filters.push({ kind: 'where', key: k[0], value });
    }
    out.push({ key, filters });
    if (out.length > TOOL_LIM.segments) return { ok: false, why: `a path has at most ${String(TOOL_LIM.segments)} parts` };
    if (i === src.length) break;
    if (src[i] !== '.') return { ok: false, why: `"." or "[" is expected at character ${String(i + 1)}` };
    i++;
    if (i === src.length) return { ok: false, why: 'a path does not end with "."' };
  }
  return { ok: true, path: out };
}

const isRecord = (v: unknown): v is { readonly [k: string]: Json } => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
/** a value as a filter compares it: a string as it is, a number or a boolean as its text */
const asText = (v: Json | undefined): string | null =>
  typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : null;

/** select(data, path) → every value the path reaches (none when a key is missing) */
export function select(data: Json, path: readonly PathSegment[]): Json[] {
  let nodes: Json[] = [data];
  for (const seg of path) {
    const next: Json[] = [];
    for (const n of nodes) if (isRecord(n) && own(n, seg.key)) next.push(n[seg.key] as Json);
    nodes = next;
    for (const f of seg.filters) {
      const after: Json[] = [];
      for (const n of nodes) {
        if (!Array.isArray(n)) continue;
        const list = n as readonly Json[];
        if (f.kind === 'all') after.push(...list);
        else if (f.kind === 'index') {
          const at = f.index < 0 ? list.length + f.index : f.index;
          if (at >= 0 && at < list.length) after.push(list[at] as Json);
        } else for (const x of list) if (isRecord(x) && own(x, f.key) && asText(x[f.key]) === f.value) after.push(x);
      }
      nodes = after;
    }
  }
  return nodes;
}

/** why a pattern of "matches" is refused, or null. A pattern is not run with RegExp (a backtracking engine: review T1) but
    with the linear-time matcher of src/contracts/tool-pattern.ts, which takes a subset of RegExp's syntax: literals, classes,
    anchors, ? * + {n,m} on one atom, groups and | never quantified, no back-references or look-arounds. */
export function patternProblem(p: unknown): string | null {
  const c = compilePattern(p);
  return c.ok ? null : c.why;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** assertionProblems(a) → the author's problems with one assertion ([] = fine); `observes`: the tool's top-level keys */
export function assertionProblems(a: unknown, observes?: readonly string[], paths?: readonly string[]): string[] {
  if (!isRecord(a)) return ['an assertion is an object {id, path, op, …}'];
  const E: string[] = [];
  const known = new Set(['id', 'label', 'weight', 'path', 'op', 'value', 'pattern', 'min', 'max', 'quantifier']);
  for (const k of Object.keys(a)) if (!known.has(k)) E.push(`unknown field ${k}`);
  if (!(typeof a.id === 'string' && ASSERTION_ID_RE.test(a.id))) E.push('id is lower-case letters, digits and - (a letter first)');
  if (a.weight !== undefined && !(isNum(a.weight) && a.weight > 0)) E.push('weight must be a number > 0');
  const p = parsePath(typeof a.path === 'string' ? a.path : '');
  if (!p.ok) E.push(`path: ${p.why}`);
  else if (observes && !observes.includes(p.path[0]?.key ?? ''))
    E.push(`path: the tool's snapshot has ${observes.join(', ')} (not ${p.path[0]?.key ?? ''})`);
  else if (paths) {
    const why = pathShapeProblem(p.path, paths);
    if (why) E.push(`path: ${why}`);
  }
  const op = a.op;
  if (typeof op !== 'string' || !(ASSERTION_OPS as readonly string[]).includes(op)) {
    E.push(`op must be one of ${ASSERTION_OPS.join(', ')}`);
    return E;
  }
  const has = (k: string): boolean => a[k] !== undefined;
  const allowed: Readonly<Record<AssertionOp, readonly string[]>> = {
    exists: [],
    absent: [],
    equals: ['value', 'quantifier'],
    includes: ['value', 'quantifier'],
    matches: ['pattern', 'quantifier'],
    range: ['min', 'max', 'quantifier'],
    count: ['min', 'max'],
  };
  for (const k of ['value', 'pattern', 'min', 'max', 'quantifier'])
    if (has(k) && !allowed[op as AssertionOp].includes(k)) E.push(`${k}: not for op ${op}`);
  if ((op === 'equals' || op === 'includes') && !has('value')) E.push(`op ${op} needs a value`);
  if (op === 'matches') {
    const why = patternProblem(a.pattern);
    if (why) E.push(why);
  }
  if (op === 'range' || op === 'count') {
    if (!has('min') && !has('max')) E.push(`op ${op} needs min, max or both`);
    for (const k of ['min', 'max']) if (has(k) && !isNum(a[k])) E.push(`${k} must be a number`);
    if (op === 'count')
      for (const k of ['min', 'max'])
        if (has(k) && !(Number.isInteger(a[k]) && (a[k] as number) >= 0)) E.push(`${k} must be a whole number >= 0`);
    if (isNum(a.min) && isNum(a.max) && a.min > a.max) E.push('min is above max');
    // count counts the values the path selects: a path without a list filter at its end selects one value (the list itself)
    const last = p.ok ? p.path[p.path.length - 1] : undefined;
    if (op === 'count' && last && !last.filters.some(f => f.kind !== 'index'))
      E.push('op count counts the selected values: end the path with [*] or a [key=value] filter');
  }
  if (has('quantifier') && a.quantifier !== 'all' && a.quantifier !== 'any') E.push('quantifier is "all" or "any"');
  return E;
}

/** why a path does not follow the tool's snapshot (null: it does): its keys, and the key of each [key=value] filter, must be a
    beginning of one of `paths` (docs/TOOL_TASKS.md §3); "*" in a declared path stands for any one key */
export function pathShapeProblem(path: readonly PathSegment[], paths: readonly string[]): string | null {
  const shapes = paths.map(p => p.split('.'));
  const fits = (keys: readonly string[]): boolean =>
    shapes.some(sh => keys.length <= sh.length && keys.every((k, i) => sh[i] === k || sh[i] === '*'));
  const keys: string[] = [];
  for (const seg of path) {
    keys.push(seg.key);
    if (!fits(keys)) return `the snapshot has no ${keys.join('.')}`;
    for (const f of seg.filters)
      if (f.kind === 'where' && !fits([...keys, f.key])) return `the items of ${keys.join('.')} have no field ${f.key}`;
  }
  return null;
}

/* ---------- hosts that differ per learner ---------- */

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** why a host the learner names is refused (null: it is one of the tool's): a bare DNS name (no scheme, port, path, user or
    IP literal), at most 253 characters, matching one of `patterns`, where a leading "*." stands for one or more labels. The
    server checks besides that the name does not resolve to a private address (src/adapters/tool-http/pinned-fetch.ts). */
export function hostProblem(host: unknown, patterns: readonly string[]): string | null {
  if (typeof host !== 'string' || !host) return 'the host is a DNS name';
  if (host.length > 253) return 'a host has at most 253 characters';
  if (host !== host.toLowerCase()) return 'a host is written in lower case';
  const labels = host.split('.');
  if (labels.length < 2 || !labels.every(l => LABEL.test(l)))
    return 'the host is a DNS name (letters, digits, - and .), no scheme, port or path';
  if (/^\d+$/.test(labels[labels.length - 1] ?? '')) return 'an IP address is not a host of the tool';
  for (const p of patterns) {
    if (!p.startsWith('*.')) {
      if (host === p) return null;
      continue;
    }
    const suffix = p.slice(1);
    if (host.endsWith(suffix) && host.length > suffix.length) return null;
  }
  return `the host must be one of the tool's own (${patterns.join(', ')})`;
}

/* ---------- evaluation ---------- */

/** deep equality of two JSON values (object keys in any order) */
export function jsonEqual(a: Json | undefined, b: Json | undefined): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    const x = a as readonly Json[],
      y = b as readonly Json[];
    return x.length === y.length && x.every((v, i) => jsonEqual(v, y[i]));
  }
  if (isRecord(a) && isRecord(b)) {
    const ka = Object.keys(a),
      kb = Object.keys(b);
    return ka.length === kb.length && ka.every(k => own(b, k) && jsonEqual(a[k], b[k]));
  }
  return false;
}

/** what one assertion found */
export interface AssertionResult {
  readonly id: string;
  readonly label: string | null;
  readonly ok: boolean;
  readonly weight: number;
  /** how many values the path selected */
  readonly found: number;
  /** the first value it saw (cut to 200 characters as text), for the learner's "what is there now" */
  readonly got?: string;
}

/** what a check of a whole task gives: the same shape a sim exercise's "checks" grader gives (score, passed, detail) */
export interface ToolCheckReport {
  /** the weighted share of assertions met × 0.85 per hint used (never below × 0.5) */
  readonly score: number;
  readonly passed: boolean;
  /** "+id -id …" (at most 500 characters), as the activity protocol's result.detail */
  readonly detail: string;
  readonly results: readonly AssertionResult[];
}

const brief = (v: Json | undefined): string | undefined => {
  if (v === undefined) return undefined;
  const t = typeof v === 'string' ? v : JSON.stringify(v);
  return t.length > 200 ? t.slice(0, 199) + '…' : t;
};

/** what the matches of one check share (review U2): steps of the pattern VM, and a time bound where a clock is given */
export interface MatchBudget {
  left: number;
  /** the caller's clock (ms) and when the matches must be over: a match that would start later fails */
  readonly now?: () => number;
  readonly until?: number;
}

/** a budget for one check: PATTERN_LIM.checkSteps steps, and PATTERN_LIM.checkMs from now when a clock is given */
export const matchBudget = (now?: () => number): MatchBudget =>
  now ? { left: PATTERN_LIM.checkSteps, now, until: now() + PATTERN_LIM.checkMs } : { left: PATTERN_LIM.checkSteps };

const spent = (b: MatchBudget): boolean => b.left <= 0 || (b.now !== undefined && b.until !== undefined && b.now() > b.until);

/** does one assertion hold over the data? → its result. `budget`: what its matches share with the rest of the check (default:
    a budget of its own) */
export function evaluateOne(a: Assertion, data: Json, budget: MatchBudget = matchBudget()): AssertionResult {
  const p = parsePath(a.path);
  const base = { id: a.id, label: a.label ?? null, weight: isNum(a.weight) && a.weight > 0 ? a.weight : 1 };
  if (!p.ok) return { ...base, ok: false, found: 0 };
  const vals = select(data, p.path);
  const first = brief(vals[0]);
  const out = (ok: boolean): AssertionResult => ({ ...base, ok, found: vals.length, ...(first !== undefined ? { got: first } : {}) });
  const quant = (test: (v: Json) => boolean): boolean => vals.length > 0 && (a.quantifier === 'any' ? vals.some(test) : vals.every(test));
  switch (a.op) {
    case 'exists':
      return out(vals.some(v => v !== null));
    case 'absent':
      return out(vals.every(v => v === null));
    case 'equals':
      return out(quant(v => jsonEqual(v, a.value)));
    case 'includes':
      return out(quant(v => Array.isArray(v) && (v as readonly Json[]).some(x => jsonEqual(x, a.value))));
    case 'matches': {
      const c = compilePattern(a.pattern);
      if (!c.ok) return out(false);
      // the check's one budget for every value of every pattern: a match that runs out of it, or starts after the time bound,
      // fails (never runs long)
      return out(quant(v => typeof v === 'string' && !spent(budget) && c.pattern.test(v.slice(0, TOOL_LIM.matchChars), budget) === true));
    }
    case 'range':
      return out(quant(v => isNum(v) && (a.min === undefined || v >= a.min) && (a.max === undefined || v <= a.max)));
    case 'count':
      return out((a.min === undefined || vals.length >= a.min) && (a.max === undefined || vals.length <= a.max));
    default:
      return out(false);
  }
}

/** why a task's list of assertions is refused as a whole (null: it is fine): at most TOOL_LIM.assertions, of which at most
    TOOL_LIM.patterns are "matches" (review U2) */
export function assertionListProblem(as: readonly unknown[]): string | null {
  if (as.length > TOOL_LIM.assertions) return `a task has at most ${String(TOOL_LIM.assertions)} checks`;
  const n = as.filter(a => isRecord(a) && a.op === 'matches').length;
  return n > TOOL_LIM.patterns ? `a task has at most ${String(TOOL_LIM.patterns)} checks with op matches (it has ${String(n)})` : null;
}

/** the hint factor of every graded activity: × 0.85 per hint used, never below × 0.5 (docs/adr/001 D8, code@1, sim checks) */
export const hintFactor = (hintsUsed: number): number => Math.max(0.5, Math.pow(0.85, Math.max(0, Math.floor(hintsUsed))));

/** evaluate(assertions, snapshot) → the report; pass: the share that passes (default 1: every assertion). All the matches of
    one evaluate share one budget (matchBudget(opts.now)): PATTERN_LIM.checkSteps steps, and PATTERN_LIM.checkMs of the
    caller's clock when it gives one (review U2) */
export function evaluate(
  assertions: readonly Assertion[],
  snapshot: Pick<ToolSnapshot, 'data'>,
  opts: { readonly hintsUsed?: number; readonly pass?: number; readonly now?: () => number } = {},
): ToolCheckReport {
  const budget = matchBudget(opts.now);
  const results = assertions.map(a => evaluateOne(a, snapshot.data, budget));
  const total = results.reduce((t, r) => t + r.weight, 0);
  const got = results.reduce((t, r) => t + (r.ok ? r.weight : 0), 0);
  const share = total ? got / total : 0;
  const pass = isNum(opts.pass) && opts.pass > 0 && opts.pass <= 1 ? opts.pass : 1;
  return {
    score: Math.round(share * hintFactor(opts.hintsUsed ?? 0) * 1e4) / 1e4,
    passed: total > 0 && share >= pass - 1e-9,
    detail: results
      .map(r => (r.ok ? '+' : '-') + r.id)
      .join(' ')
      .slice(0, 500),
    results,
  };
}

/** a credential's secret must never appear in what a tool hands back: true when `text` holds none of the secrets */
export const holdsNoSecret = (text: string, secrets: readonly string[]): boolean => secrets.every(s => !s || !text.includes(s));

/* ---------- the learner's credential ---------- */

/** the learner's own credential for a tool, as an adapter needs it for one call; nobody stores it but the learner's device,
    encrypted (docs/adr/057 "The token rule") */
export interface ToolCredential {
  /** "aws-keys" (an access key id, its secret, an optional session token), "token" (a bearer token: a Databricks personal
      access token, a Foundry token, a delegated Microsoft Entra token for Fabric) or "entra-client" (a Microsoft Entra app:
      its client id in `id`, its secret, and the `tenant` it signs in to; the server exchanges it for a token, client
      credentials flow, and keeps neither) */
  readonly kind: ToolCredentialKind;
  readonly id?: string;
  readonly secret: string;
  readonly session?: string;
  /** entra-client: the directory (tenant) id or its domain name */
  readonly tenant?: string;
}
export type ToolCredentialKind = 'aws-keys' | 'token' | 'entra-client';
export const TOOL_CREDENTIAL_KINDS: readonly ToolCredentialKind[] = ['aws-keys', 'token', 'entra-client'];
/** a Microsoft Entra tenant: its id (a GUID) or a domain name */
export const ENTRA_TENANT_RE =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+)$/;

/** the header form of a credential (HTTP Noema-Tool-Credential): base64url of its JSON */
export const encodeToolCredential = (c: ToolCredential): string =>
  toBase64(utf8Bytes(JSON.stringify(c)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/** the sizes a credential header takes (review T13): a delegated Microsoft Entra token is often 2–4 KB, an AWS session token
    with session tags or from SSO well over 1 KB. The header's own cap is derived from the fields' (review U18): every field
    at its largest, plus the JSON around them, in base64url (4/3), so that a credential whose fields pass is never refused as a
    whole. Its fields are printable ASCII without " and \ (every vendor's keys and tokens are), so their JSON is as long as
    they are. The API server takes request headers of 32 KB in all (src/composition/api-node.ts), the header plus a
    Supabase JWT in Authorization and the browser's own headers. */
const CRED_FIELDS = { secret: 6_144, session: 4_096, id: 256, tenant: 253 } as const;
/** the JSON around the fields at most: {"kind":"entra-client","id":"","secret":"","session":"","tenant":""} is 72 characters */
const CRED_JSON = 128;
export const TOOL_CREDENTIAL_LIM = Object.freeze({
  ...CRED_FIELDS,
  header: Math.ceil(((CRED_FIELDS.secret + CRED_FIELDS.session + CRED_FIELDS.id + CRED_FIELDS.tenant + CRED_JSON) * 4) / 3),
});
/** what a credential's id, secret and session may hold: printable ASCII, no space, " or \ */
const CRED_CHARS = /^[\x21\x23-\x5b\x5d-\x7e]+$/;

/** the credential of a header, or null when it is not one (at most TOOL_CREDENTIAL_LIM.header characters; the fields' sizes
    checked) */
export function decodeToolCredential(h: string): ToolCredential | null {
  if (h.length > TOOL_CREDENTIAL_LIM.header || !/^[A-Za-z0-9_-]{8,}$/.test(h)) return null;
  try {
    const std = h.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = fromBase64(std + '='.repeat((4 - (std.length % 4)) % 4));
    if (!bytes) return null;
    const v = JSON.parse(utf8Text(bytes)) as unknown;
    if (!isRecord(v) || !(TOOL_CREDENTIAL_KINDS as readonly unknown[]).includes(v.kind)) return null;
    const kind = v.kind as ToolCredentialKind;
    const str = (x: unknown, max: number): x is string => typeof x === 'string' && x.length > 0 && x.length <= max && CRED_CHARS.test(x);
    const L = TOOL_CREDENTIAL_LIM;
    if (!str(v.secret, L.secret) || (v.id !== undefined && !str(v.id, L.id)) || (v.session !== undefined && !str(v.session, L.session)))
      return null;
    for (const k of Object.keys(v)) if (!['kind', 'id', 'secret', 'session', 'tenant'].includes(k)) return null;
    // a tenant belongs to an Entra app only, and an Entra app needs its client id and its tenant
    if (
      kind === 'entra-client'
        ? !(str(v.id, L.id) && typeof v.tenant === 'string' && v.tenant.length <= L.tenant && ENTRA_TENANT_RE.test(v.tenant))
        : v.tenant !== undefined
    )
      return null;
    return {
      kind,
      secret: v.secret,
      ...(typeof v.id === 'string' ? { id: v.id } : {}),
      ...(typeof v.session === 'string' ? { session: v.session } : {}),
      ...(typeof v.tenant === 'string' ? { tenant: v.tenant } : {}),
    };
  } catch {
    return null;
  }
}

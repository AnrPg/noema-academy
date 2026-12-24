/* noema-lite — tool-task@1 and the Tool port's shared data (docs/adr/057-tool-tasks.md, docs/TOOL_TASKS.md).

   A tool task is an activity in which the learner works in the REAL software (AWS, Blender, Excel…) and Noema watches: a
   Tool adapter takes a snapshot of the tool's state (plain JSON), and the item's checks — declarative assertions — are
   evaluated over that snapshot. No code of the learner or of the author runs to grade: an assertion is data, read by the
   pure engine below, the same on the device, on our API and in the tools. No AI is asked: the assertions decide.

   This module is pure (no I/O) so that the content checks (src/features/content), the runtime (src/runtimes/tool-task),
   the adapters (src/adapters/*) and the API's handler share one engine and one catalogue of tools. */
import { fromBase64, toBase64, utf8Bytes, utf8Text } from '../kernel/bytes.ts';

/** the runtime id of a tool task */
export const TOOL_TASK = 'tool-task@1';

/** where the learner does the task: a local emulator (LocalStack), their own real account, or a free account of the vendor */
export type ToolEnvironment = 'localstack' | 'real' | 'free-account';
export const TOOL_ENVIRONMENTS: readonly ToolEnvironment[] = ['localstack', 'real', 'free-account'];

/** how Noema sees inside the tool (the design doc's five channels; A–C are exact and graded, D–E come later) */
export type ToolChannel = 'A' | 'B' | 'C' | 'D' | 'E';
/** the channels whose checks are exact and graded like sim-spec@1's checks (owner's rule) */
export const GRADED_CHANNELS: readonly ToolChannel[] = ['A', 'B', 'C'];

/** what a learner's step may cost in an environment: nothing, the vendor's free tier (a card may be asked), or money */
export type ToolCost = 'none' | 'free-tier' | 'paid';
export const TOOL_COSTS: readonly ToolCost[] = ['none', 'free-tier', 'paid'];

/** where the observation of an environment runs: in the learner's browser (or the Companion) or through our API */
export type ToolWhere = 'device' | 'api';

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
  /** matches: a regular expression (no repeated groups, no back-references, ≤ 200 characters) */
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

/** why a pattern of "matches" is refused, or null: a repeated group or a back-reference could take long on a long value */
export function patternProblem(p: unknown): string | null {
  if (typeof p !== 'string' || !p) return 'pattern must be a non-empty regular expression';
  if (p.length > TOOL_LIM.pattern) return `pattern has at most ${String(TOOL_LIM.pattern)} characters`;
  if (/\\[1-9]|\\k</.test(p)) return 'pattern: no back-references';
  if (/\)(?:[*+?]|\{\d)/.test(p)) return 'pattern: a group may not be repeated (write the repetition inside the group)';
  try {
    new RegExp(p, 'u');
  } catch {
    return 'pattern is not a valid regular expression';
  }
  return null;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** assertionProblems(a) → the author's problems with one assertion ([] = fine); `observes`: the tool's top-level keys */
export function assertionProblems(a: unknown, observes?: readonly string[]): string[] {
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

/** does one assertion hold over the data? → its result */
export function evaluateOne(a: Assertion, data: Json): AssertionResult {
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
      if (patternProblem(a.pattern)) return out(false);
      const re = new RegExp(a.pattern ?? '', 'u');
      return out(quant(v => typeof v === 'string' && re.test(v.slice(0, TOOL_LIM.matchChars))));
    }
    case 'range':
      return out(quant(v => isNum(v) && (a.min === undefined || v >= a.min) && (a.max === undefined || v <= a.max)));
    case 'count':
      return out((a.min === undefined || vals.length >= a.min) && (a.max === undefined || vals.length <= a.max));
    default:
      return out(false);
  }
}

/** the hint factor of every graded activity: × 0.85 per hint used, never below × 0.5 (docs/adr/001 D8, code@1, sim checks) */
export const hintFactor = (hintsUsed: number): number => Math.max(0.5, Math.pow(0.85, Math.max(0, Math.floor(hintsUsed))));

/** evaluate(assertions, snapshot) → the report; pass: the share that passes (default 1: every assertion) */
export function evaluate(
  assertions: readonly Assertion[],
  snapshot: Pick<ToolSnapshot, 'data'>,
  opts: { readonly hintsUsed?: number; readonly pass?: number } = {},
): ToolCheckReport {
  const results = assertions.map(a => evaluateOne(a, snapshot.data));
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
  /** "aws-keys" (an access key id, its secret, an optional session token) or "token" (a bearer token) */
  readonly kind: 'aws-keys' | 'token';
  readonly id?: string;
  readonly secret: string;
  readonly session?: string;
}

/** the header form of a credential (HTTP Noema-Tool-Credential): base64url of its JSON */
export const encodeToolCredential = (c: ToolCredential): string =>
  toBase64(utf8Bytes(JSON.stringify(c)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/** the credential of a header, or null when it is not one (at most 4 KB; the fields' sizes checked) */
export function decodeToolCredential(h: string): ToolCredential | null {
  if (!/^[A-Za-z0-9_-]{8,4096}$/.test(h)) return null;
  try {
    const std = h.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = fromBase64(std + '='.repeat((4 - (std.length % 4)) % 4));
    if (!bytes) return null;
    const v = JSON.parse(utf8Text(bytes)) as unknown;
    if (!isRecord(v) || (v.kind !== 'aws-keys' && v.kind !== 'token')) return null;
    const str = (x: unknown, max: number): x is string => typeof x === 'string' && x.length > 0 && x.length <= max;
    if (!str(v.secret, 2048) || (v.id !== undefined && !str(v.id, 256)) || (v.session !== undefined && !str(v.session, 2048))) return null;
    for (const k of Object.keys(v)) if (!['kind', 'id', 'secret', 'session'].includes(k)) return null;
    return {
      kind: v.kind,
      secret: v.secret,
      ...(typeof v.id === 'string' ? { id: v.id } : {}),
      ...(typeof v.session === 'string' ? { session: v.session } : {}),
    };
  } catch {
    return null;
  }
}

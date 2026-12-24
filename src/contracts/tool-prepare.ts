/* noema-academy — the "prepare" spec of each tool of the catalogue (docs/adr/057, docs/TOOL_TASKS.md §4): what a tool task may ask
   the tool to create before the learner starts. Pure, so that the content checks refuse a bad spec in a pack and the adapter
   reads the same spec the same way. */
import { TOOL_CATALOG } from './tool-task.ts';

export type PrepareRead<T> = { readonly ok: true; readonly spec: T } | { readonly ok: false; readonly why: string; readonly path: string };

/** aws@1: buckets (with versioning and small text objects), DynamoDB tables (pay per request) and IAM users */
export interface AwsPrepare {
  readonly buckets: readonly {
    readonly name: string;
    readonly versioning: boolean;
    readonly objects: readonly { readonly key: string; readonly text: string }[];
  }[];
  readonly tables: readonly {
    readonly name: string;
    readonly key: { readonly name: string; readonly type: string };
    readonly sort: { readonly name: string; readonly type: string } | null;
  }[];
  readonly users: readonly { readonly name: string }[];
}

const BUCKET_RE = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const TABLE_RE = /^[A-Za-z0-9_.-]{3,255}$/;
const USER_RE = /^[A-Za-z0-9+=,.@_-]{1,64}$/;
const isO = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const attr = (v: unknown): { name: string; type: string } | null =>
  isO(v) && typeof v.name === 'string' && /^[A-Za-z0-9_.-]{1,255}$/.test(v.name) && (v.type === 'S' || v.type === 'N' || v.type === 'B')
    ? { name: v.name, type: v.type }
    : null;

export function readAwsPrepare(spec: unknown): PrepareRead<AwsPrepare> {
  const bad = (why: string, path: string): PrepareRead<AwsPrepare> => ({ ok: false, why, path });
  const keys = TOOL_CATALOG['aws@1']?.prepares ?? [];
  if (!isO(spec)) return bad('an object {buckets?, tables?, users?}', '/');
  for (const k of Object.keys(spec)) if (!keys.includes(k)) return bad(`aws@1 cannot prepare ${k} (${keys.join(', ')})`, '/' + k);
  const list = (k: string): unknown[] | null => {
    const v = spec[k];
    return v === undefined ? [] : Array.isArray(v) && v.length <= 20 ? (v as unknown[]) : null;
  };
  const bs = list('buckets'),
    ts = list('tables'),
    us = list('users');
  if (!bs) return bad('buckets is a list of at most 20', '/buckets');
  if (!ts) return bad('tables is a list of at most 20', '/tables');
  if (!us) return bad('users is a list of at most 20', '/users');
  const buckets: AwsPrepare['buckets'][number][] = [];
  for (const [i, b] of bs.entries()) {
    if (!isO(b) || typeof b.name !== 'string' || !BUCKET_RE.test(b.name) || b.name.includes('..'))
      return bad('a bucket is {name (3–63 lower-case letters, digits, . and -), versioning?, objects?}', `/buckets/${String(i)}`);
    const objs = b.objects === undefined ? [] : b.objects;
    if (!Array.isArray(objs) || objs.length > 20)
      return bad('objects is a list of at most 20 {key, text}', `/buckets/${String(i)}/objects`);
    const objects: { key: string; text: string }[] = [];
    for (const x of objs as unknown[]) {
      if (!isO(x) || typeof x.key !== 'string' || !x.key || x.key.length > 512 || typeof x.text !== 'string' || x.text.length > 16_384)
        return bad('an object is {key (≤ 512 characters), text (≤ 16 KB)}', `/buckets/${String(i)}/objects`);
      objects.push({ key: x.key, text: x.text });
    }
    if (b.versioning !== undefined && typeof b.versioning !== 'boolean')
      return bad('versioning is true or false', `/buckets/${String(i)}/versioning`);
    buckets.push({ name: b.name, versioning: b.versioning === true, objects });
  }
  const tables: AwsPrepare['tables'][number][] = [];
  for (const [i, t] of ts.entries()) {
    const key = isO(t) ? attr(t.key) : null;
    const sort = isO(t) && t.sort !== undefined ? attr(t.sort) : null;
    if (!isO(t) || typeof t.name !== 'string' || !TABLE_RE.test(t.name) || !key || (t.sort !== undefined && !sort))
      return bad('a table is {name, key: {name, type: S|N|B}, sort?: {name, type}}', `/tables/${String(i)}`);
    tables.push({ name: t.name, key, sort });
  }
  const users: { name: string }[] = [];
  for (const [i, u] of us.entries()) {
    if (!isO(u) || typeof u.name !== 'string' || !USER_RE.test(u.name)) return bad('a user is {name}', `/users/${String(i)}`);
    users.push({ name: u.name });
  }
  return { ok: true, spec: { buckets, tables, users } };
}

/** the readers of the tools that can prepare (a tool without one accepts only an empty spec) */
const READERS: Readonly<Record<string, (spec: unknown) => PrepareRead<unknown>>> = { 'aws@1': readAwsPrepare };

/** prepareProblems(tool, spec) → why a task's "prepare" is refused ([] = fine) */
export function prepareProblems(tool: string, spec: unknown): string[] {
  const read = Object.prototype.hasOwnProperty.call(READERS, tool) ? READERS[tool] : undefined;
  if (!read) return isO(spec) && Object.keys(spec).length === 0 ? [] : [`${tool} prepares nothing`];
  const r = read(spec);
  return r.ok ? [] : [`${r.why} (at ${r.path})`];
}

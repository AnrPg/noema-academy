/**
 * The AWS tool (aws@1, channel B: the official API) for tool-task@1 (docs/adr/057, docs/TOOL_TASKS.md §5). It observes S3
 * buckets and their objects, IAM users, roles and the account's own policies, Lambda functions and DynamoDB tables through
 * AWS's REST, query and JSON APIs signed with SigV4, and prepares or removes the buckets, tables and users a task starts
 * from. Environments: "localstack" (the default: no account, no card; observed on the device or in the learner's workspace),
 * "real" and "free-account" (the learner's own account, through our API, with a read-only key for observing).
 *
 * The snapshot (keys s3, iam, lambda, dynamodb) is sorted by name, keeps at most TOOL_LIM.listItems of a list, and holds
 * names, settings and counts — never a key, an ARN's account or an object's content.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult, type Result } from '../../kernel/result.ts';
import { TOOL_CATALOG, TOOL_LIM, evaluate, type Json, type ToolDescriptor, type ToolSnapshot } from '../../contracts/tool-task.ts';
import type { PrepareReceipt, ResetReport, Tool, ToolSession } from '../../ports/tool.ts';
import {
  awsClient,
  bucketRegion,
  credentialRefused,
  awsErrorCode,
  path,
  type AwsCall,
  type AwsClientOptions,
  type AwsResponse,
} from './client.ts';
import { at, kids, parseXml, textOf, type XmlEl } from './xml.ts';
import { readAwsPrepare } from '../../contracts/tool-prepare.ts';
import { PART_CONCURRENCY, readParts } from '../tool-http/parts.ts';

const DESCRIPTOR = TOOL_CATALOG['aws@1'] as ToolDescriptor;
const MAX = TOOL_LIM.listItems;
const OBJECTS = 100;
const DETAILS = 50;

type Obj = { [k: string]: Json };
const nameOf = (o: Obj): string => (typeof o.name === 'string' ? o.name : '');
const byName = (a: Obj, b: Obj): number => nameOf(a).localeCompare(nameOf(b));
const text = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
/** the services a role's trust policy (URL-encoded JSON) lets assume it; none when it is not JSON */
function trustServices(encoded: string): string[] {
  const services = new Set<string>();
  try {
    const doc = JSON.parse(decodeURIComponent(encoded)) as { Statement?: unknown };
    const st = Array.isArray(doc.Statement) ? (doc.Statement as unknown[]) : [doc.Statement];
    for (const x of st) {
      const sv = isO(x) && isO(x.Principal) ? x.Principal.Service : undefined;
      for (const v of Array.isArray(sv) ? (sv as unknown[]) : [sv]) if (typeof v === 'string') services.add(v);
    }
  } catch {
    return [];
  }
  return [...services].sort();
}
const isO = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const roleName = (arn: unknown): string | null => (typeof arn === 'string' ? arn.slice(arn.lastIndexOf('/') + 1) || null : null);

/* ---------- the tool ---------- */

export interface AwsToolOptions extends AwsClientOptions {
  /** the services read at once (default PART_CONCURRENCY: S3, IAM, Lambda and DynamoDB together; review U11). 1 keeps the order
      of the calls, which only the recorded LocalStack replays of the tests need */
  readonly concurrency?: number;
}

export function awsTool(o: AwsToolOptions): Tool {
  const c = awsClient(o);

  /** a call that must succeed (2xx): its body, or the error */
  const must = async (call: AwsCall, s: ToolSession): AsyncResult<AwsResponse> => {
    const r = await c.call(call, s);
    if (!r.ok) return r;
    return r.value.status >= 200 && r.value.status < 300 ? r : err(c.fail(call, r.value));
  };
  const xml = (r: AwsResponse): XmlEl | null => parseXml(r.body);
  const json = (r: AwsResponse): Record<string, unknown> => {
    try {
      const j = JSON.parse(r.body || '{}') as unknown;
      return isO(j) ? j : {};
    } catch {
      return {};
    }
  };
  const iam = (action: string, params: Readonly<Record<string, string>> = {}): AwsCall => ({
    service: 'iam',
    method: 'POST',
    path: '/',
    headers: { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' },
    body: Object.entries({ Action: action, Version: '2010-05-08', ...params })
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&'),
  });
  const ddb = (target: string, body: unknown): AwsCall => ({
    service: 'dynamodb',
    method: 'POST',
    path: '/',
    headers: { 'content-type': 'application/x-amz-json-1.0', 'x-amz-target': `DynamoDB_20120810.${target}` },
    body: JSON.stringify(body),
  });

  /* observe, one service at a time: a service the key may not list becomes a partial part, a refused key stops all */
  async function s3(s: ToolSession): AsyncResult<Json> {
    const list = await must({ service: 's3', method: 'GET', path: '/' }, s);
    if (!list.ok) return list;
    const names = kids(at(xml(list.value), 'Buckets'), 'Bucket')
      .map(b => textOf(b, 'Name') ?? '')
      .filter(Boolean)
      .sort()
      .slice(0, MAX);
    const buckets: Obj[] = [];
    for (const [i, name] of names.entries()) {
      if (i >= DETAILS) {
        buckets.push({ name });
        continue;
      }
      let region: string | undefined;
      if (s.environment !== 'localstack') {
        const loc = await must({ service: 's3', method: 'GET', path: path(name), query: { location: '' } }, s);
        if (!loc.ok) return loc;
        region = bucketRegion(xml(loc.value)?.text ?? '');
      }
      const where = region ? { region } : {};
      const ver = await must({ service: 's3', method: 'GET', path: path(name), query: { versioning: '' }, ...where }, s);
      if (!ver.ok) return ver;
      const status = textOf(xml(ver.value), 'Status');
      const objs = await must(
        { service: 's3', method: 'GET', path: path(name), query: { 'list-type': '2', 'max-keys': String(OBJECTS) }, ...where },
        s,
      );
      if (!objs.ok) return objs;
      const lx = xml(objs.value);
      const objects = kids(lx, 'Contents')
        .map(x => ({ key: textOf(x, 'Key') ?? '', size: Number(textOf(x, 'Size') ?? 0) }))
        .sort((a, b) => a.key.localeCompare(b.key));
      buckets.push({
        name,
        ...(region ? { region } : {}),
        versioning: status === 'Enabled' || status === 'Suspended' ? status : null,
        objects,
        objectCount: objects.length,
        truncated: textOf(lx, 'IsTruncated') === 'true',
      });
    }
    return ok({ buckets });
  }

  async function iamPart(s: ToolSession): AsyncResult<Json> {
    const member = (x: XmlEl | null, ...p: string[]): XmlEl[] => kids(at(x, ...p), 'member');
    const attached = async (kind: 'User' | 'Role', name: string): AsyncResult<string[]> => {
      const r = await must(iam(`ListAttached${kind}Policies`, { [`${kind}Name`]: name, MaxItems: '100' }), s);
      if (!r.ok) return r;
      return ok(
        member(xml(r.value), `ListAttached${kind}PoliciesResult`, 'AttachedPolicies')
          .map(m => textOf(m, 'PolicyName') ?? '')
          .filter(Boolean)
          .sort(),
      );
    };
    const ur = await must(iam('ListUsers', { MaxItems: String(MAX) }), s);
    if (!ur.ok) return ur;
    const users: Obj[] = [];
    for (const m of member(xml(ur.value), 'ListUsersResult', 'Users').slice(0, MAX)) {
      const name = textOf(m, 'UserName') ?? '';
      const pol = users.length < DETAILS ? await attached('User', name) : ok([]);
      if (!pol.ok) return pol;
      users.push({ name, path: textOf(m, 'Path') ?? '/', policies: pol.value });
    }
    const rr = await must(iam('ListRoles', { MaxItems: String(MAX) }), s);
    if (!rr.ok) return rr;
    const roles: Obj[] = [];
    for (const m of member(xml(rr.value), 'ListRolesResult', 'Roles').slice(0, MAX)) {
      const name = textOf(m, 'RoleName') ?? '';
      if ((textOf(m, 'Path') ?? '/').startsWith('/aws-service-role/')) continue; // AWS's own roles
      const pol = roles.length < DETAILS ? await attached('Role', name) : ok([]);
      if (!pol.ok) return pol;
      roles.push({
        name,
        path: textOf(m, 'Path') ?? '/',
        trustServices: trustServices(textOf(m, 'AssumeRolePolicyDocument') ?? ''),
        policies: pol.value,
      });
    }
    const pr = await must(iam('ListPolicies', { Scope: 'Local', MaxItems: String(MAX) }), s);
    if (!pr.ok) return pr;
    const policies: Obj[] = member(xml(pr.value), 'ListPoliciesResult', 'Policies')
      .slice(0, MAX)
      .map(m => ({ name: textOf(m, 'PolicyName') ?? '', attachments: Number(textOf(m, 'AttachmentCount') ?? 0) }));
    return ok({ users: users.sort(byName), roles: roles.sort(byName), policies: policies.sort(byName) });
  }

  async function lambda(s: ToolSession): AsyncResult<Json> {
    const functions: Obj[] = [];
    let marker: string | null = null;
    for (let page = 0; page < 4 && functions.length < MAX; page++) {
      const q: Record<string, string> = { MaxItems: '50' };
      if (marker) q.Marker = marker;
      const r = await must({ service: 'lambda', method: 'GET', path: '/2015-03-31/functions/', query: q }, s);
      if (!r.ok) return r;
      const j = json(r.value);
      for (const f of Array.isArray(j.Functions) ? (j.Functions as unknown[]) : []) {
        if (!isO(f)) continue;
        functions.push({
          name: typeof f.FunctionName === 'string' ? f.FunctionName : '',
          runtime: typeof f.Runtime === 'string' ? f.Runtime : null,
          handler: typeof f.Handler === 'string' ? f.Handler : null,
          memory: typeof f.MemorySize === 'number' ? f.MemorySize : null,
          timeout: typeof f.Timeout === 'number' ? f.Timeout : null,
          role: roleName(f.Role),
          packageType: typeof f.PackageType === 'string' ? f.PackageType : 'Zip',
          architectures: Array.isArray(f.Architectures)
            ? (f.Architectures as unknown[]).filter((a): a is string => typeof a === 'string')
            : [],
        });
      }
      marker = typeof j.NextMarker === 'string' && j.NextMarker ? j.NextMarker : null;
      if (!marker) break;
    }
    return ok({ functions: functions.slice(0, MAX).sort(byName) });
  }

  async function dynamodb(s: ToolSession): AsyncResult<Json> {
    const names: string[] = [];
    let start: string | null = null;
    for (let page = 0; page < 3 && names.length < MAX; page++) {
      const r = await must(ddb('ListTables', start ? { Limit: 100, ExclusiveStartTableName: start } : { Limit: 100 }), s);
      if (!r.ok) return r;
      const j = json(r.value);
      for (const n of Array.isArray(j.TableNames) ? (j.TableNames as unknown[]) : []) if (typeof n === 'string') names.push(n);
      start = typeof j.LastEvaluatedTableName === 'string' ? j.LastEvaluatedTableName : null;
      if (!start) break;
    }
    const tables: Obj[] = [];
    for (const name of names.sort().slice(0, MAX)) {
      if (tables.length >= DETAILS) {
        tables.push({ name });
        continue;
      }
      const d = await must(ddb('DescribeTable', { TableName: name }), s);
      if (!d.ok) return d;
      const t = isO(json(d.value).Table) ? (json(d.value).Table as Record<string, unknown>) : {};
      const pairs = (v: unknown, k: string, ty: string): Obj[] =>
        (Array.isArray(v) ? (v as unknown[]) : []).filter(isO).map(x => ({ name: text(x[k]), type: text(x[ty]) }));
      const billing =
        isO(t.BillingModeSummary) && typeof t.BillingModeSummary.BillingMode === 'string'
          ? t.BillingModeSummary.BillingMode
          : 'PROVISIONED';
      const gsis = Array.isArray(t.GlobalSecondaryIndexes)
        ? (t.GlobalSecondaryIndexes as unknown[]).filter(isO).map(x => text(x.IndexName))
        : [];
      tables.push({
        name,
        status: typeof t.TableStatus === 'string' ? t.TableStatus : null,
        billingMode: billing,
        keys: pairs(t.KeySchema, 'AttributeName', 'KeyType'),
        attributes: pairs(t.AttributeDefinitions, 'AttributeName', 'AttributeType').sort(byName),
        indexes: gsis.sort(),
      });
    }
    return ok({ tables });
  }

  async function observe(s: ToolSession): AsyncResult<ToolSnapshot> {
    if (s.signal?.aborted) return err(new NoemaError('compute.cancelled', 'the call was stopped'));
    // only the services the task's assertions name, each within its share of the deadline, the snapshot under its byte cap
    // (review T7); the services at once (review U11), one at a time only where the options say so (recorded replays)
    const read = await readParts(
      s,
      [
        ['s3', s3],
        ['iam', iamPart],
        ['lambda', lambda],
        ['dynamodb', dynamodb],
      ],
      { now: o.now, refused: credentialRefused, concurrency: o.concurrency ?? PART_CONCURRENCY },
    );
    if (!read.ok) return read;
    const { data, partial } = read.value;
    if (read.value.tried > 0 && read.value.denied === read.value.tried)
      return err(new NoemaError('tool.denied', 'the key may read none of S3, IAM, Lambda and DynamoDB that the task needs'));
    return ok({ tool: DESCRIPTOR.id, environment: s.environment, at: o.now(), data, ...(partial.length ? { partial } : {}) });
  }

  /** a call whose "already there" or "already gone" answer is fine: → 'done', 'same' (already so) or the error */
  const tolerant = async (call: AwsCall, s: ToolSession, same: readonly string[]): AsyncResult<string> => {
    const r = await c.call(call, s);
    if (!r.ok) return r;
    if (r.value.status >= 200 && r.value.status < 300) return ok('done');
    const code = awsErrorCode(r.value.body);
    if (same.includes(code) || (r.value.status === 404 && same.includes('404'))) return ok('same');
    return ok(code || String(r.value.status));
  };

  async function prepare(spec: Readonly<Record<string, unknown>>, s: ToolSession): AsyncResult<PrepareReceipt> {
    const read = readAwsPrepare(spec);
    if (!read.ok) return err(new NoemaError('input.invalid', `prepare: ${read.why}`, { params: { path: read.path } }));
    const sp = read.spec;
    if (s.signal?.aborted) return err(new NoemaError('compute.cancelled', 'the call was stopped'));
    const created: { kind: string; id: string }[] = [];
    const region = c.region(s);
    if (region instanceof NoemaError) return err(region);
    const done = (r: Result<string>, call: AwsCall): NoemaError | null =>
      !r.ok
        ? r.error
        : r.value === 'done' || r.value === 'same'
          ? null
          : c.fail(call, { status: 400, body: `<Error><Code>${r.value}</Code></Error>` });
    for (const b of sp.buckets) {
      const body =
        region === 'us-east-1' || s.environment === 'localstack'
          ? undefined
          : `<CreateBucketConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><LocationConstraint>${region}</LocationConstraint></CreateBucketConfiguration>`;
      const call: AwsCall = { service: 's3', method: 'PUT', path: path(b.name), ...(body ? { body } : {}) };
      const e = done(await tolerant(call, s, ['BucketAlreadyOwnedByYou']), call);
      if (e) return err(e);
      created.push({ kind: 'bucket', id: b.name });
      if (b.versioning) {
        const v: AwsCall = {
          service: 's3',
          method: 'PUT',
          path: path(b.name),
          query: { versioning: '' },
          body: '<VersioningConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Status>Enabled</Status></VersioningConfiguration>',
        };
        const ve = done(await tolerant(v, s, []), v);
        if (ve) return err(ve);
      }
      for (const x of b.objects) {
        const put: AwsCall = {
          service: 's3',
          method: 'PUT',
          path: path(b.name, ...x.key.split('/')),
          headers: { 'content-type': 'text/plain; charset=utf-8' },
          body: x.text,
        };
        const pe = done(await tolerant(put, s, []), put);
        if (pe) return err(pe);
        created.push({ kind: 'object', id: `${b.name}/${x.key}` });
      }
    }
    for (const t of sp.tables) {
      const keys = [{ AttributeName: t.key.name, KeyType: 'HASH' }, ...(t.sort ? [{ AttributeName: t.sort.name, KeyType: 'RANGE' }] : [])];
      const defs = [t.key, ...(t.sort ? [t.sort] : [])].map(a => ({ AttributeName: a.name, AttributeType: a.type }));
      const call = ddb('CreateTable', { TableName: t.name, KeySchema: keys, AttributeDefinitions: defs, BillingMode: 'PAY_PER_REQUEST' });
      const e = done(await tolerant(call, s, ['ResourceInUseException']), call);
      if (e) return err(e);
      created.push({ kind: 'table', id: t.name });
    }
    for (const u of sp.users) {
      const call = iam('CreateUser', { UserName: u.name });
      const e = done(await tolerant(call, s, ['EntityAlreadyExists']), call);
      if (e) return err(e);
      created.push({ kind: 'user', id: u.name });
    }
    return ok({ tool: DESCRIPTOR.id, created });
  }

  async function reset(receipt: PrepareReceipt, s: ToolSession): AsyncResult<ResetReport> {
    if (s.signal?.aborted) return err(new NoemaError('compute.cancelled', 'the call was stopped'));
    const removed: { kind: string; id: string }[] = [],
      missing: { kind: string; id: string }[] = [],
      kept: { kind: string; id: string }[] = [];
    const order = ['object', 'bucket', 'table', 'user'];
    const items = [...receipt.created].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
    for (const it of items) {
      let call: AwsCall;
      let gone: readonly string[];
      let busy: readonly string[] = [];
      if (it.kind === 'object') {
        const i = it.id.indexOf('/');
        call = { service: 's3', method: 'DELETE', path: path(it.id.slice(0, i), ...it.id.slice(i + 1).split('/')) };
        gone = ['NoSuchKey', 'NoSuchBucket', '404'];
      } else if (it.kind === 'bucket') {
        call = { service: 's3', method: 'DELETE', path: path(it.id) };
        gone = ['NoSuchBucket', '404'];
        busy = ['BucketNotEmpty'];
      } else if (it.kind === 'table') {
        call = ddb('DeleteTable', { TableName: it.id });
        gone = ['ResourceNotFoundException'];
      } else if (it.kind === 'user') {
        call = iam('DeleteUser', { UserName: it.id });
        gone = ['NoSuchEntity'];
        busy = ['DeleteConflict'];
      } else {
        kept.push(it);
        continue;
      }
      // S3 answers a DELETE of a missing object with 204: ask first whether it is there
      if (it.kind === 'object') {
        const head = await c.call({ ...call, method: 'GET' }, s);
        if (!head.ok) return head;
        if (head.value.status === 404) {
          missing.push(it);
          continue;
        }
      }
      let r = await tolerant(call, s, gone);
      if (!r.ok) return r;
      if (it.kind === 'bucket' && r.value === 'BucketNotEmpty') {
        // a versioned bucket keeps the old versions of the files prepare put there: those (and only those) go too
        const ours = new Set(
          receipt.created.filter(x => x.kind === 'object' && x.id.startsWith(it.id + '/')).map(x => x.id.slice(it.id.length + 1)),
        );
        const v = await must({ service: 's3', method: 'GET', path: path(it.id), query: { versions: '' } }, s);
        if (!v.ok) return v;
        const vx = xml(v.value);
        const all = [...kids(vx, 'Version'), ...kids(vx, 'DeleteMarker')].map(x => ({
          key: textOf(x, 'Key') ?? '',
          id: textOf(x, 'VersionId') ?? '',
        }));
        if (all.length && all.every(x => ours.has(x.key))) {
          for (const x of all) {
            const d = await must(
              { service: 's3', method: 'DELETE', path: path(it.id, ...x.key.split('/')), query: { versionId: x.id } },
              s,
            );
            if (!d.ok) return d;
          }
          r = await tolerant(call, s, gone);
          if (!r.ok) return r;
        }
      }
      if (r.value === 'done') removed.push(it);
      else if (r.value === 'same') missing.push(it);
      else if (busy.includes(r.value)) kept.push(it);
      else return err(c.fail(call, { status: 400, body: `<Error><Code>${r.value}</Code></Error>` }));
    }
    return ok({ removed, missing, kept });
  }

  return {
    describe: () => DESCRIPTOR,
    prepare,
    observe,
    check: (assertions, snapshot, opts = {}) => ok(evaluate(assertions, snapshot, opts)),
    reset,
  };
}

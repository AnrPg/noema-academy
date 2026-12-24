/**
 * The Palantir Foundry tool (foundry@1, channel B: the public Foundry platform APIs, v2) for tool-task@1 (docs/adr/057,
 * docs/TOOL_TASKS.md §12). It observes, on the learner's own stack (the free Developer Tier or an organisation's) with their
 * token:
 *   · ontologies: each ontology's object types (status, primary key) and their properties (data type);
 *   · datasets: the datasets of the folder or project the learner names (`scope`, a folder RID) and of its sub-folders, each
 *     with its branches and the schema of its default branch.
 * Endpoints (verified against palantir.com/docs/foundry/api, December 2026; cited in docs/TOOL_TASKS.md §12):
 *   GET /api/v2/ontologies, GET /api/v2/ontologies/{ontology}/objectTypes, GET /api/v2/filesystem/folders/{rid}/children,
 *   GET /api/v2/datasets/{rid}/branches, GET /api/v2/datasets/{rid}/getSchema.
 * The stack's host is the learner's (it must be one of the catalogue's *.palantirfoundry.… names). Noema prepares nothing and
 * removes nothing here. No RID, token or user is in the snapshot: datasets are named by their path inside the scope.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import { TOOL_CATALOG, TOOL_LIM, evaluate, type Json, type ToolDescriptor, type ToolSnapshot } from '../../contracts/tool-task.ts';
import type { Tool, ToolSession } from '../../ports/tool.ts';
import { byKey, credentialRefused, isO, learnerHost, listOf, restClient, strOr, type Obj, type ToolFetch } from '../tool-http/rest.ts';
import { prepareNothing, resetNothing } from '../tool-http/prepare-nothing.ts';

const DESCRIPTOR = TOOL_CATALOG['foundry@1'] as ToolDescriptor;
const MAX = TOOL_LIM.listItems;
/** how much one observation reads (the 25 s deadline) */
const ONTOLOGIES = 5;
const FOLDERS = 20;
const DATASET_DETAILS = 30;

export interface FoundryToolOptions {
  readonly fetch: ToolFetch;
  readonly now: () => number;
}

export function foundryTool(o: FoundryToolOptions): Tool {
  const rest = restClient({ fetch: o.fetch, vendor: 'Palantir Foundry', hosts: DESCRIPTOR.apiHosts });
  const scopeRe = new RegExp(DESCRIPTOR.scopePattern ?? '^$');

  async function observe(s: ToolSession): AsyncResult<ToolSnapshot> {
    if (s.signal?.aborted) return err(new NoemaError('compute.cancelled', 'the call was stopped'));
    const host = learnerHost(s.host, DESCRIPTOR.apiHosts, 'Palantir Foundry');
    if (host instanceof NoemaError) return err(host);
    if (s.scope !== undefined && !scopeRe.test(s.scope))
      return err(new NoemaError('input.invalid', 'Palantir Foundry: the scope is a folder or project RID', { params: { path: '/scope' } }));
    const c = s.credential;
    if (!c) return err(new NoemaError('tool.credential_missing', 'Foundry needs the learner’s token'));
    if (c.kind !== 'token') return err(new NoemaError('tool.denied', 'the credential is not a Foundry token'));
    const get = (path: string, query?: Readonly<Record<string, string>>): AsyncResult<unknown> =>
      rest.call(host, { method: 'GET', path, ...(query ? { query } : {}) }, c.secret, s.signal);

    /** a paged list (Foundry: nextPageToken / pageToken), at most `pagesMax` pages */
    async function pages(path: string, query: Readonly<Record<string, string>>, pagesMax: number): AsyncResult<Obj[]> {
      const out: Obj[] = [];
      let next: string | null = null;
      for (let p = 0; p < pagesMax && out.length < MAX; p++) {
        const r = await get(path, next ? { ...query, pageToken: next } : query);
        if (!r.ok) return r;
        const j = isO(r.value) ? r.value : {};
        out.push(...listOf(j.data));
        next = typeof j.nextPageToken === 'string' && j.nextPageToken ? j.nextPageToken : null;
        if (!next) break;
      }
      return ok(out.slice(0, MAX));
    }

    async function ontologies(): AsyncResult<Json> {
      const on = await pages('/api/v2/ontologies', {}, 1);
      if (!on.ok) return on;
      const out: Json[] = [];
      for (const [i, x] of on.value.sort(byKey('apiName')).entries()) {
        const apiName = strOr(x.apiName, '') ?? '';
        const base = { apiName, displayName: strOr(x.displayName) };
        if (i >= ONTOLOGIES || !apiName) {
          out.push(base);
          continue;
        }
        const ts = await pages(`/api/v2/ontologies/${encodeURIComponent(apiName)}/objectTypes`, { pageSize: '200' }, 2);
        if (!ts.ok) return ts;
        out.push({
          ...base,
          objectTypes: ts.value
            .map(t => ({
              apiName: strOr(t.apiName, '') ?? '',
              displayName: strOr(t.displayName),
              status: strOr(t.status),
              primaryKey: strOr(t.primaryKey),
              properties: (isO(t.properties) ? Object.entries(t.properties) : [])
                .map(([name, p]) => ({ apiName: name, dataType: isO(p) && isO(p.dataType) ? strOr(p.dataType.type) : null }))
                .sort((a, b) => a.apiName.localeCompare(b.apiName))
                .slice(0, MAX),
            }))
            .sort((a, b) => a.apiName.localeCompare(b.apiName)),
        });
      }
      return ok(out);
    }

    async function datasets(scope: string): AsyncResult<Json> {
      const children = (rid: string): AsyncResult<Obj[]> =>
        pages(`/api/v2/filesystem/folders/${encodeURIComponent(rid)}/children`, { pageSize: '200' }, 1);
      const top = await children(scope);
      if (!top.ok) return top;
      const found: { rid: string; path: string }[] = [];
      const add = (x: Obj, prefix: string): void => {
        const rid = strOr(x.rid);
        if (x.type === 'FOUNDRY_DATASET' && rid && x.trashStatus !== 'TRASHED')
          found.push({ rid, path: prefix + (strOr(x.displayName, '') ?? '') });
      };
      for (const x of top.value) add(x, '');
      const folders = top.value
        .filter(x => x.type === 'FOLDER' && typeof x.rid === 'string')
        .sort(byKey('displayName'))
        .slice(0, FOLDERS);
      for (const f of folders) {
        const sub = await children(f.rid as string);
        if (!sub.ok) return sub;
        for (const x of sub.value) add(x, `${strOr(f.displayName, '') ?? ''}/`);
      }
      found.sort((a, b) => a.path.localeCompare(b.path));
      const out: Json[] = [];
      for (const [i, d] of found.slice(0, MAX).entries()) {
        const name = d.path.slice(d.path.lastIndexOf('/') + 1);
        if (i >= DATASET_DETAILS) {
          out.push({ name, path: d.path });
          continue;
        }
        const br = await pages(`/api/v2/datasets/${encodeURIComponent(d.rid)}/branches`, { pageSize: '100' }, 1);
        if (!br.ok) return br;
        const sc = await get(`/api/v2/datasets/${encodeURIComponent(d.rid)}/getSchema`);
        // a dataset never built has no schema yet (Foundry answers 404): its schema is null, the rest is exact
        if (!sc.ok && sc.error.params.status !== 404) return sc;
        const fields = sc.ok && isO(sc.value) && isO(sc.value.schema) ? listOf(sc.value.schema.fieldSchemaList) : null;
        out.push({
          name,
          path: d.path,
          branches: br.value.map(b => ({ name: strOr(b.name, '') ?? '' })).sort((a, b) => a.name.localeCompare(b.name)),
          schema: fields
            ? fields.slice(0, MAX).map(f => ({ name: strOr(f.name, '') ?? '', type: strOr(f.type), nullable: f.nullable !== false }))
            : null,
        });
      }
      return ok(out);
    }

    const data: Record<string, Json> = {};
    const partial: { key: string; code: string }[] = [];
    // only the parts the task's assertions name (review T7)
    const wants = (k: string): boolean => !s.parts || s.parts.includes(k);
    if (wants('ontologies')) {
      const on = await ontologies();
      if (on.ok) data.ontologies = on.value;
      else if (on.error.code === 'tool.denied' && !credentialRefused(on.error)) partial.push({ key: 'ontologies', code: on.error.code });
      else return on;
    }
    if (wants('datasets') && !s.scope) partial.push({ key: 'datasets', code: 'scope.missing' });
    else if (wants('datasets') && s.scope) {
      const ds = await datasets(s.scope);
      if (ds.ok) data.datasets = ds.value;
      else if (ds.error.code === 'tool.denied' && !credentialRefused(ds.error)) partial.push({ key: 'datasets', code: ds.error.code });
      else if (ds.error.params.status === 404) partial.push({ key: 'datasets', code: 'scope.not_found' });
      else return ds;
    }
    if (!Object.keys(data).length && partial.some(p => p.code === 'tool.denied'))
      return err(new NoemaError('tool.denied', 'the token may read neither the ontologies nor the datasets'));
    return ok({ tool: DESCRIPTOR.id, environment: s.environment, at: o.now(), data, ...(partial.length ? { partial } : {}) });
  }

  return {
    describe: () => DESCRIPTOR,
    prepare: (spec, s) => prepareNothing(DESCRIPTOR, spec, s),
    observe,
    check: (assertions, snapshot, opts = {}) => ok(evaluate(assertions, snapshot, opts)),
    reset: (receipt, s) => resetNothing(receipt, s),
  };
}

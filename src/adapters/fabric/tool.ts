/**
 * The Microsoft Fabric tool (fabric@1, channel B: the Fabric REST API) for tool-task@1 (docs/adr/057, docs/TOOL_TASKS.md §11).
 * It observes, in the learner's own tenant (a Fabric trial capacity or a paid one):
 *   · workspaces: their name, type (Personal or Workspace) and whether a capacity backs them;
 *   · their items (lakehouses, warehouses, notebooks, data pipelines, semantic models, every other type as Fabric names it);
 *   · the tables of each lakehouse (name, Managed or External, format such as Delta).
 * The credential is a Microsoft Entra token for Fabric ("token", delegated) or an Entra app ("entra-client": client id,
 * secret, tenant), which this adapter exchanges for a token with the client credentials flow at login.microsoftonline.com and
 * forgets with the call (the app needs the tenant setting "Service principals can use Fabric APIs" and a viewer role on the
 * workspaces). Endpoints (verified against learn.microsoft.com, December 2026; cited in docs/TOOL_TASKS.md §11):
 *   POST https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token, GET https://api.fabric.microsoft.com/v1/workspaces,
 *   GET /v1/workspaces/{id}/items, GET /v1/workspaces/{id}/lakehouses/{id}/tables (preview).
 * The hosts are fixed (no learner host); the tenant is checked (ENTRA_TENANT_RE) and encoded into the token URL's path.
 * Noema prepares nothing and removes nothing here. No id, token or e-mail address is in the snapshot.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import {
  ENTRA_TENANT_RE,
  TOOL_CATALOG,
  TOOL_LIM,
  evaluate,
  type Json,
  type ToolCredential,
  type ToolDescriptor,
  type ToolSnapshot,
} from '../../contracts/tool-task.ts';
import type { Tool, ToolSession } from '../../ports/tool.ts';
import { byKey, credentialRefused, cut, isO, listOf, restClient, strOr, type Obj, type ToolFetch } from '../tool-http/rest.ts';
import { prepareNothing, resetNothing } from '../tool-http/prepare-nothing.ts';

const DESCRIPTOR = TOOL_CATALOG['fabric@1'] as ToolDescriptor;
const MAX = TOOL_LIM.listItems;
export const FABRIC_API = 'api.fabric.microsoft.com';
export const ENTRA_LOGIN = 'login.microsoftonline.com';
export const FABRIC_SCOPE = 'https://api.fabric.microsoft.com/.default';
/** how many workspaces' items and lakehouses' tables one observation reads (the 25 s deadline) */
const WORKSPACE_DETAILS = 20;
const LAKEHOUSES = 20;

export interface FabricToolOptions {
  readonly fetch: ToolFetch;
  readonly now: () => number;
}

export function fabricTool(o: FabricToolOptions): Tool {
  const rest = restClient({ fetch: o.fetch, vendor: 'Microsoft Fabric', hosts: DESCRIPTOR.apiHosts });

  /** the bearer token of a credential: as it is, or exchanged (client credentials flow); never kept beyond the call */
  async function tokenOf(c: ToolCredential, signal?: AbortSignal): AsyncResult<string> {
    if (c.kind === 'token') return ok(c.secret);
    if (c.kind !== 'entra-client' || !c.id || !c.tenant || !ENTRA_TENANT_RE.test(c.tenant))
      return err(new NoemaError('tool.denied', 'the credential is not a Microsoft Entra token or app'));
    const r = await rest.call(
      ENTRA_LOGIN,
      {
        method: 'POST',
        path: `/${encodeURIComponent(c.tenant)}/oauth2/v2.0/token`,
        form: { client_id: c.id, scope: FABRIC_SCOPE, client_secret: c.secret, grant_type: 'client_credentials' },
      },
      null,
      signal,
    );
    if (!r.ok) {
      // Entra answers a wrong app, secret or tenant with 400/401 and an OAuth error (invalid_client, unauthorized_client…)
      const status = r.error.params.status;
      if (status === 400 || status === 401)
        return err(
          new NoemaError('tool.denied', 'Microsoft Entra refused the app’s credentials', {
            params: { vendor: 'Microsoft Entra', status: 401, ...(r.error.params.code ? { code: r.error.params.code } : {}) },
            status: 401,
          }),
        );
      return r;
    }
    const t = isO(r.value) ? strOr(r.value.access_token) : null;
    return t ? ok(t) : err(new NoemaError('dependency.unavailable', 'Microsoft Entra gave no token'));
  }

  async function observe(s: ToolSession): AsyncResult<ToolSnapshot> {
    if (s.signal?.aborted) return err(new NoemaError('compute.cancelled', 'the call was stopped'));
    const c = s.credential;
    if (!c) return err(new NoemaError('tool.credential_missing', 'Fabric needs the learner’s Microsoft Entra token or app'));
    const tok = await tokenOf(c, s.signal);
    if (!tok.ok) return tok;
    const token = tok.value;
    const get = (path: string, query?: Readonly<Record<string, string>>): AsyncResult<unknown> =>
      rest.call(FABRIC_API, { method: 'GET', path, ...(query ? { query } : {}) }, token, s.signal);

    /** a paged list (Fabric: continuationToken), at most `pagesMax` pages; `key` is "value" or "data" */
    async function pages(path: string, query: Readonly<Record<string, string>>, key: string, pagesMax: number): AsyncResult<Obj[]> {
      const out: Obj[] = [];
      let next: string | null = null;
      for (let p = 0; p < pagesMax && out.length < MAX; p++) {
        const r = await get(path, next ? { ...query, continuationToken: next } : query);
        if (!r.ok) return r;
        const j = isO(r.value) ? r.value : {};
        out.push(...listOf(j[key]));
        next = typeof j.continuationToken === 'string' && j.continuationToken ? j.continuationToken : null;
        if (!next) break;
      }
      return ok(out.slice(0, MAX));
    }

    const ws = await pages('/v1/workspaces', {}, 'value', 3);
    if (!ws.ok) {
      if (ws.error.code === 'tool.denied' && !credentialRefused(ws.error))
        return err(new NoemaError('tool.denied', 'the token may not list the Fabric workspaces', { params: ws.error.params }));
      return ws;
    }
    const partial: { key: string; code: string }[] = [];
    let lakehouses = 0;
    const workspaces: Json[] = [];
    for (const [i, w] of ws.value.sort(byKey('displayName')).entries()) {
      const base = { name: strOr(w.displayName, '') ?? '', type: strOr(w.type), capacity: typeof w.capacityId === 'string' };
      const wid = strOr(w.id);
      if (!wid || i >= WORKSPACE_DETAILS) {
        workspaces.push(base);
        continue;
      }
      const its = await pages(`/v1/workspaces/${encodeURIComponent(wid)}/items`, {}, 'value', 3);
      if (!its.ok) {
        if (its.error.code === 'tool.denied' && !credentialRefused(its.error)) {
          // a workspace whose items the app may not see (no role there): listed, its items unknown
          workspaces.push({ ...base, items: null });
          if (!partial.length) partial.push({ key: 'workspaces', code: 'tool.denied' });
          continue;
        }
        return its;
      }
      const items: Json[] = [];
      for (const it of its.value.sort((a, b) =>
        `${String(a.type)} ${String(a.displayName)}`.localeCompare(`${String(b.type)} ${String(b.displayName)}`),
      )) {
        const ibase = { name: strOr(it.displayName, '') ?? '', type: strOr(it.type), description: cut(it.description) };
        const iid = strOr(it.id);
        if (it.type !== 'Lakehouse' || !iid || lakehouses >= LAKEHOUSES) {
          items.push(ibase);
          continue;
        }
        lakehouses++;
        const t = await get(`/v1/workspaces/${encodeURIComponent(wid)}/lakehouses/${encodeURIComponent(iid)}/tables`, {
          maxResults: '100',
        });
        if (!t.ok) {
          if (credentialRefused(t.error) || t.error.code === 'tool.unreachable' || t.error.code === 'compute.cancelled') return t;
          // a lakehouse with schemas, or one the app may not read: its tables are unknown, the rest is exact
          items.push({ ...ibase, tables: null });
          continue;
        }
        const tables = listOf(isO(t.value) ? t.value.data : undefined)
          .map(x => ({ name: strOr(x.name, '') ?? '', type: strOr(x.type), format: strOr(x.format) }))
          .sort((a, b) => a.name.localeCompare(b.name))
          .slice(0, MAX);
        items.push({ ...ibase, tables });
      }
      workspaces.push({ ...base, items });
    }
    return ok({
      tool: DESCRIPTOR.id,
      environment: s.environment,
      at: o.now(),
      data: { workspaces },
      ...(partial.length ? { partial } : {}),
    });
  }

  return {
    describe: () => DESCRIPTOR,
    prepare: (spec, s) => prepareNothing(DESCRIPTOR, spec, s),
    observe,
    check: (assertions, snapshot, opts = {}) => ok(evaluate(assertions, snapshot, opts)),
    reset: (receipt, s) => resetNothing(receipt, s),
  };
}

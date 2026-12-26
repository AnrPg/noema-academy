/**
 * The SCIM 2.0 endpoint of noema-api (plan S1-SSO, docs/adr/079): `/scim/v2/…` with a SCIM token as the bearer
 * (iam.configure_sso issues it for a connection, shown once, kept as its SHA-256). SCIM is a protocol the identity
 * provider speaks (RFC 7644), so it is a transport of its own beside HTTP and MCP, not an operation of the registry: each
 * request becomes a run of the connection's roster source (kind `scim`), planned and applied by the roster service like
 * any import (preview → apply, the ExternalIdMap, events RosterSynced with trigger `scim`, audit entries), as the manager
 * who issued the token — so row-level security applies, and a token whose manager is no longer one does nothing.
 * The rules of SCIM itself are in ../domain/roster-scim.ts.
 */
import { sha256Hex } from '../../../kernel/bytes.ts';
import { NoemaError } from '../../../kernel/errors.ts';
import type { ExternalIdEntry, Roster, RosterRole, RosterSource } from '../../../contracts/roster.ts';
import type { ScimToken } from '../../../contracts/sso.ts';
import type { TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { rosterOfMap } from '../domain/roster-plan.ts';
import {
  createGroup,
  createUser,
  deleteGroup,
  deleteUser,
  filterOf,
  groupResource,
  listResponse,
  patchGroup,
  patchUser,
  replaceGroup,
  replaceUser,
  resourceTypes,
  scimError,
  serviceProviderConfig,
  userResource,
  SCIM_GROUP,
  SCIM_USER,
  type ScimResult,
} from '../domain/roster-scim.ts';
import type { RosterService } from './roster.ts';

export interface ScimDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  readonly service: RosterService;
  /** the largest request body read (default 1 MiB) */
  readonly maxBody?: number;
}

/** the path SCIM is served under */
export const SCIM_PREFIX = '/scim/v2';
/** who asks a SCIM token's question before anyone is known */
const NOBODY = 'anonymous';

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/scim+json', 'cache-control': 'no-store', ...headers },
  });
const failed = (status: number, detail: string, scimType?: string): Response =>
  json(status, scimError({ status, detail, ...(scimType ? { scimType } : {}) }));

/** a NoemaError as SCIM's status */
function statusOf(e: NoemaError): Response {
  const rule = typeof e.params['rule'] === 'string' ? e.params['rule'] : e.code;
  if (e.code === 'state.not_found') return failed(404, rule);
  if (e.code === 'input.constraint' || e.code === 'input.invalid') return failed(400, rule, 'invalidValue');
  if (e.code.startsWith('auth.')) return failed(403, rule);
  if (e.code === 'state.stale_revision') return failed(409, rule);
  if (e.code === 'dependency.unavailable') return failed(503, rule);
  return failed(500, 'internal');
}

interface Bound {
  readonly token: ScimToken;
  readonly source: RosterSource;
  readonly role: RosterRole;
  readonly map: readonly ExternalIdEntry[];
}

export function scimEndpoint(d: ScimDeps): (req: Request) => Promise<Response> {
  const maxBody = d.maxBody ?? 1 << 20;

  /** the token's connection, its source and its map, as the manager who issued it */
  const bind = async (bearer: string): Promise<Bound | Response> => {
    const token = await d.transact(NOBODY, tx => tx.sso.scimToken(sha256Hex(bearer), d.now()));
    if (!token) return failed(401, 'the SCIM token is not valid');
    return d.transact(token.createdBy, async tx => {
      const c = await tx.sso.connection(token.tenantId, token.connectionId);
      if (!c) return failed(403, 'the token’s manager no longer keeps this connection');
      const source = (await tx.roster.sources(token.tenantId)).find(s => s.settings.kind === 'scim' && s.settings.connectionId === c.id);
      if (!source || source.status !== 'active') return failed(403, 'source_paused');
      const role: RosterRole = c.defaultRole === 'staff' ? 'staff' : c.defaultRole;
      return { token, source, role, map: await tx.roster.map(token.tenantId, source.id) };
    });
  };

  const mapOf = (b: Bound): Promise<readonly ExternalIdEntry[]> =>
    d.transact(b.token.createdBy, tx => tx.roster.map(b.token.tenantId, b.source.id));

  /** a change: planned and applied as a run of the source; the map after it */
  const apply = async (b: Bound, roster: Roster): Promise<readonly ExternalIdEntry[] | Response> => {
    const caller = { person: b.token.createdBy };
    const pre = await d.service.previewRoster(caller, b.token.tenantId, b.source, roster, 'scim', null);
    if (!pre.ok) return statusOf(pre.error);
    const done = await d.service.applyRun(caller, b.token.tenantId, pre.value.run.id, pre.value.run.digest, 'noema.integ.RosterSynced.v1');
    if (!done.ok) return statusOf(done.error);
    return mapOf(b);
  };

  const body = async (req: Request): Promise<unknown> => {
    const text = await req.text();
    if (text.length > maxBody) throw new NoemaError('input.invalid', 'too large');
    return text ? (JSON.parse(text) as unknown) : {};
  };

  return async req => {
    const url = new URL(req.url);
    const base = `${url.origin}${SCIM_PREFIX}`;
    const path = url.pathname.slice(SCIM_PREFIX.length).replace(/\/+$/, '') || '/';
    const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '');
    if (!m?.[1]) return failed(401, 'a SCIM token is needed');
    let b: Bound | Response;
    try {
      b = await bind(m[1]);
    } catch (e) {
      return statusOf(NoemaError.from(e));
    }
    if (b instanceof Response) return b;
    const bound = b;
    const roster = rosterOfMap(bound.map);
    const [, kind = '', rawId] = path.split('/');
    const id = rawId !== undefined ? decodeURIComponent(rawId) : undefined;
    try {
      if (req.method === 'GET' && path === '/ServiceProviderConfig')
        return json(200, serviceProviderConfig(`${url.origin}/docs/api/integ`));
      if (req.method === 'GET' && path === '/ResourceTypes') return json(200, resourceTypes(base));
      if (req.method === 'GET' && path === '/Schemas')
        return json(
          200,
          listResponse(
            [
              { id: SCIM_USER, name: 'User' },
              { id: SCIM_GROUP, name: 'Group' },
            ],
            1,
            10,
          ),
        );
      if (kind !== 'Users' && kind !== 'Groups') return failed(404, 'no such resource type');
      const users = kind === 'Users';
      const resource = (map: readonly ExternalIdEntry[], rid: string): Record<string, unknown> | null =>
        users ? userResource(map, rid, base) : groupResource(rosterOfMap(map), map, rid, base);

      if (req.method === 'GET') {
        if (id !== undefined) {
          const r = resource(bound.map, id);
          return r ? json(200, r) : failed(404, 'not found');
        }
        const filter = filterOf(url.searchParams.get('filter'));
        if (filter === false) return failed(400, 'only "<attribute> eq \\"value\\"" filters', 'invalidFilter');
        const ids = users ? bound.map.filter(e => e.kind === 'person').map(e => e.externalId) : roster.classes.map(c => c.externalId);
        const all = ids
          .sort()
          .map(x => resource(bound.map, x))
          .filter((x): x is Record<string, unknown> => x !== null)
          .filter(r => {
            if (!filter) return true;
            const v =
              filter.attribute === 'username'
                ? r['userName']
                : filter.attribute === 'externalid' || filter.attribute === 'id'
                  ? r['id']
                  : filter.attribute === 'displayname'
                    ? r['displayName']
                    : undefined;
            return typeof v === 'string' && v.toLowerCase() === filter.value.toLowerCase();
          });
        return json(200, listResponse(all, Number(url.searchParams.get('startIndex') ?? 1), Number(url.searchParams.get('count') ?? 100)));
      }

      let r: ScimResult;
      if (req.method === 'POST' && id === undefined)
        r = users
          ? createUser(roster, bound.map, await body(req), bound.role)
          : createGroup(roster, bound.map, await body(req), () => `g-${d.newId().replace(/[^A-Za-z0-9_-]/g, '')}`);
      else if (id !== undefined && req.method === 'PUT')
        r = users ? replaceUser(roster, bound.map, id, await body(req), bound.role) : replaceGroup(roster, id, await body(req));
      else if (id !== undefined && req.method === 'PATCH')
        r = users ? patchUser(roster, bound.map, id, await body(req)) : patchGroup(roster, id, await body(req));
      else if (id !== undefined && req.method === 'DELETE') r = users ? deleteUser(roster, bound.map, id) : deleteGroup(roster, id);
      else return failed(405, 'not supported');
      if (!r.ok) return json(r.error.status, scimError(r.error));
      const after = await apply(bound, r.roster);
      if (after instanceof Response) return after;
      if (req.method === 'DELETE') return new Response(null, { status: 204 });
      const out = resource(after, r.id);
      if (!out) return failed(400, 'the record was not taken: see the source’s report', 'invalidValue');
      return json(
        req.method === 'POST' ? 201 : 200,
        out,
        req.method === 'POST' ? { location: String((out['meta'] as Record<string, unknown>)['location']) } : {},
      );
    } catch (e) {
      if (e instanceof SyntaxError) return failed(400, 'not JSON', 'invalidSyntax');
      return statusOf(NoemaError.from(e));
    }
  };
}

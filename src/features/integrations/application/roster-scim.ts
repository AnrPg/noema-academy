/**
 * The SCIM 2.0 endpoint of noema-api (plan S1-SSO, docs/adr/079): `/scim/v2/…` with a SCIM token as the bearer
 * (iam.configure_sso issues it for a connection, shown once, kept as its SHA-256). SCIM is a protocol the identity
 * provider speaks (RFC 7644), so it is a transport of its own beside HTTP and MCP, not an operation of the registry: each
 * request becomes a run of the connection's roster source (kind `scim`), planned and applied by the roster service like
 * any import (the ExternalIdMap, events RosterSynced with trigger `scim`, audit entries), as the manager who issued the
 * token — so row-level security applies, and a token whose manager is no longer one does nothing. A change is applied at
 * once (RosterService.applyNow), on the map in force while the source is held, so requests that arrive together go one
 * after the other; it keeps no copy of the roster and writes only the entries it touched (phase-4 review S1-05, S1-09). A
 * request that met another one's change (plan_changed, a stale revision) is answered 503 with Retry-After, which identity
 * providers retry; a body is read within the API's budget of bytes (S1-10).
 * The rules of SCIM itself are in ../domain/roster-scim.ts.
 */
import { sha256Hex } from '../../../kernel/bytes.ts';
import { NoemaError } from '../../../kernel/errors.ts';
import type { ExternalIdEntry, RosterRole, RosterSource } from '../../../contracts/roster.ts';
import type { ScimToken } from '../../../contracts/sso.ts';
import type { MapWant } from '../../../ports/roster.ts';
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
  namedBy,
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
  type ScimFailure,
  type ScimResult,
} from '../domain/roster-scim.ts';
import type { RosterService } from './roster.ts';

/** a request's body as the API's reader gives it (src/interfaces/body.ts BodyRead): read whole within its limits, or refused */
export type ScimBody =
  { readonly ok: true; readonly text: () => string; readonly release: () => void } | { readonly ok: false; readonly status: 413 | 503 };

export interface ScimDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  readonly service: RosterService;
  /** a request's body, read within the API's budget and SCIM_MAX_BODY (413 past it, 503 while the budget is full) */
  readonly readBody: (req: Request) => Promise<ScimBody>;
  /** an error answered 500, for the log (S1-10) */
  readonly failed?: (e: NoemaError) => void;
}

/** the largest SCIM request body (bytes): a User or a Group with its members */
export const SCIM_MAX_BODY = 1 << 20;
/** what a 503 for a change that met another asks the identity provider to wait (seconds) */
export const SCIM_RETRY_AFTER_S = 2;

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

/** a change that met another one's: the identity provider asks again (a 400 or 409 it would take as final: S1-05) */
const retry = (detail: string): Response => json(503, scimError({ status: 503, detail }), { 'retry-after': String(SCIM_RETRY_AFTER_S) });

/** a NoemaError as SCIM's status */
function statusOf(e: NoemaError, log?: (e: NoemaError) => void): Response {
  const rule = typeof e.params['rule'] === 'string' ? e.params['rule'] : e.code;
  if (e.code === 'state.stale_revision' || rule === 'plan_changed') return retry(rule);
  if (e.code === 'state.not_found') return failed(404, rule);
  if (e.code === 'input.constraint' || e.code === 'input.invalid') return failed(400, rule, 'invalidValue');
  if (e.code.startsWith('auth.')) return failed(403, rule);
  if (e.code === 'dependency.unavailable' || e.retryable) return retry(rule);
  log?.(e);
  return failed(500, 'internal');
}

interface Bound {
  readonly token: ScimToken;
  readonly source: RosterSource;
  readonly role: RosterRole;
}

export function scimEndpoint(d: ScimDeps): (req: Request) => Promise<Response> {
  const statusOfError = (e: NoemaError): Response => statusOf(e, d.failed);

  /** the token's connection and its source, as the manager who issued it */
  const bind = async (bearer: string): Promise<Bound | Response> => {
    const token = await d.transact(NOBODY, tx => tx.sso.scimToken(sha256Hex(bearer), d.now()));
    if (!token) return failed(401, 'the SCIM token is not valid');
    return d.transact(token.createdBy, async tx => {
      const c = await tx.sso.connection(token.tenantId, token.connectionId);
      if (!c) return failed(403, 'the token’s manager no longer keeps this connection');
      const source = (await tx.roster.sources(token.tenantId)).find(s => s.settings.kind === 'scim' && s.settings.connectionId === c.id);
      if (!source || source.status !== 'active') return failed(403, 'source_paused');
      return { token, source, role: c.defaultRole };
    });
  };

  const mapOf = (b: Bound): Promise<readonly ExternalIdEntry[]> =>
    d.transact(b.token.createdBy, tx => tx.roster.map(b.token.tenantId, b.source.id));
  const sliceOf = (b: Bound, want: MapWant): Promise<readonly ExternalIdEntry[]> =>
    d.transact(b.token.createdBy, tx => tx.roster.mapSlice(b.token.tenantId, b.source.id, want));

  /**
   * a change: `change` is worked out on the map in force while the source is held, then applied at once; the map after
   * it, and the record's id
   */
  const apply = async (
    b: Bound,
    change: (map: readonly ExternalIdEntry[]) => ScimResult,
    want: MapWant,
  ): Promise<{ readonly map: readonly ExternalIdEntry[]; readonly id: string; readonly held: boolean } | Response> => {
    let id = '';
    const done = await d.service.applyNow<ScimFailure>(
      { person: b.token.createdBy },
      b.token.tenantId,
      b.source.id,
      map => {
        const r = change(map);
        if (!r.ok) return { refused: r.error };
        id = r.id;
        return { roster: r.roster };
      },
      'noema.integ.RosterSynced.v1',
      want,
    );
    if (!done.ok) return statusOfError(done.error);
    if ('refused' in done.value) return json(done.value.refused.status, scimError(done.value.refused));
    return { map: done.value.map, id, held: done.value.held.includes(id) };
  };

  /** a body within the API's budget (S1-10): 413 past SCIM_MAX_BODY, 503 while the budget is full */
  const body = async (req: Request): Promise<unknown> => {
    const read = await d.readBody(req);
    if (!read.ok) throw new BodyRefused(read.status);
    try {
      const text = read.text();
      return text ? (JSON.parse(text) as unknown) : {};
    } finally {
      read.release();
    }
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
      return statusOfError(NoemaError.from(e));
    }
    if (b instanceof Response) return b;
    const bound = b;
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
          const r = resource(
            await sliceOf(bound, users ? { people: [id], emails: [], classes: [] } : { people: [], emails: [], classes: [id] }),
            id,
          );
          return r ? json(200, r) : failed(404, 'not found');
        }
        const map = await mapOf(bound);
        const filter = filterOf(url.searchParams.get('filter'));
        if (filter === false) return failed(400, 'only "<attribute> eq \\"value\\"" filters', 'invalidFilter');
        const ids = users ? map.filter(e => e.kind === 'person').map(e => e.externalId) : rosterOfMap(map).classes.map(c => c.externalId);
        const all = ids
          .sort()
          .map(x => resource(map, x))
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

      // the change, as a function of the map in force (worked out again on it while the source is held)
      let change: (map: readonly ExternalIdEntry[]) => ScimResult;
      let input: unknown = null;
      const groupId = `g-${d.newId().replace(/[^A-Za-z0-9_-]/g, '')}`;
      if (req.method === 'POST' && id === undefined) {
        input = await body(req);
        change = users
          ? map => createUser(rosterOfMap(map), map, input, bound.role)
          : map => createGroup(rosterOfMap(map), map, input, () => groupId);
      } else if (id !== undefined && req.method === 'PUT') {
        input = await body(req);
        change = users
          ? map => replaceUser(rosterOfMap(map), map, id, input, bound.role)
          : map => replaceGroup(rosterOfMap(map), id, input);
      } else if (id !== undefined && req.method === 'PATCH') {
        input = await body(req);
        change = users ? map => patchUser(rosterOfMap(map), map, id, input) : map => patchGroup(rosterOfMap(map), id, input);
      } else if (id !== undefined && req.method === 'DELETE')
        change = users ? map => deleteUser(rosterOfMap(map), map, id) : map => deleteGroup(rosterOfMap(map), id);
      else return failed(405, 'not supported');
      // the change plans on the part of the map it names, not on the whole roster (phase-4 review S1-R2-12)
      const after = await apply(bound, change, namedBy(users, id, input, groupId));
      if (after instanceof Response) return after;
      if (req.method === 'DELETE') return new Response(null, { status: 204 });
      const out = resource(after.map, after.id);
      // a person the school took out is held, not added, until a manager readmits them (phase-4 review S1-06)
      if (!out && users && after.held) return failed(403, 'held: the school took this person out; a manager readmits them first');
      if (!out) return failed(400, 'the record was not taken: see the source’s report', 'invalidValue');
      return json(
        req.method === 'POST' ? 201 : 200,
        out,
        req.method === 'POST' ? { location: String((out['meta'] as Record<string, unknown>)['location']) } : {},
      );
    } catch (e) {
      if (e instanceof BodyRefused)
        return e.status === 413
          ? failed(413, `a request body is at most ${String(SCIM_MAX_BODY)} bytes`)
          : json(503, scimError({ status: 503, detail: 'busy' }), { 'retry-after': String(SCIM_RETRY_AFTER_S) });
      if (e instanceof SyntaxError) return failed(400, 'not JSON', 'invalidSyntax');
      return statusOfError(NoemaError.from(e));
    }
  };
}

/** a body the budget refused: answered as its status */
class BodyRefused extends Error {
  readonly status: 413 | 503;
  constructor(status: 413 | 503) {
    super(`body refused: ${String(status)}`);
    this.status = status;
  }
}

/**
 * LTI Advantage's services for one platform (plan U1-LTI, docs/adr/092): the Abstract Factory of src/ports/lti.ts over
 * the server's pinned fetch (public addresses only, https, no redirect) and the tool's keys. Everything a standard says
 * stays here — the anti-corruption layer (docs/adr/021):
 *
 *  · launch: an id_token's header (RS256 with a kid) and signature against the platform's JWKS, kept 10 minutes per URL
 *    and read again at once (at most every 30 s) when a token names a kid it does not know (the platform rotated);
 *  · tokens: OAuth 2.0 client credentials with a JWT bearer client assertion signed by the tool (1EdTech Security
 *    Framework 1.0 §4.1, RFC 7523: iss = sub = our client id, aud = the token endpoint or the platform's audience, a jti),
 *    the scopes each call needs, kept until a minute before they end;
 *  · AGS 2.0: line items (GET with ?resource_id, POST) and scores (POST <lineitem>/scores) in their media types;
 *  · NRPS 2.0: a context's membership, page after page by the Link header's rel="next".
 * A failure is a NoemaError: dependency.unavailable with params.rule platform_unreachable (no answer, a 5xx, 429), or
 * input.constraint with platform_refused (another 4xx), and params.status.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import { LTI, LTI_LIMITS as L, type LtiPlatform } from '../../contracts/lti.ts';
import type { AgsLineItem, LtiAdvantage, LtiServices, LtiToolKeys, NrpsMember } from '../../ports/lti.ts';
import type { ToolFetch } from '../tool-http/rest.ts';
import { jsonPart, verifyRs256 } from './keys.ts';

export interface AdvantageOptions {
  readonly fetch: ToolFetch;
  readonly keys: LtiToolKeys;
  readonly now: () => number;
  /** a client assertion's jti */
  readonly newId: () => string;
  /** each call's deadline (default 15 s) */
  readonly timeoutMs?: number;
}

interface Jwks {
  readonly at: number;
  readonly keys: readonly JsonWebKey[];
}

const unreachable = (what: string, status: number | null): NoemaError =>
  new NoemaError('dependency.unavailable', `the platform's ${what} did not answer${status ? ` (${String(status)})` : ''}`, {
    params: { rule: 'platform_unreachable', ...(status ? { status } : {}) },
    retryable: true,
  });
const refused = (what: string, status: number): NoemaError =>
  new NoemaError('input.constraint', `the platform's ${what} refused (${String(status)})`, {
    params: { rule: 'platform_refused', status },
  });
const failure = (what: string, status: number): NoemaError =>
  status >= 500 || status === 429 || status === 408 ? unreachable(what, status) : refused(what, status);

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
};
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** the URL of a line item's scores: `/scores` after its path, its query kept (AGS 2.0 §3.4) */
export const scoresUrl = (lineItemUrl: string): string => {
  const u = new URL(lineItemUrl);
  u.pathname = `${u.pathname.replace(/\/+$/, '')}/scores`;
  return u.toString();
};

/** the next page of a Link header (RFC 8288), or null */
export const nextLink = (link: string | null): string | null => {
  if (!link) return null;
  for (const part of link.split(',')) {
    const m = /^\s*<([^>]+)>\s*;(.*)$/.exec(part);
    if (m && /(^|;)\s*rel\s*=\s*"?([^";]*\s)?next(\s[^";]*)?"?\s*(;|$)/i.test(m[2] ?? '')) return m[1] ?? null;
  }
  return null;
};

export function ltiAdvantage(o: AdvantageOptions): LtiAdvantage {
  const jwks = new Map<string, Jwks>();
  const lastTry = new Map<string, number>();
  const tokens = new Map<string, { readonly token: string; readonly until: number }>();
  const timeout = o.timeoutMs ?? 15_000;

  const call = async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) =>
    o.fetch(url, { ...init, signal: AbortSignal.timeout(timeout) });

  const loadJwks = async (url: string, force: boolean): Promise<readonly JsonWebKey[]> => {
    const now = o.now();
    const have = jwks.get(url);
    if (have && now - have.at < L.jwksCacheMs && !force) return have.keys;
    if (force && now - (lastTry.get(url) ?? -Infinity) < L.jwksRetryMs) return have?.keys ?? [];
    lastTry.set(url, now);
    try {
      const r = await call(url, { method: 'GET', headers: { accept: 'application/json' } });
      const body = r.status === 200 ? parse(await r.text()) : null;
      const keys = isObj(body) && Array.isArray(body['keys']) ? (body['keys'] as JsonWebKey[]) : null;
      if (!keys) return have?.keys ?? [];
      jwks.set(url, { at: now, keys });
      return keys;
    } catch {
      return have?.keys ?? [];
    }
  };

  return {
    forPlatform(p: LtiPlatform): LtiServices {
      const token = async (scopes: readonly string[]): AsyncResult<string> => {
        const key = `${p.id}|${p.revision}|${[...scopes].sort().join(' ')}`;
        const now = o.now();
        const have = tokens.get(key);
        if (have && have.until > now) return ok(have.token);
        const iat = Math.floor(now / 1000);
        const assertion = await o.keys.sign({
          iss: p.clientId,
          sub: p.clientId,
          aud: p.tokenAudience ?? p.authTokenUrl,
          iat,
          exp: iat + Math.floor(L.responseMs / 1000),
          jti: o.newId(),
        });
        const form = new URLSearchParams({
          grant_type: 'client_credentials',
          client_assertion_type: LTI.assertionType,
          client_assertion: assertion,
          scope: scopes.join(' '),
        });
        try {
          const r = await call(p.authTokenUrl, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
            body: form.toString(),
          });
          if (r.status !== 200) return err(failure('token endpoint', r.status));
          const b = parse(await r.text());
          const t = isObj(b) ? b['access_token'] : null;
          if (typeof t !== 'string' || !t) return err(unreachable('token endpoint', r.status));
          const life = isObj(b) && typeof b['expires_in'] === 'number' ? b['expires_in'] * 1000 : 3_600_000;
          tokens.set(key, { token: t, until: now + Math.max(0, life - L.tokenMarginMs) });
          return ok(t);
        } catch {
          return err(unreachable('token endpoint', null));
        }
      };
      /** a service call with a token of these scopes; a 401 drops the token and tries once more */
      const service = async (
        what: string,
        scopes: readonly string[],
        url: string,
        init: { method: string; headers: Record<string, string>; body?: string },
      ): AsyncResult<{ status: number; body: unknown; link: string | null }> => {
        for (let round = 0; round < 2; round++) {
          const t = await token(scopes);
          if (!t.ok) return t;
          try {
            const r = await call(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${t.value}` } });
            if (r.status === 401 && round === 0) {
              for (const k of [...tokens.keys()]) if (k.startsWith(`${p.id}|`)) tokens.delete(k);
              continue;
            }
            if (r.status < 200 || r.status > 299) return err(failure(what, r.status));
            const text = await r.text();
            return ok({ status: r.status, body: text ? parse(text) : null, link: r.header?.('link') ?? null });
          } catch {
            return err(unreachable(what, null));
          }
        }
        return err(refused(what, 401));
      };
      const lineItemOf = (v: unknown): AgsLineItem | null =>
        isObj(v) && typeof v['id'] === 'string'
          ? {
              id: v['id'],
              label: typeof v['label'] === 'string' ? v['label'] : '',
              scoreMaximum: typeof v['scoreMaximum'] === 'number' ? v['scoreMaximum'] : 0,
              resourceId: typeof v['resourceId'] === 'string' ? v['resourceId'] : null,
            }
          : null;

      return {
        async verifyIdToken(jwt) {
          if (jwt.length > L.maxIdTokenBytes) return { ok: false, rule: 'not_jwt' };
          const parts = jwt.split('.');
          const header = parts.length === 3 ? jsonPart(parts[0] ?? '') : null;
          const claims = parts.length === 3 ? jsonPart(parts[1] ?? '') : null;
          if (!header || !claims) return { ok: false, rule: 'not_jwt' };
          if (header['alg'] !== 'RS256') return { ok: false, rule: 'algorithm' };
          const kid = header['kid'];
          if (typeof kid !== 'string' || !kid) return { ok: false, rule: 'no_kid' };
          const fits = (k: JsonWebKey & { kid?: string }): boolean =>
            k.kty === 'RSA' && k.kid === kid && (!k.alg || k.alg === 'RS256') && (!k.use || k.use === 'sig');
          let jwk = (await loadJwks(p.jwksUrl, false)).find(fits);
          if (!jwk) jwk = (await loadJwks(p.jwksUrl, true)).find(fits);
          if (!jwk) return { ok: false, rule: 'unknown_kid' };
          if (!(await verifyRs256(jwt, jwk))) return { ok: false, rule: 'signature' };
          return { ok: true, token: { header, claims } };
        },

        async lineItems(url, resourceId) {
          const u = new URL(url);
          if (resourceId !== null) u.searchParams.set('resource_id', resourceId);
          const r = await service('line items', [LTI.scope.lineItem], u.toString(), {
            method: 'GET',
            headers: { accept: LTI.media.lineItems },
          });
          if (!r.ok) return r;
          const list = Array.isArray(r.value.body) ? r.value.body : [];
          return ok(list.map(lineItemOf).filter((x): x is AgsLineItem => x !== null));
        },

        async createLineItem(url, item) {
          const r = await service('line items', [LTI.scope.lineItem], url, {
            method: 'POST',
            headers: { accept: LTI.media.lineItem, 'content-type': LTI.media.lineItem },
            body: JSON.stringify({
              scoreMaximum: item.scoreMaximum,
              label: item.label,
              ...(item.resourceId !== null ? { resourceId: item.resourceId } : {}),
              tag: item.tag,
            }),
          });
          if (!r.ok) return r;
          const made = lineItemOf(r.value.body);
          return made ? ok(made) : err(unreachable('line items', r.value.status));
        },

        async postScore(lineItemUrl, s) {
          const r = await service('scores', [LTI.scope.score], scoresUrl(lineItemUrl), {
            method: 'POST',
            headers: { 'content-type': LTI.media.score },
            body: JSON.stringify({
              userId: s.userId,
              scoreGiven: s.scoreGiven,
              scoreMaximum: s.scoreMaximum,
              activityProgress: 'Completed',
              gradingProgress: 'FullyGraded',
              timestamp: s.timestamp,
            }),
          });
          return r.ok ? ok(r.value.status) : r;
        },

        async members(url, maxPages) {
          const out: NrpsMember[] = [];
          let next: string | null = url;
          let contextId: string | null = null;
          let pages = 0;
          while (next !== null && pages < maxPages && out.length < L.maxMembers) {
            const r = await service('membership', [LTI.scope.members], next, { method: 'GET', headers: { accept: LTI.media.members } });
            if (!r.ok) return r;
            pages++;
            const b = r.value.body;
            if (!isObj(b) || !Array.isArray(b['members'])) return err(unreachable('membership', r.value.status));
            if (contextId === null && isObj(b['context']) && typeof b['context']['id'] === 'string') contextId = b['context']['id'];
            for (const m of b['members'] as unknown[]) {
              if (!isObj(m) || typeof m['user_id'] !== 'string') continue;
              const status = m['status'] === 'Inactive' || m['status'] === 'Deleted' ? m['status'] : 'Active';
              const roles = Array.isArray(m['roles']) ? m['roles'].filter((x): x is string => typeof x === 'string') : [];
              out.push({ userId: m['user_id'], roles, status });
            }
            const link = nextLink(r.value.link);
            // a next page is only followed on the same origin as the first (the platform's own)
            next = link && new URL(link, url).origin === new URL(url).origin ? new URL(link, url).toString() : null;
          }
          return ok({ members: out.slice(0, L.maxMembers), complete: next === null, contextId });
        },
      };
    },
  };
}

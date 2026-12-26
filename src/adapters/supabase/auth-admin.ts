/**
 * AuthAdmin over Supabase Auth's (GoTrue's) admin API (plan S1-SSO, docs/adr/079; ADR 006: the anti-corruption layer of
 * Supabase). noema-api alone holds the service key (NOEMA_AUTH_SERVICE_KEY) and the address (NOEMA_AUTH_URL, e.g.
 * http://supabase-auth:9999 in the cluster, or https://auth.noema-academy.com/auth/v1).
 *
 *  · ensureAccount: POST /admin/users with the address confirmed (no mail); an address that has an account already
 *    answers 422, and POST /admin/generate_link (magiclink) names that account.
 *  · session: GET /admin/users/{id} for the address, POST /admin/generate_link for a one-time token, and POST /verify
 *    redeems it at once: the session GoTrue itself issues, refreshed like any other.
 *  · providers: GET /settings (external providers switched on; saml_enabled).
 *  · registerSaml: POST /admin/sso/providers, or PUT /admin/sso/providers/{id} (GOTRUE_SAML_ENABLED on the server).
 */
import { NoemaError } from '../../kernel/errors.ts';
import type { AuthAdmin } from '../../ports/sso.ts';

type Fetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{
  readonly status: number;
  text(): Promise<string>;
}>;

const unavailable = (what: string, status?: number): NoemaError =>
  new NoemaError('dependency.unavailable', `Supabase Auth: ${what}`, {
    retryable: true,
    params: { dependency: 'auth', ...(status ? { status } : {}) },
  });

/** a body as a JSON object; a body that is not one is empty (the status decides) */
function jsonObject(text: string): Record<string, unknown> {
  try {
    const v = JSON.parse(text || '{}') as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function gotrueAdmin(o: {
  readonly url: string;
  readonly serviceKey: string;
  readonly fetch: Fetch;
  readonly now: () => number;
}): AuthAdmin {
  const base = o.url.replace(/\/+$/, '');
  const call = async (method: string, path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> => {
    let res: Awaited<ReturnType<Fetch>>;
    try {
      res = await o.fetch(`${base}${path}`, {
        method,
        headers: {
          apikey: o.serviceKey,
          authorization: `Bearer ${o.serviceKey}`,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw unavailable('no answer');
    }
    const text = await res.text();
    return { status: res.status, json: jsonObject(text) };
  };
  const idOf = (j: Record<string, unknown>): string | null => {
    const id = j['id'] ?? (j['user'] as Record<string, unknown> | undefined)?.['id'];
    return typeof id === 'string' && id ? id : null;
  };
  const link = async (email: string): Promise<Record<string, unknown>> => {
    const r = await call('POST', '/admin/generate_link', { type: 'magiclink', email });
    if (r.status !== 200) throw unavailable('generate_link', r.status);
    return r.json;
  };
  return {
    async ensureAccount(a) {
      const made = await call('POST', '/admin/users', { email: a.email, email_confirm: true, user_metadata: { name: a.name } });
      const id = idOf(made.json);
      if (made.status === 200 || made.status === 201) {
        if (!id) throw unavailable('a user without an id');
        return { personId: id, created: true };
      }
      if (made.status !== 422) throw unavailable('create user', made.status);
      const found = idOf(await link(a.email));
      if (!found) throw unavailable('generate_link without a user');
      return { personId: found, created: false };
    },
    async session(personId) {
      const u = await call('GET', `/admin/users/${encodeURIComponent(personId)}`);
      const email = u.json['email'];
      if (u.status !== 200 || typeof email !== 'string') throw unavailable('no such user', u.status);
      const l = await link(email);
      const hashed = l['hashed_token'] ?? (l['properties'] as Record<string, unknown> | undefined)?.['hashed_token'];
      if (typeof hashed !== 'string') throw unavailable('generate_link without a token');
      const v = await call('POST', '/verify', { type: 'magiclink', token_hash: hashed });
      const at = v.json['access_token'];
      const rt = v.json['refresh_token'];
      const exp = Number(v.json['expires_in'] ?? 3600);
      if (v.status !== 200 || typeof at !== 'string' || typeof rt !== 'string') throw unavailable('verify', v.status);
      return { accessToken: at, refreshToken: rt, expiresAt: o.now() + exp * 1000 };
    },
    async providers() {
      const r = await call('GET', '/settings');
      if (r.status !== 200) throw unavailable('settings', r.status);
      const ext = (r.json['external'] ?? {}) as Record<string, unknown>;
      return [...Object.keys(ext).filter(k => ext[k] === true), ...(r.json['saml_enabled'] === true ? ['sso'] : [])].sort();
    },
    async registerSaml(p) {
      const body = {
        type: 'saml',
        ...(p.metadataUrl ? { metadata_url: p.metadataUrl } : {}),
        ...(p.metadataXml ? { metadata_xml: p.metadataXml } : {}),
        domains: p.domains,
      };
      const r = p.providerId
        ? await call('PUT', `/admin/sso/providers/${encodeURIComponent(p.providerId)}`, body)
        : await call('POST', '/admin/sso/providers', body);
      const id = idOf(r.json);
      if ((r.status !== 200 && r.status !== 201) || !id) throw unavailable('sso provider', r.status);
      return id;
    },
  };
}

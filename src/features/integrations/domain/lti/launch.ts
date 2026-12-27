/**
 * The anti-corruption layer of an LTI launch, in the domain (plan U1-LTI, docs/adr/092): the OIDC third-party login's
 * parameters and the platform's authorisation request (1EdTech Security Framework 1.0 §5.1.1), and the claims of a
 * verified id_token turned into LaunchFacts (LTI Core 1.3 §5, Deep Linking 2.0 §4.4, AGS 2.0 §3.1, NRPS 2.0 §3.6) — or
 * the rule it breaks, one for each of the 1EdTech certification's known bad payloads. Pure: no clock, no crypto, no
 * network (the id_token's signature is checked before, by src/adapters/lti).
 */
import {
  LTI,
  LTI_LIMITS as L,
  LTI_MESSAGE_TYPES,
  roleOfLti,
  type LaunchFacts,
  type LaunchRule,
  type LtiPlatform,
} from '../../../../contracts/lti.ts';

type Claims = Readonly<Record<string, unknown>>;
export type Checked<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly rule: LaunchRule };
const no = (rule: LaunchRule): { ok: false; rule: LaunchRule } => ({ ok: false, rule });

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const idOk = (v: unknown): v is string => typeof v === 'string' && /^[\x21-\x7e]{1,255}$/.test(v);
const textOf = (v: unknown, max = L.maxTitle): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null;
/** an https address (a platform's service or return URL); null otherwise */
export const httpsUrl = (v: unknown): string | null => {
  if (typeof v !== 'string' || v.length > L.maxUrl) return null;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
};

/* ── the login (OIDC third-party initiated login) ─────────────────────────────────────────────────────────────────── */

export interface LoginRequest {
  readonly issuer: string;
  readonly loginHint: string;
  readonly targetLinkUri: string;
  readonly messageHint: string | null;
  readonly clientId: string | null;
  readonly deploymentId: string | null;
  /**
   * LTI's client-side OIDC login (1EdTech "LTI OIDC Login with LTI Client Side postMessages"): the frame of the platform
   * that keeps data for the tool when the browser blocks the tool's cookie in the platform's iframe (null: none offered)
   */
  readonly storageTarget: string | null;
}

/** The login's parameters (GET query or POST form): iss, login_hint and target_link_uri are required. */
export function loginRequest(p: URLSearchParams): LoginRequest | null {
  const iss = p.get('iss');
  const hint = p.get('login_hint');
  const target = p.get('target_link_uri');
  if (!iss || iss.length > L.maxUrl || !hint || hint.length > 4096 || !target || target.length > L.maxUrl) return null;
  const opt = (k: string, max: number): string | null => {
    const v = p.get(k);
    return v && v.length <= max ? v : null;
  };
  return {
    issuer: iss,
    loginHint: hint,
    targetLinkUri: target,
    messageHint: opt('lti_message_hint', 4096),
    clientId: opt('client_id', 255),
    deploymentId: opt('lti_deployment_id', 255),
    storageTarget: /^[A-Za-z0-9_-]{1,64}$/.test(p.get('lti_storage_target') ?? '') ? p.get('lti_storage_target') : null,
  };
}

/** The platform's authorisation request the browser is sent to (form_post, prompt none, id_token). */
export function authRedirect(p: LtiPlatform, r: LoginRequest, redirectUri: string, state: string, nonce: string): string {
  const u = new URL(p.authLoginUrl);
  const q: [string, string][] = [
    ['scope', 'openid'],
    ['response_type', 'id_token'],
    ['response_mode', 'form_post'],
    ['prompt', 'none'],
    ['client_id', p.clientId],
    ['redirect_uri', redirectUri],
    ['login_hint', r.loginHint],
    ['state', state],
    ['nonce', nonce],
  ];
  if (r.messageHint !== null) q.push(['lti_message_hint', r.messageHint]);
  for (const [k, v] of q) u.searchParams.set(k, v);
  return u.toString();
}

/* ── the id_token's claims ────────────────────────────────────────────────────────────────────────────────────────── */

export interface ClaimCheck {
  readonly claims: Claims;
  readonly platform: LtiPlatform;
  readonly deploymentIds: readonly string[];
  /** the nonce the login's state carries */
  readonly nonce: string;
  readonly now: number;
}

/** The claims of a verified id_token as LaunchFacts, or the first rule they break. */
export function launchFacts(c: ClaimCheck): Checked<LaunchFacts> {
  const k = c.claims;
  const C = LTI.claim;
  if (k['iss'] !== c.platform.issuer) return no('issuer');
  const aud = k['aud'];
  const auds = Array.isArray(aud) ? aud : [aud];
  if (!auds.includes(c.platform.clientId)) return no('audience');
  const azp = k['azp'];
  if ((auds.length > 1 || azp !== undefined) && azp !== c.platform.clientId) return no('azp');
  const exp = k['exp'];
  const iat = k['iat'];
  if (typeof exp !== 'number' || exp * 1000 + L.leewayMs < c.now) return no('expired');
  if (typeof iat !== 'number' || iat * 1000 - L.leewayMs > c.now || c.now - iat * 1000 > L.maxIdTokenAgeMs || iat > exp)
    return no('issued_at');
  if (typeof k['nonce'] !== 'string' || k['nonce'] !== c.nonce) return no('nonce');
  const type = k[C.messageType];
  if (typeof type !== 'string' || !(LTI_MESSAGE_TYPES as readonly string[]).includes(type)) return no('message_type');
  const messageType = type;
  if (k[C.version] !== LTI.version) return no('version');
  const deploymentId = k[C.deploymentId];
  if (!idOk(deploymentId) || !c.deploymentIds.includes(deploymentId)) return no('deployment');
  const roles = k[C.roles];
  if (!Array.isArray(roles) || !roles.every(r => typeof r === 'string')) return no('roles');
  // a guardian, a content developer or an administrator of the course is no one in the class (review S1-02)
  const role = roleOfLti(roles);
  if (role === null) return no('role_not_in_class');
  const sub = k['sub'];
  if (!idOk(sub)) return no('user');
  const link = k[C.resourceLink];
  let resourceLinkId: string | null = null;
  if (messageType === LTI.message.resourceLink) {
    if (!isObj(link) || !idOk(link['id'])) return no('resource_link');
    resourceLinkId = link['id'];
  }
  const target = k[C.targetLinkUri];
  if (typeof target !== 'string' || !target || target.length > L.maxUrl) return no('target_link_uri');
  let deepLinking: LaunchFacts['deepLinking'] = null;
  if (messageType === LTI.message.deepLinkingRequest) {
    const s = k[C.deepLinkingSettings];
    const returnUrl = isObj(s) ? httpsUrl(s['deep_link_return_url']) : null;
    const accept = isObj(s) ? s['accept_types'] : null;
    if (!isObj(s) || !returnUrl || !Array.isArray(accept) || !accept.every(a => typeof a === 'string')) return no('deep_linking_settings');
    deepLinking = {
      returnUrl,
      acceptTypes: accept,
      acceptMultiple: s['accept_multiple'] !== false,
      data: typeof s['data'] === 'string' && s['data'].length <= 4096 ? s['data'] : null,
    };
  }
  const ctx = k[C.context];
  const context =
    isObj(ctx) && idOk(ctx['id']) ? { id: ctx['id'], title: textOf(ctx['title']) ?? textOf(ctx['label']) ?? ctx['id'] } : null;
  const custom = k[C.custom];
  const wanted = isObj(custom) ? custom[LTI.targetParam] : undefined;
  const ags = k[C.agsEndpoint];
  const nrps = k[C.nrpsService];
  const name = textOf(k['name']) ?? textOf([k['given_name'], k['family_name']].filter(x => typeof x === 'string').join(' '));
  const email = typeof k['email'] === 'string' && /^[^\s@]{1,64}@[^\s@]{1,253}$/.test(k['email']) ? k['email'].toLowerCase() : null;
  const presentation = k[C.launchPresentation];
  return {
    ok: true,
    value: {
      issuer: c.platform.issuer,
      clientId: c.platform.clientId,
      messageType,
      deploymentId,
      sub,
      role,
      roles: roles.slice(0, 50),
      name,
      email,
      locale: typeof k['locale'] === 'string' && /^[A-Za-z]{2,3}([-_][A-Za-z0-9]{2,8})*$/.test(k['locale']) ? k['locale'] : null,
      context,
      resourceLinkId,
      targetLinkUri: target,
      target: typeof wanted === 'string' && /^(class|assignment:as_[A-Za-z0-9_-]{6,64})$/.test(wanted) ? wanted : null,
      ags: isObj(ags)
        ? {
            lineItemsUrl: httpsUrl(ags['lineitems']),
            lineItemUrl: httpsUrl(ags['lineitem']),
            scopes: Array.isArray(ags['scope']) ? ags['scope'].filter((s): s is string => typeof s === 'string') : [],
          }
        : null,
      nrps:
        isObj(nrps) && httpsUrl(nrps['context_memberships_url'])
          ? { membershipsUrl: httpsUrl(nrps['context_memberships_url']) as string }
          : null,
      deepLinking,
      returnUrl: isObj(presentation) ? httpsUrl(presentation['return_url']) : null,
      presentation: presentationOf(
        isObj(custom) ? custom[LTI.openParam] : undefined,
        isObj(presentation) ? presentation['document_target'] : undefined,
      ),
    },
  };
}

/** where a launch shows: our item's custom.noema_open (window), else the platform's document_target */
function presentationOf(open: unknown, target: unknown): 'window' | 'iframe' | null {
  if (open === 'window') return 'window';
  if (target === 'window' || target === 'popup') return 'window';
  if (target === 'iframe' || target === 'frame') return 'iframe';
  return null;
}

/* ── the login's state ────────────────────────────────────────────────────────────────────────────────────────────── */

/** What the login's state carries (signed by the tool's key: nothing is kept between login and launch). */
export interface StateClaims {
  readonly platformId: string;
  /** the platform's issuer and our client id there (to find it again at the launch) */
  readonly issuer: string;
  readonly clientId: string;
  readonly nonce: string;
  /** SHA-256 of the browser's cookie value */
  readonly binding: string;
  /** the cookie's name suffix (and the key in the platform's storage) */
  readonly cookie: string;
  /** the platform's storage frame the binding was also put in (client-side login; null: the cookie only) */
  readonly storage: string | null;
  readonly expiresAt: number;
}

export const stateClaims = (s: StateClaims, now: number): Record<string, unknown> => ({
  typ: 'noema-lti-state',
  pid: s.platformId,
  iss: s.issuer,
  cid: s.clientId,
  n: s.nonce,
  b: s.binding,
  c: s.cookie,
  ...(s.storage ? { st: s.storage } : {}),
  iat: Math.floor(now / 1000),
  exp: Math.floor(s.expiresAt / 1000),
});

/** The state's claims back (null: not a state of ours), and whether it is still valid. */
export function readState(claims: Claims | null, now: number): Checked<StateClaims> {
  if (!claims || claims['typ'] !== 'noema-lti-state') return no('state');
  const t = (k: string): string | null => (typeof claims[k] === 'string' ? claims[k] : null);
  const [platformId, issuer, clientId, nonce, binding, cookie] = [t('pid'), t('iss'), t('cid'), t('n'), t('b'), t('c')];
  const exp = claims['exp'];
  if (
    platformId === null ||
    issuer === null ||
    clientId === null ||
    nonce === null ||
    binding === null ||
    cookie === null ||
    typeof exp !== 'number'
  )
    return no('state');
  if (exp * 1000 < now) return no('state_expired');
  return { ok: true, value: { platformId, issuer, clientId, nonce, binding, cookie, storage: t('st'), expiresAt: exp * 1000 } };
}

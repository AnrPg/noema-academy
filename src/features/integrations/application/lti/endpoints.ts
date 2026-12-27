/**
 * The tool's LTI 1.3 endpoints on noema-api (plan U1-LTI, docs/adr/092), outside the operation registry like SCIM and the
 * calendar feeds — a platform and a browser speak them, not the app:
 *
 *  · GET|POST /lti/v1/login — the OIDC third-party initiated login (1EdTech Security Framework 1.0 §5.1.1): the platform
 *    named by `iss` (and `client_id`), a deployment it may name, `target_link_uri` our launch address; the browser goes on
 *    to the platform's authorisation endpoint with a nonce and a state. Nothing is kept: the state is a JWT the tool's key
 *    signs (the platform, the nonce, 10 minutes) and is bound to this browser by a cookie whose SHA-256 it carries.
 *  · POST /lti/v1/launch — the platform's form post of the id_token: the state checked (signed, in time, this browser's),
 *    the id_token's signature against the platform's JWKS, its claims against the platform and the state's nonce (every
 *    rule of LTI Core 1.3 §5 the certification checks); the nonce kept, so a replay is refused; the platform's user linked
 *    to a person (S1-SSO's accounts: an address only on a domain the tenant proved, else an address of its own), made a
 *    member with the role the launch's roles map to, the launch kept for 10 minutes. The browser goes to the app signed
 *    in (Supabase's session in the address's fragment, never sent to a server), where integ.lti_launch takes the launch.
 *  · GET /lti/v1/jwks — the tool's public keys (its deep-linking responses and client assertions are checked with them).
 *  · POST /lti/v1/deep-link-return — the app posts the signed deep-linking response here (integ.lti_deep_link made it);
 *    the page posts it on to the platform's deep_link_return_url that the signed response itself names (DL 2.0 §4.5).
 *
 * A refused launch shows a page with its reason in the person's language (i18n/inst-lti, inst.lti.launch.<rule>).
 */
import { sha256Hex } from '../../../../kernel/bytes.ts';
import {
  LTI,
  LTI_LIMITS as L,
  LTI_PATHS,
  NO_MAIL_DOMAIN,
  type LaunchFacts,
  type LaunchRule,
  type LtiPlatform,
} from '../../../../contracts/lti.ts';
import { message, type Catalogs } from '../../../communication/application/deliver.ts';
import type { LtiAdvantage, LtiToolKeys } from '../../../../ports/lti.ts';
import type { AuthAdmin } from '../../../../ports/sso.ts';
import type { RateLimiter } from '../../../../ports/rate-limit.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../../ports/tenancy.ts';
import { authRedirect, httpsUrl, launchFacts, loginRequest, readState, stateClaims } from '../../domain/lti/launch.ts';
import { RETURN_CLAIM } from '../../domain/lti/messages.ts';
import { ensureMember, registrarHolds, safeId, toolConfig } from './lti.ts';

/** the field our storage page posts the launch again with: the binding read from the platform's storage */
const STORAGE_FIELD = 'lti_storage_value';
const storageKey = (cookie: string): string => `noema_lti_${cookie}`;
/** a value written into a script: JSON with nothing that could close the script element */
const js = (v: unknown): string =>
  JSON.stringify(v)
    .replace(/</g, '\\u003c')
    .replace(/\u2028|\u2029/g, c => (c === '\u2028' ? '\\u2028' : '\\u2029'));

/**
 * The script of LTI's client-side OIDC login (1EdTech "LTI OIDC Login with LTI Client Side postMessages" 1.0): `put`
 * keeps the login's binding in the platform's storage frame, then goes on to the platform's authorisation (after the
 * answer, or two seconds without one: the cookie may still come back); `get` reads it at the launch and posts the launch
 * again with it (an empty value when the platform has none: the launch is then refused as `browser`). Messages go to the
 * origin of the platform's OIDC authorisation endpoint only, and only its answers are read.
 */
function storageScript(
  kind: 'put' | 'get',
  o: { target: string; origin: string; key: string; id: string; value?: string; next?: string },
): string {
  const head =
    `var o=${js(o.origin)},t=${js(o.target)},k=${js(o.key)},id=${js(o.id)},done=false;` +
    `var w=t==='_parent'?window.parent:(window.parent.frames[t]||window.parent);`;
  if (kind === 'put')
    return (
      `(function(){${head}var go=${js(o.next ?? '')};function next(){if(done)return;done=true;location.replace(go);}` +
      `window.addEventListener('message',function(e){var d=e.data||{};if(e.origin===o&&d.subject==='lti.put_data.response'&&d.message_id===id)next();});` +
      `try{w.postMessage({subject:'lti.put_data',message_id:id,key:k,value:${js(o.value ?? '')}},o);}catch(x){next();}setTimeout(next,2000);})();`
    );
  return (
    `(function(){${head}function send(v){if(done)return;done=true;document.getElementById('v').value=v||'';document.getElementById('f').submit();}` +
    `window.addEventListener('message',function(e){var d=e.data||{};if(e.origin===o&&d.subject==='lti.get_data.response'&&d.message_id===id)send(typeof d.value==='string'?d.value:'');});` +
    `try{w.postMessage({subject:'lti.get_data',message_id:id,key:k},o);}catch(x){send('');}setTimeout(function(){send('');},2000);})();`
  );
}

/** a caller who is nobody yet (a login, a launch): only the database's own functions answer them */
const NOBODY = 'anonymous';
const COOKIE = 'noema_lti_';

export interface LtiEndpointDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  readonly random: (n: number) => Uint8Array;
  readonly keys: LtiToolKeys | null;
  readonly advantage: LtiAdvantage | null;
  readonly auth: AuthAdmin;
  readonly apiBase: string;
  readonly appUrl: string;
  /** the launch pages' words (i18n/inst-lti) */
  readonly words: Catalogs;
  /** the logins of one platform a minute (LTI_LIMITS.loginsPerPlatformMinute), keyed by the platform's id; null: none */
  readonly loginLimiter: RateLimiter | null;
}

const b64url = (b: Uint8Array): string => Buffer.from(b).toString('base64url');
const esc = (s: string): string =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
const SECURE_HEADERS = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow',
};

/** the page's language: the launch's locale, else the browser's first one we have, else English */
export function pageLocale(words: Catalogs, wanted: readonly (string | null | undefined)[]): string {
  for (const w of wanted) {
    if (!w) continue;
    for (const part of w.split(',')) {
      const tag = (part.split(';')[0] ?? '').trim().replace('_', '-').toLowerCase();
      const base = tag.split('-')[0] ?? '';
      if (base && words[base]) return base;
    }
  }
  return 'en';
}

function page(status: number, title: string, body: string, nonce: string, formAction: string | null, lang: string): Response {
  const csp = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    `style-src 'nonce-${nonce}'`,
    "base-uri 'none'",
    `form-action ${formAction ?? "'none'"}`,
  ].join('; ');
  const html =
    `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>${esc(title)}</title><style nonce="${nonce}">body{font:16px/1.5 system-ui,sans-serif;max-width:36rem;margin:3rem auto;padding:0 1rem;color:#1d1d1f}` +
    `h1{font-size:1.25rem}button{font:inherit;padding:.5rem 1rem}</style></head><body>${body}</body></html>`;
  return new Response(html, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': csp, ...SECURE_HEADERS },
  });
}

/**
 * The body cap of an LTI path (phase-5 review S1-01): the forms a browser posts carry at most an id_token and its state.
 * No LTI path takes from a per-address limit (phase-5 review 2 S1-R2-02: a campus is one address behind its NAT, and a
 * lecture hall clicks the link at once); the login counts per platform instead (`loginLimiter`).
 */
export function ltiRoute(path: string, method: string): { maxBodyBytes: number; limited: boolean } | null {
  if (path === LTI_PATHS.login || path === LTI_PATHS.launch || path === LTI_PATHS.deepLinkReturn)
    return { maxBodyBytes: L.maxFormBytes, limited: false };
  return method === 'GET' || method === 'HEAD' ? null : { maxBodyBytes: 0, limited: false };
}

/**
 * The page of a refused launch, in the person's language (the launch's locale, else the browser's): what the LMS's frame
 * shows instead of the tool, with the rule in `x-noema-lti-rule`. Also the answer of src/interfaces/public-body.ts when a
 * body is too large or the process is busy (phase-5 review 2 S1-R2-02: never a JSON problem inside the LMS).
 */
export function ltiRefusal(
  words: Catalogs,
  random: (n: number) => Uint8Array,
): (req: Request, rule: LaunchRule, status?: number, locale?: string | null, extra?: Record<string, string>) => Response {
  const word = (lang: string, key: string): string => message(words, lang, key, {});
  return (req, rule, status = 400, locale = null, extra = {}) => {
    const lang = pageLocale(words, [locale, req.headers.get('accept-language')]);
    const nonce = b64url(random(16));
    const title = word(lang, 'inst.lti.page.refused_title');
    const reason = word(lang, `inst.lti.launch.${rule}`);
    const res = page(
      status,
      title,
      `<h1>${esc(title)}</h1><p>${esc(reason)}</p><p>${esc(word(lang, 'inst.lti.page.try_again'))}</p>`,
      nonce,
      null,
      lang,
    );
    res.headers.set('x-noema-lti-rule', rule);
    for (const [k, v] of Object.entries(extra)) res.headers.append(k, v);
    return res;
  };
}

/** The tool's LTI endpoints; null for any other path. */
export function ltiEndpoints(d: LtiEndpointDeps): (req: Request) => Promise<Response> {
  const tool = toolConfig(d.apiBase, d.keys !== null);
  const word = (lang: string, key: string, params: Record<string, string> = {}): string => message(d.words, lang, key, params);

  const refused = ltiRefusal(d.words, d.random);

  const formOf = async (req: Request): Promise<URLSearchParams | null> => {
    const type = (req.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
    if (type !== 'application/x-www-form-urlencoded') return null;
    // the body was read under its cap before it reached us (ltiRoute, src/interfaces/public-body.ts)
    return new URLSearchParams(await req.text());
  };

  const cookieOf = (req: Request, name: string): string | null => {
    for (const part of (req.headers.get('cookie') ?? '').split(';')) {
      const i = part.indexOf('=');
      if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
    }
    return null;
  };

  /* ── the login ────────────────────────────────────────────────────────────────────────────────────────────────── */
  const login = async (req: Request): Promise<Response> => {
    const params = req.method === 'POST' ? await formOf(req) : new URL(req.url).searchParams;
    const r = params ? loginRequest(params) : null;
    if (!r) return refused(req, 'no_platform');
    if (!d.keys) return refused(req, 'unavailable', 503);
    const found = await d.transact(NOBODY, tx => tx.lti.findPlatform(r.issuer, r.clientId));
    if (!found) return refused(req, 'no_platform', 404);
    // per platform, never per address (phase-5 review 2 S1-R2-02)
    const turn = d.loginLimiter ? await d.loginLimiter.take(found.platform.id) : null;
    if (turn && !turn.allowed) return refused(req, 'busy', 429, null, { 'retry-after': String(Math.max(1, turn.resetSec)) });
    if (r.deploymentId !== null && !found.deploymentIds.includes(r.deploymentId)) return refused(req, 'deployment');
    // the launch must come back to us (a platform may add a query; the address itself is ours)
    const target = httpsUrl(r.targetLinkUri);
    if (!target || new URL(target).origin + new URL(target).pathname.replace(/\/+$/, '') !== tool.launchUrl.replace(/\/+$/, ''))
      return refused(req, 'target_link_uri');
    const now = d.now();
    const nonce = b64url(d.random(24));
    const cookieValue = b64url(d.random(24));
    const cookie = b64url(d.random(9));
    const state = await d.keys.sign(
      stateClaims(
        {
          platformId: found.platform.id,
          issuer: found.platform.issuer,
          clientId: found.platform.clientId,
          nonce,
          binding: sha256Hex(cookieValue),
          cookie,
          storage: r.storageTarget,
          expiresAt: now + L.stateMs,
        },
        now,
      ),
    );
    const location = authRedirect(found.platform, r, tool.launchUrl, state, nonce);
    // partitioned (CHIPS): the login and the launch both run under the platform's site, so the cookie comes back in an
    // iframe of a browser that blocks third-party cookies (review S1-04)
    const setCookie = `${COOKIE}${cookie}=${cookieValue}; Path=${LTI_PATHS.launch}; Max-Age=${String(L.stateMs / 1000)}; HttpOnly; Secure; SameSite=None; Partitioned`;
    if (!r.storageTarget) return new Response(null, { status: 302, headers: { location, 'set-cookie': setCookie, ...SECURE_HEADERS } });
    // the client-side login: the binding is also put in the platform's storage frame, then the browser goes on
    const lang = pageLocale(d.words, [req.headers.get('accept-language')]);
    const pageNonce = b64url(d.random(16));
    const res = page(
      200,
      word(lang, 'inst.lti.page.storage_title'),
      `<p>${esc(word(lang, 'inst.lti.page.storage_title'))}</p>` +
        `<script nonce="${pageNonce}">${storageScript('put', {
          target: r.storageTarget,
          origin: new URL(found.platform.authLoginUrl).origin,
          key: storageKey(cookie),
          value: cookieValue,
          next: location,
          id: b64url(d.random(12)),
        })}</script>`,
      pageNonce,
      null,
      lang,
    );
    res.headers.set('set-cookie', setCookie);
    return res;
  };

  /** the platform's user's person: linked before, else an account (an address the tenant proved, or one of its own) */
  /**
   * Whose account a launch's person is (phase-5 review S1-13). A platform is whatever its owner typed, so the address it
   * sends stands for an account only when that account is no one else's to protect: one made now, one an LTI launch of
   * this tenant made before that still signs in no other way (review 2 S1-R2-10), or one that signs in only through this
   * tenant's own SSO on the address's proved domain.
   * Any other account (a password, a sign-in elsewhere) is never handed to a platform: the person gets the tenant's
   * own account for this platform and subject, with no address.
   */
  const personOf = async (platform: LtiPlatform, f: LaunchFacts): Promise<{ personId: string; linked: boolean } | LaunchRule> => {
    const first = await d.transact(platform.registeredBy, async tx => {
      if (!(await registrarHolds(tx, platform.tenantId))) return 'registrar_gone' as const;
      const had = await tx.lti.user(platform.id, f.sub);
      if (had) return { personId: had.personId, email: null, route: null };
      const domain = f.email?.split('@')[1] ?? null;
      const route = domain ? await tx.sso.routeDomain(domain) : null;
      return { personId: null, email: f.email && route?.tenantId === platform.tenantId ? f.email : null, route };
    });
    if (typeof first === 'string') return first;
    if (first.personId !== null) return { personId: first.personId, linked: true };
    const name = f.name ?? f.email ?? f.sub.slice(0, 120);
    const origin = `lti:${platform.tenantId}`;
    if (first.email !== null && first.route) {
      const r = first.route;
      const tenantSso =
        r.kind === 'saml' && r.providerId
          ? [`sso:${r.providerId}`]
          : r.kind === 'google'
            ? ['google']
            : r.kind === 'microsoft'
              ? ['azure']
              : [];
      const account = await d.auth.ensureAccount({ email: first.email, name, origin });
      // made by a launch of this tenant counts only while it signs in no other way than an address (the one it was made
      // with) or the tenant's own SSO: once its person adds a sign-in of their own (Supabase links a Google or Microsoft
      // identity of that address to it), it is theirs, never a platform's to hand out (phase-5 review 2 S1-R2-10)
      const ours =
        account.created ||
        (account.origin === origin && account.providers.every(p => p === 'email' || tenantSso.includes(p))) ||
        (account.providers.length > 0 && account.providers.every(p => tenantSso.includes(p)));
      if (ours) return { personId: account.personId, linked: false };
    }
    const local = `lti-${sha256Hex(`${platform.id}|${f.sub}`).slice(0, 32)}@${NO_MAIL_DOMAIN}`;
    const account = await d.auth.ensureAccount({ email: local, name, origin });
    return { personId: account.personId, linked: false };
  };

  /* ── the launch ───────────────────────────────────────────────────────────────────────────────────────────────── */
  const launch = async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST', ...SECURE_HEADERS } });
    const form = await formOf(req);
    if (!form) return refused(req, 'not_jwt');
    if (!d.keys || !d.advantage) return refused(req, 'unavailable', 503);
    const now = d.now();
    const state = readState(await d.keys.verify(form.get('state') ?? ''), now);
    if (!state.ok) return refused(req, state.rule);
    const s = state.value;
    const cookieName = `${COOKIE}${s.cookie}`;
    const clear = { 'set-cookie': `${cookieName}=; Path=${LTI_PATHS.launch}; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned` };
    const cookie = cookieOf(req, cookieName);
    const stored = form.get(STORAGE_FIELD);
    const bound = cookie !== null && sha256Hex(cookie) === s.binding ? cookie : stored;
    if (bound === null && s.storage && form.get('id_token')) {
      // no cookie came back: the page reads the binding from the platform's storage and posts the launch again with it
      const found = await d.transact(NOBODY, tx => tx.lti.findPlatform(s.issuer, s.clientId));
      if (!found || found.platform.id !== s.platformId) return refused(req, 'no_platform', 404, null, clear);
      const lang = pageLocale(d.words, [req.headers.get('accept-language')]);
      const pageNonce = b64url(d.random(16));
      return page(
        200,
        word(lang, 'inst.lti.page.storage_title'),
        `<form id="f" method="post" action="${esc(tool.launchUrl)}">` +
          `<input type="hidden" name="id_token" value="${esc(form.get('id_token') ?? '')}">` +
          `<input type="hidden" name="state" value="${esc(form.get('state') ?? '')}">` +
          `<input type="hidden" id="v" name="${STORAGE_FIELD}" value=""></form>` +
          `<p>${esc(word(lang, 'inst.lti.page.storage_title'))}</p>` +
          `<script nonce="${pageNonce}">${storageScript('get', {
            target: s.storage,
            origin: new URL(found.platform.authLoginUrl).origin,
            key: storageKey(s.cookie),
            id: b64url(d.random(12)),
          })}</script>`,
        pageNonce,
        new URL(tool.launchUrl).origin,
        lang,
      );
    }
    if (bound === null || sha256Hex(bound) !== s.binding) return refused(req, 'browser', 400, null, clear);
    // the platform answered the authorisation request with an error (OIDC: login_required, …)
    if (form.get('error') !== null && !form.get('id_token')) return refused(req, 'unavailable', 400, null, clear);
    const idToken = form.get('id_token') ?? '';
    if (!idToken || idToken.length > L.maxIdTokenBytes) return refused(req, 'not_jwt', 400, null, clear);
    const found = await d.transact(NOBODY, tx => tx.lti.findPlatform(s.issuer, s.clientId));
    if (!found || found.platform.id !== s.platformId) return refused(req, 'no_platform', 404, null, clear);
    const platform = found.platform;
    const verified = await d.advantage.forPlatform(platform).verifyIdToken(idToken);
    if (!verified.ok) return refused(req, verified.rule, 400, null, clear);
    const checked = launchFacts({ claims: verified.token.claims, platform, deploymentIds: found.deploymentIds, nonce: s.nonce, now });
    if (!checked.ok) return refused(req, checked.rule, 400, null, clear);
    const f = checked.value;
    let person: Awaited<ReturnType<typeof personOf>>;
    try {
      person = await personOf(platform, f);
    } catch {
      return refused(req, 'unavailable', 503, f.locale, clear);
    }
    if (typeof person === 'string') return refused(req, person, 403, f.locale, clear);
    const { personId } = person;
    const launchId = safeId('ll_', d.newId());
    const kept = await d.transact(platform.registeredBy, async (tx: TenancyTx): Promise<LaunchRule | null> => {
      if (!(await registrarHolds(tx, platform.tenantId))) return 'registrar_gone';
      const added = await tx.lti.addLaunch({
        id: launchId,
        tenantId: platform.tenantId,
        platformId: platform.id,
        nonce: s.nonce,
        personId,
        facts: f,
        createdAt: now,
        expiresAt: now + L.launchMs,
        usedAt: null,
        classId: null,
        answeredAt: null,
      });
      if (!added) return 'replayed';
      if (!(await tx.tenancy.member(platform.tenantId, personId))) {
        const tenant = await tx.tenancy.getTenant(platform.tenantId);
        if (tenant && (await tx.tenancy.countMembers(platform.tenantId)) >= tenant.maxMembers) return 'too_many_members';
      }
      await ensureMember(tx, platform.tenantId, personId, f.role, now);
      const had = await tx.lti.user(platform.id, f.sub);
      await tx.lti.saveUser({
        tenantId: platform.tenantId,
        platformId: platform.id,
        sub: f.sub,
        personId,
        createdAt: had?.createdAt ?? now,
        lastLaunchAt: now,
      });
      return null;
    });
    if (kept !== null) return refused(req, kept, kept === 'replayed' ? 400 : 403, f.locale, clear);
    let session: Awaited<ReturnType<AuthAdmin['session']>>;
    try {
      session = await d.auth.session(personId);
    } catch {
      return refused(req, 'unavailable', 503, f.locale, clear);
    }
    const q = new URLSearchParams({
      tenant: platform.tenantId,
      launch: launchId,
      access_token: session.accessToken,
      refresh_token: session.refreshToken,
      expires_at: String(Math.floor(session.expiresAt / 1000)),
      token_type: 'bearer',
    });
    return new Response(null, {
      status: 303,
      headers: { location: `${d.appUrl.replace(/\/+$/, '')}/#/lti?${q.toString()}`, ...clear, ...SECURE_HEADERS },
    });
  };

  /* ── the tool's keys ──────────────────────────────────────────────────────────────────────────────────────────── */
  const jwks = async (req: Request): Promise<Response> => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
    const keys = d.keys ? await d.keys.jwks() : [];
    return new Response(req.method === 'HEAD' ? null : JSON.stringify({ keys }), {
      status: 200,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'public, max-age=300',
        'access-control-allow-origin': '*',
        'x-content-type-options': 'nosniff',
      },
    });
  };

  /* ── the deep-linking response, on to the platform ───────────────────────────────────────────────────────────── */
  const deepLinkReturn = async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST', ...SECURE_HEADERS } });
    const form = await formOf(req);
    const jwt = form?.get('JWT') ?? form?.get('jwt') ?? '';
    if (!d.keys || !jwt) return refused(req, 'unavailable', d.keys ? 400 : 503);
    const claims = await d.keys.verify(jwt);
    const now = d.now();
    const to = claims ? httpsUrl(claims[RETURN_CLAIM]) : null;
    if (
      !claims ||
      claims[LTI.claim.messageType] !== LTI.message.deepLinkingResponse ||
      typeof claims['exp'] !== 'number' ||
      claims['exp'] * 1000 < now ||
      !to
    )
      return refused(req, 'state');
    const lang = pageLocale(d.words, [form?.get('locale'), req.headers.get('accept-language')]);
    const nonce = b64url(d.random(16));
    const origin = new URL(to).origin;
    return page(
      200,
      word(lang, 'inst.lti.deeplink.title'),
      `<form id="f" method="post" action="${esc(to)}"><input type="hidden" name="JWT" value="${esc(jwt)}">` +
        `<p>${esc(word(lang, 'inst.lti.deeplink.sending'))}</p><noscript><button type="submit">${esc(word(lang, 'inst.lti.deeplink.continue'))}</button></noscript></form>` +
        `<script nonce="${nonce}">document.getElementById('f').submit();</script>`,
      nonce,
      origin,
      lang,
    );
  };

  return async req => {
    const path = new URL(req.url).pathname.replace(/\/+$/, '');
    try {
      if (path === LTI_PATHS.login) return await login(req);
      if (path === LTI_PATHS.launch) return await launch(req);
      if (path === LTI_PATHS.jwks) return await jwks(req);
      if (path === LTI_PATHS.deepLinkReturn) return await deepLinkReturn(req);
    } catch {
      return refused(req, 'unavailable', 503);
    }
    return new Response(null, { status: 404, headers: SECURE_HEADERS });
  };
}

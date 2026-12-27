#!/usr/bin/env node
// Gate of plan U1-LTI (docs/adr/092): LTI 1.3 Advantage — the tool's side of what the 1EdTech certification checks, on
// the real wire, against a fake learning platform in this test (its own RSA keys, JWKS, OAuth 2.0 token endpoint, AGS
// line items and scores, NRPS memberships with paging), in memory:
//  · a tenant's manager registers the platform (issuer, client id, its endpoints, deployments); the tool's addresses and
//    its JWKS (public keys only); one platform per issuer and client id; the switch `lti`;
//  · the OIDC third-party initiated login (GET and POST): the authorisation request (scope openid, id_token, form_post,
//    prompt none, client_id, redirect_uri, login_hint and lti_message_hint echoed, a state and a nonce), the cookie that
//    binds the state to the browser;
//  · the launch: the state signed and in time, the browser's cookie, the id_token's signature against the platform's
//    JWKS — and every known bad payload of the certification refused with its reason (no kid, an incorrect kid, a wrong
//    algorithm, a bad signature, a wrong issuer, audience or azp, expired, issued in the future, the nonce, a replay, the
//    LTI version wrong or missing, the message type wrong or missing, roles, deployment_id, resource_link, sub,
//    target_link_uri, deep-linking settings), on a page in the person's language;
//  · the certification's valid launches: an instructor, a learner, a short role, an unknown role, no role, email only,
//    names only, no PII, no context; the person linked (an address trusted only on a domain the tenant proved),
//    signed in, and integ.lti_launch takes the launch once (class, enrolment with the mapped role, target);
//  · Deep Linking 2.0: a teacher answers an LtiDeepLinkingRequest with the class and a published assignment (a line
//    item asked for); the response JWT signed by the tool's key (checked with its JWKS: iss, aud, nonce, exp, message
//    type, version, deployment, content items, data echoed), posted on to the platform's return URL;
//  · AGS 2.0: released grades queued (integ.lti_post_score), sent by the worker with the client-credentials grant and a
//    JWT bearer assertion (signed by the tool, checked by the platform), the scopes asked for; a line item found or
//    made; the score's media type and fields; retries when the platform does not answer, a refusal fails for good;
//  · NRPS 2.0: the course's members page after page (Link rel="next"), the bearer token's scope, the media type;
//  · every command emits its event (schemas checked, ids only) and is audited; the words exist in five languages.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const src = f => import(path.join(ROOT, 'src', f));

let fails = 0,
  passes = 0;
const ok = (cond, what) => {
  if (cond) passes++;
  else {
    fails++;
    console.log('  ❌ ' + what);
  }
};

(async () => {
  const { defaultRegistry } = await src('contracts/operations/index.ts');
  const { createOperationBus } = await src('features/platform/application/operation-bus.ts');
  const { handleTenancyOperations } = await src('features/org/application/tenancy.ts');
  const { handleDpaOperations } = await src('features/compliance/application/dpa.ts');
  const { handleInvitationOperations } = await src('features/enrolment/application/invitations.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { handleAccessOperations } = await src('features/identity/application/access.ts');
  const { handleMemberOperations } = await src('features/identity/application/members.ts');
  const { handleSchoolOperations } = await src('features/org/application/school.ts');
  const { handleSsoOperations } = await src('features/identity/application/sso.ts');
  const { handleAssignmentOperations } = await src('features/assignments/application/assignments.ts');
  const { handleLtiOperations } = await src('features/integrations/application/lti/lti.ts');
  const { ltiEndpoints } = await src('features/integrations/application/lti/endpoints.ts');
  const { deliverLtiScores } = await src('features/integrations/application/lti/scores.ts');
  const { ltiAdvantage } = await src('adapters/lti/advantage.ts');
  const { ltiToolKeys, parseLtiKeys, newLtiKey } = await src('adapters/lti/keys.ts');
  const { memoryLtiScoreQueue, memoryLtiRosterDue } = await src('adapters/memory/lti.ts');
  const { syncDueLtiRosters } = await src('features/integrations/application/lti/roster.ts');
  const { ephemeralCipher } = await src('adapters/crypto/aes-gcm-cipher.ts');
  const { memoryAuthAdmin } = await src('adapters/memory/auth-admin.ts');
  const { aesSecretBox } = await src('adapters/crypto/secret-box.ts');
  const { metadataReader } = await src('adapters/sso/metadata.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { LTI, LTI_PATHS, LAUNCH_RULES, LTI_RULES, NO_MAIL_DOMAIN } = await src('contracts/lti.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');

  let now = Date.UTC(2027, 0, 4, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const random = k => new Uint8Array(crypto.randomBytes(k));
  const dns = fixedDns();
  const auth = memoryAuthAdmin({ now: clock });
  const secrets = aesSecretBox(new Uint8Array(32).fill(7));

  /* ── the fake learning platform ─────────────────────────────────────────────────────────────────────────────────── */
  const API = 'https://api.example.test';
  const LAUNCH = API + LTI_PATHS.launch;
  const ISS = 'https://lms.example.test';
  const CLIENT = 'noema-client-1';
  const AUTH_URL = ISS + '/mod/lti/auth.php';
  const TOKEN_URL = ISS + '/mod/lti/token.php';
  const JWKS_URL = ISS + '/mod/lti/certs.php';
  const COURSE = ISS + '/api/lti/courses/c-101';
  const LINE_ITEMS = COURSE + '/line_items';
  const MEMBERSHIPS = COURSE + '/memberships';
  const keyPair = () => crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const plat = { ...keyPair(), kid: 'plat-1' };
  const stranger = keyPair();
  const jwkOf = (k, kid) => ({ ...k.publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' });
  const lms = {
    jwks: [jwkOf(plat, plat.kid)],
    tokens: new Map(), // token → scopes
    tokenCalls: [],
    jtis: new Set(),
    lineItems: [],
    scores: [],
    scoresDown: 0,
    scoresRefuse: false,
    memberCalls: [],
    members: [],
    pageSize: 3,
    jwksFetches: 0,
  };
  const b64u = b => Buffer.from(b).toString('base64url');
  const sign = (claims, o = {}) => {
    const header = { alg: o.alg ?? 'RS256', typ: 'JWT', ...(o.noKid ? {} : { kid: o.kid ?? plat.kid }) };
    const head = b64u(JSON.stringify(header));
    const body = b64u(JSON.stringify(claims));
    if (header.alg === 'HS256') return `${head}.${body}.${b64u(crypto.createHmac('sha256', 'secret').update(`${head}.${body}`).digest())}`;
    if (header.alg === 'none') return `${head}.${body}.`;
    const sig = crypto
      .createSign('RSA-SHA256')
      .update(`${head}.${body}`)
      .sign((o.key ?? plat).privateKey);
    return `${head}.${body}.${b64u(sig)}`;
  };
  const parts = jwt => {
    const [h, p, s] = jwt.split('.');
    return {
      header: JSON.parse(Buffer.from(h, 'base64url')),
      claims: JSON.parse(Buffer.from(p, 'base64url')),
      signed: `${h}.${p}`,
      sig: s,
    };
  };
  /** the tool's JWT checked as a platform does: the tool's JWKS, fetched from its public endpoint */
  let lti = null;
  const toolVerify = async jwt => {
    const res = await lti(new Request(API + LTI_PATHS.jwks));
    const { keys } = await res.json();
    const { header, claims, signed, sig } = parts(jwt);
    const jwk = keys.find(k => k.kid === header.kid);
    if (!jwk || header.alg !== 'RS256') return null;
    const pub = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    return crypto.verify('RSA-SHA256', Buffer.from(signed), pub, Buffer.from(sig, 'base64url')) ? claims : null;
  };
  const answer = (status, body, headers = {}) => ({
    status,
    text: async () => (body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body)),
    header: name => headers[name.toLowerCase()] ?? null,
  });
  const bearer = (init, scope) => {
    const t = (init.headers.authorization ?? '').replace(/^Bearer /, '');
    const scopes = lms.tokens.get(t);
    return scopes ? scopes.includes(scope) : false;
  };
  const fetch = async (url, init) => {
    if (url === JWKS_URL) {
      lms.jwksFetches++;
      return answer(200, { keys: lms.jwks });
    }
    if (url === TOKEN_URL && init.method === 'POST') {
      const f = new URLSearchParams(init.body);
      lms.tokenCalls.push(Object.fromEntries(f));
      if (init.headers['content-type'] !== 'application/x-www-form-urlencoded') return answer(400, { error: 'invalid_request' });
      if (f.get('grant_type') !== 'client_credentials' || f.get('client_assertion_type') !== LTI.assertionType)
        return answer(400, { error: 'unsupported_grant_type' });
      const c = await toolVerify(f.get('client_assertion') ?? '');
      if (!c || c.iss !== CLIENT || c.sub !== CLIENT || c.aud !== TOKEN_URL || c.exp * 1000 < now || lms.jtis.has(c.jti))
        return answer(401, { error: 'invalid_client' });
      lms.jtis.add(c.jti);
      const allowed = [LTI.scope.lineItem, LTI.scope.lineItemRead, LTI.scope.resultRead, LTI.scope.score, LTI.scope.members];
      const scopes = (f.get('scope') ?? '').split(' ').filter(s => allowed.includes(s));
      const token = `tok-${lms.tokens.size + 1}`;
      lms.tokens.set(token, scopes);
      return answer(200, { access_token: token, token_type: 'Bearer', expires_in: 3600, scope: scopes.join(' ') });
    }
    const u = new URL(url);
    const base = u.origin + u.pathname;
    if (base === LINE_ITEMS) {
      if (!bearer(init, LTI.scope.lineItem)) return answer(401, {});
      if (init.method === 'GET') {
        if (init.headers.accept !== LTI.media.lineItems) return answer(406, {});
        const rid = u.searchParams.get('resource_id');
        return answer(
          200,
          lms.lineItems.filter(i => rid === null || i.resourceId === rid),
        );
      }
      if (init.headers['content-type'] !== LTI.media.lineItem) return answer(415, {});
      const b = JSON.parse(init.body);
      if (typeof b.scoreMaximum !== 'number' || !(b.scoreMaximum > 0) || typeof b.label !== 'string') return answer(400, {});
      const item = { id: `${LINE_ITEMS}/${lms.lineItems.length + 1}`, ...b };
      lms.lineItems.push(item);
      return answer(201, item);
    }
    const sm = new RegExp(`^${LINE_ITEMS.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}/(\\d+)/scores$`).exec(base);
    if (sm && init.method === 'POST') {
      if (!bearer(init, LTI.scope.score)) return answer(401, {});
      if (init.headers['content-type'] !== LTI.media.score) return answer(415, {});
      if (lms.scoresDown > 0) {
        lms.scoresDown--;
        return answer(503, {});
      }
      if (lms.scoresRefuse) return answer(400, { error: 'unknown user' });
      lms.scores.push({ lineItem: sm[1], ...JSON.parse(init.body) });
      return answer(200, undefined);
    }
    if (base === MEMBERSHIPS && init.method === 'GET') {
      lms.memberCalls.push(url);
      if (!bearer(init, LTI.scope.members)) return answer(401, {});
      if (init.headers.accept !== LTI.media.members) return answer(406, {});
      const page = Number(u.searchParams.get('page') ?? '1');
      const slice = lms.members.slice((page - 1) * lms.pageSize, page * lms.pageSize);
      const more = page * lms.pageSize < lms.members.length;
      return answer(
        200,
        { id: url, context: { id: 'c-101', label: 'ALG1', title: 'Algebra 1' }, members: slice },
        more ? { link: `<${MEMBERSHIPS}?page=${page + 1}>; rel="next"` } : {},
      );
    }
    return answer(404, {});
  };

  /* ── the server ─────────────────────────────────────────────────────────────────────────────────────────────────── */
  const ring = await parseLtiKeys(await newLtiKey('tool-1'));
  const keys = ltiToolKeys(ring);
  const advantage = ltiAdvantage({ fetch, keys, now: clock, newId });
  const words = {};
  for (const loc of ['en', 'el', 'ru', 'de', 'fr']) {
    const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/inst-lti', loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`), 'utf8'));
    words[loc] = Object.fromEntries(Object.entries(raw).filter(([k, v]) => !k.startsWith('@') && typeof v === 'string'));
  }
  const ltiDeps = { ...deps, keys, advantage, auth, apiBase: API, appUrl: 'https://app.example.test', cipher: ephemeralCipher() };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random });
  handleClassroomOperations(bus, deps);
  handleFeatureSwitchOperations(bus, deps);
  handleAccessOperations(bus, deps);
  handleMemberOperations(bus, deps);
  handleSchoolOperations(bus, { ...deps, random, dns });
  handleSsoOperations(bus, { ...deps, random, dns, auth, secrets, metadata: metadataReader(fetch), scimUrl: API + '/scim/v2' });
  handleAssignmentOperations(bus, deps);
  handleLtiOperations(bus, ltiDeps);
  lti = ltiEndpoints({ ...ltiDeps, random, words, loginLimiter: null });

  const who = (id, kind = 'learner') => ({ principal: { id, kind, scopes: PERSON_SCOPES }, correlationId: `corr-${id}-${++n}` });
  const commands = new Set(
    defaultRegistry()
      .list()
      .filter(d => d.kind === 'command')
      .map(d => d.name),
  );
  const emitted = new Map();
  const run = async (op, input, asker, kind) => {
    const r = await bus.call(op, input, who(asker, kind));
    if (r.ok && commands.has(op) && r.value.receipt.events.length) emitted.set(op, (emitted.get(op) ?? 0) + r.value.receipt.events.length);
    return r;
  };
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const data = r => (r.ok ? r.value.data : (console.log('   ↳', r.error.code, JSON.stringify(r.error.params ?? {})), {}));
  const all = async () => (await outbox.pending(100000)).map(r => r.event);

  /* a school: o owns it, t teaches there */
  const tenantId = 'tn_lyceum1';
  const mkTenant = (id, owner) =>
    store.transact(owner, tx =>
      tx.tenancy.createTenant(
        {
          id,
          kind: 'school',
          name: 'Lyceum',
          country: 'GR',
          status: 'active',
          enabled: true,
          maxMembers: 3000,
          structure: 'units',
          createdBy: owner,
          createdAt: now,
          updatedAt: now,
          revision: 1,
        },
        { tenantId: id, personId: owner, roles: ['owner', 'admin'], status: 'active', createdAt: now, updatedAt: now },
      ),
    );
  await mkTenant(tenantId, 'o');
  await store.transact('o', tx =>
    tx.tenancy.addMembership({ tenantId, personId: 't', roles: ['teacher'], status: 'active', createdAt: now, updatedAt: now }),
  );
  // S1-13: a second owner (told of a platform registered) and an admin who is no owner (registers none)
  for (const [p, roles] of [
    ['o2', ['owner']],
    ['ad', ['admin']],
  ])
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles, status: 'active', createdAt: now, updatedAt: now }),
    );
  await run('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');

  /* 1 · the platform registered ─────────────────────────────────────────────────────────────────────────────────── */
  const reg = {
    tenantId,
    issuer: ISS,
    clientId: CLIENT,
    authLoginUrl: AUTH_URL,
    authTokenUrl: TOKEN_URL,
    jwksUrl: JWKS_URL,
    deploymentIds: ['dep-1', 'dep-2'],
  };
  ok(code(await run('integ.register_lti_platform', reg, 't')) === 'auth.forbidden', 'a teacher registers no platform');
  {
    const byAdmin = await run('integ.register_lti_platform', reg, 'ad');
    ok(
      code(byAdmin) === 'auth.forbidden' && byAdmin.error.params.reason === 'not_owner',
      'S1-13: an admin who is no owner registers no platform',
    );
  }
  ok(why(await run('integ.register_lti_platform', reg, 'o', 'agent')) === 'not_a_person', 'an agent registers none');
  ok(
    !(await run('integ.register_lti_platform', { ...reg, jwksUrl: 'http://lms.example.test/certs' }, 'o')).ok,
    'the platform’s endpoints are https',
  );
  ok(!(await run('integ.register_lti_platform', { ...reg, deploymentIds: [] }, 'o')).ok, 'at least one deployment');
  const p1 = await run('integ.register_lti_platform', reg, 'o');
  const platform = data(p1);
  ok(
    p1.ok && /^lp_/.test(platform.platformId) && platform.revision === 1 && platform.deploymentIds.join() === 'dep-1,dep-2',
    'the owner registers the platform (LtiPlatformRegistered)',
  );
  {
    const told = await store.transact('o2', tx => tx.notify.mine(null, 20, false));
    ok(
      told.some(n => n.kind === 'integ.lti_platform' && n.params.platformId === platform.platformId && n.params.change === 'registered'),
      'S1-13: the other owners are told a platform was registered',
    );
  }
  ok(
    platform.tool &&
      platform.tool.loginUrl === API + LTI_PATHS.login &&
      platform.tool.launchUrl === LAUNCH &&
      platform.tool.deepLinkUrl === LAUNCH &&
      platform.tool.jwksUrl === API + LTI_PATHS.jwks &&
      platform.tool.redirectUris.join() === LAUNCH &&
      platform.tool.keysReady === true,
    'the tool’s addresses for the platform’s administrator',
  );
  ok(
    code(await run('integ.register_lti_platform', { ...reg, platformId: platform.platformId, revision: 7 }, 'o')) ===
      'state.stale_revision',
    'a stale revision is refused',
  );
  await mkTenant('tn_other1', 'p');
  await run('audit.sign_dpa', { tenantId: 'tn_other1', textVersion: 'dpa@2026-12-23', signerName: 'P', signerRole: 'Owner' }, 'p');
  ok(
    why(await run('integ.register_lti_platform', { ...reg, tenantId: 'tn_other1' }, 'p')) === 'issuer_taken',
    'one platform per issuer and client id, across tenants',
  );
  {
    const res = await lti(new Request(API + LTI_PATHS.jwks));
    const body = await res.json();
    ok(
      res.status === 200 &&
        body.keys.length === 1 &&
        body.keys.every(
          k => k.kty === 'RSA' && k.alg === 'RS256' && k.use === 'sig' && k.kid === 'tool-1' && k.n && k.e && !('d' in k) && !('p' in k),
        ),
      'the tool’s JWKS: public RSA keys only, each with its kid',
    );
  }

  /* 2 · the OIDC login ───────────────────────────────────────────────────────────────────────────────────────────── */
  const loginParams = (o = {}) =>
    new URLSearchParams({
      iss: ISS,
      login_hint: 'hint-42',
      target_link_uri: LAUNCH,
      lti_message_hint: 'msg-7',
      client_id: CLIENT,
      lti_deployment_id: 'dep-1',
      ...o,
    });
  const login = async (o = {}, method = 'GET') => {
    const q = loginParams(o);
    const req =
      method === 'GET'
        ? new Request(`${API}${LTI_PATHS.login}?${q}`)
        : new Request(API + LTI_PATHS.login, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: q.toString(),
          });
    const res = await lti(req);
    const loc = res.headers.get('location');
    const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0];
    const u = loc ? new URL(loc) : null;
    return { res, u, cookie, state: u?.searchParams.get('state'), nonce: u?.searchParams.get('nonce') };
  };
  {
    const g = await login();
    const q = g.u?.searchParams;
    ok(
      g.res.status === 302 && g.u && g.u.origin + g.u.pathname === AUTH_URL,
      'the login sends the browser to the platform’s authorisation endpoint',
    );
    ok(
      q &&
        q.get('scope') === 'openid' &&
        q.get('response_type') === 'id_token' &&
        q.get('response_mode') === 'form_post' &&
        q.get('prompt') === 'none' &&
        q.get('client_id') === CLIENT &&
        q.get('redirect_uri') === LAUNCH &&
        q.get('login_hint') === 'hint-42' &&
        q.get('lti_message_hint') === 'msg-7' &&
        q.get('state') &&
        q.get('nonce') &&
        q.get('nonce').length >= 16,
      'the authorisation request: openid, id_token, form_post, prompt none, client_id, redirect_uri, hints echoed, state, nonce',
    );
    const sc = g.res.headers.get('set-cookie') ?? '';
    ok(
      /HttpOnly/.test(sc) && /Secure/.test(sc) && /SameSite=None/.test(sc) && /Max-Age=600/.test(sc) && /Partitioned/.test(sc),
      'the state’s cookie: HttpOnly, Secure, SameSite=None, Partitioned (CHIPS, review 1 S1-04), 10 minutes',
    );
    const p = await login({}, 'POST');
    ok(
      p.res.status === 302 && p.state && p.state !== g.state && p.nonce !== g.nonce,
      'the login by POST too; a new state and nonce each time',
    );
    const noClient = await login({ client_id: '' });
    ok(noClient.res.status === 302, 'a login without client_id finds the issuer’s only platform');
  }
  const rule = res => res.headers.get('x-noema-lti-rule');
  ok(rule((await login({ iss: '' })).res) === 'no_platform', 'a login without iss is refused');
  ok(rule((await login({ iss: 'https://evil.example.test' })).res) === 'no_platform', 'an unknown issuer is refused');
  ok(rule((await login({ client_id: 'other' })).res) === 'no_platform', 'an unknown client id is refused');
  ok(rule((await login({ lti_deployment_id: 'dep-9' })).res) === 'deployment', 'an unknown deployment is refused at the login');
  ok(
    rule((await login({ target_link_uri: 'https://evil.example.test/launch' })).res) === 'target_link_uri',
    'the launch must come back to the tool',
  );

  // review 2 S1-R2-02: the logins of one platform are counted per platform, never per address (a campus behind one NAT, a
  // hall that clicks at once); past the platform's limit the LMS's frame shows the launch page in the person's language
  {
    const { memoryRateLimiter } = await src('adapters/memory/rate-limiter.ts');
    const limited = ltiEndpoints({
      ...ltiDeps,
      random,
      words,
      loginLimiter: memoryRateLimiter({ name: 'lti_logins', limit: 3, windowSec: 60 }, clock),
    });
    const hall = n =>
      limited(
        new Request(`${API}${LTI_PATHS.login}?${loginParams({})}`, {
          headers: { 'x-noema-peer': '198.51.100.7', 'x-forwarded-for': `10.9.0.${n}`, 'accept-language': 'el-GR,el;q=0.9' },
        }),
      );
    const answers = [];
    for (let i = 0; i < 4; i++) answers.push(await hall(i));
    ok(
      answers.slice(0, 3).every(r => r.status === 302),
      'S1-R2-02: logins of one platform from one address go through up to the platform’s limit',
    );
    const over = answers[3];
    const html = await over.text();
    ok(
      over.status === 429 &&
        rule(over) === 'busy' &&
        Number(over.headers.get('retry-after')) >= 1 &&
        /^text\/html/.test(over.headers.get('content-type') ?? '') &&
        html.includes('lang="el"') &&
        html.includes(words.el['inst.lti.launch.busy']),
      'S1-R2-02: past it, a launch page in the person’s language (429, busy), never a JSON problem',
    );
    const unknown = await limited(new Request(`${API}${LTI_PATHS.login}?${loginParams({ iss: 'https://evil.example.test' })}`));
    ok(rule(unknown) === 'no_platform', 'S1-R2-02: an unknown platform is refused as before, and uses no platform’s count');
  }

  /* 3 · the launch: the certification's bad payloads ───────────────────────────────────────────────────────────── */
  const C = LTI.claim;
  let subs = 0;
  const claimsFor = (nonce, o = {}) => ({
    iss: ISS,
    aud: CLIENT,
    sub: o.sub ?? 'user-' + ++subs,
    exp: Math.floor(now / 1000) + 300,
    iat: Math.floor(now / 1000),
    nonce,
    name: 'Lena Papadopoulou',
    given_name: 'Lena',
    family_name: 'Papadopoulou',
    email: 'lena@mail.example.test',
    locale: 'el-GR',
    [C.messageType]: LTI.message.resourceLink,
    [C.version]: '1.3.0',
    [C.deploymentId]: 'dep-1',
    [C.targetLinkUri]: LAUNCH,
    [C.resourceLink]: { id: 'rl-1', title: 'Noema Academy' },
    [C.roles]: ['http://purl.imsglobal.org/vocab/lis/v2/membership#Learner'],
    [C.context]: { id: 'c-101', label: 'ALG1', title: 'Algebra 1', type: ['http://purl.imsglobal.org/vocab/lis/v2/course#CourseOffering'] },
    [C.agsEndpoint]: { scope: [LTI.scope.lineItem, LTI.scope.score, LTI.scope.resultRead], lineitems: LINE_ITEMS },
    [C.nrpsService]: { context_memberships_url: MEMBERSHIPS, service_versions: ['2.0'] },
    [C.launchPresentation]: { document_target: 'iframe', return_url: ISS + '/course/view.php?id=101' },
  });
  const post = async (g, form, o = {}) =>
    lti(
      new Request(LAUNCH, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          ...(o.cookie === null ? {} : { cookie: o.cookie ?? g.cookie }),
          ...(o.lang ? { 'accept-language': o.lang } : {}),
        },
        body: new URLSearchParams(form).toString(),
      }),
    );
  /** a whole launch: a login, the platform's id_token (claims changed by `edit`), the form post */
  const launch = async (edit = c => c, o = {}) => {
    const g = await login(o.login ?? {});
    const claims = edit(claimsFor(g.nonce, o));
    const res = await post(g, { id_token: o.token ?? sign(claims, o.sign ?? {}), state: o.state ?? g.state }, o);
    return { res, g, claims };
  };
  const without = k => c => {
    delete c[k];
    return c;
  };
  const bad = [
    ['not_jwt', 'not a JWT', undefined, { token: 'nonsense' }],
    ['no_kid', 'No KID sent in JWT header', undefined, { sign: { noKid: true } }],
    ['unknown_kid', 'Incorrect KID in JWT header', undefined, { sign: { kid: 'plat-9' } }],
    ['algorithm', 'an HS256 token', undefined, { sign: { alg: 'HS256' } }],
    ['algorithm', 'an unsigned token (alg none)', undefined, { sign: { alg: 'none' } }],
    ['signature', 'a bad signature (another key under the platform’s kid)', undefined, { sign: { key: stranger } }],
    ['issuer', 'a wrong issuer', c => ({ ...c, iss: 'https://evil.example.test' })],
    ['audience', 'a wrong audience', c => ({ ...c, aud: 'someone-else' })],
    ['azp', 'several audiences without azp', c => ({ ...c, aud: [CLIENT, 'other'] })],
    ['azp', 'a wrong azp', c => ({ ...c, azp: 'other' })],
    ['expired', 'Timestamps Incorrect: expired', c => ({ ...c, exp: Math.floor(now / 1000) - 120, iat: Math.floor(now / 1000) - 400 })],
    [
      'issued_at',
      'Timestamps Incorrect: issued in the future',
      c => ({ ...c, iat: Math.floor(now / 1000) + 600, exp: Math.floor(now / 1000) + 900 }),
    ],
    ['issued_at', 'issued long ago', c => ({ ...c, iat: Math.floor(now / 1000) - 3600 })],
    ['nonce', 'another nonce', c => ({ ...c, nonce: 'not-the-one' })],
    ['nonce', 'no nonce', without('nonce')],
    ['version', 'Wrong LTI Version', c => ({ ...c, [C.version]: '1.1' })],
    ['version', 'No LTI Version', without(C.version)],
    ['message_type', 'Invalid LTI message', c => ({ ...c, [C.messageType]: 'LtiSomethingElse' })],
    ['message_type', 'message_type Claim Missing', without(C.messageType)],
    ['roles', 'role Claim Missing', without(C.roles)],
    ['roles', 'roles not a list', c => ({ ...c, [C.roles]: 'Learner' })],
    ['deployment', 'deployment_id Claim Missing', without(C.deploymentId)],
    ['deployment', 'a deployment the tenant does not answer for', c => ({ ...c, [C.deploymentId]: 'dep-9' })],
    ['resource_link', 'resource_link_id Claim Missing', c => ({ ...c, [C.resourceLink]: { title: 'x' } })],
    ['resource_link', 'no resource_link claim', without(C.resourceLink)],
    ['user', 'user Claim Missing (sub)', without('sub')],
    ['target_link_uri', 'target_link_uri missing', without(C.targetLinkUri)],
    ['deep_linking_settings', 'a deep-linking request without settings', c => ({ ...c, [C.messageType]: LTI.message.deepLinkingRequest })],
    [
      'deep_linking_settings',
      'deep-linking settings with an http return URL',
      c => ({
        ...c,
        [C.messageType]: LTI.message.deepLinkingRequest,
        [C.deepLinkingSettings]: { deep_link_return_url: 'http://lms.example.test/dl', accept_types: ['ltiResourceLink'] },
      }),
    ],
  ];
  const fetchesBefore = lms.jwksFetches;
  for (const [want, what, edit = c => c, o = {}] of bad) {
    const { res } = await launch(edit, o);
    ok(res.status >= 400 && res.status < 500 && rule(res) === want, `refused: ${what} → ${want} (${res.status} ${rule(res)})`);
  }
  ok(
    lms.jwksFetches - fetchesBefore <= 2,
    `the platform’s JWKS is cached (fetched ${lms.jwksFetches - fetchesBefore} times; again only for an unknown kid, at most every 30 s)`,
  );
  {
    // the state: missing, altered, expired, another browser's
    const g = await login();
    const t = sign(claimsFor(g.nonce));
    ok(rule(await post(g, { id_token: t })) === 'state', 'no state: refused');
    const [h, p, s] = g.state.split('.');
    const altered = `${h}.${b64u(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url')), pid: 'lp_other0001' }))}.${s}`;
    ok(rule(await post(g, { id_token: t, state: altered })) === 'state', 'an altered state: refused');
    ok(rule(await post(g, { id_token: t, state: g.state }, { cookie: null })) === 'browser', 'no cookie (another browser): refused');
    ok(
      rule(await post(g, { id_token: t, state: g.state }, { cookie: g.cookie.replace(/=.*/, '=forged') })) === 'browser',
      'a forged cookie: refused',
    );
    const late = await login();
    now += 11 * 60_000;
    ok(
      rule(await post(late, { id_token: sign(claimsFor(late.nonce)), state: late.state })) === 'state_expired',
      'a state past 10 minutes: refused',
    );
    now += 60_000;
  }
  {
    // a refused page: in the browser's language, no script, framed by the platform
    const { res } = await launch(c => ({ ...c, aud: 'x' }), { lang: 'de-DE,de;q=0.9,en;q=0.5' });
    const html = await res.text();
    ok(
      (res.headers.get('content-type') ?? '').startsWith('text/html') &&
        /default-src 'none'/.test(res.headers.get('content-security-policy') ?? '') &&
        html.includes(words.de['inst.lti.launch.audience'].replace(/’/g, '’')) &&
        html.includes('lang="de"'),
      'a refused launch shows its reason in the person’s language (de)',
    );
  }

  /* 4 · valid launches (the certification's) and integ.lti_launch ──────────────────────────────────────────────── */
  /** a launch the tool accepts: the app's address with the session, the launch id */
  const accepted = async (edit, o = {}) => {
    const { res, claims } = await launch(edit, o);
    const loc = res.headers.get('location') ?? '';
    const hash = new URLSearchParams(loc.split('#/lti?')[1] ?? '');
    return {
      res,
      claims,
      launchId: hash.get('launch'),
      tenant: hash.get('tenant'),
      token: hash.get('access_token'),
      refresh: hash.get('refresh_token'),
    };
  };
  const personOfToken = t => auth.sessions.find(s => s.accessToken === t)?.personId;
  const lena = await accepted(c => c, { sub: 'lena-1' });
  ok(
    lena.res.status === 303 &&
      (lena.res.headers.get('location') ?? '').startsWith('https://app.example.test/#/lti?') &&
      lena.tenant === tenantId &&
      /^ll_/.test(lena.launchId ?? '') &&
      lena.token &&
      lena.refresh &&
      /Max-Age=0/.test(lena.res.headers.get('set-cookie') ?? ''),
    'a valid learner launch: signed in, on to the app with the launch (the cookie cleared)',
  );
  const lenaId = personOfToken(lena.token);
  ok(
    lenaId &&
      auth.accounts.get(
        `lti-${crypto.createHash('sha256').update(`${platform.platformId}|lena-1`).digest('hex').slice(0, 32)}@${NO_MAIL_DOMAIN}`,
      ) === lenaId,
    'an address of a domain the tenant has not proved is not trusted: an account of its own',
  );
  {
    // the same id_token and state again: a replay
    const g = await login();
    const t = sign(claimsFor(g.nonce, { sub: 'lena-1' }));
    const first = await post(g, { id_token: t, state: g.state });
    const again = await post(g, { id_token: t, state: g.state });
    ok(first.status === 303 && rule(again) === 'replayed', 'the same launch twice: the nonce is used (replayed)');
  }
  ok(code(await run('integ.lti_launch', { tenantId, launchId: lena.launchId }, 't')) === 'state.not_found', 'nobody else takes the launch');
  ok(why(await run('integ.lti_launch', { tenantId, launchId: lena.launchId }, lenaId, 'agent')) === 'not_a_person', 'an agent takes none');
  const ll = await run('integ.lti_launch', { tenantId, launchId: lena.launchId }, lenaId);
  const lv = data(ll);
  ok(
    ll.ok && lv.role === 'learner' && lv.messageType === LTI.message.resourceLink && lv.classId && lv.target.kind === 'class',
    'the launch taken: the course’s class (LtiLaunched)',
  );
  const classId = lv.classId;
  ok(lv.firstTime === true && lv.presentation === 'iframe', 'the first time in the course (the welcome), inside the platform’s page');
  ok(lv.returnUrl === ISS + '/course/view.php?id=101', 'the platform’s return URL is passed on');
  {
    const space = await store.transact('o', tx => tx.classroom.space(classId));
    const members = await store.transact('o', tx => tx.classroom.members(classId));
    const m = await store.transact('o', tx => tx.tenancy.member(tenantId, lenaId));
    ok(space && space.title === 'Algebra 1', 'the class is made from the course (its title)');
    ok(
      members.some(e => e.personId === lenaId && e.role === 'learner' && e.until === null),
      'the learner is enrolled',
    );
    ok(m && m.roles.join() === 'learner' && m.status === 'active', 'a member with the mapped role only');
  }
  ok(why(await run('integ.lti_launch', { tenantId, launchId: lena.launchId }, lenaId)) === 'launch_used', 'a launch is taken once');
  {
    const again = await accepted(c => c, { sub: 'lena-1' });
    ok(personOfToken(again.token) === lenaId, 'the same platform user is the same person');
    const r = data(await run('integ.lti_launch', { tenantId, launchId: again.launchId }, lenaId));
    ok(r.classId === classId, 'the same course is the same class');
    const late = await accepted(c => c, { sub: 'lena-1' });
    now += 11 * 60_000;
    ok(
      why(await run('integ.lti_launch', { tenantId, launchId: late.launchId }, lenaId)) === 'launch_expired',
      'a launch not taken within 10 minutes is over',
    );
  }
  const roleOf = async (edit, sub) => {
    const a = await accepted(edit, { sub });
    const p = personOfToken(a.token);
    const r = await run('integ.lti_launch', { tenantId, launchId: a.launchId }, p);
    return { a, p, r, v: data(r) };
  };
  const tania = await roleOf(
    c => ({
      ...c,
      name: 'Tania T',
      email: 'tania@mail.example.test',
      [C.roles]: ['http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor'],
    }),
    'tania-1',
  );
  ok(tania.r.ok && tania.v.role === 'teacher' && tania.v.classId === classId, 'an instructor launch: a teacher of the class');
  const taniaId = tania.p;
  ok(
    (await store.transact('o', tx => tx.classroom.members(classId))).some(e => e.personId === taniaId && e.role === 'teacher'),
    'the instructor is enrolled as a teacher',
  );
  ok((await roleOf(c => ({ ...c, [C.roles]: ['Instructor'] }), 'short-1')).v.role === 'teacher', 'Valid Instructor Launch with Short Role');
  ok(
    (await roleOf(c => ({ ...c, [C.roles]: ['http://purl.imsglobal.org/vocab/lis/v2/membership/Instructor#TeachingAssistant'] }), 'ta-1')).v
      .role === 'teacher',
    'a teaching assistant teaches',
  );
  {
    // review 2 S1-R2-09: the platform made the teaching assistant a learner; their next (signed) launch says so, and they
    // stop teaching the class: the teacher enrolment ends (with its line of history), a learner one begins
    const ta = await roleOf(c => ({ ...c, [C.roles]: ['http://purl.imsglobal.org/vocab/lis/v2/membership#Learner'] }), 'ta-1');
    const mine = (await store.transact('o', tx => tx.classroom.members(classId))).filter(e => e.personId === ta.p);
    ok(
      ta.r.ok &&
        ta.v.role === 'learner' &&
        !mine.some(e => e.role === 'teacher' && e.until === null) &&
        mine.some(e => e.role === 'learner' && e.until === null),
      'S1-R2-09: an instructor made a learner on the platform: their launch ends the teacher enrolment, a learner one begins',
    );
  }
  ok(
    (await roleOf(c => ({ ...c, [C.roles]: ['http://example.test/roles#Wizard'] }), 'unknown-1')).v.role === 'learner',
    'Valid Learner Launch with Unknown Role',
  );
  ok((await roleOf(c => ({ ...c, [C.roles]: [] }), 'norole-1')).v.role === 'learner', 'Valid Launch with No Role');
  ok(
    (await roleOf(c => ({ ...c, [C.roles]: ['http://purl.imsglobal.org/vocab/lis/v2/institution/person#Administrator'] }), 'admin-1')).v
      .role === 'learner',
    'an institution’s administrator is no manager here',
  );
  // review 1 S1-02: a mentor (Canvas's observer: a parent) is no one in the class, nor a content developer or administrator
  for (const [roles, sub, what] of [
    [['http://purl.imsglobal.org/vocab/lis/v2/membership#Mentor'], 'mentor-1', 'a mentor (a Canvas observer)'],
    [['http://purl.imsglobal.org/vocab/lis/v2/membership/Mentor#Auditor'], 'mentor-2', 'a mentor’s sub-role (Auditor)'],
    [['http://purl.imsglobal.org/vocab/lis/v2/membership#ContentDeveloper'], 'dev-1', 'a content developer'],
    [['http://purl.imsglobal.org/vocab/lis/v2/membership#Administrator'], 'cadmin-1', 'an administrator of the course'],
  ]) {
    const { res } = await launch(c => ({ ...c, [C.roles]: roles }), { sub });
    ok(res.status === 400 && rule(res) === 'role_not_in_class', `S1-02: ${what} is refused (role_not_in_class), never a teacher`);
  }
  ok(
    (
      await roleOf(
        c => ({
          ...c,
          [C.roles]: [
            'http://purl.imsglobal.org/vocab/lis/v2/membership#Learner',
            'http://purl.imsglobal.org/vocab/lis/v2/membership#Mentor',
          ],
        }),
        'lm-1',
      )
    ).v.role === 'learner',
    'S1-02: a learner who is also a mentor learns (the least privileged reading)',
  );
  {
    // review 1 S1-23: a launch for a tenant that is full, and for a platform whose owner is gone
    const t = store.db.t;
    const tenant = t.tenants.get(tenantId);
    const members = [...t.members.values()].filter(m => m.tenantId === tenantId && m.status !== 'ended').length;
    t.tenants.set(tenantId, { ...tenant, maxMembers: members });
    const full = (await launch(c => c, { sub: 'full-1' })).res;
    ok(full.status === 403 && rule(full) === 'too_many_members', 'S1-23: a new person into a full tenant: too_many_members');
    ok(
      [...t.members.values()].filter(m => m.tenantId === tenantId && m.status !== 'ended').length === members,
      'S1-23: and nobody is added',
    );
    t.tenants.set(tenantId, { ...t.tenants.get(tenantId), maxMembers: tenant.maxMembers });
    const own = t.members.get(`${tenantId}|o`);
    t.members.set(`${tenantId}|o`, { ...own, roles: ['admin'] });
    const gone = (await launch(c => c, { sub: 'gone-1' })).res;
    ok(gone.status === 403 && rule(gone) === 'registrar_gone', 'S1-23: the owner who registered the platform is no owner: registrar_gone');
    t.members.set(`${tenantId}|o`, own);
    ok((await accepted(c => c, { sub: 'gone-1' })).launchId, 'S1-23: the owner back: the launch is taken');
  }
  ok(
    (await roleOf(c => (delete c.name, delete c.given_name, delete c.family_name, c), 'emailonly-1')).r.ok,
    'Valid Launch with Email Only',
  );
  ok((await roleOf(c => (delete c.email, c), 'namesonly-1')).r.ok, 'Valid Launch with Names Only');
  ok(
    (await roleOf(c => (delete c.email, delete c.name, delete c.given_name, delete c.family_name, delete c.locale, c), 'nopii-1')).r.ok,
    'Valid Launch with No PII',
  );
  {
    const nc = await roleOf(c => (delete c[C.context], delete c[C.agsEndpoint], delete c[C.nrpsService], c), 'nocontext-1');
    ok(nc.r.ok && nc.v.target.kind === 'home' && !nc.v.classId, 'Valid Launch with Email Without Context: no class, the home page');
  }
  {
    // an address on a domain the tenant proved: the account of that address (S1-SSO)
    const g = data(
      await run(
        'iam.configure_sso',
        { tenantId, kind: 'google', name: 'Google', domains: ['lyceum.example.org'], defaultRole: 'learner' },
        'o',
      ),
    );
    dns.records.set(g.domains[0].record.name, [g.domains[0].record.value]);
    await run('iam.test_sso', { tenantId, connectionId: g.id }, 'o');
    const a = await accepted(c => ({ ...c, email: 'Maria@Lyceum.example.org' }), { sub: 'maria-1' });
    ok(
      auth.accounts.get('maria@lyceum.example.org') === personOfToken(a.token),
      'an address on a proved domain links that address’s account',
    );
    // S1-13: an account someone made themself (a password) is never handed to a platform: the tenant's own account instead
    const rector = auth.signUp('rector@lyceum.example.org');
    const b = await accepted(c => ({ ...c, email: 'rector@lyceum.example.org' }), { sub: 'rector-1' });
    const got = personOfToken(b.token);
    ok(got && got !== rector, 'S1-13: an address whose account has a password signs in as the tenant’s own account, not that account');
    // an account that signs in only through the tenant's own SSO on its proved domain is linked
    const sso = auth.signUp('nikos@lyceum.example.org', ['google']);
    const c2 = await accepted(c => ({ ...c, email: 'nikos@lyceum.example.org' }), { sub: 'nikos-1' });
    ok(personOfToken(c2.token) === sso, 'S1-13: an account of the tenant’s own SSO alone is linked');
    // one an LTI launch of this tenant made is linked again (another platform's subject, the same address)
    const again = await accepted(c => ({ ...c, email: 'Maria@Lyceum.example.org' }), { sub: 'maria-2' });
    ok(
      personOfToken(again.token) === auth.accounts.get('maria@lyceum.example.org'),
      'S1-13: an account a launch of this tenant made is linked',
    );
    // review 2 S1-R2-10: once its person signs in with a provider of their own (not the tenant's SSO), it is theirs
    const eleni = await accepted(c => ({ ...c, email: 'eleni@lyceum.example.org' }), { sub: 'eleni-1' });
    const eleniId = personOfToken(eleni.token);
    ok(eleniId === auth.accounts.get('eleni@lyceum.example.org'), 'S1-R2-10: a launch makes the address’s account');
    auth.addIdentity('eleni@lyceum.example.org', 'azure');
    const later = await accepted(c => ({ ...c, email: 'eleni@lyceum.example.org' }), { sub: 'eleni-2' });
    ok(
      personOfToken(later.token) !== eleniId,
      'S1-R2-10: after its person adds a Microsoft sign-in, another platform subject with that address gets the tenant’s own account, not theirs',
    );
  }

  /* 5 · Deep Linking 2.0 ─────────────────────────────────────────────────────────────────────────────────────────── */
  const asgId = data(
    await run(
      'assign.create_from_bank',
      {
        tenantId,
        classId,
        title: 'Linear equations',
        dueAt: new Date(now + 7 * 86_400_000).toISOString(),
        items: ['q1'],
        points: 10,
        latePolicy: { kind: 'accept' },
      },
      taniaId,
    ),
  ).id;
  ok(
    asgId && code(await run('assign.publish', { tenantId, assignmentId: asgId }, taniaId)) === 'ok',
    'the launched teacher sets work in the class',
  );
  const draftId = data(
    await run(
      'assign.create_from_bank',
      {
        tenantId,
        classId,
        title: 'Draft',
        dueAt: new Date(now + 7 * 86_400_000).toISOString(),
        items: ['q1'],
        points: 10,
        latePolicy: { kind: 'accept' },
      },
      taniaId,
    ),
  ).id;
  const dlSettings = {
    deep_link_return_url: ISS + '/mod/lti/contentitem_return.php?course=101',
    accept_types: ['ltiResourceLink'],
    accept_presentation_document_targets: ['iframe', 'window'],
    accept_multiple: true,
    data: 'opaque-123',
  };
  const dlClaims = c => {
    const d = {
      ...c,
      [C.messageType]: LTI.message.deepLinkingRequest,
      [C.roles]: ['http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor'],
      [C.deepLinkingSettings]: dlSettings,
    };
    delete d[C.resourceLink];
    return d;
  };
  const dl = await accepted(dlClaims, { sub: 'tania-1' });
  const dlv = data(await run('integ.lti_launch', { tenantId, launchId: dl.launchId }, taniaId));
  ok(
    dlv.messageType === LTI.message.deepLinkingRequest &&
      dlv.deepLinking &&
      dlv.deepLinking.acceptMultiple &&
      dlv.deepLinking.acceptTypes.join() === 'ltiResourceLink',
    'a deep-linking request launches (LtiDeepLinkingRequest)',
  );
  ok(
    why(await run('integ.lti_deep_link', { tenantId, launchId: lena.launchId, items: [{ kind: 'class' }] }, lenaId)) === 'not_deep_linking',
    'a resource link launch answers no deep-linking request',
  );
  ok(
    why(
      await run(
        'integ.lti_deep_link',
        { tenantId, launchId: dl.launchId, items: [{ kind: 'assignment', assignmentId: draftId }] },
        taniaId,
      ),
    ) === 'not_in_class',
    'only published work',
  );
  {
    const learnerDl = await accepted(c => ({ ...dlClaims(c), [C.roles]: ['Learner'] }), { sub: 'lena-1' });
    await run('integ.lti_launch', { tenantId, launchId: learnerDl.launchId }, lenaId);
    ok(
      why(await run('integ.lti_deep_link', { tenantId, launchId: learnerDl.launchId, items: [{ kind: 'class' }] }, lenaId)) ===
        'not_instructor',
      'a learner chooses no content',
    );
  }
  const dlr = await run(
    'integ.lti_deep_link',
    {
      tenantId,
      launchId: dl.launchId,
      items: [{ kind: 'class' }, { kind: 'assignment', assignmentId: asgId, lineItem: true, newTab: true }],
    },
    taniaId,
  );
  const dlo = data(dlr);
  ok(
    dlr.ok && dlo.returnUrl === dlSettings.deep_link_return_url && dlo.formUrl === API + LTI_PATHS.deepLinkReturn && dlo.items === 2,
    'the teacher answers with the class and an assignment (LtiDeepLinkCreated)',
  );
  {
    const claims = dlo.jwt ? await toolVerify(dlo.jwt) : null;
    const hdr = dlo.jwt ? parts(dlo.jwt).header : {};
    ok(claims !== null && hdr.alg === 'RS256' && hdr.kid === 'tool-1', 'the response JWT is signed by the tool’s key (its JWKS checks it)');
    const items = claims?.[C.contentItems] ?? [];
    ok(
      claims &&
        claims.iss === CLIENT &&
        claims.aud === ISS &&
        typeof claims.nonce === 'string' &&
        claims.nonce.length >= 16 &&
        claims.iat * 1000 <= now &&
        claims.exp > claims.iat &&
        claims.exp - claims.iat <= 600 &&
        claims[C.messageType] === LTI.message.deepLinkingResponse &&
        claims[C.version] === '1.3.0' &&
        claims[C.deploymentId] === 'dep-1' &&
        claims[C.data] === 'opaque-123',
      'the response’s required claims: iss (client id), aud (platform), nonce, iat/exp, message type, version, deployment, data echoed',
    );
    ok(
      items.length === 2 &&
        items.every(i => i.type === 'ltiResourceLink' && i.url === LAUNCH && typeof i.title === 'string') &&
        items[0].custom.noema_target === 'class' &&
        items[1].custom.noema_target === `assignment:${asgId}` &&
        items[1].lineItem &&
        items[1].lineItem.scoreMaximum === 10 &&
        items[1].lineItem.resourceId === asgId &&
        !items[0].lineItem,
      'the content items: resource links to the tool, the assignment with its line item',
    );
    ok(
      items[1].window?.targetName === 'noema' && items[1].custom.noema_open === 'window' && !items[0].window && !items[0].custom.noema_open,
      'an item the teacher wants in a new tab asks the platform for a window (Deep Linking window, custom noema_open)',
    );
    // the page that posts it on: to the return URL the signed response names, nowhere else
    const res = await lti(
      new Request(API + LTI_PATHS.deepLinkReturn, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ JWT: dlo.jwt }).toString(),
      }),
    );
    const html = await res.text();
    ok(
      res.status === 200 &&
        html.includes(`action="${dlSettings.deep_link_return_url.replace(/&/g, '&amp;')}"`) &&
        html.includes(`name="JWT" value="${dlo.jwt}"`) &&
        (res.headers.get('content-security-policy') ?? '').includes(`form-action ${ISS}`),
      'the response is posted on to the platform’s deep_link_return_url (form_post, JWT)',
    );
    const forged = dlo.jwt.slice(0, -4) + 'AAAA';
    const no = await lti(
      new Request(API + LTI_PATHS.deepLinkReturn, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ JWT: forged }).toString(),
      }),
    );
    ok(no.status === 400, 'a response the tool did not sign is posted nowhere');
  }
  ok(
    why(await run('integ.lti_deep_link', { tenantId, launchId: dl.launchId, items: [{ kind: 'class' }] }, taniaId)) === 'already_answered',
    'a deep-linking request is answered once',
  );

  /* 6 · the deep-linked assignment launched, AGS 2.0 ─────────────────────────────────────────────────────────────── */
  // the platform made a line item for the deep-linked assignment and launches it with that line item
  lms.lineItems.push({ id: `${LINE_ITEMS}/1`, label: 'Linear equations', scoreMaximum: 10, resourceId: asgId, tag: 'noema' });
  const lenaAsg = await accepted(
    c => ({
      ...c,
      [C.custom]: { noema_target: `assignment:${asgId}` },
      [C.agsEndpoint]: { ...c[C.agsEndpoint], lineitem: `${LINE_ITEMS}/1` },
    }),
    { sub: 'lena-1' },
  );
  const la = data(await run('integ.lti_launch', { tenantId, launchId: lenaAsg.launchId }, lenaId));
  ok(la.target && la.target.kind === 'assignment' && la.target.assignmentId === asgId, 'the deep-linked assignment opens');
  {
    const line = await store.transact('o', tx => tx.lti.lineItem(tenantId, classId, asgId));
    ok(line && line.lineItemUrl === `${LINE_ITEMS}/1` && line.scoreMaximum === 10, 'its line item is the platform’s');
  }
  const record = (learnerId, assignmentId, score, extra = {}) =>
    store.transact(taniaId, tx =>
      tx.gradebook.record({
        id: `ge_${newId()}`,
        tenantId,
        classId,
        learnerId,
        category: 'work',
        score,
        raw: String(score / 1000),
        outcomes: [],
        assignmentId,
        takenAt: now,
        replaces: null,
        reason: '',
        recordedBy: taniaId,
        recordedAt: now,
        ...extra,
      }),
    );
  ok(
    why(await run('integ.lti_post_score', { tenantId, classId, assignmentId: asgId }, taniaId)) === 'no_grades',
    'no grade yet: nothing to send',
  );
  await record(lenaId, asgId, 6000);
  now += 1000;
  await record(lenaId, asgId, 8500);
  ok(
    code(await run('integ.lti_post_score', { tenantId, classId, assignmentId: asgId }, lenaId)) === 'auth.forbidden',
    'a learner sends no scores',
  );
  const ps = await run('integ.lti_post_score', { tenantId, classId, assignmentId: asgId }, taniaId);
  ok(ps.ok && data(ps).queued === 1, 'the teacher queues the released grade (ScorePosted)');
  const queue = memoryLtiScoreQueue(store.db);
  const worker = { queue, advantage, now: clock };
  const r1 = await deliverLtiScores(worker);
  ok(r1.sent === 1, `the worker sends it (${JSON.stringify(r1)})`);
  const tc = lms.tokenCalls.at(-1);
  ok(
    tc &&
      tc.grant_type === 'client_credentials' &&
      tc.client_assertion_type === LTI.assertionType &&
      tc.scope.split(' ').includes(LTI.scope.score),
    'the client-credentials grant with a JWT bearer assertion (RFC 7523), the score scope',
  );
  {
    const a = parts(tc.client_assertion).claims;
    ok(
      a.iss === CLIENT && a.sub === CLIENT && a.aud === TOKEN_URL && typeof a.jti === 'string' && a.exp > a.iat,
      'the assertion: iss = sub = client id, aud the token endpoint, jti, exp',
    );
  }
  const s1 = lms.scores.at(-1);
  ok(
    s1 &&
      s1.lineItem === '1' &&
      s1.userId === 'lena-1' &&
      s1.scoreGiven === 8.5 &&
      s1.scoreMaximum === 10 &&
      s1.activityProgress === 'Completed' &&
      s1.gradingProgress === 'FullyGraded' &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s1.timestamp),
    'the score: the latest grade, userId the platform’s, Completed and FullyGraded, an ISO timestamp',
  );
  // a second assignment, never deep-linked: the worker finds or makes its line item through the course's service
  const asg2 = data(
    await run(
      'assign.create_from_bank',
      {
        tenantId,
        classId,
        title: 'Quadratics',
        dueAt: new Date(now + 7 * 86_400_000).toISOString(),
        items: ['q1'],
        points: 20,
        latePolicy: { kind: 'accept' },
      },
      taniaId,
    ),
  ).id;
  await run('assign.publish', { tenantId, assignmentId: asg2 }, taniaId);
  await record(lenaId, asg2, 5000);
  const tokensBefore = lms.tokenCalls.length;
  lms.scoresDown = 1;
  ok(
    code(await run('integ.lti_post_score', { tenantId, classId, assignmentId: asg2 }, taniaId)) === 'ok',
    'scores of a work with no line item yet are queued',
  );
  const r2 = await deliverLtiScores(worker);
  ok(
    r2.retried === 1 && lms.lineItems.length === 2 && lms.lineItems[1].resourceId === asg2 && lms.lineItems[1].scoreMaximum === 20,
    'the line item is made on the platform; the score waits when the platform does not answer',
  );
  {
    const line = await store.transact('o', tx => tx.lti.lineItem(tenantId, classId, asg2));
    const sc = await store.transact('o', tx => tx.lti.scores(tenantId, line.id));
    ok(line.lineItemUrl === `${LINE_ITEMS}/2`, 'the line item made is kept');
    ok(
      sc[0].status === 'pending' && sc[0].attempts === 1 && sc[0].nextAt === now + 60_000 && sc[0].httpStatus === 503,
      'tried again in a minute (503 noted)',
    );
  }
  ok((await deliverLtiScores(worker)).sent === 0, 'not before its time');
  now += 61_000;
  const r3 = await deliverLtiScores(worker);
  ok(
    r3.sent === 1 && lms.scores.at(-1).scoreGiven === 10 && lms.scores.at(-1).scoreMaximum === 20 && lms.lineItems.length === 2,
    'sent on the next try, to the same line item',
  );
  ok(lms.tokenCalls.length - tokensBefore <= 2, 'a token is kept while it lasts (one per set of scopes)');
  await record(lenaId, asg2, 9000);
  lms.scoresRefuse = true;
  await run('integ.lti_post_score', { tenantId, classId, assignmentId: asg2 }, taniaId);
  const r4 = await deliverLtiScores(worker);
  {
    const line = await store.transact('o', tx => tx.lti.lineItem(tenantId, classId, asg2));
    const sc = await store.transact('o', tx => tx.lti.scores(tenantId, line.id));
    ok(
      r4.failed === 1 && sc.some(s => s.status === 'failed' && s.httpStatus === 400),
      'a score the platform refuses fails for good, with its status',
    );
  }
  lms.scoresRefuse = false;

  /* 7 · NRPS 2.0 ─────────────────────────────────────────────────────────────────────────────────────────────────── */
  lms.members = [
    { user_id: 'lena-1', status: 'Active', roles: ['http://purl.imsglobal.org/vocab/lis/v2/membership#Learner'], name: 'Lena' },
    { user_id: 'tania-1', status: 'Active', roles: ['http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor'] },
    { user_id: 'nobody-1', status: 'Active', roles: ['http://purl.imsglobal.org/vocab/lis/v2/membership#Learner'] },
    { user_id: 'nobody-2', status: 'Inactive', roles: ['Learner'] },
    { user_id: 'nobody-3', status: 'Deleted', roles: [] },
    { user_id: 'nobody-4', roles: ['Learner'] },
    { user_id: 'nobody-5', status: 'Active', roles: ['Mentor'] },
  ];
  ok(code(await run('integ.lti_members', { tenantId, classId }, lenaId)) === 'auth.forbidden', 'a learner reads no roster');
  const mem = await run('integ.lti_members', { tenantId, classId }, taniaId);
  const mv = data(mem);
  ok(
    mem.ok && mv.members.length === 7 && mv.complete && mv.contextId === 'c-101' && lms.memberCalls.length === 3,
    'the members, page after page (Link rel="next"), with the bearer token’s scope and the media type',
  );
  ok(
    mv.members.find(m => m.userId === 'lena-1')?.personId === lenaId &&
      mv.members.find(m => m.userId === 'lena-1')?.enrolled === true &&
      mv.members.find(m => m.userId === 'tania-1')?.role === 'teacher' &&
      mv.members.find(m => m.userId === 'nobody-1')?.enrolled === false &&
      mv.members.find(m => m.userId === 'nobody-2')?.status === 'Inactive' &&
      mv.members.find(m => m.userId === 'nobody-4')?.status === 'Active' &&
      mv.members.find(m => m.userId === 'nobody-5')?.role === 'none',
    'each member: linked and enrolled or not, the role mapped, the status',
  );

  /* 7b · the class list applied, its log, its sync by itself; the class's and the platform's status (docs/adr/103) ─── */
  {
    ok(
      code(await run('integ.lti_apply_members', { tenantId, classId, dryRun: true }, lenaId)) === 'auth.forbidden',
      'a learner applies no class list',
    );
    const pre = data(await run('integ.lti_apply_members', { tenantId, classId, dryRun: true }, taniaId));
    const absent = pre.left?.length ?? 0;
    ok(
      pre.status === 'preview' &&
        pre.joined.length === 0 &&
        pre.same === 2 &&
        pre.waiting === 3 &&
        absent > 0 &&
        !pre.left.some(x => x.personId === lenaId || x.personId === taniaId),
      'the plan: Lena and Tania the same, three who have not launched wait, the linked people the platform no longer lists leave',
    );
    ok(
      pre.kept.length === pre.same && [lenaId, taniaId].every(id => pre.kept.some(x => x.personId === id)),
      'the plan names who stays (kept: Lena and Tania; review 2 S2-R2-17)',
    );
    lms.members = lms.members.map(m => (m.user_id === 'lena-1' ? { ...m, status: 'Inactive' } : m));
    const pre2 = data(await run('integ.lti_apply_members', { tenantId, classId, dryRun: true }, taniaId));
    ok(pre2.left.length === absent + 1 && pre2.left.some(x => x.personId === lenaId), 'inactive on the platform: Lena would leave');
    ok((await store.transact('o', tx => tx.lti.contextOfClass(tenantId, classId))).rosterLog.length === 0, 'a dry run is not logged');
    // phase-5 review S1-20: apply what was previewed, not what the platform says a moment later
    ok(/^[0-9a-f]{64}$/.test(pre.planDigest) && pre2.planDigest !== pre.planDigest, 'each preview carries its plan’s digest');
    const stale = await run('integ.lti_apply_members', { tenantId, classId, expectedPlan: pre.planDigest }, taniaId);
    ok(
      why(stale) === 'plan_changed' && stale.error.params.planDigest === pre2.planDigest && stale.error.params.left === absent + 1,
      'S1-20: the list moved since the preview — refused plan_changed with the new plan’s digest',
    );
    ok(
      (await store.transact('o', tx => tx.classroom.members(classId))).some(e => e.personId === lenaId && e.until === null) &&
        (await store.transact('o', tx => tx.lti.contextOfClass(tenantId, classId))).rosterLog.length === 0,
      'S1-20: nothing changed, and the refusal is no failed sync in the log',
    );
    const app = await run('integ.lti_apply_members', { tenantId, classId, expectedPlan: pre2.planDigest }, taniaId);
    ok(app.ok && data(app).status === 'applied' && data(app).left.length === absent + 1, 'applied (LtiRosterSynced)');
    const members = await store.transact('o', tx => tx.classroom.members(classId));
    ok(!members.some(e => e.personId === lenaId && e.until === null), 'Lena’s enrolment ended');
    lms.members = lms.members.map(m => (m.user_id === 'lena-1' ? { ...m, status: 'Active' } : m));
    const back = data(await run('integ.lti_apply_members', { tenantId, classId }, taniaId));
    ok(back.joined.length === 1 && back.joined[0].personId === lenaId && back.joined[0].role === 'learner', 'active again: Lena joins');
    ok(why(await run('integ.set_lti_roster_sync', { tenantId, classId, on: true }, lenaId)) !== 'ok', 'a learner sets nothing');
    const on = await run('integ.set_lti_roster_sync', { tenantId, classId, on: true }, taniaId);
    ok(on.ok && data(on).rosterSync === true, 'the class list follows the platform (LtiRosterSyncSet)');
    const st = data(await run('integ.lti_class_status', { tenantId, classId }, taniaId));
    ok(
      st.linked &&
        st.rosterSync &&
        st.roster &&
        st.grades &&
        st.rosterLog.length === 2 &&
        st.rosterLog[0].joined === 1 &&
        st.rosterLog[1].left === absent + 1 &&
        st.rosterLog[0].trigger === 'manual',
      'the class’s status: services, the setting, the log newest first',
    );
    ok(
      st.lineItems.length === 2 && st.scores.some(x => x.learnerId === lenaId && x.status === 'failed' && x.httpStatus === 400),
      'its gradebook columns and the latest grade of each learner (failed with the platform’s answer)',
    );
    ok(code(await run('integ.lti_class_status', { tenantId, classId }, lenaId)) === 'auth.forbidden', 'a learner reads no status');
    const due = memoryLtiRosterDue(store.db);
    ok((await syncDueLtiRosters({ ...ltiDeps }, due)) === 0, 'synced just now: not due');
    now += 86_400_000 + 1;
    ok((await syncDueLtiRosters({ ...ltiDeps }, due)) === 1, 'a day later the worker syncs it');
    const st2 = data(await run('integ.lti_class_status', { tenantId, classId }, taniaId));
    ok(st2.rosterLog[0].trigger === 'auto' && st2.rosterLog.length === 3, 'logged as automatic');
    const pl = await run('integ.list_lti_platforms', { tenantId }, 'o');
    const h = data(pl).platforms?.[0]?.health;
    ok(
      pl.ok &&
        h &&
        h.courses === 1 &&
        h.rosterSyncing === 1 &&
        h.lineItems === 2 &&
        h.failed >= 1 &&
        h.lastRosterAt &&
        data(pl).platforms[0].registrarActive === true,
      'the platform’s health: courses, class lists, columns, grades',
    );
    ok(code(await run('integ.list_lti_platforms', { tenantId }, taniaId)) === 'auth.forbidden', 'a teacher reads no platform list');
    // review 2 S1-R2-09: an instructor the platform lists as a learner now stops teaching the class at the next sync
    const shortId = (await store.transact('o', tx => tx.lti.user(platform.platformId, 'short-1')))?.personId;
    const listed = role => [
      ...lms.members.filter(m => m.user_id !== 'short-1'),
      { user_id: 'short-1', status: 'Active', roles: [`http://purl.imsglobal.org/vocab/lis/v2/membership#${role}`] },
    ];
    lms.members = listed('Instructor');
    await run('integ.lti_apply_members', { tenantId, classId }, taniaId);
    const teaching = async () =>
      (await store.transact('o', tx => tx.classroom.members(classId))).filter(e => e.personId === shortId && e.until === null).map(e => e.role);
    ok(shortId && (await teaching()).join() === 'teacher', 'S1-R2-09: listed as an instructor: a teacher of the class');
    lms.members = listed('Learner');
    const demote = data(await run('integ.lti_apply_members', { tenantId, classId, dryRun: true }, taniaId));
    ok(
      demote.left.some(x => x.personId === shortId && x.role === 'teacher') &&
        demote.joined.some(x => x.personId === shortId && x.role === 'learner'),
      'S1-R2-09: listed as a learner: the plan ends the teacher enrolment and enrols a learner',
    );
    await run('integ.lti_apply_members', { tenantId, classId, expectedPlan: demote.planDigest }, taniaId);
    ok((await teaching()).join() === 'learner', 'S1-R2-09: applied: they learn in the class, and teach it no more');
    // review 2 S1-R2-14: a service the platform no longer offers the course goes with a teacher's launch that lacks it; a
    // learner's launch that lacks it changes nothing (a platform may give learners fewer)
    const instructor = c => ({ ...c, [C.roles]: ['http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor'] });
    const noNrps = edit => c => (delete c[C.nrpsService], edit(c));
    const services = async () => {
      const st = data(await run('integ.lti_class_status', { tenantId, classId }, taniaId));
      return [st.roster, st.grades];
    };
    await roleOf(noNrps(c => c), 'lena-1');
    ok((await services()).join() === 'true,true', 'S1-R2-14: a learner’s launch without the class-list service changes nothing');
    await roleOf(noNrps(instructor), 'tania-1');
    ok((await services()).join() === 'false,true', 'S1-R2-14: a teacher’s launch without it: the course’s class-list service is gone');
    await roleOf(instructor, 'tania-1');
    ok((await services()).join() === 'true,true', 'S1-R2-14: offered again, it is back');
  }

  /* 8 · the switch ───────────────────────────────────────────────────────────────────────────────────────────────── */
  await run('org.set_feature', { tenantId, feature: 'lti', enabled: false }, 'o');
  ok(code(await run('integ.lti_members', { tenantId, classId }, taniaId)) !== 'ok', 'switched off: no LTI operation');
  ok(rule((await login()).res) === 'no_platform', 'switched off: no login');
  const queued = await deliverLtiScores(worker);
  ok(queued.sent + queued.retried + queued.failed === 0, 'switched off: no score leaves');
  await run('org.set_feature', { tenantId, feature: 'lti', enabled: true }, 'o');
  ok((await login()).res.status === 302, 'on again');

  /* 9 · events, audit, words ─────────────────────────────────────────────────────────────────────────────────────── */
  const ops = [
    'integ.register_lti_platform',
    'integ.lti_launch',
    'integ.lti_deep_link',
    'integ.lti_post_score',
    'integ.lti_apply_members',
    'integ.set_lti_roster_sync',
  ];
  ok(
    ops.every(op => emitted.get(op) > 0),
    'every command emitted an event: ' + ops.filter(op => !emitted.get(op)).join(', '),
  );
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/contracts/events/catalog.json'), 'utf8')).events;
  const named = [...new Set(ops.flatMap(op => catalog.filter(e => e.from.includes(op)).map(e => e.type)))];
  const evs = await all();
  ok(named.length === 6 && named.every(type => evs.some(e => e.type === type)), 'each of their events in the catalogue was emitted');
  {
    const Ajv2020 = require(path.join(ROOT, 'node_modules/ajv/dist/2020.js')).default;
    const ajv = new Ajv2020({ strict: true });
    const mine = catalog.filter(e => named.includes(e.type));
    ok(
      mine.every(e => e.schema.required?.length && e.privacy === 'ids_only'),
      'their schemas name the fields of their data (ids only)',
    );
    const checks = new Map(mine.map(e => [e.type, ajv.compile(e.schema)]));
    const badEv = evs.filter(e => checks.has(e.type) && !checks.get(e.type)(e.data));
    ok(!badEv.length, 'every event emitted passes its schema: ' + badEv.map(e => `${e.type} ${JSON.stringify(e.data)}`).join('; '));
  }
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 5000 }));
  ok(
    ops.every(op => audit.some(r => r.action === op && r.outcome === 'ok')),
    'every change is audited',
  );
  const kept = JSON.stringify([evs, audit]);
  ok(![lena.token, dlo.jwt, 'lena@mail.example.test'].some(x => kept.includes(x)), 'no token, JWT or address in an event or the audit');
  {
    const keysOf = o => Object.keys(o).sort().join();
    const needed = [...LAUNCH_RULES.map(r => `inst.lti.launch.${r}`), ...LTI_RULES.map(r => `inst.lti.problem.${r}`)];
    ok(
      needed.every(k => typeof words.en[k] === 'string'),
      'every refusal has its words: ' + needed.filter(k => !words.en[k]).join(', '),
    );
    ok(
      ['el', 'ru', 'de', 'fr'].every(l => keysOf(words[l]) === keysOf(words.en)),
      'the same words in all five languages',
    );
  }

  /* 8b · the client-side OIDC login (lti_storage_target) when the iframe gets no cookie back (review 1 S1-04) ──────── */
  {
    const g = await login({ lti_storage_target: '_parent' });
    const html = await g.res.text();
    const go = JSON.parse(/var go=("[^"]*")/.exec(html)?.[1] ?? '""');
    const value = JSON.parse(/value:("[^"]*")/.exec(html)?.[1] ?? '""');
    const origin = JSON.parse(/var o=("[^"]*")/.exec(html)?.[1] ?? '""');
    const u = go ? new URL(go) : null;
    ok(
      g.res.status === 200 &&
        html.includes("subject:'lti.put_data'") &&
        origin === new URL(AUTH_URL).origin &&
        u?.origin + u?.pathname === AUTH_URL &&
        value.length > 20 &&
        /Partitioned/.test(g.res.headers.get('set-cookie') ?? '') &&
        /script-src 'nonce-/.test(g.res.headers.get('content-security-policy') ?? ''),
      'S1-04: with lti_storage_target the login keeps the binding in the platform’s frame (to its auth origin only), then goes on',
    );
    const state = u?.searchParams.get('state');
    const token = sign(claimsFor(u?.searchParams.get('nonce'), { sub: 'store-1' }));
    const first = await post(g, { id_token: token, state }, { cookie: null });
    const page1 = await first.text();
    ok(
      first.status === 200 &&
        page1.includes("subject:'lti.get_data'") &&
        page1.includes('name="lti_storage_value"') &&
        (first.headers.get('content-security-policy') ?? '').includes(`form-action ${new URL(LAUNCH).origin}`),
      'S1-04: no cookie came back: a page reads the binding from the platform’s storage and posts the launch again',
    );
    const wrong = await post(g, { id_token: token, state, lti_storage_value: 'x'.repeat(32) }, { cookie: null });
    ok(rule(wrong) === 'browser', 'S1-04: a binding that is not the login’s is refused (browser)');
    const none = await post(g, { id_token: token, state, lti_storage_value: '' }, { cookie: null });
    ok(rule(none) === 'browser', 'S1-04: the platform kept nothing: refused (browser), no loop');
    const okRes = await post(g, { id_token: token, state, lti_storage_value: value }, { cookie: null });
    ok(
      okRes.status === 303 && (okRes.headers.get('location') ?? '').includes('#/lti?'),
      'S1-04: the binding from the platform’s storage: launched',
    );
    const g2 = await login();
    const t2 = sign(claimsFor(g2.nonce, { sub: 'store-2' }));
    ok(
      rule(await post(g2, { id_token: t2, state: g2.state }, { cookie: null })) === 'browser',
      'without lti_storage_target and no cookie: refused (browser)',
    );
  }

  // every event the gate's commands wrote is a catalogue type in a valid CloudEvents envelope, so its consumers and
  // webhooks match it (phase-5 review 2 S1-R2-07)
  {
    const { EVENT_CATALOG, checkEnvelope } = await src('contracts/events/cloudevents.ts');
    const known = new Set(EVENT_CATALOG.map(e => e.type));
    const events = outbox.rows().map(r => r.event);
    const bad = events.filter(e => !known.has(e.type) || checkEnvelope(e).length);
    ok(
      events.length > 0 && !bad.length,
      `S1-R2-07: every event in the outbox (${events.length}) is a catalogue type in a valid envelope` +
        (bad.length ? `: ${[...new Set(bad.map(e => `${e.type} ${e.source} [${checkEnvelope(e).join(',')}]`))].join('; ')}` : ''),
    );
  }

  /* 9 · postgres: a lecture hall's first launches into a new course at once (review 1 S1-03) ───────────────────────── */
  const pgUrl = process.env.NOEMA_TEST_DATABASE_URL;
  if (pgUrl) {
    const { pgClient } = await src('adapters/postgres/client.ts');
    const { pgTenancyTx } = await src('adapters/postgres/tenancy.ts');
    const db = pgClient(pgUrl, { application: 'noema-gate' });
    const admin = pgClient(process.env.NOEMA_TEST_ADMIN_URL ?? pgUrl, { application: 'noema-gate-admin' });
    const pg = pgTenancyTx(db, outbox);
    const TP = 'tn_ltirace1';
    const T0 = Date.now();
    try {
      await admin.query(`delete from inst.tenants where id = '${TP}'`);
      await pg('o', tx =>
        tx.tenancy.createTenant(
          {
            id: TP,
            kind: 'university',
            name: 'Race',
            country: 'GR',
            status: 'active',
            enabled: true,
            maxMembers: 100,
            structure: 'units',
            createdBy: 'o',
            createdAt: T0,
            updatedAt: T0,
            revision: 1,
          },
          { tenantId: TP, personId: 'o', roles: ['owner', 'admin'], status: 'active', createdAt: T0, updatedAt: T0 },
        ),
      );
      const people = Array.from({ length: 8 }, (_, i) => `lr${i}`);
      for (const p of people)
        await pg('o', tx =>
          tx.tenancy.addMembership({ tenantId: TP, personId: p, roles: ['learner'], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      const plat = {
        id: 'lp_ltirace1',
        tenantId: TP,
        issuer: 'https://race.example.test',
        clientId: 'race',
        authLoginUrl: 'https://race.example.test/a',
        authTokenUrl: 'https://race.example.test/t',
        jwksUrl: 'https://race.example.test/j',
        tokenAudience: null,
        registeredBy: 'o',
        status: 'active',
        revision: 1,
        createdAt: T0,
        updatedAt: T0,
      };
      await pg('o', tx => tx.lti.savePlatform(plat, 0));
      const factsOf = p => ({
        issuer: plat.issuer,
        clientId: plat.clientId,
        messageType: LTI.message.resourceLink,
        deploymentId: 'dep-1',
        sub: `sub-${p}`,
        role: 'learner',
        roles: [],
        name: null,
        email: null,
        locale: null,
        context: { id: 'course-new', title: 'New course' },
        resourceLinkId: 'rl-1',
        targetLinkUri: LAUNCH,
        target: null,
        ags: null,
        nrps: null,
        deepLinking: null,
        returnUrl: null,
      });
      // every learner launches, and the first one twice (a double click: two nonces)
      const launches = [...people.map((p, i) => [p, `ll_race${String(i).padStart(4, '0')}`]), [people[0], 'll_racedbl1']];
      for (const [p, id] of launches)
        await pg('o', tx =>
          tx.lti.addLaunch({
            id,
            tenantId: TP,
            platformId: plat.id,
            nonce: `nonce-${id}-xxxxxxxxxxxx`,
            personId: p,
            facts: factsOf(p),
            createdAt: T0,
            expiresAt: T0 + 600_000,
            usedAt: null,
            classId: null,
            answeredAt: null,
          }),
        );
      const pgBus = createOperationBus({ registry: defaultRegistry(), clock: { now: () => T0 + 1000 }, newId: () => `op${++n}` });
      handleLtiOperations(pgBus, { ...ltiDeps, transact: pg, now: () => T0 + 1000 });
      const results = await Promise.all(launches.map(([p, id]) => pgBus.call('integ.lti_launch', { tenantId: TP, launchId: id }, who(p))));
      const classes = new Set(results.filter(r => r.ok).map(r => r.value.data.classId));
      const spaces = await admin.query(`select count(*)::int as n from inst.class_spaces where tenant_id = '${TP}'`);
      const running = await admin.query(
        `select person_id, count(*)::int as n from inst.enrolments where tenant_id = '${TP}' and until_ms is null group by person_id`,
      );
      ok(
        results.every(r => r.ok) && classes.size === 1 && spaces[0]?.n === 1,
        `S1-03 postgres: nine launches at once into a new course make one class (${classes.size} classes answered, ${spaces[0]?.n} made)`,
      );
      ok(
        running.length === people.length && running.every(r => r.n === 1),
        `S1-03 postgres: every learner is enrolled once, the double click too (${JSON.stringify(running)})`,
      );
      // a sync's log entry beside a launch's services: neither is lost
      await Promise.all([
        pg('o', tx =>
          tx.lti.logRoster(
            plat.id,
            'course-new',
            { at: T0 + 5, trigger: 'manual', joined: 0, left: 0, same: 8, waiting: 0, error: null },
            T0 + 5,
          ),
        ),
        pg('o', tx => tx.lti.updateContext(plat.id, 'course-new', { rosterSync: true, updatedAt: T0 + 5 })),
        pg('o', tx => tx.lti.updateContext(plat.id, 'course-new', { membershipsUrl: 'https://race.example.test/nrps', updatedAt: T0 + 5 })),
      ]);
      const c = await pg('o', tx => tx.lti.context(plat.id, 'course-new'));
      ok(
        c?.rosterLog.length === 1 && c.rosterSync === true && c.membershipsUrl === 'https://race.example.test/nrps',
        'S1-03 postgres: a toggle, a log entry and a launch’s services together all stay',
      );
      // tests/rls_isolation.py runs this gate on its PostgreSQL and asks for this line (phase-5 review 2 S1-R2-13)
      console.log('  postgres race: ran');
    } finally {
      await admin.query(`delete from inst.tenants where id = '${TP}'`).catch(() => undefined);
      await db.end();
      await admin.end();
    }
  } else console.log('  (postgres race skipped: no NOEMA_TEST_DATABASE_URL)');

  console.log(`lti_conformance: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});

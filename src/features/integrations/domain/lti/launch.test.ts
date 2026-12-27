/* The LTI launch's anti-corruption layer (plan U1-LTI, docs/adr/092): the login's parameters and the authorisation
   request, the id_token's claims as LaunchFacts (or the first rule they break), the role a launch's roles give, the
   login's state; the tool's own messages: the deep-linking response, an AGS score, the retries. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { LTI, roleOfLti, type LtiPlatform } from '../../../../contracts/lti.ts';
import { authRedirect, httpsUrl, launchFacts, loginRequest, readState, stateClaims } from './launch.ts';
import { agsScore, deepLinkResponse, RETURN_CLAIM, retryAt } from './messages.ts';

const NOW = Date.UTC(2027, 0, 4, 9);
const P: LtiPlatform = {
  id: 'lp_moodle01',
  tenantId: 'tn_lyceum1',
  issuer: 'https://lms.example.test',
  clientId: 'client-1',
  authLoginUrl: 'https://lms.example.test/auth?x=1',
  authTokenUrl: 'https://lms.example.test/token',
  jwksUrl: 'https://lms.example.test/jwks',
  tokenAudience: null,
  registeredBy: 'o',
  status: 'active',
  revision: 1,
  createdAt: NOW,
  updatedAt: NOW,
};
const C = LTI.claim;
const claims = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  iss: P.issuer,
  aud: P.clientId,
  sub: 'u-1',
  iat: NOW / 1000,
  exp: NOW / 1000 + 300,
  nonce: 'n-0123456789abcdef',
  [C.messageType]: LTI.message.resourceLink,
  [C.version]: '1.3.0',
  [C.deploymentId]: 'dep-1',
  [C.targetLinkUri]: 'https://api.example.test/lti/v1/launch',
  [C.resourceLink]: { id: 'rl-1' },
  [C.roles]: ['http://purl.imsglobal.org/vocab/lis/v2/membership#Learner'],
  ...over,
});
const check = (c: Record<string, unknown>) =>
  launchFacts({ claims: c, platform: P, deploymentIds: ['dep-1'], nonce: 'n-0123456789abcdef', now: NOW });

describe('the login', () => {
  test('iss, login_hint and target_link_uri are required; the hints are passed on', () => {
    assert.equal(loginRequest(new URLSearchParams({ iss: 'x', login_hint: 'h' })), null);
    const r = loginRequest(new URLSearchParams({ iss: P.issuer, login_hint: 'h', target_link_uri: 't', lti_message_hint: 'm' }));
    assert.ok(r);
    assert.equal(r.clientId, null);
    const u = new URL(authRedirect(P, r, 'https://api.example.test/lti/v1/launch', 'S', 'N'));
    assert.equal(u.searchParams.get('x'), '1', 'the platform’s own query is kept');
    for (const [k, v] of [
      ['scope', 'openid'],
      ['response_type', 'id_token'],
      ['response_mode', 'form_post'],
      ['prompt', 'none'],
      ['client_id', 'client-1'],
      ['login_hint', 'h'],
      ['lti_message_hint', 'm'],
      ['state', 'S'],
      ['nonce', 'N'],
    ])
      assert.equal(u.searchParams.get(k ?? ''), v);
  });
  test('https only for the platform’s addresses', () => {
    assert.equal(httpsUrl('http://x.test/'), null);
    assert.equal(httpsUrl('https://u:p@x.test/'), null);
    assert.equal(httpsUrl('https://x.test/a'), 'https://x.test/a');
  });
});

describe('the id_token’s claims', () => {
  test('a valid resource link launch', () => {
    const r = check(
      claims({ [C.context]: { id: 'c-1', title: '  Algebra   1 ' }, email: 'Lena@Mail.test', [C.custom]: { noema_target: 'class' } }),
    );
    assert.ok(r.ok);
    assert.equal(r.value.role, 'learner');
    assert.deepEqual(r.value.context, { id: 'c-1', title: 'Algebra 1' });
    assert.equal(r.value.email, 'lena@mail.test');
    assert.equal(r.value.target, 'class');
  });
  test('each broken claim has its rule', () => {
    const rule = (c: Record<string, unknown>): string => {
      const r = check(c);
      return r.ok ? 'ok' : r.rule;
    };
    const del = (k: string) => Object.fromEntries(Object.entries(claims()).filter(([key]) => key !== k));
    assert.equal(rule(claims({ iss: 'x' })), 'issuer');
    assert.equal(rule(claims({ aud: 'x' })), 'audience');
    assert.equal(rule(claims({ aud: ['client-1', 'b'] })), 'azp');
    assert.equal(rule(claims({ aud: ['client-1', 'b'], azp: 'client-1' })), 'ok');
    assert.equal(rule(claims({ exp: NOW / 1000 - 120 })), 'expired');
    assert.equal(rule(claims({ iat: NOW / 1000 + 120 })), 'issued_at');
    assert.equal(rule(claims({ nonce: 'other' })), 'nonce');
    assert.equal(rule(del(C.messageType)), 'message_type');
    assert.equal(rule(claims({ [C.version]: '1.1' })), 'version');
    assert.equal(rule(del(C.deploymentId)), 'deployment');
    assert.equal(rule(del(C.roles)), 'roles');
    assert.equal(rule(claims({ [C.roles]: [] })), 'ok', 'no role is a valid launch');
    assert.equal(rule(del('sub')), 'user');
    assert.equal(rule(del(C.resourceLink)), 'resource_link');
    assert.equal(rule(del(C.targetLinkUri)), 'target_link_uri');
    assert.equal(rule(claims({ [C.messageType]: LTI.message.deepLinkingRequest })), 'deep_linking_settings');
  });
  test('a deep-linking request needs no resource link, and its settings', () => {
    const c = claims({
      [C.messageType]: LTI.message.deepLinkingRequest,
      [C.deepLinkingSettings]: {
        deep_link_return_url: 'https://lms.example.test/dl',
        accept_types: ['ltiResourceLink'],
        accept_multiple: false,
        data: 'd',
      },
    });
    const r = check(Object.fromEntries(Object.entries(c).filter(([k]) => k !== C.resourceLink)));
    assert.ok(r.ok);
    assert.deepEqual(r.value.deepLinking, {
      returnUrl: 'https://lms.example.test/dl',
      acceptTypes: ['ltiResourceLink'],
      acceptMultiple: false,
      data: 'd',
    });
  });
  test('roles: the context’s teaching roles teach, everything else learns', () => {
    assert.equal(roleOfLti(['Instructor']), 'teacher');
    assert.equal(roleOfLti(['http://purl.imsglobal.org/vocab/lis/v2/membership/Instructor#TeachingAssistant']), 'teacher');
    assert.equal(roleOfLti(['http://purl.imsglobal.org/vocab/lis/v2/institution/person#Administrator']), 'learner');
    assert.equal(roleOfLti(['http://example.test/x#Wizard']), 'learner');
    assert.equal(roleOfLti([]), 'learner');
  });
  test('S1-02: a mentor (Canvas’s observer, a parent), a content developer or an administrator of the context is no one in the class', () => {
    const M = 'http://purl.imsglobal.org/vocab/lis/v2/membership';
    assert.equal(roleOfLti([`${M}#Mentor`]), null);
    assert.equal(roleOfLti([`${M}/Mentor#Auditor`]), null);
    assert.equal(roleOfLti(['Mentor']), null);
    assert.equal(roleOfLti([`${M}#ContentDeveloper`]), null);
    assert.equal(roleOfLti([`${M}#Administrator`]), null);
    // the least privileged reading when the roles conflict
    assert.equal(roleOfLti([`${M}#Learner`, `${M}#Mentor`]), 'learner');
    assert.equal(roleOfLti([`${M}#Instructor`, `${M}#Learner`]), 'learner');
    assert.equal(roleOfLti([`${M}#Instructor`, `${M}#Mentor`]), 'teacher');
    assert.equal(roleOfLti(['TeachingAssistant']), 'teacher');
  });
});

describe('the login’s state', () => {
  test('back as it was, until it expires', () => {
    const s = {
      platformId: P.id,
      issuer: P.issuer,
      clientId: P.clientId,
      nonce: 'n',
      binding: 'b',
      cookie: 'c',
      storage: null,
      expiresAt: NOW + 600_000,
    };
    const c = stateClaims(s, NOW);
    assert.deepEqual(readState(c, NOW), { ok: true, value: s });
    assert.deepEqual(readState(c, NOW + 601_000), { ok: false, rule: 'state_expired' });
    assert.deepEqual(readState({ ...c, typ: 'x' }, NOW), { ok: false, rule: 'state' });
    assert.deepEqual(readState(null, NOW), { ok: false, rule: 'state' });
  });
});

describe('the tool’s messages', () => {
  test('the deep-linking response', () => {
    const r = check(
      Object.fromEntries(
        Object.entries(
          claims({
            [C.messageType]: LTI.message.deepLinkingRequest,
            [C.deepLinkingSettings]: { deep_link_return_url: 'https://lms.example.test/dl', accept_types: ['ltiResourceLink'], data: 'd' },
          }),
        ).filter(([k]) => k !== C.resourceLink),
      ),
    );
    assert.ok(r.ok);
    const m = deepLinkResponse({
      facts: r.value,
      items: [{ title: 'A', target: 'assignment:as_000001', lineItem: { label: 'A', scoreMaximum: 10, resourceId: 'as_000001' } }],
      launchUrl: 'https://api.example.test/lti/v1/launch',
      now: NOW,
      nonce: 'x',
    });
    assert.equal(m['iss'], 'client-1');
    assert.equal(m['aud'], P.issuer);
    assert.equal(m[C.messageType], LTI.message.deepLinkingResponse);
    assert.equal(m[C.deploymentId], 'dep-1');
    assert.equal(m[C.data], 'd');
    assert.equal(m[RETURN_CLAIM], 'https://lms.example.test/dl');
    assert.deepEqual(m[C.contentItems], [
      {
        type: 'ltiResourceLink',
        title: 'A',
        url: 'https://api.example.test/lti/v1/launch',
        custom: { noema_target: 'assignment:as_000001' },
        lineItem: { scoreMaximum: 10, label: 'A', resourceId: 'as_000001', tag: 'noema' },
      },
    ]);
  });
  test('an AGS score and the retries', () => {
    assert.deepEqual(agsScore({ userId: 'u', score: 8500, scoreMaximum: 20, at: NOW }), {
      userId: 'u',
      scoreGiven: 17,
      scoreMaximum: 20,
      timestamp: '2027-01-04T09:00:00.000Z',
    });
    assert.equal(agsScore({ userId: 'u', score: 12_000, scoreMaximum: 10, at: NOW }).scoreGiven, 10);
    assert.equal(retryAt(1, NOW), NOW + 60_000);
    assert.equal(retryAt(8, NOW), null);
  });
});

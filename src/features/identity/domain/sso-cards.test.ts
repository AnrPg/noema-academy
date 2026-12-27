/* Children's cards and the checks of a sign-in connection (plan S1-SSO, docs/adr/079). */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { CHILD_LIMITS, CLASS_CODE_PATTERN, PICTURES, afterClassFailure, cardLock, cardRef } from '../../../contracts/sso.ts';
import { cardNameOf, cleanCardName, newClassCode, newPictures, newQrSecret, pictureNames, picturesOf } from './sso-cards.ts';
import { oidcChecks, passed, samlChecks, ssoDomain } from './sso-checks.ts';

let seed = 1;
const random = (n: number): Uint8Array => Uint8Array.from({ length: n }, () => (seed = (seed * 1103515245 + 12345) % 2147483648) % 256);

describe('cards', () => {
  test('a class code, a picture code of distinct pictures, a QR secret', () => {
    assert.match(newClassCode(random), new RegExp(CLASS_CODE_PATTERN));
    const p = newPictures(random, 4);
    assert.equal(p.length, 4);
    assert.ok(p.every(i => i >= 0 && i < PICTURES.length));
    assert.match(newQrSecret(random), /^[A-Za-z0-9_-]{22}$/);
    assert.deepEqual(picturesOf(pictureNames(p)), p);
    assert.equal(picturesOf(['apple', 'dragon', 'sun']), null);
  });

  test('a card names a first name and an initial', () => {
    assert.equal(cardNameOf('Lena', 'Kara'), 'Lena K.');
    assert.equal(cardNameOf('Lena', ''), 'Lena');
    assert.equal(cardNameOf('', ''), null);
    assert.equal(cleanCardName('  Lena   K. '), 'Lena K.');
    assert.equal(cleanCardName('   '), null);
  });

  test('a card’s reference changes with its version', () => {
    assert.match(cardRef('p', 1), /^[0-9a-f]{16}$/);
    assert.notEqual(cardRef('p', 1), cardRef('p', 2));
  });

  test('a card locks for 15 minutes, twice as long each lock in a row; the page pauses only on many clients’ tries (S1-R2-03)', () => {
    assert.deepEqual(cardLock(0, 0), { failures: 1, lockedUntil: CHILD_LIMITS.lockMs });
    assert.deepEqual(cardLock(1, 0), { failures: 2, lockedUntil: 2 * CHILD_LIMITS.lockMs });
    assert.equal(cardLock(30, 0).lockedUntil, CHILD_LIMITS.maxLockMs, 'at most a day');
    let c = { failures: 0, windowStart: 0, pausedUntil: null as number | null };
    for (let i = 0; i < CHILD_LIMITS.classFailures; i++) c = afterClassFailure(c, 1, 1);
    assert.equal(c.pausedUntil, null, 'one client never pauses the page');
    c = afterClassFailure(c, CHILD_LIMITS.pageClients, 2);
    assert.ok(c.pausedUntil !== null, 'many tries from many clients do');
    assert.equal(afterClassFailure({ failures: 29, windowStart: 0 }, 9, CHILD_LIMITS.classWindowMs).failures, 1, 'a new window');
  });
});

describe('checks', () => {
  test('a domain is a host name, never a public mail service', () => {
    assert.equal(ssoDomain('School.Example.org.'), 'school.example.org');
    assert.equal(ssoDomain('gmail.com'), 'public');
    assert.equal(ssoDomain('not a domain'), null);
  });

  test('SAML metadata: reachable, entity, https sign-in; OIDC: issuer and endpoints', () => {
    assert.deepEqual(samlChecks(null, 0), [{ code: 'metadata_reachable', status: 'failed' }]);
    const xml =
      '<EntityDescriptor entityID="https://idp.example.org"><SingleSignOnService Location="http://idp.example.org/sso"/></EntityDescriptor>';
    const s = samlChecks(xml, 0);
    assert.equal(s.find(c => c.code === 'entity_id')?.status, 'ok');
    assert.equal(s.find(c => c.code === 'sso_url_https')?.status, 'failed');
    assert.equal(passed(s), false);
    const doc = {
      issuer: 'https://id.example.org',
      authorization_endpoint: 'https://id.example.org/a',
      token_endpoint: 'https://id.example.org/t',
      jwks_uri: 'https://id.example.org/k',
    };
    assert.equal(passed(oidcChecks(doc, 'https://id.example.org')), true);
    assert.equal(passed(oidcChecks({ ...doc, issuer: 'https://other' }, 'https://id.example.org')), false);
  });
});

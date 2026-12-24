/// <reference types="node" />
/** The TurnCredentials contract (src/ports/contract/turn.contract.ts, review R22) for the TURN REST adapter, with the
    password computed apart by node:crypto, itself checked against RFC 2202's HMAC-SHA1 test case 2. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { turnRest } from '../adapters/turn/rest.ts';
import { turnContract } from '../ports/contract/turn.contract.ts';

const SECRET = 'test-only-turn-key-'.padEnd(40, 't');
const hmacSha1 = (key: string, text: string): string => createHmac('sha1', key).update(text).digest('base64');

test('the password apart: RFC 2202 test case 2 (HMAC-SHA1 of "what do ya want for nothing?" with "Jefe")', () => {
  assert.equal(
    Buffer.from(hmacSha1('Jefe', 'what do ya want for nothing?'), 'base64').toString('hex'),
    'effcdf6ae5eb2fa2d27416d5f184df9c259a7c79',
  );
});

turnContract('rest (coturn use-auth-secret)', () => ({
  turn: turnRest({ secret: SECRET, urls: ['turn:turn.example.org:3478?transport=udp', 'stun:turn.example.org:3478'] }),
  credential: u => hmacSha1(SECRET, u),
}));

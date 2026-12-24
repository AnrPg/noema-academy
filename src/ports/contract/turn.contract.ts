/// <reference types="node" />
/**
 * The TurnCredentials contract (src/ports/turn.ts; docs/adr/072 "Phase 4c", review R22): the TURN REST scheme as coturn's
 * use-auth-secret checks it. `make()` gives the adapter and `credential(username)`, the scheme's password computed apart
 * (base64 HMAC-SHA1 of the secret and the username; its RFC 2202 vector is checked in src/composition/turn-contract.test.ts).
 * Adapter: src/adapters/turn/rest.ts.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { TurnCredentials } from '../turn.ts';

export interface TurnHarness {
  readonly turn: TurnCredentials;
  readonly credential: (username: string) => string;
}

const UNTIL = Date.UTC(2026, 11, 24, 12, 0, 30, 750);

export function turnContract(name: string, make: () => TurnHarness): void {
  describe(`TurnCredentials contract: ${name}`, () => {
    test('a TURN server with "<expiry seconds>:<label>" and the HMAC-SHA1 password; relay only', () => {
      const h = make();
      const ice = h.turn.mint('b0123456789abcdef', UNTIL);
      assert.equal(ice.iceTransportPolicy, 'relay');
      assert.equal(ice.expiresAt, Math.floor(UNTIL / 1000) * 1000, 'whole seconds');
      const turn = ice.iceServers.find(s => s.urls.some(u => /^turns?:/.test(u)));
      assert.ok(turn?.username && turn.credential, 'a TURN server with its credentials');
      assert.equal(turn.username, `${String(Math.floor(UNTIL / 1000))}:b0123456789abcdef`);
      assert.equal(turn.credential, h.credential(turn.username));
      for (const s of ice.iceServers)
        assert.ok(
          s.urls.every(u => /^(?:turns?|stun):/.test(u)),
          'only turn:, turns: and stun: URLs',
        );
    });

    test('the same label and time give the same username (coturn counts its quota per username); the label is cleaned', () => {
      const h = make();
      const a = h.turn.mint('b01', UNTIL).iceServers.find(s => s.username);
      const b = h.turn.mint('b01', UNTIL + 200).iceServers.find(s => s.username);
      assert.equal(a?.username, b?.username);
      assert.equal(a?.credential, b?.credential);
      const odd = h.turn.mint('a:b c/d', UNTIL).iceServers.find(s => s.username);
      assert.match(odd?.username ?? '', /^\d+:[A-Za-z0-9_-]+$/, 'no second colon, no space: ' + String(odd?.username));
    });
  });
}

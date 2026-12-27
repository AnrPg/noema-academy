import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLIENT_PEER_HEADER, clientAddress, proxyHopsOf } from './client-address.ts';

test('the client is the peer, or the address the outermost trusted proxy saw (phase-4 review S1-11)', () => {
  const h = (peer: string | null, xff: string | null): Headers => {
    const x = new Headers();
    if (peer !== null) x.set(CLIENT_PEER_HEADER, peer);
    if (xff !== null) x.set('x-forwarded-for', xff);
    return x;
  };
  assert.equal(clientAddress(h('10.0.0.5', '1.2.3.4'), 0), '10.0.0.5', 'no proxy trusted: what the client wrote counts for nothing');
  assert.equal(clientAddress(h('10.0.0.5', 'forged, 203.0.113.7'), 1), '203.0.113.7', 'one proxy: the entry it appended');
  assert.equal(clientAddress(h('10.0.0.5', 'forged, 203.0.113.7, 10.1.1.1'), 2), '203.0.113.7', 'two proxies');
  assert.equal(clientAddress(h('10.0.0.5', null), 1), '10.0.0.5', 'nothing forwarded: the peer');
  assert.equal(clientAddress(h(null, null), 0), 'unknown');
  assert.deepEqual(['', '0', '2', '11', 'x', ' 3 '].map(proxyHopsOf), [0, 0, 2, 0, 0, 3]);
});

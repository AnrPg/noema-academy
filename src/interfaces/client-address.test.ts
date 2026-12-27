import assert from 'node:assert/strict';
import { test } from 'node:test';
import { behindUndeclaredProxy, CLIENT_PEER_HEADER, clientAddress, clientKey, proxyHopsOf } from './client-address.ts';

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
  assert.deepEqual(['', '0', '2', '11', 'x', ' 3 '].map(proxyHopsOf), [null, 0, 2, null, null, 3]);
});

test('S1-R2-02: NOEMA_PROXY_HOPS unset behind a proxy: the entry the nearest proxy appended, never the proxy itself; said', () => {
  const h = (xff: string | null): Headers => {
    const x = new Headers({ [CLIENT_PEER_HEADER]: '10.0.0.5' });
    if (xff !== null) x.set('x-forwarded-for', xff);
    return x;
  };
  assert.equal(clientAddress(h('203.0.113.7'), null), '203.0.113.7', 'behind the ingress: each client is its own');
  assert.equal(clientAddress(h('forged, 203.0.113.7'), null), '203.0.113.7', 'what the client wrote stays to the left');
  assert.equal(clientAddress(h(null), null), '10.0.0.5', 'nothing forwarded: the peer');
  assert.equal(behindUndeclaredProxy(h('203.0.113.7'), null), true);
  assert.equal(behindUndeclaredProxy(h('203.0.113.7'), 1), false, 'declared');
  assert.equal(behindUndeclaredProxy(h(null), null), false);
});

test('S1-R2-02, S1-R2-03: a client is counted by its IPv4 address or its IPv6 /64', () => {
  assert.equal(clientKey('203.0.113.7'), '203.0.113.7');
  assert.equal(clientKey('::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(clientKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), '2001:db8:1:2::/64');
  assert.equal(clientKey('2001:db8:1:2::1'), '2001:db8:1:2::/64', 'any address of the same network is the same client');
  assert.equal(clientKey('[2001:0db8:0001:0002::ffff]'), '2001:db8:1:2::/64');
  assert.equal(clientKey('2001:db8::7'), '2001:db8:0:0::/64');
  assert.equal(clientKey('::1'), '0:0:0:0::/64');
  assert.equal(clientKey('unknown'), 'unknown');
});

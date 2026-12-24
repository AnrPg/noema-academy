/// <reference types="node" />
/** The server's fetch for tools: public addresses only, pinned to the address it checked, https only, no IP literal. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pinnedFetch } from './pinned-fetch.ts';

const init = { method: 'GET', headers: { authorization: 'Bearer t' } };

test('pinnedFetch: connects to the address it checked, with the name for TLS', async () => {
  const seen: string[] = [];
  const f = pinnedFetch({
    resolve: h => Promise.resolve(h === 'dbc-1.cloud.databricks.com' ? ['52.1.2.3', '52.1.2.4'] : []),
    send: (u, address) => {
      seen.push(`${u.hostname} ${address}`);
      return Promise.resolve({ status: 200, body: '{}' });
    },
  });
  const r = await f('https://dbc-1.cloud.databricks.com/api/2.0/sql/warehouses', init);
  assert.equal(r.status, 200);
  assert.deepEqual(seen, ['dbc-1.cloud.databricks.com 52.1.2.3']);
});

test('pinnedFetch: a name with any private address, an IP literal, http or another port is refused before any request', async () => {
  let sent = 0;
  const f = pinnedFetch({
    resolve: h =>
      Promise.resolve(
        h === 'rebind.cloud.databricks.com'
          ? ['52.1.2.3', '169.254.169.254']
          : h === 'six.cloud.databricks.com'
            ? ['fd00::1']
            : ['52.1.2.3'],
      ),
    send: () => {
      sent++;
      return Promise.resolve({ status: 200, body: '{}' });
    },
  });
  for (const u of [
    'https://rebind.cloud.databricks.com/x',
    'https://six.cloud.databricks.com/x',
    'https://169.254.169.254/latest/meta-data',
    'https://[::1]/x',
    'http://dbc-1.cloud.databricks.com/x',
    'https://dbc-1.cloud.databricks.com:8443/x',
    'https://user:pw@dbc-1.cloud.databricks.com/x',
  ])
    await assert.rejects(f(u, init), u);
  assert.equal(sent, 0);
});

test('isSpecialAddress: every spelling of a special-purpose address is refused (T16); public ones pass', async () => {
  const { isSpecialAddress, addressBytes } = await import('./addresses.ts');
  for (const bad of [
    '127.0.0.1',
    '10.1.2.3',
    '100.64.0.1',
    '100.127.255.255',
    '169.254.169.254',
    '172.31.0.1',
    '192.0.0.8',
    '192.0.2.1',
    '192.88.99.1',
    '192.168.1.1',
    '198.18.0.1',
    '198.19.255.1',
    '198.51.100.7',
    '203.0.113.9',
    '224.0.0.1',
    '239.1.1.1',
    '240.0.0.1',
    '255.255.255.255',
    '0.0.0.0',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:a9fe:a9fe',
    '::127.0.0.1',
    '::a9fe:a9fe',
    '64:ff9b::a9fe:a9fe',
    '64:ff9b:1::1',
    '100::1',
    '2001::1',
    '2001:0:4136:e378:8000:63bf:3fff:fdd2',
    '2001:db8::1',
    '2002:7f00:1::',
    '2002:a9fe:a9fe::1',
    '3fff::1',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'fec0::1',
    'ff02::1',
    '[::1]',
    'not-an-address',
    '1.2.3',
    '1::2::3',
    'fe80::1%eth0',
  ])
    assert.ok(isSpecialAddress(bad), bad);
  for (const good of ['52.1.2.3', '8.8.8.8', '100.63.255.255', '100.128.0.1', '198.20.0.1', '2600:1f18::1', '2a00:1450:4001::200e'])
    assert.ok(!isSpecialAddress(good), good);
  assert.deepEqual([...(addressBytes('::ffff:1.2.3.4') ?? [])].slice(10), [255, 255, 1, 2, 3, 4]);
});

test('pinnedFetch: an address that cannot be reached gives way to the next checked one; another error does not', async () => {
  const seen: string[] = [];
  const f = pinnedFetch({
    resolve: () => Promise.resolve(['2600:1f18::1', '52.1.2.3']),
    send: (_u, address) => {
      seen.push(address);
      if (address.includes(':')) return Promise.reject(Object.assign(new Error('unreachable'), { code: 'ENETUNREACH' }));
      return Promise.resolve({ status: 200, body: '{}' });
    },
  });
  assert.equal((await f('https://dbc-1.cloud.databricks.com/x', init)).status, 200);
  assert.deepEqual(seen, ['2600:1f18::1', '52.1.2.3']);
  const tls = pinnedFetch({
    resolve: () => Promise.resolve(['52.1.2.3', '52.1.2.4']),
    send: () => Promise.reject(Object.assign(new Error('bad cert'), { code: 'ERR_TLS_CERT_ALTNAME_INVALID' })),
  });
  await assert.rejects(tls('https://dbc-1.cloud.databricks.com/x', init), /bad cert/);
  const mixed = pinnedFetch({
    resolve: () => Promise.resolve(['52.1.2.3', '2002:a9fe:a9fe::1']),
    send: () => Promise.resolve({ status: 200, body: '' }),
  });
  await assert.rejects(mixed('https://dbc-1.cloud.databricks.com/x', init), /private address/);
});

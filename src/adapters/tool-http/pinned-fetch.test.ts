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

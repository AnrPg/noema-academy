import { test } from 'node:test';
import assert from 'node:assert/strict';
import { httpLrsSender } from './http.ts';

test('an LRS batch: POST <endpoint>/statements with Basic and the version; refusals and failures become answers', async () => {
  const seen: { url: string; headers: Readonly<Record<string, string>>; body?: string }[] = [];
  const ok = httpLrsSender({
    fetch: (url, init) => {
      seen.push({ url, headers: init.headers, ...(init.body !== undefined ? { body: init.body } : {}) });
      return Promise.resolve({ status: 200, text: () => Promise.resolve('[]') });
    },
  });
  assert.deepEqual(await ok.send('https://lrs.example.org/xapi/', '2.0.0', 'k', 's', []), { status: 200 });
  assert.equal(seen[0]?.url, 'https://lrs.example.org/xapi/statements');
  assert.equal(seen[0].headers['authorization'], `Basic ${Buffer.from('k:s').toString('base64')}`);
  assert.equal(seen[0].headers['x-experience-api-version'], '2.0.0');
  assert.equal(seen[0].body, '[]');
  const priv = httpLrsSender({ fetch: () => Promise.reject(new Error('the tool’s name resolves to a private address')) });
  assert.deepEqual(await priv.send('https://lrs.local/x', '1.0.3', 'k', 's', []), { error: 'private_address' });
  const down = httpLrsSender({ fetch: () => Promise.reject(new Error('ECONNRESET')) });
  assert.deepEqual(await down.send('https://lrs.example.org/x', '1.0.3', 'k', 's', []), { error: 'unreachable' });
});

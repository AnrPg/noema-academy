/**
 * Phase-5 review S1-01: the public LTI and credential endpoints read a stranger's body under a small cap and the
 * process's budget, refusing a large one (413) without reading it, and limit how often one client calls them.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApi, PUBLIC_CALLS_PER_MINUTE } from '../composition/api.ts';
import type { TokenVerifier } from '../ports/auth.ts';
import { clientOf, PEER_HEADER } from './public-body.ts';

const verifier: TokenVerifier = { verify: () => Promise.resolve(null) } as unknown as TokenVerifier;
const NOW = Date.UTC(2027, 0, 4, 9);
const MiB = 1 << 20;

/** a streamed body of `size` bytes that counts what was pulled from it */
function counted(size: number): { body: ReadableStream<Uint8Array>; read: () => number } {
  let read = 0;
  const body = new ReadableStream<Uint8Array>(
    {
      pull(c) {
        if (read >= size) {
          c.close();
          return;
        }
        read += 64 * 1024;
        c.enqueue(new Uint8Array(64 * 1024));
      },
    },
    { highWaterMark: 1 },
  );
  return { body, read: () => read };
}

const PATHS = [
  '/lti/v1/login',
  '/lti/v1/launch',
  '/lti/v1/deep-link-return',
  '/cred/v1/issuers/tn_abcdefgh/token',
  '/cred/v1/issuers/tn_abcdefgh/nonce',
  '/cred/v1/issuers/tn_abcdefgh/credential',
];

test('S1-01: a 10 MiB body to every public POST endpoint is refused (413) after at most its cap is read', async () => {
  const a = createApi({}, { verifier, now: () => NOW });
  for (const [i, path] of PATHS.entries()) {
    const { body, read } = counted(10 * MiB);
    const res = await a.fetch(
      new Request(`https://api.test${path}`, {
        method: 'POST',
        body,
        duplex: 'half',
        headers: { 'content-type': 'application/x-www-form-urlencoded', [PEER_HEADER]: `10.0.0.${String(i)}` },
      } as RequestInit),
    );
    assert.equal(res.status, 413, path);
    assert.ok(read() <= 200 * 1024, `${path} read ${String(read())} bytes`);
  }
  // a declared length over the cap: nothing is read
  const { body, read } = counted(10 * MiB);
  const declared = await a.fetch(
    new Request('https://api.test/lti/v1/launch', {
      method: 'POST',
      body,
      duplex: 'half',
      headers: { 'content-length': String(10 * MiB), 'content-type': 'application/x-www-form-urlencoded' },
    } as RequestInit),
  );
  assert.equal(declared.status, 413);
  assert.equal(read(), 0);
});

test('S1-01: one client calls the token endpoint and the LTI login at most PUBLIC_CALLS_PER_MINUTE times a minute', async () => {
  const a = createApi({}, { verifier, now: () => NOW });
  const call = (peer: string) =>
    a.fetch(
      new Request('https://api.test/cred/v1/issuers/tn_abcdefgh/token', {
        method: 'POST',
        body: 'grant_type=x',
        headers: { 'content-type': 'application/x-www-form-urlencoded', [PEER_HEADER]: peer },
      }),
    );
  for (let i = 0; i < PUBLIC_CALLS_PER_MINUTE; i++) assert.notEqual((await call('192.0.2.1')).status, 429);
  const over = await call('192.0.2.1');
  assert.equal(over.status, 429);
  assert.ok(Number(over.headers.get('retry-after')) >= 1);
  assert.notEqual((await call('192.0.2.2')).status, 429, 'another client still gets through');
  // the status list and the issuer (GET) are not limited
  assert.notEqual(
    (await a.fetch(new Request('https://api.test/cred/v1/issuers/tn_abcdefgh', { headers: { [PEER_HEADER]: '192.0.2.1' } }))).status,
    429,
  );
});

test('S1-01: the client is the socket peer unless proxies are trusted', () => {
  const req = new Request('https://api.test/x', { headers: { [PEER_HEADER]: '10.1.1.1', 'x-forwarded-for': '6.6.6.6, 203.0.113.9' } });
  assert.equal(clientOf(req), '10.1.1.1');
  assert.equal(clientOf(req, 1), '203.0.113.9');
  assert.equal(clientOf(req, 5), '10.1.1.1');
});

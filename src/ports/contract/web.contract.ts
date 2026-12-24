/// <reference types="node" />
/**
 * The Web contract. `make()` gives a Web and the base address of a server that answers:
 *   /hello    200 text/plain "hello" with the header X-Answer: 42
 *   /data     200 application/json {"a":[1,2]}
 *   /bytes    200 application/octet-stream the bytes 0 1 2 255
 *   /moved    302 to /hello
 *   /missing  404
 *   /slow     no answer for a long while
 * and echoes the request's user-agent in the header X-UA.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Web } from '../web.ts';

export interface WebHarness {
  readonly web: Web;
  readonly base: string;
}

export function webContract(name: string, make: () => WebHarness): void {
  describe(`Web contract: ${name}`, () => {
    test('status, ok, headers in any case, text', async () => {
      const { web, base } = make();
      const r = await web.get(`${base}/hello`, { headers: { 'user-agent': 'contract/1' } });
      assert.equal(r.status, 200);
      assert.equal(r.ok, true);
      assert.equal(r.header('x-answer'), '42');
      assert.equal(r.header('X-Answer'), '42');
      assert.equal(r.header('x-none'), null);
      assert.equal(r.header('x-ua'), 'contract/1');
      assert.equal(await r.text(), 'hello');
    });
    test('json and bytes', async () => {
      const { web, base } = make();
      assert.deepEqual(await (await web.get(`${base}/data`)).json(), { a: [1, 2] });
      assert.deepEqual([...(await (await web.get(`${base}/bytes`)).bytes())], [0, 1, 2, 255]);
    });
    test('a refusal is an answer, not a rejection', async () => {
      const { web, base } = make();
      const r = await web.get(`${base}/missing`);
      assert.equal(r.status, 404);
      assert.equal(r.ok, false);
    });
    test('redirects: followed by default, given back with redirect "manual"', async () => {
      const { web, base } = make();
      assert.equal(await (await web.get(`${base}/moved`)).text(), 'hello');
      const r = await web.get(`${base}/moved`, { redirect: 'manual' });
      assert.equal(r.status, 302);
      assert.equal(new URL(r.header('location') ?? '', base).pathname, '/hello');
    });
    test('a timeout rejects with a TimeoutError', async () => {
      const { web, base } = make();
      await assert.rejects(web.get(`${base}/slow`, { timeoutMs: 50 }), (e: unknown) => e instanceof Error && e.name === 'TimeoutError');
    });
    test('an address nobody answers rejects', async () => {
      const { web } = make();
      await assert.rejects(web.get('http://127.0.0.1:1/', { timeoutMs: 2000 }));
    });
  });
}

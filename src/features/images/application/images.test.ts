/// <reference types="node" />
/** The picture finder on a scripted web: one search over many sources, one picture fetched safely. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Web, WebGetOptions, WebResponse } from '../../../ports/web.ts';
import { fetchPicture, searchImages } from './index.ts';

interface Call {
  readonly url: string;
  readonly o: WebGetOptions;
}
type Answer =
  | {
      readonly body?: string | Uint8Array | object;
      readonly type?: string;
      readonly status?: number;
      readonly headers?: Record<string, string>;
    }
  | 'down';

/** A web that answers from a script (url → answer); every request is recorded. */
function scriptedWeb(script: (u: URL) => Answer): Web & { readonly calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    get(url: string, o: WebGetOptions = {}): Promise<WebResponse> {
      calls.push({ url, o });
      const a = script(new URL(url));
      if (a === 'down') return Promise.reject(new Error('connection refused'));
      const status = a.status ?? 200,
        h: Record<string, string> = { 'content-type': a.type ?? 'application/json', ...a.headers };
      const body = a.body ?? '';
      const bytes = body instanceof Uint8Array ? body : new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body));
      return Promise.resolve({
        status,
        ok: status >= 200 && status < 300,
        header: (n: string) => h[n.toLowerCase()] ?? null,
        text: () => Promise.resolve(new TextDecoder().decode(bytes)),
        json: () => Promise.resolve(JSON.parse(new TextDecoder().decode(bytes)) as unknown),
        bytes: () => Promise.resolve(bytes),
      });
    },
  };
}

const PNG = new Uint8Array(32);
PNG.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 65, 0, 0, 0, 123]);

const WEB = (u: URL): Answer => {
  if (u.hostname === 'www.bing.com')
    return {
      type: 'text/html',
      body: '<a class="iusc" m="{&quot;murl&quot;:&quot;https://pubs.example.edu/figs/replication-fork.png&quot;,&quot;purl&quot;:&quot;https://pubs.example.edu/chapter5&quot;,&quot;t&quot;:&quot;Replication fork &lt;b&gt;diagram&lt;/b&gt;&quot;}"></a><a m="{&quot;murl&quot;:&quot;https://upload.wikimedia.org/c/fork.png&quot;,&quot;purl&quot;:&quot;https://commons.wikimedia.org/wiki/File:Fork.png&quot;,&quot;t&quot;:&quot;Fork&quot;}"></a>',
    };
  if (u.hostname === 'commons.wikimedia.org' && u.pathname === '/w/api.php')
    return {
      body: {
        query: {
          pages: {
            1: {
              index: 1,
              title: 'File:Fork.png',
              imageinfo: [
                {
                  url: 'https://upload.wikimedia.org/c/fork.png',
                  thumburl: 'https://upload.wikimedia.org/c/fork.png',
                  descriptionurl: 'https://commons.wikimedia.org/wiki/File:Fork.png',
                  width: 2000,
                  height: 1500,
                  extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: '<a>Someone</a>' } },
                },
              ],
            },
            2: {
              index: 2,
              title: 'File:Okazaki.svg',
              imageinfo: [{ url: 'https://upload.wikimedia.org/c/okazaki.svg', width: 900, height: 600, extmetadata: {} }],
            },
          },
        },
      },
    };
  if (u.hostname === 'api.openverse.org')
    return {
      body: {
        results: [
          {
            url: 'https://live.staticflickr.com/x.jpg',
            foreign_landing_url: 'https://flickr.com/p/1',
            title: 'Helicase',
            width: 1600,
            height: 1200,
            license: 'by',
            license_version: '2.0',
            creator: 'Lab',
            source: 'flickr',
          },
        ],
      },
    };
  if (u.hostname === 'duckduckgo.com') return { body: 'busy', type: 'text/plain', status: 503 };
  if (u.hostname === 'www.textbook.org' && u.pathname === '/dna')
    return { type: 'text/html', body: '<html><meta property="og:image" content="/fig/helix.png"></html>' };
  if (u.hostname === 'www.textbook.org' && u.pathname === '/fig/helix.png')
    return { type: 'text/plain', status: 302, headers: { location: 'https://cdn.textbook.org/helix-final.png' } };
  if (u.hostname === 'cdn.textbook.org') return { type: 'image/png', body: PNG };
  if (u.hostname === 'busy.example.org') return { status: 429, type: 'text/plain' };
  if (u.hostname === 'gone.example.org') return 'down';
  if (u.hostname === 'loop.example.org') return { status: 302, headers: { location: '/again' } };
  return { body: 'not found', type: 'text/plain', status: 404 };
};

describe('searchImages: one search over many sources', () => {
  test('Bing, Commons, Openverse interleaved; the same picture once; a failing source reported, the others still answer', async () => {
    const web = scriptedWeb(WEB);
    const s = await searchImages(web, 'replication fork', { n: 10 });
    assert.deepEqual(
      s.results.map(r => r.source),
      ['bing', 'commons', 'openverse:flickr', 'commons'],
    );
    const [first, second] = s.results;
    assert.ok(first && second);
    assert.deepEqual([first.title, first.page], ['Replication fork diagram', 'https://pubs.example.edu/chapter5']);
    assert.deepEqual([second.license, second.credit], ['CC BY-SA 4.0', 'Someone']);
    assert.equal(s.results.filter(r => /fork\.png$/.test(r.url) && /wikimedia/.test(r.url)).length, 1);
    assert.deepEqual(Object.keys(s.errors), ['duckduckgo']);
    assert.match(s.errors['duckduckgo'] ?? '', /503/);
  });
  test('web searches go with a browser user agent, Wikimedia with a descriptive one (its rule)', async () => {
    const web = scriptedWeb(WEB);
    await searchImages(web, 'fork');
    const ua = (host: string): string => web.calls.find(c => c.url.includes(host))?.o.headers?.['user-agent'] ?? '';
    assert.match(ua('bing.com'), /Mozilla/);
    assert.match(ua('commons'), /noema-academy/);
  });
  test('one source only; unknown sources ignored; an empty query', async () => {
    const only = await searchImages(scriptedWeb(WEB), 'helicase', { sources: ['openverse', 'nowhere'] });
    assert.equal(only.results.length, 1);
    assert.equal(only.results[0]?.license, 'BY 2.0');
    assert.deepEqual(await searchImages(scriptedWeb(WEB), '  '), { results: [], errors: { query: 'empty' } });
  });
});

describe('fetchPicture: one picture, safely', () => {
  const deps = (web: Web, slept: number[] = []) => ({
    web,
    clock: {
      sleep: (ms: number) => {
        slept.push(ms);
        return Promise.resolve();
      },
    },
  });
  test('a page → its picture (redirect followed); the page is kept for the credit', async () => {
    const r = await fetchPicture(deps(scriptedWeb(WEB)), 'https://www.textbook.org/dna');
    assert.ok(r.ok);
    assert.equal(r.value.url, 'https://cdn.textbook.org/helix-final.png');
    assert.equal(r.value.page, 'https://www.textbook.org/dna');
    assert.deepEqual([r.value.w, r.value.h, r.value.mime], [321, 123, 'image/png']);
  });
  test('private / local addresses are refused before any request', async () => {
    const web = scriptedWeb(WEB);
    for (const u of ['http://169.254.169.254/latest/meta-data', 'http://localhost:8080/x.png']) {
      const r = await fetchPicture(deps(web), u);
      assert.ok(!r.ok && r.error.code === 'img.blocked' && /not allowed/.test(r.error.message));
    }
    assert.equal(web.calls.length, 0);
    const local = await fetchPicture({ ...deps(scriptedWeb(WEB)), allowLocal: () => true }, 'http://localhost/x.png');
    assert.ok(!local.ok && local.error.code === 'img.http'); // asked (the test emulator), then 404
  });
  test('the errors carry their codes', async () => {
    const code = async (u: string, o = {}) => {
      const r = await fetchPicture(deps(scriptedWeb(WEB)), u, o);
      return r.ok ? 'ok' : r.error.code;
    };
    assert.equal(await code('ftp://example.org/x.png'), 'img.bad_url');
    assert.equal(await code('https://example.org/missing.png'), 'img.http');
    assert.equal(await code('https://gone.example.org/x.png'), 'img.unreachable');
    assert.equal(await code('https://loop.example.org/x'), 'img.redirects');
    assert.equal(await code('https://cdn.textbook.org/x.png', { maxBytes: 8 }), 'img.too_large');
  });
  test('a 429 is asked once more after a short wait', async () => {
    const slept: number[] = [];
    const web = scriptedWeb(WEB);
    const r = await fetchPicture(deps(web, slept), 'https://busy.example.org/x.png');
    assert.ok(!r.ok && r.error.code === 'img.http' && r.error.params['status'] === 429);
    assert.deepEqual(slept, [1500]);
    assert.equal(web.calls.length, 2);
  });
});

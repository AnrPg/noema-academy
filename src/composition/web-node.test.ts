/* noema-web (src/composition/web-node.ts): what Netlify served, from the cluster — files with their _headers, the
   functions at their paths, /config.js and the connector at the address it is served at, nothing outside dist/site. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { runInNewContext } from 'node:vm';
import { join } from 'node:path';
import { createWeb, desktopsSetting, headersFor, parseHeaders, withInstitutions, withSiteUrl } from './web-node.ts';

test('_headers: rules in order, a later value replacing an earlier one', () => {
  const rules = parseHeaders('/*\n  X-Content-Type-Options: nosniff\n/engine/*\n  Cache-Control: public, max-age=300\n');
  assert.deepEqual(headersFor(rules, '/engine/cloud.js'), { 'x-content-type-options': 'nosniff', 'cache-control': 'public, max-age=300' });
  assert.deepEqual(headersFor(rules, '/index.html'), { 'x-content-type-options': 'nosniff' });
});

test('config.js: siteUrl becomes the address the app is served at', () => {
  const js = "window.NOEMA_CONFIG = {\n  siteUrl: 'https://old.example',   // note\n  supabaseUrl: 'https://db.example',\n};";
  const out = withSiteUrl(js, 'https://staging.noema-academy.com');
  assert.match(out, /siteUrl: 'https:\/\/staging\.noema-academy\.com'/);
  assert.match(out, /supabaseUrl: 'https:\/\/db\.example'/);
});

test('config.js: the institutions area’s server and flag are added after the build’s object (docs/adr/054)', () => {
  const js = "window.NOEMA_CONFIG = { siteUrl: 'https://x' };\n";
  assert.equal(withInstitutions(js, {}), js);
  const out = withInstitutions(js, { apiUrl: 'https://api-staging.noema-academy.com/', institutions: true });
  const w: { NOEMA_CONFIG?: Record<string, unknown> } = {};
  runInNewContext(out, { window: w });
  assert.deepEqual(JSON.parse(JSON.stringify(w.NOEMA_CONFIG)), {
    siteUrl: 'https://x',
    apiUrl: 'https://api-staging.noema-academy.com',
    institutions: true,
  });
});

test('config.js: the API’s desktops setting reaches the app as tools.desktops, beside the build’s tools (review 2 S11)', () => {
  const js = "window.NOEMA_CONFIG = { siteUrl: 'https://x', tools: { streams: true } };\n";
  const out = withInstitutions(js, { desktops: desktopsSetting(' OFF ') ?? 'published' });
  const w: { NOEMA_CONFIG?: Record<string, unknown> } = {};
  runInNewContext(out, { window: w, Object });
  assert.deepEqual(JSON.parse(JSON.stringify(w.NOEMA_CONFIG)), { siteUrl: 'https://x', tools: { streams: true, desktops: 'off' } });
  assert.equal(desktopsSetting('sometimes'), undefined);
  assert.equal(desktopsSetting(undefined), undefined);
});

test('the server: files, aliases, functions, config.js, 404 and no way out of the site folder', async () => {
  const site = await mkdtemp(join(tmpdir(), 'noema-web-'));
  await writeFile(join(site, 'index.html'), '<html>app</html>');
  await writeFile(join(site, 'policy.html'), '<html>policy</html>');
  await writeFile(join(site, 'config.js'), "window.NOEMA_CONFIG = { siteUrl: 'https://old.example' };");
  await mkdir(join(site, 'oauth', 'consent'), { recursive: true });
  await writeFile(join(site, 'oauth', 'consent', 'index.html'), '<html>consent</html>');
  await mkdir(join(site, 'downloads', 'sites', 'noema.test'), { recursive: true });
  await writeFile(join(site, 'downloads', 'plugin.zip'), 'built for the default address');
  await writeFile(join(site, 'downloads', 'sites', 'noema.test', 'plugin.zip'), 'built for noema.test');
  await writeFile(join(site, 'downloads', 'skill.zip'), 'one copy');
  const functions = new Map([['/mcp', (req: Request) => new Response(`${req.method} ${new URL(req.url).pathname}`, { status: 202 })]]);
  const handle = createWeb({
    site,
    functions,
    headers: parseHeaders('/*\n  X-Content-Type-Options: nosniff\n'),
    siteUrl: 'https://noema.test',
    maxBody: 1000,
  });
  const server = createServer((req, res) => void handle(req, res));
  await new Promise<void>(r => server.listen(0, r));
  const { port } = server.address() as { port: number };
  const get = (p: string, init?: RequestInit): Promise<Response> => fetch(`http://127.0.0.1:${String(port)}${p}`, init);
  try {
    const home = await get('/');
    assert.equal(home.status, 200);
    assert.equal(await home.text(), '<html>app</html>');
    assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(await (await get('/policy')).text(), '<html>policy</html>');
    assert.equal(await (await get('/oauth/consent/?authorization_id=x')).text(), '<html>consent</html>');
    assert.match(await (await get('/config.js')).text(), /siteUrl: 'https:\/\/noema\.test'/);
    const mcp = await get('/mcp', { method: 'POST', body: '{}' });
    assert.equal(mcp.status, 202);
    assert.equal(await mcp.text(), 'POST /mcp');
    assert.equal((await get('/missing.js')).status, 404);
    assert.equal((await get('/%2e%2e/%2e%2e/etc/passwd')).status, 404);
    assert.equal((await get('/index.html', { method: 'POST' })).status, 405);
    assert.equal((await get('/healthz')).status, 200);
    // the plugin built for this address; a download with one copy as it is
    assert.equal(await (await get('/downloads/plugin.zip')).text(), 'built for noema.test');
    assert.equal(await (await get('/downloads/skill.zip')).text(), 'one copy');
    // a body over the limit never reaches a function, sized up front or sent in chunks
    assert.equal((await get('/mcp', { method: 'POST', body: 'x'.repeat(2000) })).status, 413);
    const chunked = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < 4; i++) c.enqueue(new Uint8Array(600));
        c.close();
      },
    });
    assert.equal((await get('/mcp', { method: 'POST', body: chunked, duplex: 'half' } as RequestInit)).status, 413);
  } finally {
    await new Promise(r => server.close(r));
  }
});

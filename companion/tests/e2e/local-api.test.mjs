/* The Companion end to end (plan phase 6 §8 e2e-linux, §9): a debug build started headless with a memory store, spoken to
   over real loopback HTTP by the page's own adapter (src/adapters/companion-http) and by raw requests, with:
   - the Fusion add-in's OWN bridge client, run from the folder the Companion installed it into, answering the fake
     bracket's snapshot (tests/e2e/fake_fusion.py; Fusion cannot run in CI);
   - a local packs host serving a published blob;
   - a real Blender when NOEMA_E2E_BLENDER names one (CI: 4.2 LTS and 5.2 LTS), probing tests/fixtures/blender/*.blend.

   Run (after `cargo build` in companion/src-tauri):
     node --test --experimental-strip-types --no-warnings companion/tests/e2e/local-api.test.mjs
   NOEMA_COMPANION_BIN overrides the binary (default companion/src-tauri/target/debug/noema-companion). */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const BIN = process.env.NOEMA_COMPANION_BIN || join(ROOT, 'companion/src-tauri/target/debug/noema-companion');
const ORIGIN = 'http://127.0.0.1:5173';
const PUBLISHER = '0f8fad5b-d9cb-469f-a165-70867728950e';
const nonce = () => randomBytes(16).toString('hex');

const { companionHttp, webCryptoVerify } = await import('../../../src/adapters/companion-http/companion.ts');
const { companionHelloMessage, fromBase64Url, readHello } = await import('../../../src/contracts/companion.ts');
const { memoryDeviceSecrets } = await import('../../../src/adapters/memory/device-secrets.ts');
const { parseFusionProbe } = await import('../../../src/contracts/probe-fusion.ts');
const { parseBlenderProbe } = await import('../../../src/contracts/probe-blender.ts');

const tmp = mkdtempSync(join(tmpdir(), 'noema-e2e-'));
const addinBase = join(tmp, 'appdata');
const grantDir = join(tmp, 'home', 'Noema');
const addinDir = join(addinBase, 'Autodesk', 'Autodesk Fusion 360', 'API', 'AddIns', 'NoemaBridge');
mkdirSync(join(addinBase, 'Autodesk', 'Autodesk Fusion 360', 'API'), { recursive: true });
mkdirSync(grantDir, { recursive: true });

const blob = Buffer.from('a published starting .blend (pretend)');
const blobSha = createHash('sha256').update(blob).digest('hex');
let packs, packsPort, proc, fusion, apiPort, bridgePort;
const out = [];
const waitFor = async (pred, ms = 10_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = pred();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out waiting; output so far:\n' + out.join(''));
    await new Promise(r => setTimeout(r, 25));
  }
};
/** polls an async check until it gives something */
const until = async (fn, ms = 10_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out waiting; output so far:\n' + out.join(''));
    await new Promise(r => setTimeout(r, 50));
  }
};
const line = re => out.join('').split('\n').map(l => re.exec(l)).filter(Boolean).at(-1);

before(async () => {
  assert.ok(existsSync(BIN), `${BIN}: run cargo build in companion/src-tauri first`);
  packs = http.createServer((req, res) => {
    // every address of the pack answers the blob, so a request for another sha256 gets bytes that do not hash to it
    if (req.url.startsWith(`/${PUBLISHER}/blender-basics/tool-files/`)) {
      res.writeHead(200, { 'content-length': blob.length });
      res.end(blob);
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise(r => packs.listen(0, '127.0.0.1', r));
  packsPort = packs.address().port;
  const first = 40000 + Math.floor(Math.random() * 20000);
  proc = spawn(
    BIN,
    [
      '--headless', '--store', 'memory', '--test-origin', ORIGIN, '--port', String(first),
      '--auto-consent', 'allow', '--auto-grant', grantDir, '--test-addin-base', addinBase, '--test-fusion',
      '--test-packs-url', `http://127.0.0.1:${packsPort}`,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PATH: process.env.NOEMA_E2E_BLENDER_DIR ? `${process.env.NOEMA_E2E_BLENDER_DIR}:${process.env.PATH}` : process.env.PATH } },
  );
  proc.stdout.on('data', d => out.push(String(d)));
  proc.stderr.on('data', d => process.env.NOEMA_E2E_VERBOSE && process.stderr.write(d));
  const m = await waitFor(() => line(/^NOEMA-TEST ready (\d+) (\d+)/));
  apiPort = Number(m[1]);
  bridgePort = Number(m[2]);
});

after(() => {
  fusion?.kill();
  proc?.kill();
  packs?.close();
  rmSync(tmp, { recursive: true, force: true });
});

/** a raw request with any headers (node:http lets a test set Host and Origin as an attacker would) */
function raw(method, path, headers = {}, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: apiPort, method, path, headers: { host: `127.0.0.1:${apiPort}`, ...headers } }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString();
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {
          /* not JSON */
        }
        resolve({ status: res.statusCode, headers: res.headers, body: json });
      });
    });
    req.on('error', reject);
    if (body !== undefined) req.end(typeof body === 'string' ? body : JSON.stringify(body));
    else req.end();
  });
}

/** the page's adapter, as the browser runs it (the Origin header is the browser's; Node's fetch takes it from us) */
function page(account = 'acc_e2e') {
  let acc = account;
  const c = companionHttp({
    fetch: (url, init) => fetch(url, { method: init.method, headers: { ...init.headers, origin: ORIGIN }, body: init.body, signal: init.signal }),
    secrets: memoryDeviceSecrets(),
    account: () => acc,
    origin: ORIGIN,
    now: () => Date.now(),
    permission: async () => 'granted',
    ports: [apiPort],
  });
  return Object.assign(c, { signIn: a => (acc = a) });
}

async function pair(c) {
  const p = await c.pair({ deviceLabel: 'e2e' });
  assert.ok(p.ok, p.ok ? '' : p.error.code);
  const m = await waitFor(() => line(new RegExp(`^NOEMA-TEST pair ${p.value.pairingId} (\\d{6})`)));
  const r = await c.confirm(p.value.pairingId, m[1]);
  assert.ok(r.ok, r.ok ? '' : r.error.code);
}

test('who may call: the Host must be loopback with the port; only allowed origins; preflight; size cap', async () => {
  assert.equal((await raw('GET', '/v1/hello', { origin: ORIGIN, host: `evil.example:${apiPort}` })).status, 421);
  const evil = await raw('GET', '/v1/hello', { origin: 'https://evil.example' });
  assert.equal(evil.status, 403);
  assert.equal(evil.headers['access-control-allow-origin'], undefined);
  assert.equal((await raw('GET', '/v1/hello')).status, 403, 'no Origin');
  const pre = await raw('OPTIONS', '/v1/observe', { origin: ORIGIN, 'access-control-request-method': 'POST', 'access-control-request-private-network': 'true' });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers['access-control-allow-origin'], ORIGIN);
  assert.equal(pre.headers['access-control-allow-private-network'], 'true');
  const big = await raw('POST', '/v1/pair/start', { origin: ORIGIN, 'content-type': 'application/json' }, JSON.stringify({ deviceLabel: 'x'.repeat(70_000) }));
  assert.equal(big.status, 413);
  assert.equal(big.body.error.code, 'too_large');
  const plain = await raw('POST', '/v1/pair/start', { origin: ORIGIN, 'content-type': 'text/plain' }, '{}');
  assert.equal(plain.status, 400, 'a POST without a preflight is refused');
  const hello = await raw('GET', '/v1/hello', { origin: ORIGIN });
  assert.equal(hello.status, 200);
  assert.deepEqual(Object.keys(hello.body).sort(), ['api', 'app', 'key', 'os', 'paired', 'version'], 'no user data, no paths');
  // signed over this origin, this port and the page's nonce (review C4); the signature checks out with WebCrypto, and not
  // for another port (a relay)
  const n = nonce();
  const signed = await raw('GET', `/v1/hello?nonce=${n}`, { origin: ORIGIN });
  const h = readHello(signed.body);
  assert.ok(h?.key && h.sig, JSON.stringify(signed.body));
  assert.ok(await webCryptoVerify(fromBase64Url(h.key), fromBase64Url(h.sig), new TextEncoder().encode(companionHelloMessage(h, ORIGIN, apiPort, n))));
  assert.ok(!(await webCryptoVerify(fromBase64Url(h.key), fromBase64Url(h.sig), new TextEncoder().encode(companionHelloMessage(h, ORIGIN, apiPort + 1, n)))));
  assert.equal(h.key, hello.body.key, 'one key');
  assert.equal((await raw('GET', '/v1/hello?nonce=xyz', { origin: ORIGIN })).status, 400);
});

test('the bridge listener says nothing to a browser', async () => {
  const r = await fetch(`http://127.0.0.1:${bridgePort}/v1/hello`, { headers: { origin: ORIGIN } }).then(
    x => x.status,
    () => 'refused',
  );
  assert.equal(r, 'refused');
});

test('pairing through the page adapter, then the add-in installed with consent, then a Fusion snapshot over the bridge', async () => {
  const c = page();
  assert.equal((await c.status({ ask: true })).value.state, 'unpaired');
  const before = await c.programs();
  assert.equal(before.error.code, 'companion.unpaired');
  // a wrong code first
  const p = await c.pair({});
  const m = await waitFor(() => line(new RegExp(`^NOEMA-TEST pair ${p.value.pairingId} (\\d{6})`)));
  const wrong = m[1] === '000000' ? '111111' : '000000';
  const w = await c.confirm(p.value.pairingId, wrong);
  assert.equal(w.error.code, 'companion.pair_code');
  assert.equal(w.error.params.left, 4);
  assert.ok((await c.confirm(p.value.pairingId, m[1])).ok);
  assert.equal((await c.status()).value.state, 'paired');

  const ps = await c.programs();
  assert.ok(ps.ok);
  assert.deepEqual(ps.value.find(x => x.id === 'fusion'), { id: 'fusion', found: true, label: 'Autodesk Fusion', bridge: 'absent' });

  // the add-in: the page asks, the learner says yes in the Companion (--auto-consent allow), the event tells the page
  const ask = await c.installBridge('fusion');
  assert.equal(ask.value, 'pending');
  const consent = await until(async () => {
    const r = await c.events(0);
    return r.ok && r.value.find(e => e.kind === 'consent' && e.about === 'addin');
  });
  assert.equal(consent.outcome, 'allowed');
  assert.ok(existsSync(join(addinDir, 'bridge.json')));
  assert.ok(existsSync(join(addinDir, 'NoemaBridge.manifest')) && existsSync(join(addinDir, 'bridge_client.py')));
  assert.ok(!existsSync(join(addinDir, '__pycache__')) && !existsSync(join(addinDir, 'tests')));
  const cfg = JSON.parse(readFileSync(join(addinDir, 'bridge.json'), 'utf8'));
  assert.equal(cfg.port, bridgePort);
  assert.equal(cfg.auth, 'hmac');

  // Fusion "starts": the installed add-in's own bridge client dials the Companion
  fusion = spawn('python3', ['-I', '-B', join(ROOT, 'companion/tests/e2e/fake_fusion.py'), addinDir, join(ROOT, 'companion/fusion-addin/fakes/bracket-snapshot.json')], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  });
  const fout = [];
  fusion.stdout.on('data', d => fout.push(String(d)));
  fusion.stderr.on('data', d => fout.push(String(d)));
  await waitFor(() => fout.join('').includes('FAKE-FUSION connected'), 15_000).catch(e => {
    throw new Error(`${e.message}\nfake fusion:\n${fout.join('')}`);
  });
  const bridgeIs = state => until(async () => (await c.programs()).value?.find(x => x.id === 'fusion')?.bridge === state);
  await bridgeIs('connected');
  const n = nonce();
  const o = await c.observe({ program: 'fusion', nonce: n, ms: 8000 });
  assert.ok(o.ok, o.ok ? '' : `${o.error.code} ${o.error.message}`);
  const parsed = parseFusionProbe(o.value, n);
  assert.ok(parsed.ok, JSON.stringify(parsed).slice(0, 300));
  assert.equal(parsed.value.fusion.document.name, 'Bracket v3');
  assert.deepEqual(parseFusionProbe(o.value, nonce()), { ok: false, why: 'missing' });
  const ev2 = await c.events(0);
  assert.ok(ev2.value.some(e => e.kind === 'bridge' && e.state === 'connected'));

  // Fusion quits: the add-in is installed but not connected
  fusion.kill();
  await bridgeIs('installed');
  const gone = await c.observe({ program: 'fusion', nonce: nonce(), ms: 2000 });
  assert.equal(gone.error.code, 'companion.bridge_missing');
});

test('grants, published files, symlink escapes, Blender; another account; unpair', async () => {
  const c = page('acc_files');
  await pair(c);
  assert.equal((await c.requestGrant('Your Blender tasks', '~/Noema')).value, 'pending');
  const g = await until(async () => (await c.grants()).value?.[0]);
  assert.equal(g.purpose, 'Your Blender tasks');
  assert.ok(!g.label.includes(tmp), 'the page never sees the full path');

  const req = { grant: g.id, folder: 'blender-basics/first-mug', path: 'starter.blend', publisher: PUBLISHER, subject: 'blender-basics', sha256: blobSha, bytes: blob.length };
  const bad = await c.fetchFile({ ...req, sha256: createHash('sha256').update('else').digest('hex') });
  assert.equal(bad.error.code, 'input.invalid');
  assert.deepEqual(readdirSync(join(grantDir, 'blender-basics/first-mug')), [], 'nothing left behind');
  assert.ok((await c.fetchFile(req)).ok);
  assert.equal(createHash('sha256').update(readFileSync(join(grantDir, 'blender-basics/first-mug/starter.blend'))).digest('hex'), blobSha);
  const again = await c.fetchFile(req);
  assert.equal(again.ok ? 'ok' : again.error.params?.rule, 'companion.exists', 'a file there stays unless replace is asked (the contract)');
  assert.ok((await c.fetchFile({ ...req, replace: true })).ok, 'the same file again, replace: nothing to do');
  // the learner's own file of that name is never replaced (review C16: only files the Helper downloaded itself)
  writeFileSync(join(grantDir, 'blender-basics/first-mug/mine.blend'), 'my own work');
  const mine = await c.fetchFile({ ...req, path: 'mine.blend', replace: true });
  assert.equal(mine.ok ? 'ok' : mine.error.params?.rule, 'companion.exists');
  assert.equal(readFileSync(join(grantDir, 'blender-basics/first-mug/mine.blend'), 'utf8'), 'my own work');
  // only task file types (models, images, data), never a script or a program
  const script = await c.fetchFile({ ...req, path: 'run.command' });
  assert.equal(script.ok ? 'ok' : script.error.code, 'input.invalid');

  // a symlink out of the grant
  const outside = join(tmp, 'outside');
  mkdirSync(outside, { recursive: true });
  writeFileSync(join(outside, 'secret.blend'), 'x');
  symlinkSync(outside, join(grantDir, 'blender-basics/first-mug/esc'));
  const esc = await c.observe({ program: 'blender', nonce: nonce(), ms: 30000, grant: g.id, folder: 'blender-basics/first-mug', targets: ['esc/secret.blend'] });
  if (process.env.NOEMA_E2E_BLENDER_DIR) {
    assert.equal(esc.error.code, 'input.invalid');
    assert.equal(esc.error.params.rule, 'companion.grant');
  } else {
    // a missing Blender is said before the request's own fields (the contract); src-tauri api tests cover the escape
    assert.equal(esc.error.code, 'companion.program_missing');
  }

  const blender = process.env.NOEMA_E2E_BLENDER_DIR;
  if (blender) {
    for (const f of ['done-mug.blend', 'starter-mug.blend']) cpSync(join(ROOT, 'tests/fixtures/blender', f), join(grantDir, 'blender-basics/first-mug', f));
    const ps = await c.programs();
    const b = ps.value.find(x => x.id === 'blender');
    assert.ok(b.found && b.version, JSON.stringify(b));
    const n = nonce();
    const o = await c.observe({ program: 'blender', nonce: n, ms: 30000, grant: g.id, folder: 'blender-basics/first-mug', targets: ['done-mug.blend', 'starter-mug.blend'] });
    assert.ok(o.ok, o.ok ? '' : `${o.error.code} ${o.error.message}`);
    const parsed = parseBlenderProbe(o.value, n);
    assert.ok(parsed.ok, JSON.stringify(parsed).slice(0, 300));
    const done = parsed.value.blender.files.find(x => x.path === 'done-mug.blend');
    // the fixtures were saved by Blender 5.2; an older Blender cannot open them, and says so per file
    if (Number(b.version.split('.')[0]) < 5) {
      assert.equal(done.error, 'unreadable', JSON.stringify(done).slice(0, 600));
    } else {
      assert.equal(done.ok, true, JSON.stringify(done).slice(0, 600));
      const fixture = JSON.parse(readFileSync(join(ROOT, 'tests/fixtures/blender/probe-done.json'), 'utf8'));
      const names = fl => fl.scenes.flatMap(s => s.objects?.map(x => x.name) ?? []).sort();
      assert.deepEqual(names(done), names(fixture.files[0]), 'the same objects as the server probe read');
    }
  } else {
    console.log('# no NOEMA_E2E_BLENDER_DIR: the Blender probe is not run here');
  }

  // another account on the same browser: its own pairing, no grants of the first
  c.signIn('acc_other');
  assert.equal((await c.status()).value.state, 'unpaired');
  await pair(c);
  assert.deepEqual((await c.grants()).value, []);
  // unpair: forgotten on both sides
  assert.ok((await c.unpair()).ok);
  assert.equal((await c.programs()).error.code, 'companion.unpaired');
  c.signIn('acc_files');
  assert.ok((await c.grants()).ok, 'the first account is still paired');
});

test('rate limit: 60 calls a minute per token', async () => {
  const c = page('acc_rate');
  await pair(c);
  let refused = null;
  for (let i = 0; i < 70 && !refused; i++) {
    const r = await c.grants();
    if (!r.ok) refused = r.error;
  }
  assert.ok(refused, 'the 61st call is refused');
  assert.equal(refused.code, 'rate.limited');
});

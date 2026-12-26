/* The Companion contract (src/ports/contract/companion.contract.ts) against the REAL Companion (review C10, plan §2 and §8):
   the page's own http adapter (src/adapters/companion-http) speaks to a debug build started headless with a memory store
   and `--control`, which takes the learner's side from stdin (headless.rs: answer, unpair-all, clock, rekey, sync). So the memory
   Companion (the contract's reference) and the Rust one cannot drift apart unseen. The learner's computer around it:
   - Fusion: an add-in in Node (fakeAddin below) that speaks the bridge protocol 2 of companion/BRIDGE.md with the secret
     the Companion writes into bridge.json, and answers the contract's probe;
   - Blender: a fake `blender` on PATH (a shell script) that prints the contract's probe line on fd 3, as the real probe
     does, and logs the files it is asked to open;
   - the packs host: a local server that serves the published blob.
   Each test gets a fresh Companion. Every call of the port waits for the Companion to have done what came before it
   (`sync`), so the codes, answers and counts read from its output are current.

   Run (after `cargo build` in companion/src-tauri; POSIX only: the fake Blender is a shell script):
     node --test --experimental-strip-types --no-warnings companion/tests/e2e/contract.test.mjs */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const BIN = process.env.NOEMA_COMPANION_BIN || join(ROOT, 'companion/src-tauri/target/debug/noema-companion');
const ORIGIN = 'http://127.0.0.1:5173';
const BLOB = Buffer.from('a starting .blend, as the packs host serves it');

const { companionContract } = await import('../../../src/ports/contract/companion.contract.ts');
const { companionHttp } = await import('../../../src/adapters/companion-http/companion.ts');
const { memoryDeviceSecrets } = await import('../../../src/adapters/memory/device-secrets.ts');

if (process.platform === 'win32') {
  test('the live contract runs on POSIX (its fake Blender is a shell script)', { skip: true }, () => {});
} else {
  assert.ok(existsSync(BIN), `${BIN}: run cargo build in companion/src-tauri first`);
}

const roots = [];
after(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});

/** the packs host: every tool-files address answers the blob (so a request for another sha256 gets bytes that differ) */
async function packsHost() {
  const s = http.createServer((req, res) => {
    if (/\/tool-files\/[0-9a-f]{64}$/.test(req.url ?? '')) {
      res.writeHead(200, { 'content-length': BLOB.length });
      res.end(BLOB);
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  return s;
}

/** BRIDGE.md proof (protocol 2) */
const proof = (secret, role, c1, c2, port) =>
  createHmac('sha256', Buffer.from(secret, 'utf8')).update(`noema-bridge/2 ${role} ${c1} ${c2} ${port}`).digest('hex');

/** the add-in's side of the bridge, in Node: dials the port of bridge.json, proves the secret, answers with `probe` */
function fakeAddin(dir, probe) {
  let sock = null;
  let want = false;
  let timer = null;
  const state = { connected: false };
  const dial = () => {
    if (!want || sock) return;
    let cfg;
    try {
      cfg = JSON.parse(readFileSync(join(dir, 'bridge.json'), 'utf8'));
    } catch {
      timer = setTimeout(dial, 50);
      return;
    }
    const s = net.connect(cfg.port, '127.0.0.1');
    sock = s;
    let buf = '';
    let stage = 'challenge';
    let theirs = '';
    const mine = randomBytes(16).toString('hex');
    const send = o => s.write(JSON.stringify(o) + '\n');
    s.on('data', d => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        const m = JSON.parse(line);
        if (stage === 'challenge') {
          theirs = m.challenge;
          send({ hello: 'fusion', v: 2, fusion: '2.0.24518', addin: '1.1.0', challenge: mine, proof: proof(cfg.secret, 'fusion', theirs, mine, cfg.port) });
          stage = 'welcome';
        } else if (stage === 'welcome') {
          assert.equal(m.welcome, proof(cfg.secret, 'companion', theirs, mine, cfg.port), 'the Companion proves the secret');
          stage = 'serve';
          state.connected = true;
        } else if (m.op === 'ping') send({ id: m.id, pong: true });
        else if (m.op === 'snapshot')
          send({ id: m.id, line: probe().fn({ program: 'fusion', nonce: m.nonce, parts: m.parts, ms: m.until }).replace(/\n$/, '') });
        else send({ id: m.id, error: 'unknown-op' });
      }
    });
    const gone = () => {
      if (sock === s) sock = null;
      state.connected = false;
      if (want) timer = setTimeout(dial, 50);
    };
    s.on('close', gone);
    s.on('error', () => {});
  };
  return {
    state,
    connect() {
      want = true;
      dial();
    },
    disconnect() {
      want = false;
      clearTimeout(timer);
      sock?.destroy();
      sock = null;
      state.connected = false;
    },
  };
}

/** a fake `blender` (POSIX sh): `--version`; `--disable-autoexec <file>` logs the open; the probe prints the template
    with the nonce on fd 3, as blender_probe.py does */
function fakeBlender(binDir, template, opens) {
  const sh = `#!/bin/sh
if [ "$1" = "--version" ]; then echo "Blender 4.2.3 LTS"; exit 0; fi
if [ "$1" = "--disable-autoexec" ]; then echo "$2" >> '${opens}'; exit 0; fi
shift 9
nonce=$1
sed "s/__NONCE__/$nonce/g" '${template}' >&3
`;
  mkdirSync(binDir, { recursive: true });
  writeFileSync(join(binDir, 'blender'), sh);
  chmodSync(join(binDir, 'blender'), 0o755);
}

const waitFor = async (pred, what, ms = 10_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = pred();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise(r => setTimeout(r, 10));
  }
};

async function liveFixture() {
  const root = mkdtempSync(join(tmpdir(), 'noema-contract-'));
  roots.push(root);
  const home = join(root, 'home');
  const grantDir = join(home, 'Noema');
  // the task folder the contract observes in (the page makes it with /v1/files; here it is already there)
  mkdirSync(join(grantDir, 'blender', 'mug'), { recursive: true });
  const addinBase = join(root, 'appdata');
  const api = join(addinBase, 'Autodesk', 'Autodesk Fusion 360', 'API');
  const addinDir = join(api, 'AddIns', 'NoemaBridge');
  mkdirSync(api, { recursive: true });
  // Fusion with our add-in installed (this version): the Companion writes bridge.json there when it starts
  cpSync(join(ROOT, 'companion/fusion-addin/NoemaBridge'), addinDir, { recursive: true, filter: s => !/__pycache__|bridge\.json$/.test(s) });
  const binDir = join(root, 'bin');
  const template = join(root, 'probe-line.txt');
  const opens = join(root, 'opens.log');
  let probe = { fn: r => `NOEMA-PROBE ${r.nonce} {}\n` };
  const writeTemplate = () => writeFileSync(template, probe.fn({ program: 'blender', nonce: '__NONCE__', ms: 30000 }));
  writeTemplate();
  fakeBlender(binDir, template, opens);
  const packs = await packsHost();

  let proc = null;
  let out = '';
  let devices = 0;
  let exited = Promise.resolve();
  let running = false;
  let apiPort = 0;
  const start = async () => {
    out = '';
    const first = 20000 + Math.floor(Math.random() * 30000);
    proc = spawn(
      BIN,
      [
        '--headless', '--store', 'memory', '--control', '--test-origin', ORIGIN, '--port', String(first),
        '--test-addin-base', addinBase, '--test-fusion', '--test-packs-url', `http://127.0.0.1:${packs.address().port}`,
      ],
      { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PATH: `${binDir}:${process.env.PATH}`, HOME: home } },
    );
    const p = proc;
    exited = new Promise(r => p.on('exit', r));
    proc.stdout.on('data', d => {
      out += String(d);
    });
    proc.stderr.on('data', d => process.env.NOEMA_E2E_VERBOSE && process.stderr.write(d));
    const m = await waitFor(() => /NOEMA-TEST ready (\d+)/.exec(out), 'the Companion to start');
    apiPort = Number(m[1]);
    running = true;
  };
  await start();
  const addin = fakeAddin(addinDir, () => probe);
  addin.connect();
  await waitFor(() => addin.state.connected, 'the add-in to connect');

  let seq = 0;
  const sync = async () => {
    if (!running) {
      await exited;
      return;
    }
    const n = ++seq;
    proc.stdin.write(`sync ${n}\n`);
    await waitFor(() => out.includes(`NOEMA-TEST synced ${n}\n`), `sync ${n}`);
    const d = [...out.matchAll(/NOEMA-TEST devices (\d+)/g)].at(-1);
    devices = d ? Number(d[1]) : 0;
  };
  const tell = line => {
    if (running) proc.stdin.write(line + '\n');
  };

  let account = 'acc_1';
  /** a browser of this computer: its own token store, the same site and open account */
  const browserPage = () =>
    companionHttp({
      fetch: (url, init) => fetch(url, { method: init.method, headers: { ...init.headers, origin: ORIGIN }, body: init.body, signal: init.signal }),
      secrets: memoryDeviceSecrets(),
      account: () => account,
      origin: ORIGIN,
      now: () => Date.now(),
      permission: async () => 'granted',
      ports: [apiPort, apiPort + 1, apiPort + 2, apiPort + 3],
    });
  // every call waits for what came before it, and for its own output
  const opened = [];
  const synced = page =>
    Object.fromEntries(
      Object.entries(page).map(([k, fn]) => [
        k,
        async (...a) => {
          await sync();
          const r = await fn(...a);
          await sync();
          if (k === 'open' && r.ok) opened.push(a[0].path);
          return r;
        },
      ]),
    );
  const companion = synced(browserPage());
  const files = () => {
    const outFiles = {};
    const walk = d => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else outFiles[relative(grantDir, p)] = createHash('sha256').update(readFileSync(p)).digest('hex');
      }
    };
    walk(grantDir);
    return outFiles;
  };
  const control = {
    codeOf: id => new RegExp(`NOEMA-TEST pair ${id} (\\d{6})`).exec(out)?.[1] ?? null,
    answer: outcome => tell(outcome === 'allowed' ? `answer allow ${grantDir}` : 'answer deny'),
    unpairAll: () => tell('unpair-all'),
    stop: () => {
      running = false;
      proc.kill('SIGKILL');
    },
    start: () => {
      void start();
    },
    setPrograms: programs => {
      const blender = programs.find(p => p.id === 'blender');
      const on = join(binDir, 'blender');
      const off = join(binDir, 'blender.off');
      if (blender?.found && existsSync(off)) renameSync(off, on);
      if (!blender?.found && existsSync(on)) renameSync(on, off);
      const fusion = programs.find(p => p.id === 'fusion');
      if (fusion?.bridge) control.setBridge(fusion.bridge);
    },
    setBridge: state => {
      if (state === 'connected') return addin.connect();
      addin.disconnect();
      if (state === 'absent') rmSync(addinDir, { recursive: true, force: true });
    },
    setProbe: fn => {
      probe = { fn };
      writeTemplate();
    },
    paired: () => devices,
    files,
    rekey: () => tell('rekey'),
    writeOwn: (_grant, rel, content) => {
      mkdirSync(join(grantDir, rel, '..'), { recursive: true });
      writeFileSync(join(grantDir, rel), content);
    },
    opened: () => opened,
    get running() {
      return running;
    },
  };
  return {
    companion,
    control,
    advance: ms => tell(`clock ${ms}`),
    signIn: a => {
      account = a;
    },
    blob: { sha256: createHash('sha256').update(BLOB).digest('hex'), bytes: BLOB.length },
    browser: () => synced(browserPage()),
    close: async () => {
      addin.disconnect();
      if (running) {
        running = false;
        proc.kill('SIGKILL');
      }
      await exited;
      packs.close();
      // the fake Blender's log: the file the contract opened really reached Blender
      if (opened.length) await waitFor(() => existsSync(opens) && readFileSync(opens, 'utf8').includes('starter.blend'), 'Blender to be asked to open it');
    },
  };
}

if (process.platform !== 'win32') companionContract('the live Rust Companion (debug build, headless, --control)', liveFixture);

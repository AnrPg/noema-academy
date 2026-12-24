/* The server runner on a real Docker Engine (docs/adr/072), under gVisor (runsc) when the Engine has it:
   • builds a tiny test image (FROM alpine; an entry that keeps the image contract for `sh` programs: /in → /work, stdin from
     /in/.stdin, args from /in/.args, the result line last on stderr), tagged noema-run-test:local;
   • the Sandboxes contract against the Docker adapter (src/adapters/sandboxes/docker.test.ts with the image);
   • the runner service over HTTP (src/composition/runner-node.ts, signed by src/adapters/runner-http/): output, stdin, args,
     an endless loop cut at the wall limit (timedOut), a memory hog (oom), no network, the result line parsed and stripped,
     every container removed; a wrong signature is 401 and a replay is refused.
   Skipped, with a message, when no Docker daemon answers. Run: node tests/runner_docker.js */
const cp = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.resolve(__dirname, '..');

// the TypeScript of src/ is loaded as it is: re-run with type stripping where this Node does not do it by itself
if (!process.features.typescript) {
  const r = cp.spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', __filename], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}

let fails = 0;
const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };
const sh = (cmd, args, o = {}) => cp.spawnSync(cmd, args, { encoding: 'utf8', timeout: 300_000, ...o });

const IMAGE = 'noema-run-test:local';
const ARGS_AWK = String.raw`# a JSON array of strings (/in/.args) → shell words, each in single quotes
BEGIN { RS = "\001" }
{
  s = $0; out = ""; i = 1; n = length(s)
  while (i <= n) {
    c = substr(s, i, 1)
    if (c == "\"") {
      w = ""; i++
      while (i <= n) {
        c = substr(s, i, 1)
        if (c == "\\") {
          i++; e = substr(s, i, 1)
          if (e == "n") w = w "\n"; else if (e == "t") w = w "\t"; else if (e == "r") w = w "\r";
          else if (e == "u") { w = w "?"; i += 4 } else w = w e
        } else if (c == "\"") break
        else w = w c
        i++
      }
      gsub(/'/, "'\\''", w)
      out = out " '" w "'"
    }
    i++
  }
  printf "%s", out
}
`;
const ENTRY = `#!/bin/sh
# noema-run of the test image: the job's files from /in to /work, the entry (/in/.entry, default main.sh) run with sh within
# NOEMA_RUN_TIMEOUT_S, stdin from /in/.stdin, args from /in/.args; the last stderr line is the result line (docs/adr/072)
set -u
ms() { awk '{ printf "%d", $1 * 1000 }' /proc/uptime; }
result() { printf '\\nNOEMA-RESULT {"phase":"%s","exitCode":%d,"compileMs":0,"runMs":%d}\\n' "$1" "$2" "$3" >&2; }
cp -R /in/. /work/ || { result compile 126 0; exit 126; }
cd /work || exit 126
entry=main.sh
[ -s /in/.entry ] && entry=$(cat /in/.entry)
secs=\${NOEMA_RUN_TIMEOUT_S:-10}
eval "set -- $(awk -f /usr/local/lib/noema/args.awk /in/.args 2>/dev/null)"
t0=$(ms)
timeout -s KILL "$secs" sh "$entry" "$@" < /in/.stdin
code=$?
t1=$(ms)
result run "$code" $((t1 - t0))
exit "$code"
`;
const DOCKERFILE = `FROM alpine:latest
COPY noema-run /usr/local/bin/noema-run
COPY args.awk /usr/local/lib/noema/args.awk
RUN chmod 0755 /usr/local/bin/noema-run && mkdir -p /in /work && chmod 0755 /in && chmod 1777 /work
USER 65532:65532
WORKDIR /work
ENTRYPOINT ["/usr/local/bin/noema-run"]
`;

(async () => {
  if (sh('docker', ['version', '--format', '{{.Server.Version}}']).status !== 0) {
    console.log('runner_docker: skipped — no Docker daemon answers (start one: sudo -n dockerd >/tmp/dockerd.log 2>&1 &)');
    return;
  }
  const runtimes = sh('docker', ['info', '--format', '{{json .Runtimes}}']).stdout || '';
  const runtime = /"runsc"/.test(runtimes) ? 'runsc' : '';
  console.log(`runner_docker: Docker ${sh('docker', ['version', '--format', '{{.Server.Version}}']).stdout.trim()}, runtime ${runtime || 'runc (no gVisor here)'}`);

  console.log('the test image');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noema-run-test-'));
  fs.writeFileSync(path.join(dir, 'noema-run'), ENTRY);
  fs.writeFileSync(path.join(dir, 'args.awk'), ARGS_AWK);
  fs.writeFileSync(path.join(dir, 'Dockerfile'), DOCKERFILE);
  const built = sh('docker', ['build', '-q', '-t', IMAGE, dir]);
  ok(built.status === 0, `docker build ${IMAGE}` + (built.status === 0 ? '' : ': ' + built.stderr.slice(-400)));
  if (built.status !== 0) process.exit(1);

  console.log('the Sandboxes contract on Docker');
  const contract = sh(process.execPath, ['--test', '--experimental-strip-types', '--no-warnings', 'src/adapters/sandboxes/docker.test.ts'], {
    cwd: ROOT,
    env: { ...process.env, NOEMA_TEST_DOCKER_IMAGE: IMAGE, NOEMA_RUNNER_DOCKER_RUNTIME: runtime },
  });
  const pass = /# pass (\d+)/.exec(contract.stdout), fail = /# fail (\d+)/.exec(contract.stdout);
  ok(contract.status === 0 && fail && fail[1] === '0' && /Sandboxes contract: docker/.test(contract.stdout),
    `docker.test.ts: ${pass ? pass[1] : '?'} passed, ${fail ? fail[1] : '?'} failed` + (contract.status === 0 ? '' : '\n' + contract.stdout.slice(-2000)));

  console.log('the runner service over HTTP, signed');
  const { startRunner } = await import(path.join(ROOT, 'src/composition/runner-node.ts'));
  const { runnerHttp, RUN_PATH } = await import(path.join(ROOT, 'src/adapters/runner-http/runner-http.ts'));
  const { signRequest, SIGNATURE_HEADER } = await import(path.join(ROOT, 'src/adapters/runner-http/signature.ts'));
  const SECRET = 'runner-docker-test-only-'.padEnd(48, 'q');
  const logs = [];
  const running = startRunner(
    { PORT: '0', NOEMA_RUNNER_SECRET: SECRET, NOEMA_RUNNER_INSTANCE: `test-${process.pid}`, NOEMA_RUNNER_BACKEND: 'docker', NOEMA_RUNNER_DOCKER_RUNTIME: runtime, NOEMA_RUNNER_IMAGES: `bash=${IMAGE}` },
    { log: (level, event, attrs) => logs.push({ level, event, ...attrs }) },
  );
  const url = `http://127.0.0.1:${await running.port}`;
  const runner = runnerHttp({ url, secret: SECRET, now: Date.now });
  const run = (main, extra = {}) => runner.run({ language: 'bash', files: { 'main.sh': main }, ...extra });
  try {
    let r = await run('echo hello; echo to-stderr >&2');
    ok(r.ok && r.value.stdout === 'hello\n' && r.value.exitCode === 0 && r.value.phase === 'run', 'output: ' + JSON.stringify(r.ok ? r.value.stdout : r.error.message));
    ok(r.ok && r.value.stderr === 'to-stderr\n' && typeof r.value.runMs === 'number' && r.value.compileMs === 0,
      `the result line is parsed and stripped (stderr ${JSON.stringify(r.ok && r.value.stderr)}, runMs ${r.ok && r.value.runMs})`);
    r = await run('read a; read b; echo "$b-$a"', { stdin: 'one\ntwo\n' });
    ok(r.ok && r.value.stdout === 'two-one\n', 'stdin: ' + JSON.stringify(r.ok && r.value.stdout));
    r = await run('printf "%s|" "$@"; echo "$#"', { args: ['a b', "c'd", '$HOME'] });
    ok(r.ok && r.value.stdout === "a b|c'd|$HOME|3\n", 'args: ' + JSON.stringify(r.ok && r.value.stdout));
    r = await run('echo exit-code; exit 7');
    ok(r.ok && r.value.exitCode === 7 && !r.value.timedOut, 'exit code 7');
    let t = Date.now();
    r = await run('while :; do :; done', { limits: { wallMs: 2000 } });
    ok(r.ok && r.value.timedOut === true && Date.now() - t < 15_000, `an endless loop is cut at the wall limit: timedOut ${r.ok && r.value.timedOut}, ${Date.now() - t} ms`);
    t = Date.now();
    r = await run('x=0123456789abcdef; while :; do x="$x$x"; done', { limits: { memoryMb: 32 } });
    ok(r.ok && r.value.oom === true && r.value.exitCode === null, `a memory hog is out of memory (oom ${r.ok && r.value.oom}, ${Date.now() - t} ms)`);
    r = await run('wget -T 3 -q -O- http://1.1.1.1/ && echo REACHED || echo no-network; nslookup example.com >/dev/null 2>&1 && echo DNS || echo no-dns');
    ok(r.ok && /no-network/.test(r.value.stdout) && /no-dns/.test(r.value.stdout) && !/REACHED|DNS\n/.test(r.value.stdout), 'no network: ' + JSON.stringify(r.ok && r.value.stdout));
    r = await run('touch /in/x 2>/dev/null && echo IN-WRITABLE; touch /etc/x 2>/dev/null && echo ROOT-WRITABLE; echo ok > /work/f && cat /work/f; id -u');
    ok(r.ok && r.value.stdout === 'ok\n65532\n', '/in and the root are read-only, /work is the program’s, user 65532: ' + JSON.stringify(r.ok && r.value.stdout));
    r = await run('i=0; while [ $i -lt 30000 ]; do echo line-$i; i=$((i+1)); done', { limits: { outputKb: 4 } });
    ok(r.ok && r.value.truncated && r.value.stdout.length <= 4096 && r.value.exitCode === 0, 'output cut at 4 KB, the result line still read');
    const left = sh('docker', ['ps', '-aq', '--filter', 'label=app.kubernetes.io/part-of=noema-runner']).stdout.trim();
    ok(left === '', 'every container removed' + (left ? ': ' + left : ''));
    const vols = sh('docker', ['volume', 'ls', '-q', '--filter', 'dangling=true']).stdout.trim().split('\n').filter(Boolean).length;
    console.log(`  ·  dangling volumes on this Engine now: ${vols}`);

    const bad = await runnerHttp({ url, secret: SECRET.replace('q', 'z'), now: Date.now }).run({ language: 'bash', files: { 'main.sh': 'echo no' } });
    ok(!bad.ok && bad.error.code === 'runner.signature' && bad.error.status === 401, 'a wrong key is refused (401 runner.signature)');
    const body = JSON.stringify({ language: 'bash', files: { 'main.sh': 'echo once' } });
    const headers = { 'content-type': 'application/json', [SIGNATURE_HEADER]: signRequest(SECRET, 'POST', RUN_PATH, body, Date.now()) };
    const first = await fetch(url + RUN_PATH, { method: 'POST', headers, body });
    const firstBody = await first.json();
    ok(first.status === 200 && firstBody.result.stdout === 'once\n', 'a good signature runs');
    const again = await fetch(url + RUN_PATH, { method: 'POST', headers, body });
    ok(again.status === 401 && (await again.json()).params.why === 'replayed', 'the same signature again is refused (replay)');
    const old = { ...headers, [SIGNATURE_HEADER]: signRequest(SECRET, 'POST', RUN_PATH, body, Date.now() - 120_000) };
    const stale = await fetch(url + RUN_PATH, { method: 'POST', headers: old, body });
    ok(stale.status === 401, 'a signature older than 60 s is refused');
  } finally {
    await running.close();
  }
  console.log(fails ? `runner_docker: ${fails} FAILED` : 'runner_docker: all passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

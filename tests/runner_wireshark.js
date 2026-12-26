/* A published Wireshark task end to end on a real Docker Engine under gVisor (docs/adr/072 "Phase 5: Blender and
   Wireshark", docs/TOOL_TASKS.md §22), with the real runner and the API's pieces in this process
   (tests/runner_tool_desktop.js):
   • the image noema-run-wireshark, built from this tree FROM the desktop (or NOEMA_TEST_WIRESHARK_IMAGE);
   • a packs server routed as NOEMA_PACKS_URL is, serving a published pack with a wireshark@1 task (probe targets and an
     author's dissection) and its blob (tests/fixtures/wireshark/login.pcapng at <publisher>/<subject>/tool-files/<sha256>);
   • a local pack's Wireshark desktop is refused (NOEMA_RUNNER_DESKTOPS published);
   • code.open_workspace opens the published task: the image wireshark, the capture uploaded (the probe sees it with its
     sha256), Wireshark's window on :1 with the capture open, and a KasmVNC framebuffer update through the API's stream
     proxy that is not all black;
   • learn.check_tool_task with the PUBLISHED checks: the starter fails; the learner (uid 65532, in the workspace) exports
     the POST requests (`tshark -Y 'http.request.method == "POST"' -w exports/posts.pcapng`, what File ▸ Export Specified
     Packets writes) and adds an http.host column to the profile: the check passes (the export's digest is the one
     tools/tool_capture_digest.py computes); a broken export is read as not a capture (fileUnreadable), never graded;
     the answer's saved line names the export (missing before it is made, then its time: review 2 Q1), never the capture;
   • the seals: gVisor, uid 65532, a read-only root, no capabilities, no network;
   • timings (from the start of the open): the open (with the upload), Wireshark's window, the first frame; each probe
     and check.
   Skipped, with a message, when no Docker daemon answers. Run: node tests/runner_wireshark.js */
const path = require('path'), fs = require('fs');

if (!process.features.typescript) {
  const r = require('child_process').spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', __filename], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
const L = require('./runner_tool_desktop.js');
const { ok, sh, until, sha256 } = L;

const PUBLISHER = '6f1c2e0a-5b7d-4c3e-9a1f-2d8e4b6c0a11', SUBJECT = 'wireshark-basics', TASK = 'wireshark-find-the-login';
const CAPTURE = 'captures/login.pcapng', EXPORT = 'exports/posts.pcapng';
const FX = path.join(L.ROOT, 'tests/fixtures/wireshark');
const EXPECTED = JSON.parse(fs.readFileSync(path.join(FX, 'expected.json'), 'utf8'));
const POST = 'http.request.method == "POST"';
// `answered` needs tshark's second pass (review P1: http.response_in links a request to a LATER frame, as Wireshark's window)
const QUERIES = [
  { id: 'posts', capture: CAPTURE, filter: POST, fields: ['frame.number', 'http.host'] },
  { id: 'answered', capture: CAPTURE, filter: 'http.response_in', fields: ['frame.number', 'http.response_in'] },
];
const CHECKS = [
  { id: 'export', path: `captures[path=${EXPORT}].digest`, op: 'equals', value: EXPECTED['post-only'].digest },
  { id: 'column', path: 'wireshark.profiles[name=Default].columns[field=http.host].format', op: 'equals', value: '%Cus' },
  { id: 'host', path: 'wireshark.dissected[id=posts].columns[field=http.host].values', op: 'includes', value: 'shop.example' },
];
// the profile's columns with an http.host column added (Edit ▸ Preferences ▸ Columns, or a column applied from the packet
// details), as Wireshark 4.4 writes gui.column.format
const COLUMNS = 'gui.column.format: "No.", "%m", "Time", "%t", "Source", "%s", "Destination", "%d", "Protocol", "%p", "Length", "%L", "Info", "%i", "Host", "%Cus:http.host:0:R"';

(async () => {
  const d = L.docker('runner_wireshark');
  if (!d) return;
  const ref = L.image('wireshark');
  const size = sh('docker', ['image', 'inspect', ref, '--format', '{{.Size}}']).stdout.trim();
  console.log(`  image ${ref}: ${Math.round(Number(size) / 1e6)} MB uncompressed`);

  const capture = fs.readFileSync(path.join(FX, 'login.pcapng'));
  const sha = sha256(capture);
  const packs = await L.packsServer();
  packs.put(`${PUBLISHER}/${SUBJECT}.json`, L.packOf(SUBJECT, {
    id: TASK, tool: 'wireshark@1', checks: CHECKS,
    workspace: { image: 'wireshark', blobs: { [CAPTURE]: { sha256: sha, bytes: capture.length } }, open: CAPTURE,
      probe: { targets: [CAPTURE, EXPORT], queries: QUERIES } },
  }));
  packs.put(`${PUBLISHER}/${SUBJECT}/tool-files/${sha}`, capture);
  const c = await L.compose({ id: 'wireshark', ref, runtime: d.runtime, packsBase: packs.base });
  const timings = {};
  try {
    console.log('a local pack’s Wireshark desktop');
    const local = await c.bus.call('code.open_workspace', { activityId: TASK, kind: 'desktop', image: 'wireshark' }, c.me);
    ok(!local.ok && local.error.code === 'input.constraint' && local.error.params.rule === 'workspace.desktops',
      `refused: desktops only for a task of a published course (${local.ok ? 'opened' : local.error.params.rule})`);

    console.log('the published task, through the API');
    const openT0 = Date.now();
    const opened = await c.bus.call('code.open_workspace', { activityId: TASK, publisher: PUBLISHER, subject: SUBJECT, kind: 'desktop' }, c.me);
    timings.openMs = Date.now() - openT0;
    ok(opened.ok, `code.open_workspace: ${opened.ok ? `${timings.openMs} ms (the desktop started, the capture uploaded)` : opened.error.code + ' ' + opened.error.message}`);
    if (!opened.ok) throw new Error('no desktop');
    const ws = opened.value.data.workspaceId;
    ok(opened.value.data.workspace.image === 'wireshark', `the published task's image: ${opened.value.data.workspace.image}`);
    ok(packs.asked.includes(`${PUBLISHER}/${SUBJECT}.json`) && packs.asked.includes(`${PUBLISHER}/${SUBJECT}/tool-files/${sha}`),
      `the pack and its blob were read from the packs URL: ${packs.asked.join(', ')}`);
    const box = `noema-ws-${ws}`;
    L.seals(box, d.runtime);
    const lim = JSON.parse(sh('docker', ['inspect', box]).stdout)[0].HostConfig;
    ok(lim.NanoCpus === 2e9 && lim.Memory === 2048 * 1024 * 1024 && lim.PidsLimit === 256 && lim.ShmSize === 256 * 1024 * 1024,
      `Wireshark's limits: ${lim.NanoCpus / 1e9} CPUs, ${lim.Memory / 1048576} MB, ${lim.PidsLimit} processes, /dev/shm ${lim.ShmSize / 1048576} MB`);
    const live = L.asLearner(box, 'test ! -u /usr/bin/dumpcap && timeout 10 dumpcap -i eth0 -a duration:1 -w /tmp/d.pcapng >/dev/null 2>&1 && echo CAPTURED || echo refused');
    ok(live.stdout.trim() === 'refused', `no live capture: dumpcap on eth0 is ${live.stdout.trim()}`);

    // the capture arrived whole: the common probe's sha256; Wireshark's probe reads it
    let t0 = Date.now();
    const p0 = await c.runner.probe(ws, c.owner, { targets: { targets: [CAPTURE, EXPORT], queries: QUERIES } });
    timings.probeMs = Date.now() - t0;
    const f0 = p0.ok ? p0.value.files.find(f => f.path === CAPTURE) : null;
    ok(f0 && f0.sha256 === sha && f0.size === capture.length, `the capture arrived as published: ${CAPTURE} ${f0?.size} bytes, sha256 ${f0?.sha256?.slice(0, 12)}… (probe ${timings.probeMs} ms, with one tshark query)`);
    const cap0 = p0.ok ? (p0.value.captures || []).find(x => x.path === CAPTURE) : null;
    ok(cap0 && cap0.ok === true && cap0.frames === EXPECTED['login.pcapng'].frames && cap0.digest === EXPECTED['login.pcapng'].digest,
      `Wireshark's probe reads it: ${cap0?.frames} frames, the fixture's digest`);
    const answered = p0.ok ? (p0.value.wireshark?.dissected || []).find(q => q.id === 'answered') : null;
    ok(answered && answered.ok && answered.count >= 1 && answered.columns[1].values.every(v => /^\d+$/.test(v)),
      `a dissection on a field of a later frame (http.response_in) keeps what Wireshark shows (two passes): ${JSON.stringify(answered).slice(0, 200)}`);

    // Wireshark's window on :1, with the capture open (its title names it)
    const win = () => sh('docker', ['exec', box, 'sh', '-c', 'xwininfo -root -tree 2>/dev/null | grep -i "wireshark"']).stdout;
    ok(await until(() => /"login\.pcapng": \("wireshark"/.test(win()), 90_000, 250), `Wireshark's window on :1 with ${CAPTURE}: ${JSON.stringify((win().split('\n').find(l => l.includes('login.pcapng')) || '').trim().slice(0, 160))}`);
    timings.windowMs = Date.now() - openT0;
    const frame = await L.firstFrame(c, ws, 90_000);
    timings.firstFrameMs = Date.now() - openT0;
    ok(!frame.timedOut && frame.nonBlack > 0, `a KasmVNC framebuffer update through the API that is not all black: ${frame.w}×${frame.h}, ${frame.bpp} bpp, ${frame.colours} colours, ${frame.nonBlack} lit samples, ${frame.ms} ms after the stream opened, ${timings.firstFrameMs} ms after the open began`);
    if (frame.before.nonBlack <= 16) console.log(`  ⚠️  before the viewer's resize the frame was all black (${frame.before.colours} colours, ${frame.before.nonBlack} lit samples)`);

    const check = async label => {
      const t = Date.now();
      const r = await c.bus.call('learn.check_tool_task', {
        activityId: TASK, publisher: PUBLISHER, subject: SUBJECT, tool: 'wireshark@1', environment: 'workspace', scope: ws,
        assertions: CHECKS, hintsUsed: 0,
      }, c.me);
      timings[`check_${label}Ms`] = Date.now() - t;
      return r;
    };
    const first = await check('starter');
    ok(first.ok && first.value.data.passed === false && first.value.data.assertionsFrom === 'published',
      `the starter: not passed (${L.told(first)}; ${timings.check_starterMs} ms)`);
    // review 2 Q1: the saved line names the learner's export, never the starting capture: missing before it is made
    const sv1 = first.ok ? first.value.data.saved : null;
    ok(sv1 && sv1.file === EXPORT && sv1.problem === 'missing' && !sv1.others,
      `before the export the saved line is “We found no saved ${EXPORT}”: ${JSON.stringify(sv1)}`);

    // the learner: the POST requests exported, an http.host column in the profile
    t0 = Date.now();
    const done = L.asLearner(box, `mkdir -p exports && tshark -n -r ${CAPTURE} -Y '${POST}' -w ${EXPORT} 2>&1 && ` +
      `printf '%s\\n' '${COLUMNS}' >> ~/.config/wireshark/preferences && tshark -r ${EXPORT} 2>/dev/null | wc -l`);
    ok(done.stdout.trim() === String(EXPECTED['post-only'].frames), `the learner exported the POST requests (${done.stdout.trim()} frame) and added the column (${Date.now() - t0} ms)` +
      (done.status === 0 ? '' : ': ' + (done.stdout + done.stderr).slice(-400)));
    const second = await check('done');
    ok(second.ok && second.value.data.passed === true && second.value.data.score === 1, `the export and the column: passed (${L.told(second)}; ${timings.check_doneMs} ms)`);
    ok(second.ok && second.value.data.pack && second.value.data.pack.differs === false, 'graded with the published pack’s checks (pack.differs false)');
    const sv2 = second.ok ? second.value.data.saved : null;
    const exportedAt = Number(L.asLearner(box, `stat -c %Y ${EXPORT}`).stdout.trim()) * 1000;
    ok(sv2 && sv2.file === EXPORT && !sv2.problem && Math.abs(Date.parse(sv2.at) - exportedAt) < 2000,
      `after it, “Checked ${EXPORT} as saved at …” with the export's own time: ${JSON.stringify(sv2)}`);

    // a broken export: the probe says it is not a capture, and the check does not pass on it
    L.asLearner(box, `head -c 4096 /dev/urandom > ${EXPORT}`);
    const broken = await check('broken');
    const exp = broken.ok ? broken.value.data.results.find(r => r.id === 'export') : null;
    ok(broken.ok ? broken.value.data.passed === false && exp && exp.ok === false : broken.error.code === 'workspace.probe',
      `a broken ${EXPORT}: ${broken.ok ? `not passed (${L.told(broken)})` : `refused (${broken.error.code})`}`);
    const pb = await c.runner.probe(ws, c.owner, { targets: { targets: [EXPORT] } });
    const capB = pb.ok ? (pb.value.captures || []).find(x => x.path === EXPORT) : null;
    ok(capB && capB.ok === false && capB.error === 'notCapture', `the probe reads it as not a capture: ${pb.ok ? JSON.stringify(capB).slice(0, 160) : pb.error.code}`);

    await c.bus.call('code.close_workspace', { workspaceId: ws }, c.me);
  } catch (e) {
    ok(false, String(e && e.stack || e));
  } finally {
    await c.close();
    packs.close();
  }
  console.log('  timings: ' + JSON.stringify(timings));
  await L.sleep(800);
  const left = L.leftovers(c.instance);
  ok(left === '', 'every workspace container removed' + (left ? ': ' + left : ''));
  process.exit(L.failures() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

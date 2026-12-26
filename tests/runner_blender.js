/* A published Blender task end to end on a real Docker Engine under gVisor (docs/adr/072 "Phase 5: Blender and Wireshark",
   docs/TOOL_TASKS.md §21), with the real runner and the API's pieces in this process (tests/runner_tool_desktop.js):
   • the image noema-run-blender, built from this tree FROM the desktop (or NOEMA_TEST_BLENDER_IMAGE);
   • a packs server routed as NOEMA_PACKS_URL is, serving a published pack with a blender@1 task and its blob
     (tests/fixtures/blender/starter-mug.blend at <publisher>/<subject>/tool-files/<sha256>);
   • a local pack's Blender desktop is refused (NOEMA_RUNNER_DESKTOPS published);
   • code.open_workspace opens the published task: the image blender, the blob uploaded (the probe sees it with its
     sha256), Blender's window on :1 with the file open, and a KasmVNC framebuffer update through the API's stream proxy that
     is not all black, already before the viewer resizes the session (review W8: no black screen until a resize);
   • learn.check_tool_task with the PUBLISHED checks: the starter fails; the learner (uid 65532, `blender -b` in the
     workspace, as Blender's own UI would save it) adds the Solidify, the Subdivision and the red "Glaze" and saves over the
     file: the check passes; a broken file is read as unreadable (fileUnreadable), never graded as the mug;
   • the seals: gVisor, uid 65532, a read-only root, no capabilities, no network;
   • timings (from the start of the open): the open (with the upload), Blender's window, the first frame; each probe and check.
   NOEMA_TEST_BEFORE_MS (default 20000): how long the frame before any resize may take to light up.
   Skipped, with a message, when no Docker daemon answers. Run: node tests/runner_blender.js */
const path = require('path'), fs = require('fs');

if (!process.features.typescript) {
  const r = require('child_process').spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', __filename], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
const L = require('./runner_tool_desktop.js');
const { ok, sh, until, sha256 } = L;

const PUBLISHER = '6f1c2e0a-5b7d-4c3e-9a1f-2d8e4b6c0a11', SUBJECT = 'blender-basics', TASK = 'blender-first-mug';
const FILE = 'mug.blend';
const at = `blender.files[path=${FILE}]`;
const CHECKS = [
  { id: 'saved', path: `${at}.ok`, op: 'equals', value: true },
  { id: 'solidify', path: `${at}.objects[name=Mug].modifiers[type=SOLIDIFY].thickness`, op: 'range', min: 0.02, max: 0.1 },
  { id: 'subsurf', path: `${at}.objects[name=Mug].modifiers[type=SUBSURF].levels`, op: 'range', min: 2 },
  { id: 'glaze', path: `${at}.objects[name=Mug].materials`, op: 'includes', value: 'Glaze' },
  { id: 'red', path: `${at}.materials[name=Glaze].principled.baseColor[0]`, op: 'range', min: 0.5 },
  { id: 'png', path: `${at}.scenes[name=Scene].render.fileFormat`, op: 'equals', value: 'PNG' },
];
// what the learner does in Blender, done here by Blender itself as the learner: the modifiers, the material, the output,
// then File ▸ Save over the same file
const FINISH = `
import bpy
mug = bpy.data.objects["Mug"]
s = mug.modifiers.new("Solidify", "SOLIDIFY"); s.thickness = 0.05
d = mug.modifiers.new("Subdivision", "SUBSURF"); d.levels = 2; d.render_levels = 2
g = bpy.data.materials.new("Glaze")
b = next(n for n in g.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
b.inputs["Base Color"].default_value = (0.8, 0.05, 0.05, 1.0)
mug.data.materials.append(g)
bpy.context.scene.render.image_settings.file_format = "PNG"
bpy.ops.wm.save_mainfile()
print("saved-the-mug")
`;

(async () => {
  const d = L.docker('runner_blender');
  if (!d) return;
  const ref = L.image('blender');
  const size = sh('docker', ['image', 'inspect', ref, '--format', '{{.Size}}']).stdout.trim();
  console.log(`  image ${ref}: ${Math.round(Number(size) / 1e6)} MB uncompressed`);

  const starter = fs.readFileSync(path.join(L.ROOT, 'tests/fixtures/blender/starter-mug.blend'));
  const sha = sha256(starter);
  const packs = await L.packsServer();
  packs.put(`${PUBLISHER}/${SUBJECT}.json`, L.packOf(SUBJECT, {
    id: TASK, tool: 'blender@1', checks: CHECKS,
    workspace: { image: 'blender', blobs: { [FILE]: { sha256: sha, bytes: starter.length } }, open: FILE, probe: { targets: [FILE] } },
  }));
  packs.put(`${PUBLISHER}/${SUBJECT}/tool-files/${sha}`, starter);
  const c = await L.compose({ id: 'blender', ref, runtime: d.runtime, packsBase: packs.base });
  const timings = {};
  try {
    console.log('a local pack’s Blender desktop');
    const local = await c.bus.call('code.open_workspace', { activityId: TASK, kind: 'desktop', image: 'blender' }, c.me);
    ok(!local.ok && local.error.code === 'input.constraint' && local.error.params.rule === 'workspace.desktops',
      `refused: desktops only for a task of a published course (${local.ok ? 'opened' : local.error.params.rule})`);

    console.log('the published task, through the API');
    const openT0 = Date.now();
    let t0 = openT0;
    const opened = await c.bus.call('code.open_workspace', { activityId: TASK, publisher: PUBLISHER, subject: SUBJECT, kind: 'desktop' }, c.me);
    timings.openMs = Date.now() - t0;
    ok(opened.ok, `code.open_workspace: ${opened.ok ? `${timings.openMs} ms (the desktop started, the blob uploaded)` : opened.error.code + ' ' + opened.error.message}`);
    if (!opened.ok) throw new Error('no desktop');
    const ws = opened.value.data.workspaceId;
    ok(opened.value.data.workspace.image === 'blender', `the published task's image: ${opened.value.data.workspace.image}`);
    ok(packs.asked.includes(`${PUBLISHER}/${SUBJECT}.json`) && packs.asked.includes(`${PUBLISHER}/${SUBJECT}/tool-files/${sha}`),
      `the pack and its blob were read from the packs URL: ${packs.asked.join(', ')}`);
    const box = `noema-ws-${ws}`;
    L.seals(box, d.runtime);
    const lim = JSON.parse(sh('docker', ['inspect', box]).stdout)[0].HostConfig;
    ok(lim.NanoCpus === 3e9 && lim.Memory === 4096 * 1024 * 1024 && lim.PidsLimit === 512 && lim.ShmSize === 512 * 1024 * 1024,
      `Blender's limits: ${lim.NanoCpus / 1e9} CPUs, ${lim.Memory / 1048576} MB, ${lim.PidsLimit} processes, /dev/shm ${lim.ShmSize / 1048576} MB`);

    // the file arrived whole: the common probe's sha256
    t0 = Date.now();
    const p0 = await c.runner.probe(ws, c.owner, { targets: { targets: [FILE] } });
    timings.probeMs = Date.now() - t0;
    const f0 = p0.ok ? p0.value.files.find(f => f.path === FILE) : null;
    ok(f0 && f0.sha256 === sha && f0.size === starter.length, `the starter arrived as published: ${FILE} ${f0?.size} bytes, sha256 ${f0?.sha256?.slice(0, 12)}… (probe ${timings.probeMs} ms)`);
    ok(p0.ok && p0.value.blender?.main === FILE && p0.value.blender.files?.[0]?.ok === true, `Blender's probe reads it: main ${p0.ok ? p0.value.blender?.main : p0.error.code}`);

    // Blender's window on :1, with the file open (its title names it)
    const win = () => sh('docker', ['exec', box, 'sh', '-c', 'xwininfo -root -tree 2>/dev/null | grep -i "blender"']).stdout;
    ok(await until(() => /mug\.blend/.test(win()), 90_000, 250), `Blender's window on :1 with ${FILE}: ${JSON.stringify(win().trim().split('\n')[0]?.trim().slice(0, 160))}`);
    timings.windowMs = Date.now() - openT0;
    const cmd = sh('docker', ['exec', box, 'sh', '-c', 'pgrep -af "^/opt/blender/blender " | head -n 1']).stdout.trim();
    ok(/--gpu-backend opengl/.test(cmd) && cmd.endsWith(`/home/learner/${FILE}`), `the app line: ${cmd.slice(0, 200)}`);
    const frame = await L.firstFrame(c, ws, 90_000, { beforeMs: Number(process.env.NOEMA_TEST_BEFORE_MS ?? 20_000) });
    timings.firstFrameMs = Date.now() - openT0;
    ok(!frame.timedOut && frame.nonBlack > 0, `a KasmVNC framebuffer update through the API that is not all black: ${frame.w}×${frame.h}, ${frame.bpp} bpp, ${frame.colours} colours, ${frame.nonBlack} lit samples, ${frame.ms} ms after the stream opened, ${timings.firstFrameMs} ms after the open began`);
    // review W8 of phase 5: Blender's first paint must reach the screen without a resize (the image's noema-expose asks for
    // Expose events once Blender's window shows, and noema-desktop starts it only once openbox manages windows): the frame
    // before the viewer's resize is lit, or the test fails
    ok(frame.before.nonBlack > 16 && frame.before.colours > 8, `the frame before any resize is not black: ${frame.before.colours} colours, ${frame.before.nonBlack} lit samples${frame.resized ? ' (only the resize lit it)' : ''}`);

    // the check, with the published checks: the starter fails
    const check = async label => {
      const t = Date.now();
      const r = await c.bus.call('learn.check_tool_task', {
        activityId: TASK, publisher: PUBLISHER, subject: SUBJECT, tool: 'blender@1', environment: 'workspace', scope: ws,
        assertions: CHECKS, hintsUsed: 0,
      }, c.me);
      timings[`check_${label}Ms`] = Date.now() - t;
      return r;
    };
    const first = await check('starter');
    ok(first.ok && first.value.data.passed === false && first.value.data.assertionsFrom === 'published',
      `the starter: not passed (${L.told(first)}; ${timings.check_starterMs} ms)`);

    // the learner finishes the mug and saves over the file (Blender, as the learner)
    t0 = Date.now();
    const done = L.asLearner(box, `blender -b --factory-startup --offline-mode ${FILE} --python-exit-code 3 --python-expr '${FINISH.replace(/'/g, "'\\''")}' 2>&1 | grep -c saved-the-mug`);
    ok(done.stdout.trim() === '1', `blender -b as the learner saved the finished mug over ${FILE} (${Date.now() - t0} ms)` + (done.stdout.trim() === '1' ? '' : ': ' + (done.stdout + done.stderr).slice(-500)));
    const second = await check('done');
    ok(second.ok && second.value.data.passed === true && second.value.data.score === 1, `the finished mug: passed (${L.told(second)}; ${timings.check_doneMs} ms)`);
    ok(second.ok && second.value.data.pack && second.value.data.pack.differs === false, 'graded with the published pack’s checks (pack.differs false)');
    // Q2 A: the answer names the save it read (“Checked mug.blend as saved at …”)
    const sv = second.ok ? second.value.data.saved : null;
    ok(sv && sv.file === FILE && !sv.problem && Math.abs(Date.parse(sv.at) - Date.now()) < 120_000, `the answer names the save it read: ${JSON.stringify(sv)}`);

    // a broken file: Blender cannot open it; the probe says so for that file and the check does not pass on it
    L.asLearner(box, `head -c 4096 /dev/urandom > ${FILE}`);
    const broken = await check('broken');
    const saved = broken.ok ? broken.value.data.results.find(r => r.id === 'saved') : null;
    ok(broken.ok ? broken.value.data.passed === false && saved && saved.ok === false : broken.error.code === 'workspace.probe',
      `a broken ${FILE}: ${broken.ok ? `not passed, the file read as ${saved?.got} (${L.told(broken)})` : `refused (${broken.error.code})`}`);
    ok(broken.ok && broken.value.data.saved?.problem === 'unreadable', `and its saved line says the file could not be read: ${broken.ok ? JSON.stringify(broken.value.data.saved) : ''}`);
    const pb = await c.runner.probe(ws, c.owner, { targets: { targets: [FILE] } });
    ok(pb.ok && pb.value.blender?.files?.[0]?.ok === false && pb.value.blender.files[0].error === 'unreadable',
      `the probe reads it as unreadable: ${pb.ok ? JSON.stringify(pb.value.blender?.files?.[0]).slice(0, 160) : pb.error.code}`);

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

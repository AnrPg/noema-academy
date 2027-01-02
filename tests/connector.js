/* The Claude connector (src/connector, bundled as tools/build.py does) against the Supabase emulator: OAuth discovery, MCP protocol,
   upload → check → register, and the app side (consent page, the subject appearing in the picker).
   Usage: node tests/connector.js <prepared-repo-dir>   (needs dist/site and the demo-physics fixture) */
const { chromium } = require(process.env.PW || 'playwright');
const path = require('path'), fs = require('fs'), os = require('os');
const { start } = require('./mock_supabase');
const { connectorHandler, removeConnector } = require('./connector_fn');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const PORT = 54331, BASE = `http://localhost:${PORT}`;

(async () => {
  const cfgJs = `window.NOEMA_CONFIG = { appName: 'noema-academy', siteUrl: '${BASE}', supabaseUrl: '${BASE}', supabaseKey: 'sb_publishable_test', autoBackupMinutes: 5, askSubjectOnStart: true, onboarding: false, shell: false };`;
  const srv = await start({ port: PORT, staticDir: path.join(ROOT, 'dist', 'site'), configOverride: cfgJs });
  // the public library may be read by other apps (Meletee fetches registry.js and pack.json as data)
  ok(/\/library\/\*\n(  .+\n)*  Access-Control-Allow-Origin: \*\n/.test(fs.readFileSync(path.join(ROOT, 'dist/site/_headers'), 'utf8')), '_headers: the public library allows cross-origin reads');
  // the function exactly as tools/build.py bundles it (tests/connector_fn.js), but pointed at the emulator
  const CFG = { siteUrl: BASE, supabaseUrl: BASE, supabaseKey: 'sb_publishable_test', storageChunkBytes: 4500, library: [{ id: 'databricks', title: 'Databricks', counts: { chapters: 13, exercises: 1715 } }] };
  const DOCS = { workflow: fs.readFileSync(path.join(ROOT, 'skill/noema-pack-builder/SKILL.md'), 'utf8'), content: fs.readFileSync(path.join(ROOT, 'tools/CONTENT_SPEC.md'), 'utf8'), visual: fs.readFileSync(path.join(ROOT, 'docs/VISUAL.md'), 'utf8'), bridge: fs.readFileSync(path.join(ROOT, 'docs/BRIDGE.md'), 'utf8'), pipelines: fs.readFileSync(path.join(ROOT, 'docs/PIPELINES.md'), 'utf8'),
    pipelineSteps: JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/pipelines/steps.json'), 'utf8')).steps,
    pipelineFlows: Object.fromEntries(fs.readdirSync(path.join(ROOT, 'tools/pipelines')).map(f => JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/pipelines', f), 'utf8'))).filter(f => f.format === 'noema.pipeline/v1').map(f => [f.id, f])) };
  const handler = await connectorHandler(ROOT, { config: CFG, docs: DOCS });
  const call = async (body, token, method = 'POST', url = BASE + '/mcp') => {
    const r = await handler(new Request(url, { method, headers: Object.assign({ 'content-type': 'application/json' }, token ? { authorization: 'Bearer ' + token } : {}), body: method === 'POST' ? JSON.stringify(body) : undefined }));
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) { }
    return { status: r.status, headers: r.headers, json: j, text: t };
  };
  console.log('— OAuth discovery & protocol');
  const un = await call({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  ok(un.status === 401 && /resource_metadata="[^"]+\/\.well-known\/oauth-protected-resource\/mcp"/.test(un.headers.get('www-authenticate') || ''), 'no token → 401 with the resource_metadata pointer (starts Claude’s sign-in)');
  const prm = await call(null, null, 'GET', BASE + '/.well-known/oauth-protected-resource/mcp');
  ok(prm.json?.resource === BASE + '/mcp' && prm.json?.authorization_servers?.[0] === BASE + '/auth/v1', 'protected-resource metadata names the MCP URL and Supabase Auth as authorization server');
  ok((await call({ jsonrpc: '2.0', id: 1, method: 'initialize' }, 'forged-token')).status === 401, 'a forged token is rejected');
  const su = await (await fetch(BASE + '/auth/v1/signup', { method: 'POST', headers: { apikey: 'k', 'content-type': 'application/json' }, body: JSON.stringify({ email: 'claude-user@example.com', password: 'secret123' }) })).json();
  const T = su.access_token;
  const init = await call({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-ai', version: '1' } } }, T);
  ok(init.json?.result?.protocolVersion === '2025-06-18' && init.json.result.serverInfo.name === 'noema-academy' && init.json.result.capabilities.tools, 'initialize negotiates the protocol version');
  ok((await call({ jsonrpc: '2.0', method: 'notifications/initialized' }, T)).status === 202, 'notifications get 202 Accepted');
  const tl = await call({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, T);
  const names = (tl.json?.result?.tools || []).map(t => t.name);
  ok(['noema_whoami', 'noema_authoring_guide', 'noema_list_subjects', 'noema_get_pack_url', 'noema_start_upload', 'noema_finish_upload', 'noema_save_pack', 'noema_pipeline', 'noema_save_translation'].every(n => names.includes(n)), 'tools/list: ' + names.join(', '));
  const tool = async (name, args) => (await call({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name, arguments: args } }, T)).json?.result;
  { // the compact endpoint for OpenAI Codex (src/connector/listing.ts): every tool, a small list, the rest of each text in the answer
    const ctl = await call({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, T, 'POST', BASE + '/mcp/compact');
    const cn = (ctl.json?.result?.tools || []).map(t => t.name);
    ok(cn.length === names.length && ['noema_start_upload', 'noema_save_roadmap_translation'].every(n => cn.includes(n)) && ctl.text.length < 38000 && tl.text.length > ctl.text.length,
      `/mcp/compact lists every tool in ${ctl.text.length} bytes (/mcp: ${tl.text.length})`);
    const cw = (await call({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'noema_whoami', arguments: {} } }, T, 'POST', BASE + '/mcp/compact')).json?.result;
    ok(/claude-user@example\.com/.test(cw?.content?.[0]?.text || ''), '/mcp/compact answers tool calls like /mcp');
    const cp = await call(null, null, 'GET', BASE + '/.well-known/oauth-protected-resource/mcp/compact');
    ok(cp.json?.resource === BASE + '/mcp/compact', 'the compact endpoint has its own protected-resource metadata');
  }
  ok(['noema_vault_fields_queue', 'noema_vault_fields_find', 'noema_vault_fields_save'].every(n => names.includes(n)) && /Only the app's admins/.test((await tool('noema_vault_fields_queue', {})).content[0].text)
    && /every UI locale/.test((await tool('noema_vault_fields_save', { items_json: '[{"names":{"en":"Bird biology"}}]' })).content[0].text), 'vault fields: the tools for Claude; only admins review; an accepted field needs a name in every locale');
  const g = await tool('noema_authoring_guide', { part: 'visual' });
  ok(/minExercisesPerPicture|Pictures from the sources/.test(g.content[0].text), 'authoring guide returns the visual contract');
  ok(/claude-user@example\.com/.test((await tool('noema_whoami', {})).content[0].text), 'whoami shows the connected account');
  const tk = (await tool('noema_get_toolkit', {})).content[0].text;
  ok(tk.includes(BASE + '/downloads/noema-pack-builder.zip') && /unzip/.test(tk), 'toolkit tool: works without the skill installed (zip url + commands)');
  const zr = await fetch(BASE + '/downloads/noema-pack-builder.zip'); ok(zr.ok && (await zr.arrayBuffer()).byteLength > 10000, 'the toolkit zip is served by the website');
  const pl = await call({ jsonrpc: '2.0', id: 4, method: 'prompts/list' }, T);
  ok(pl.json?.result?.prompts?.[0]?.name === 'create_subject', 'prompts/list offers “Create a noema-academy subject”');
  const pg = await call({ jsonrpc: '2.0', id: 5, method: 'prompts/get', params: { name: 'create_subject', arguments: { title: 'Heart', language: 'el' } } }, T);
  ok(/"Heart"/.test(pg.json?.result?.messages?.[0]?.content?.text) && /noema_get_toolkit/.test(pg.json.result.messages[0].content.text), 'prompts/get fills in the title and tells Claude how to work without the skill');

  console.log('— pictures: search the whole web, get one (pages and Wikimedia file pages resolved, shown to Claude)');
  ok(names.includes('noema_image_search') && names.includes('noema_image_fetch'), 'tools: noema_image_search + noema_image_fetch');
  { const PNGB = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const seen = [];
    globalThis.NOEMA_IMG_FETCH = async url => { const u = new URL(url); seen.push(u.href);
      const R = (b, t, st = 200, h = {}) => new Response(b, { status: st, headers: { 'content-type': t, ...h } });
      if (u.hostname === 'www.bing.com') return R('<a m="{&quot;murl&quot;:&quot;https://www.textbook.org/fig/fork.png&quot;,&quot;purl&quot;:&quot;https://www.textbook.org/ch5&quot;,&quot;t&quot;:&quot;Replication fork&quot;}"></a>', 'text/html');
      if (u.hostname === 'commons.wikimedia.org' && u.pathname === '/w/api.php') return R(JSON.stringify({ query: { pages: {} } }), 'application/json');
      if (u.hostname === 'commons.wikimedia.org' && u.pathname.startsWith('/wiki/Special:FilePath/')) return R('', 'text/plain', 302, { location: 'https://upload.wikimedia.org/wikipedia/commons/4/4c/DNA.png' });
      if (u.hostname === 'upload.wikimedia.org') return R(PNGB, 'image/png');
      return R('down', 'text/plain', 503);
    };
    const s1 = (await tool('noema_image_search', { query: 'replication fork' })).content[0].text;
    ok(/1 pictures for “replication fork”/.test(s1) && /image: https:\/\/www\.textbook\.org\/fig\/fork\.png/.test(s1) && /page: https:\/\/www\.textbook\.org\/ch5/.test(s1) && /unavailable now: .*openverse/.test(s1), 'noema_image_search: web-wide results (Bing) with image + page; unavailable sources named');
    const f1 = await tool('noema_image_fetch', { url: 'https://commons.wikimedia.org/wiki/File:DNA_Structure%2BKey%2BLabelled.pn_NoBB.png', media_id: 'dna', alt: 'DNA' });
    const entry = JSON.parse(f1.content[0].text.match(/\{"id":"dna".*\}/)[0]);
    ok(!f1.isError && f1.content[1]?.type === 'image' && f1.content[1].mimeType === 'image/png' && seen.some(x => x.includes('Special:FilePath')), 'noema_image_fetch: the Commons FILE PAGE (the link that failed) → the picture, shown to Claude');
    ok(entry.fetch === 'app' && entry.url === 'https://upload.wikimedia.org/wikipedia/commons/4/4c/DNA.png' && entry.w === 1 && entry.h === 1 && /commons\.wikimedia\.org\/wiki\/File:/.test(entry.page), 'and a ready media.json entry: "fetch": "app", the file url, its size, the page as source');
    const f2 = await tool('noema_image_fetch', { url: 'http://169.254.169.254/latest/meta-data' });
    ok(f2.isError && /not allowed/.test(f2.content[0].text), 'private addresses are refused');
    delete globalThis.NOEMA_IMG_FETCH; }

  console.log('— uploading an original source file');
  const ss = (await tool('noema_start_source_upload', { subject_id: 'physics-by-claude', source_id: 'part1', filename: 'Κεφ 5 βιβλίο.pdf' })).content[0].text;
  const surl = ss.match(/https?:\/\/\S+upload\/sign\S+/)[0];
  const up = await fetch(surl, { method: 'PUT', headers: { 'x-upsert': 'true', apikey: 'k' }, body: Buffer.from('%PDF-1.4 x') });
  const me = Object.values(srv.state.users).find(u => u.email === 'claude-user@example.com').id;
  ok(up.ok && Object.keys(srv.state.files).includes(`${me}/sources/physics-by-claude/part1/file.pdf`) && /Κεφ 5 βιβλίο\.pdf/.test(JSON.stringify(srv.srcfiles(me, 'physics-by-claude'))) && !srv.state.kv[me]?.['a:srcfiles:physics-by-claude'], 'source files: signed upload (ASCII storage path) + registered as a row of noema_source_files with the original name (no kv map)');

  console.log('— saving a pack');
  const fx = path.join(ROOT, 'tests/fixtures/demo-physics');
  const pack = (p => (p.translations.fr = { chapters: JSON.parse(fs.readFileSync(path.join(ROOT, 'library/subjects/demo-physics/tr.fr.json'), 'utf8')).chapters }, p))(JSON.parse(fs.readFileSync(path.join(ROOT, 'library/subjects/demo-physics/pack.json'), 'utf8')));   // the French chapter inline, as an older pack carries it
  pack.subject = { ...pack.subject, id: 'physics-by-claude', title: 'Physics by Claude', owner: null };
  pack.builtAt = '2026-11-01T00:00:00Z';   // built before Q0 (QUALITY.gradual.since): this suite tests the saving, tests/gradual.js the rules
  ok((await tool('noema_start_upload', { subject_id: 'databricks' })).isError, 'library ids are protected');
  const su1 = await tool('noema_start_upload', { subject_id: 'physics-by-claude' });
  const url = (su1.content[0].text.match(/https?:\/\/\S+token=\S+/) || [])[0];
  ok(!!url && /apikey: sb_publishable_test/.test(su1.content[0].text), 'start_upload returns a signed URL + a curl command');
  const fin0 = await tool('noema_finish_upload', { subject_id: 'physics-by-claude' });
  ok(fin0.isError && /No uploaded file/.test(fin0.content[0].text), 'finish before upload explains what to do');
  const put = await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-upsert': 'true', apikey: 'sb_publishable_test' }, body: JSON.stringify(pack) });
  ok(put.ok, 'the sandbox-side PUT to the signed URL works (like curl)');
  const fin = await tool('noema_finish_upload', { subject_id: 'physics-by-claude' });
  ok(!fin.isError && /Physics by Claude/.test(fin.content[0].text) && /11 visual/.test(fin.content[0].text), 'finish_upload checks and registers: ' + fin.content[0].text.split('\n')[0].slice(0, 110));
  const uid = Object.values(srv.state.users)[0].id;
  // sagas (docs/CLAUDE_CONNECTOR.md §Sagas): the same upload finished again does nothing twice
  { const inboxOf = () => Object.keys(srv.state.kv[uid] || {}).filter(k => k.startsWith('a:inbox:') || k.startsWith('a:curin:')).length, meta0 = srv.state.kv[uid]['a:packmeta:physics-by-claude']?.updated_at, in0 = inboxOf();
    const again = await tool('noema_finish_upload', { subject_id: 'physics-by-claude' });
    const sg = srv.sagas(uid).filter(r => r.kind === 'pack');
    ok(!again.isError && /already saved by an earlier call/.test(again.content[0].text) && srv.state.kv[uid]['a:packmeta:physics-by-claude']?.updated_at === meta0 && inboxOf() === in0 && sg.length === 1 && sg[0].status === 'done',
      'finish_upload twice with the same upload: the first answer again, nothing written twice (one saga, done)');
    delete srv.state.kv[uid]['a:packmeta:physics-by-claude'];
    const redo = await tool('noema_finish_upload', { subject_id: 'physics-by-claude' });
    ok(!redo.isError && !/already saved/.test(redo.content[0].text) && !!srv.state.kv[uid]['a:packmeta:physics-by-claude'], 'a finished saga whose state is gone (the subject removed meanwhile) runs again');
    const row = srv.sagas(uid).find(r => r.kind === 'pack'); row.status = 'running'; row.lease_until = new Date(Date.now() + 60e3).toISOString();
    const busy = await tool('noema_finish_upload', { subject_id: 'physics-by-claude' });
    ok(busy.isError && /being saved by another call/.test(busy.content[0].text), 'while another call holds the saga (its lease): “being saved, call again”');
    row.status = 'failed'; row.lease_until = null; row.steps = {};
    const resumed = await tool('noema_finish_upload', { subject_id: 'physics-by-claude' });
    ok(!resumed.isError && srv.sagas(uid).find(r => r.kind === 'pack').status === 'done', 'a failed saga is resumed by the next call (its recorded steps skipped)');
    const vs = srv.sagas(uid).map(r => r.updated_at); ok(vs.every(v => /\.\d{3}Z$/.test(v)), 'saga rows carry the server\'s version stamp'); }
  ok(!!srv.state.kv[uid]?.['a:packmeta:physics-by-claude'], 'registered as a:packmeta in the user’s synced key/value store (RLS: own rows only)');
  // broken pack
  const bad = JSON.parse(JSON.stringify(pack)); bad.subject.id = 'broken-pack'; bad.chapters[0].exercises[0].section = 'nope';
  const s2 = await tool('noema_start_upload', { subject_id: 'broken-pack' }); const u2 = s2.content[0].text.match(/https?:\/\/\S+token=\S+/)[0];
  await fetch(u2, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(bad) });
  const fb = await tool('noema_finish_upload', { subject_id: 'broken-pack' });
  ok(fb.isError && /section nope not found/.test(fb.content[0].text) && !srv.state.kv[uid]['a:packmeta:broken-pack'], 'a broken pack is refused with the list of errors');
  const small = JSON.parse(JSON.stringify(pack)); small.subject.id = 'tiny-inline'; small.subject.title = 'Tiny inline';
  ok(!(await tool('noema_save_pack', { pack_json: JSON.stringify(small) })).isError && srv.state.kv[uid]['a:packmeta:tiny-inline'], 'save_pack stores a small pack inline');
  // the quality rules (docs/PIPELINES.md §4): a new pack cannot skip them by leaving subject.authoring.rules out; older packs keep working
  const norules = JSON.parse(JSON.stringify(small)); norules.subject.id = 'no-rules-new'; norules.subject.authoring = { minVisualPerChapter: 3 }; norules.builtAt = '2026-11-02T10:00:00Z';
  const nr = await tool('noema_save_pack', { pack_json: JSON.stringify(norules) });
  ok(nr.isError && /subject\.authoring\.rules must be 2/.test(nr.content[0].text) && !srv.state.kv[uid]['a:packmeta:no-rules-new'], 'a pack built since 2026-10-22 without subject.authoring.rules is refused');
  const old = JSON.parse(JSON.stringify(norules)); old.subject.id = 'no-rules-old'; old.builtAt = '2026-10-01T10:00:00Z';
  ok(!(await tool('noema_save_pack', { pack_json: JSON.stringify(old) })).isError && srv.state.kv[uid]['a:packmeta:no-rules-old'], 'an older pack without the rules is still accepted');
  const strictQ = JSON.parse(JSON.stringify(small)); strictQ.subject.id = 'claude-quality'; strictQ.subject.authoring = { rules: 2, by: 'claude' };
  const sq = await tool('noema_save_pack', { pack_json: JSON.stringify(strictQ) });
  ok(sq.isError && /\[map\.present\]/.test(sq.content[0].text), 'a pack Claude wrote is held to the quality rules (no knowledge map → refused)');
  // a refused pack is repaired in place: the refusal groups the errors by chapter and names the files; noema_check_pack (optional,
  // on demand) lists every issue and saves nothing — the upload checks again whether it was called or not
  ok(/Fix only what is listed/.test(fb.content[0].text) && /## Errors — ch\d+ \(\d+\) — edit only ch\d+'s files: chapters\/ch\d+\.json/.test(fb.content[0].text), 'a refusal: the errors by chapter, with the files to edit and nothing else to redo');
  const cpk = await tool('noema_check_pack', { subject_id: 'broken-pack' });
  ok(names.includes('noema_check_pack') && /^✗ \d+ error\(s\)/.test(cpk.content[0].text) && /section nope not found/.test(cpk.content[0].text) && !srv.state.kv[uid]['a:packmeta:broken-pack'], 'noema_check_pack: every issue of an uploaded pack by chapter; saves nothing');
  const qa = (await tool('noema_quality_audit', { subject_id: 'physics-by-claude' })).content[0].text;
  ok(names.includes('noema_quality_audit') && /^Quality audit: \d+\/100 — (high|needs work|poor)\./.test(qa) && /## depth \d+\/100/.test(qa) && /# Judgement/.test(qa) && JSON.parse((await tool('noema_quality_audit', { subject_id: 'physics-by-claude', format: 'json' })).content[0].text).chapters.length > 0,
    'noema_quality_audit: a saved pack at today\'s rules, the learning report per chapter and the judgement questions (text or JSON); saves nothing');
  ok(/## Warnings/.test((await tool('noema_check_pack', { pack_json: JSON.stringify(strictQ), warnings: true })).content[0].text) && (await tool('noema_check_pack', {})).isError, 'noema_check_pack: inline too, warnings on request; nothing to check → an error');
  // noema_pipeline: the same flows as tools/pipeline.py
  const pd = (await tool('noema_pipeline', { action: 'detect', facts: { sources: 2 } })).content[0].text;
  ok(/^Flow 4: Sources → one subject/.test(pd) && /pipeline\.py check work\/<id> map/.test(pd) && /call noema_finish_upload/.test(pd), 'noema_pipeline detect: 2 files, one topic → flow 4 with its checks');
  ok(/^Flow 1:/.test((await tool('noema_pipeline', { action: 'detect', facts: { sources: 3, topics: 4 } })).content[0].text) && /^Flow 2:/.test((await tool('noema_pipeline', { action: 'detect', facts: { step: true } })).content[0].text), 'detect: several topics → 1, a Roadmap step → 2');
  ok(/L2 · Γ2/.test((await tool('noema_pipeline', { action: 'flows' })).content[0].text) && (await tool('noema_pipeline', { action: 'steps', flow: 'x' })).isError, 'noema_pipeline flows lists every flow; an unknown flow is an error');
  // 文A language bridges (docs/BRIDGE.md): checked as the app checks them, stored where the app reads them
  ok(names.includes('noema_bridge_guide') && names.includes('noema_save_bridge'), 'tools: noema_bridge_guide + noema_save_bridge');
  const lp = (await call({ jsonrpc: '2.0', id: 5, method: 'prompts/get', params: { name: 'language_help', arguments: { subject: 'tiny-inline', native: 'ar' } } }, T)).json?.result;
  ok(/noema_bridge_guide/.test(JSON.stringify(lp || {})) && /into ar/.test(JSON.stringify(lp || {})), 'prompt language_help: the steps for one subject and native language');
  const sid0 = small.chapters[0].sections[0].id;
  const br = { format: 'noema-bridge', v: 1, pack: 'tiny-inline', source: small.subject.language || 'en', native: 'ru', status: 'draft', coverage: 0.3, chapters: [], of: small.chapters.length,
    entries: [{ k: 'energy', pos: 'NOUN', band: 2, senses: [{ id: '1', t: 'энергия' }] }], sections: { [sid0]: { terms: ['energy'], preview: 'Энергия.' } }, anchors: [] };
  const bBad = await tool('noema_save_bridge', { bridge_json: JSON.stringify({ ...br, entries: [...br.entries, { k: 'the', pos: 'DET', senses: [{ id: '1', t: 'x' }] }] }) });
  const bOther = await tool('noema_save_bridge', { bridge_json: JSON.stringify({ ...br, pack: 'no-such-pack' }) });
  ok(bBad.isError && /DET/.test(bBad.content[0].text) && bOther.isError && /No pack/.test(bOther.content[0].text), 'save_bridge refuses a function word and a pack the account does not have');
  const bOk = await tool('noema_save_bridge', { bridge_json: JSON.stringify(br) });
  const bix = srv.bridges(uid);
  ok(!bOk.isError && srv.state.files[`${uid}/bridges/tiny-inline.ru.json`] && bix['tiny-inline']?.ru?.entries === 1 && /^[0-9a-z]+$/.test(bix['tiny-inline'].ru.v), 'save_bridge stores <uid>/bridges/<pack>.<native>.json and its row of noema_bridges (one per pack × pair)');
  ok(!srv.state.kv[uid]['a:bridges'], 'no kv map a:bridges is written any more');
  // a bridge too big to paste: subject_id + native → an upload command; the uploaded file goes live only once checked
  const bu1 = await tool('noema_save_bridge', { subject_id: 'tiny-inline', native: 'el' }); const buUrl = (bu1.content[0].text.match(/curl [^\n]* "([^"]+)"/) || [])[1];
  ok(!bu1.isError && !!buUrl && !srv.state.files[`${uid}/bridges/tiny-inline.el.json`], 'save_bridge with subject_id + native returns an upload command');
  await fetch(buUrl, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...br, native: 'ru' }) });
  const buWrong = await tool('noema_save_bridge', { subject_id: 'tiny-inline', native: 'el' });
  await fetch(buUrl, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...br, native: 'el', status: 'reviewed' }) });
  const bu2 = await tool('noema_save_bridge', { subject_id: 'tiny-inline', native: 'el' });
  const bix2 = srv.bridges(uid);
  ok(buWrong.isError && /not tiny-inline → el/.test(buWrong.content[0].text) && !bu2.isError && /\(reviewed\)/.test(bu2.content[0].text) && srv.state.files[`${uid}/bridges/tiny-inline.el.json`] && !srv.state.files[`${uid}/bridges/incoming/tiny-inline.el.json`] && bix2['tiny-inline']?.el?.status === 'reviewed' && bix2['tiny-inline']?.ru?.entries === 1, 'save_bridge from an upload: refuses the wrong file, saves the right one, clears the upload, keeps the other natives\' rows of noema_bridges');
  // several agents saving bridges at the same moment: each pair is its own row of noema_bridges, so no save is lost
  const natsC = ['de', 'fr', 'ar', 'es', 'it'];
  const parC = await Promise.all(natsC.map(n => tool('noema_save_bridge', { bridge_json: JSON.stringify({ ...br, native: n }) })));
  const bixC = srv.bridges(uid)['tiny-inline'] || {};
  ok(parC.every(r => !r.isError) && natsC.every(n => bixC[n]?.entries === 1 && srv.state.files[`${uid}/bridges/tiny-inline.${n}.json`]) && bixC.ru?.entries === 1 && bixC.el?.status === 'reviewed' && !srv.state.kv[uid]['a:bridges'],
    'save_bridge: 5 saves at the same time all keep their row of noema_bridges (and the rows saved before)');
  { // the same again with the clock standing still: every write in the same millisecond (a version stamp must still change)
    const RealDate = Date, FIXED = RealDate.now();
    globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [FIXED])); } static now() { return FIXED; } };
    const natsF = ['ja', 'hi', 'tr', 'sq'];
    let parF; try { parF = await Promise.all(natsF.map(n => tool('noema_save_bridge', { bridge_json: JSON.stringify({ ...br, native: n }) }))); } finally { globalThis.Date = RealDate; }
    const bixF = srv.bridges(uid)['tiny-inline'] || {};
    ok(parF.every(r => !r.isError) && [...natsF, ...natsC].every(n => bixF[n]?.entries === 1), 'save_bridge: 4 saves in the same millisecond all keep their row of noema_bridges');
  }
  srv.state.kv[uid]['a:bridgeReports'] = { value: JSON.stringify([{ pack: 'tiny-inline', native: 'ru', k: 'energy', sense: '1', form: 'energy', sid: sid0, note: 'better: энергия (физ.)' }]), updated_at: new Date().toISOString() };
  const bg = (await tool('noema_bridge_guide', { subject_id: 'tiny-inline' })).content[0].text;
  ok(/tiny-inline → ru: 1 words/.test(bg) && /энергия \(физ\.\)/.test(bg), 'bridge_guide lists the account\'s bridges and the mistakes learners reported');
  const multi = JSON.parse(JSON.stringify(pack)); multi.subject.id = 'tiny-multi'; multi.subject.title = 'Tiny multi'; multi.v = 2;
  multi.translations = multi.translations || { fr: { chapters: JSON.parse(JSON.stringify(pack.chapters)) } };
  const mono = JSON.parse(JSON.stringify(multi)); mono.subject.id = 'tiny-mono'; mono.subject.title = 'Tiny mono'; delete mono.translations;
  const sm = await tool('noema_save_pack', { pack_json: JSON.stringify(multi) }), so = await tool('noema_save_pack', { pack_json: JSON.stringify(mono) });
  const metaOf = id => JSON.parse(srv.state.kv[uid]['a:packmeta:' + id]?.value || '{}');
  ok(!sm.isError && !so.isError && JSON.stringify(metaOf('tiny-multi').contentLocales) === JSON.stringify(Object.keys(multi.translations)) && !('contentLocales' in metaOf('tiny-mono')),
     'packmeta lists the content translations as contentLocales (docs/i18n.md §10); none without translations');

  console.log('— a pack with its source files packaged (make_pack.py): every file must arrive');
  const crypto = require('crypto');
  const part = (n, len) => Buffer.concat([Buffer.from('%PDF-1.4 part ' + n + ' '), Buffer.alloc(len, n)]);
  const F = { 'ecb-1': part(1, 3000), 'ecb-2': part(2, 5000) };
  const pk = JSON.parse(JSON.stringify(pack)); pk.subject.id = 'packaged-physics'; pk.subject.title = 'Packaged physics';
  pk.sources = { sources: [
    { id: 'ecb-1', title: 'ECB part 1', file: 'sources/ecb_p1-12.pdf', fileName: 'ecb_p1-12.pdf', firstPage: 1, size: F['ecb-1'].length, sha256: crypto.createHash('sha256').update(F['ecb-1']).digest('hex'), mime: 'application/pdf' },
    { id: 'ecb-2', title: 'ECB part 2', file: 'sources/ecb_p13-30.pdf', fileName: 'Βιβλίο μέρος 2.pdf', firstPage: 13, size: F['ecb-2'].length, sha256: crypto.createHash('sha256').update(F['ecb-2']).digest('hex'), mime: 'application/pdf' },
    { id: 'web', title: 'A web page', url: 'https://example.org/x' }], chapters: { ch01: 'ecb-1' }, patches: {} };
  const s3 = await tool('noema_start_upload', { subject_id: 'packaged-physics' });
  ok(/work\/packaged-physics\/build\/packaged-physics\.json/.test(s3.content[0].text), 'start_upload points at the pack written by make_pack.py');
  await fetch(s3.content[0].text.match(/https?:\/\/\S+token=\S+/)[0], { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(pk) });
  // the commands, one block per file: a curl, or (big file) split into parts + one curl per part
  const cmds = t => t.split(/\n\n/).filter(b => /^# \S+ — /.test(b)).map(b => ({ id: b.match(/^# (\S+)/)[1], local: (b.match(/--data-binary @"([^"]+)"/) || b.match(/split -b \d+ -d -a 3 "([^"]+)"/) || [])[1], split: +((b.match(/split -b (\d+)/) || [])[1] || 0), urls: [...b.matchAll(/curl [^\n]* "([^"]+)"/g)].map(m => m[1]) }));
  const putF = (u, buf) => fetch(u, { method: 'PUT', headers: { 'x-upsert': 'true', apikey: 'k', 'content-type': 'application/octet-stream' }, body: buf });
  const run = async (c, buf) => { if (!c.split) return putF(c.urls[0], buf); for (let i = 0; i < c.urls.length; i++) await putF(c.urls[i], buf.subarray(i * c.split, (i + 1) * c.split)); };   // what `split` + the curls do
  const f1 = await tool('noema_finish_upload', { subject_id: 'packaged-physics' }); const c1 = cmds(f1.content[0].text);
  ok(f1.isError && c1.length === 2 && c1[0].local === 'work/packaged-physics/sources/ecb_p1-12.pdf' && /Content-Type: application\/pdf/.test(f1.content[0].text) && !srv.state.kv[uid]['a:packmeta:packaged-physics'], 'finish_upload refuses to save while source files are missing and returns the upload commands of each file (not saved yet)');
  const big = c1.find(c => c.id === 'ecb-2');
  ok(big.split === 4500 && big.urls.length === 2 && big.local === 'work/packaged-physics/sources/ecb_p13-30.pdf' && /in 2 parts/.test(f1.content[0].text), 'a file over the storage limit is uploaded in parts: split + one signed URL per part (no size limit for Claude)');
  await run(c1.find(c => c.id === 'ecb-1'), F['ecb-1']);
  await putF(big.urls[0], F['ecb-2'].subarray(0, 4500));   // only the first part arrives
  const f2 = await tool('noema_finish_upload', { subject_id: 'packaged-physics' }); const c2 = cmds(f2.content[0].text);
  ok(f2.isError && c2.length === 1 && c2[0].id === 'ecb-2', 'a file with a part missing still counts as missing; the complete one is accepted');
  await run(c2[0], F['ecb-2']);
  const f3 = await tool('noema_finish_upload', { subject_id: 'packaged-physics' });
  const ix = srv.srcfiles(uid, 'packaged-physics');
  ok(!f3.isError && /📎 2 source file\(s\)/.test(f3.content[0].text) && srv.state.kv[uid]['a:packmeta:packaged-physics'], 'with every file uploaded the subject is saved: ' + f3.content[0].text.split('\n').pop());
  ok(/🌐 Still to do before this subject's flow ends[^\n]*full translations into el, ru, de \([^\n]*文A bridges en→el, en→ru, en→ar, en→de, en→fr, el→en, el→ru, el→ar, el→de, el→fr, ru→en, ru→el, ru→ar, ru→de, ru→fr, de→en, de→el, de→ru, de→ar, de→fr, fr→en, fr→el, fr→ru, fr→ar, fr→de/.test(f3.content[0].text), 'a new pack (rules 2) is told which translations (el, ru, de: it has fr already) and which bridge pairs it still needs (from its own language and from each translation)');
  ok(ix['ecb-1']?.size === F['ecb-1'].length && !ix['ecb-1'].chunks && ix['ecb-2']?.name === 'Βιβλίο μέρος 2.pdf' && ix['ecb-2'].type === 'application/pdf' && ix['ecb-2'].chunks === 2 && ix['ecb-2'].cloud && !ix.web, 'noema_source_files has a row for each file (original name, type, size, parts) → 👁 on every device');
  ok(Buffer.compare(Buffer.concat([0, 1].map(i => Buffer.from(srv.state.files[`${uid}/sources/packaged-physics/ecb-2/file.pdf.p00${i}`].data))), F['ecb-2']) === 0 && Buffer.compare(Buffer.from(srv.state.files[`${uid}/sources/packaged-physics/ecb-1/file.pdf`].data), F['ecb-1']) === 0, 'the storage holds exactly the packaged files (same paths as the app uses)');
  const inl = JSON.parse(JSON.stringify(pk)); inl.subject.id = 'inline-with-files'; inl.subject.title = 'Inline with files';
  const si = await tool('noema_save_pack', { pack_json: JSON.stringify(inl) });
  ok(si.isError && cmds(si.content[0].text).length === 2 && !srv.state.kv[uid]['a:packmeta:inline-with-files'], 'save_pack applies the same file check');

  console.log('— h5p@1: the .h5p file of an H5P activity travels beside the pack (docs/INTERACTIVE_H5P.md)');
  { const PQ = path.join(ROOT, 'tools', 'activities_examples', 'planets-quiz'), H5 = fs.readFileSync(path.join(PQ, 'item.h5p'));
    const hp = JSON.parse(JSON.stringify(pack)); hp.subject.id = 'h5p-physics'; hp.subject.title = 'H5P physics'; delete hp.translations;
    const item = { ...JSON.parse(fs.readFileSync(path.join(PQ, 'activity.json'), 'utf8')), sha256: crypto.createHash('sha256').update(H5).digest('hex'), bytes: H5.length };
    hp.media = { ...(hp.media || {}), 'planets-quiz-still': { w: 600, h: 220, data: 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(PQ, 'fallback.svg')).toString('base64') } };
    hp.activities = { format: 'noema.activities/v1', items: [item] }; hp.requires = ['activities/v1', 'runtime:h5p@1'];
    hp.chapters[0].sections[0].blocks.push({ t: 'interactive', activity: 'planets-quiz' }, { t: 'p', text: 'The quiz above asks for the largest planet of the Solar System: Jupiter, eleven times as wide as the Earth.' });
    const s4 = await tool('noema_start_upload', { subject_id: 'h5p-physics' });
    await fetch(s4.content[0].text.match(/https?:\/\/\S+token=\S+/)[0], { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(hp) });
    const g1 = await tool('noema_finish_upload', { subject_id: 'h5p-physics' }), t1 = g1.content[0].text;
    const cu = (t1.match(/# activity planets-quiz — [^\n]*\ncurl [^\n]*--data-binary @"([^"]+)" "([^"]+)"/) || []);
    ok(g1.isError && cu[1] === 'work/h5p-physics/activities/planets-quiz/item.h5p' && /Content-Type: application\/zip/.test(t1) && !srv.state.kv[uid]['a:packmeta:h5p-physics'], 'finish_upload asks for the .h5p file beside the pack (not saved yet) ' + (g1.isError ? '' : t1.slice(0, 200)));
    const bad = Buffer.from(H5); bad[bad.length - 30] ^= 0xff;   // the same size, another file
    await fetch(cu[2], { method: 'PUT', headers: { 'x-upsert': 'true', apikey: 'k', 'content-type': 'application/zip' }, body: bad });
    const g2 = await tool('noema_finish_upload', { subject_id: 'h5p-physics' });
    ok(g2.isError && /sha256 does not match the \.h5p file|not a \.h5p \(zip\) file/.test(g2.content[0].text), 'a changed .h5p file (same size) is refused: its sha256 and the package rules are checked');
    await fetch(cu[2], { method: 'PUT', headers: { 'x-upsert': 'true', apikey: 'k', 'content-type': 'application/zip' }, body: H5 });
    const g3 = await tool('noema_finish_upload', { subject_id: 'h5p-physics' });
    ok(!g3.isError && srv.state.kv[uid]['a:packmeta:h5p-physics'] && Buffer.compare(Buffer.from(srv.state.files[`${uid}/packs/h5p-physics/activities/planets-quiz/item.h5p`].data), H5) === 0,
      'with the .h5p file uploaded the subject is saved; the storage holds it at packs/<subject>/activities/<id>/item.h5p (the path the app reads) ' + (g3.isError ? g3.content[0].text.slice(0, 300) : '')); }

  console.log('— tool-task@1: a desktop task\'s starting files (workspace.blobs) travel beside the pack (docs/adr/072 "Phase 5")');
  { const BM = path.join(ROOT, 'tools', 'activities_examples', 'blender-first-mug'), BL = fs.readFileSync(path.join(BM, 'files', 'starter-mug.blend'));
    const rjb = f => JSON.parse(fs.readFileSync(path.join(BM, f), 'utf8'));
    const tp = JSON.parse(JSON.stringify(pack)); tp.subject.id = 'blender-course'; tp.subject.title = 'Blender course'; delete tp.translations;
    const task = rjb('task.json'), sha = crypto.createHash('sha256').update(BL).digest('hex');
    const blobs = { 'starter-mug.blend': { sha256: sha, bytes: BL.length } };   // the same file on our server (workspace) and on the learner's computer (local, ADR 084)
    const item = { ...rjb('activity.json'), ...task, workspace: { ...task.workspace, blobs }, ...(task.local ? { local: { ...task.local, blobs } } : {}), strings: { en: rjb('strings.en.json') } };
    tp.media = { ...(tp.media || {}), 'blender-first-mug-still': { w: 640, h: 360, data: 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(BM, 'fallback.svg')).toString('base64') } };
    tp.activities = { format: 'noema.activities/v1', items: [item] }; tp.requires = ['activities/v1', 'runtime:tool-task@1'];
    tp.chapters[0].sections[0].blocks.push({ t: 'interactive', activity: 'blender-first-mug' }, { t: 'p', text: 'The task above turns a cylinder into a mug in Blender: a Solidify modifier gives it a wall and a Subdivision Surface modifier rounds it.' });
    const s5 = await tool('noema_start_upload', { subject_id: 'blender-course' });
    await fetch(s5.content[0].text.match(/https?:\/\/\S+token=\S+/)[0], { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(tp) });
    const b1 = await tool('noema_finish_upload', { subject_id: 'blender-course' }), bt = b1.content[0].text;
    const cb = (bt.match(/# tool file blender-first-mug — [^\n]*\ncurl [^\n]*--data-binary @"([^"]+)" "([^"]+)"/) || []);
    ok(b1.isError && cb[1] === 'work/blender-course/activities/blender-first-mug/files/starter-mug.blend' && !srv.state.kv[uid]['a:packmeta:blender-course'], 'finish_upload asks for the task\'s starting file beside the pack (not saved yet) ' + (cb[1] ? '' : bt.slice(0, 600)));
    const other = Buffer.from(BL); other[100] ^= 0xff;   // the same size, another file
    await fetch(cb[2], { method: 'PUT', headers: { 'x-upsert': 'true', apikey: 'k', 'content-type': 'application/octet-stream' }, body: other });
    const b2 = await tool('noema_finish_upload', { subject_id: 'blender-course' });
    ok(b2.isError && /its sha256 \([0-9a-f]{12}…\) is not the one workspace\.blobs names/.test(b2.content[0].text), 'another file of the same size is refused by its sha256');
    await fetch(cb[2], { method: 'PUT', headers: { 'x-upsert': 'true', apikey: 'k', 'content-type': 'application/octet-stream' }, body: BL });
    const b3 = await tool('noema_finish_upload', { subject_id: 'blender-course' });
    ok(!b3.isError && srv.state.kv[uid]['a:packmeta:blender-course'] && Buffer.compare(Buffer.from(srv.state.files[`${uid}/packs/blender-course/activities/blender-first-mug/files/starter-mug.blend`].data), BL) === 0,
      'with the starting file uploaded the subject is saved; the storage holds it at packs/<subject>/activities/<id>/files/<path> (where publishing reads it) ' + (b3.isError ? b3.content[0].text.slice(0, 400) : '')); }

  console.log('— translations in their own files (make_pack.py → <id>.tr.<locale>.json; docs/i18n.md §10)');
  const TRF = JSON.parse(fs.readFileSync(path.join(ROOT, 'library/subjects/demo-physics/tr.fr.json'), 'utf8'));
  const tp = JSON.parse(JSON.stringify(pack)); tp.subject.id = 'tr-physics'; tp.subject.title = 'Translated physics'; tp.translations = { fr: { file: true, chapters: TRF.chapters.length } };
  const s4 = await tool('noema_start_upload', { subject_id: 'tr-physics' });
  await fetch(s4.content[0].text.match(/https?:\/\/\S+token=\S+/)[0], { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(tp) });
  const t1 = await tool('noema_finish_upload', { subject_id: 'tr-physics' }); const t1t = t1.content[0].text;
  const trUrl = (t1t.match(/--data-binary @work\/tr-physics\/build\/tr-physics\.tr\.fr\.json "([^"]+)"/) || [])[1];
  ok(t1.isError && /translations are not in the account yet: fr/.test(t1t) && /NOT saved/.test(t1t) && !!trUrl && !srv.state.kv[uid]['a:packmeta:tr-physics'], 'finish_upload refuses a pack whose translation file is missing and returns its curl (work/<id>/build/<id>.tr.fr.json; not saved)');
  const badTr = JSON.parse(JSON.stringify({ ...TRF, pack: 'tr-physics' })); badTr.chapters[0].exercises[2].answer = 2;
  await fetch(trUrl, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(badTr) });
  const t2 = await tool('noema_finish_upload', { subject_id: 'tr-physics' });
  ok(t2.isError && /answer differs/.test(t2.content[0].text) && !srv.state.kv[uid]['a:packmeta:tr-physics'], 'a translation that changes an answer is refused: ' + t2.content[0].text.split('\n')[0].slice(0, 120));
  await fetch(trUrl, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...TRF, pack: 'tr-physics' }) });
  const t3 = await tool('noema_finish_upload', { subject_id: 'tr-physics' });
  ok(!t3.isError && srv.state.kv[uid]['a:packmeta:tr-physics'] && JSON.stringify(JSON.parse(srv.state.kv[uid]['a:packmeta:tr-physics'].value).contentLocales) === '["fr"]', 'with the translation file uploaded the subject is saved, fr listed in contentLocales: ' + t3.content[0].text.split('\n')[0].slice(0, 110));
  // 🔁 the pack is rebuilt and uploaded again: the stored fr file is the old one → finish_upload hands out a fresh link for it, and that one upload is all it takes
  { const sha = b => require('crypto').createHash('sha256').update(b).digest('hex');
    const up = async (pk) => { const s = await tool('noema_start_upload', { subject_id: 'tr-physics' }); await fetch(s.content[0].text.match(/https?:\/\/\S+token=\S+/)[0], { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(pk) }); };
    const trB = JSON.stringify({ ...TRF, pack: 'tr-physics', version: 'rebuilt-2' });
    await up({ ...tp, version: 'rebuilt-2', translations: { fr: { file: true, chapters: TRF.chapters.length, sha256: sha(trB) } } });
    const r1 = await tool('noema_finish_upload', { subject_id: 'tr-physics' }), r1t = r1.content[0].text;
    const u1 = (r1t.match(/--data-binary @work\/tr-physics\/build\/tr-physics\.tr\.fr\.json "([^"]+)"/) || [])[1];
    ok(r1.isError && /older files that no longer match the updated pack — fr: the file in the account \(sha256/.test(r1t) && !!u1 && u1 !== trUrl && /NOT saved/.test(r1t),
      'stale translation (stamped sha256 differs): finish_upload returns a fresh upload command for it, nothing else: ' + r1t.split('\n')[0].slice(0, 200));
    const r1b = await tool('noema_finish_upload', { subject_id: 'tr-physics' }), u1b = (r1b.content[0].text.match(/tr-physics\.tr\.fr\.json "([^"]+)"/) || [])[1];
    ok(r1b.isError && !!u1b && u1b !== u1, 'every call re-issues a fresh link (an expired one is never a dead end)');
    await fetch(u1, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: trB });
    const r2 = await tool('noema_finish_upload', { subject_id: 'tr-physics' });
    ok(!r2.isError && /Translated physics/.test(r2.content[0].text), 'after that one upload, finish_upload saves the subject: ' + r2.content[0].text.split('\n')[0].slice(0, 120));
    // an older pack without the stamp: the file's pack version tells it is stale
    await up({ ...tp, version: 'rebuilt-3' });
    const r3 = await tool('noema_finish_upload', { subject_id: 'tr-physics' }), r3t = r3.content[0].text;
    ok(r3.isError && /fr: the file in the account was made for pack version rebuilt-2; the pack is now rebuilt-3/.test(r3t) && /curl -sS -X PUT[^\n]*tr-physics\.tr\.fr\.json "http/.test(r3t),
      'stale translation in a pack without the stamp (version differs): a fresh upload command too');
    await fetch(r3t.match(/tr-physics\.tr\.fr\.json "([^"]+)"/)[1], { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...TRF, pack: 'tr-physics', version: 'rebuilt-3' }) });
    ok(!(await tool('noema_finish_upload', { subject_id: 'tr-physics' })).isError, '… and after it the subject is saved');
    // the rebuilt file starts with a byte-order mark: its stamp is over the exact bytes, and the same bytes uploaded are not stale
    const trC = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(JSON.stringify({ ...TRF, pack: 'tr-physics', version: 'rebuilt-4' }))]);
    await up({ ...tp, version: 'rebuilt-4', translations: { fr: { file: true, chapters: TRF.chapters.length, sha256: sha(trC) } } });
    // locale-only noema_save_translation on the older stored file (it still fits the pack): never taken over the rebuilt one's stamp
    const s1 = await tool('noema_save_translation', { subject_id: 'tr-physics', locale: 'fr' }), s1t = s1.content[0].text;
    ok(s1.isError && /older file: made for pack version rebuilt-3/.test(s1t) && /tr-physics\.tr\.fr\.json "http/.test(s1t) && JSON.parse(Buffer.from(srv.state.files[`${uid}/packs/tr-physics.json`].data).toString()).translations.fr.sha256 === sha(trC),
      'save_translation (locale only) on the older stored file: refused with a fresh link, the rebuilt pack\'s stamp kept: ' + s1t.split('\n')[0].slice(0, 160));
    const r4t = (await tool('noema_finish_upload', { subject_id: 'tr-physics' })).content[0].text;
    await fetch(r4t.match(/tr-physics\.tr\.fr\.json "([^"]+)"/)[1], { method: 'PUT', headers: { 'content-type': 'application/json' }, body: trC });
    const r4 = await tool('noema_finish_upload', { subject_id: 'tr-physics' });
    ok(!r4.isError, 'a translation file with a byte-order mark matches its stamp (hashed over the exact bytes): ' + r4.content[0].text.split('\n')[0].slice(0, 120));
    // A, then B, then A again (inline): the third save is done again, so the pack names A and the account holds A
    const A = JSON.stringify({ ...TRF, pack: 'tr-physics', locale: 'ru', chapters: TRF.chapters.map(c => ({ ...c, title: 'Энергия A' })) }), B = A.replace('Энергия A', 'Энергия B');
    for (const x of [A, B, A]) await tool('noema_save_translation', { subject_id: 'tr-physics', locale: 'ru', translation_json: x });
    ok(JSON.parse(Buffer.from(srv.state.files[`${uid}/packs/tr-physics.json`].data).toString()).translations.ru.sha256 === sha(A) && Buffer.from(srv.state.files[`${uid}/packs/tr-physics.tr.ru.json`].data).toString() === A,
      'saving A, B, then A again: not replayed from the first save — the pack names A and the account holds A');
    // a save whose pack write fails takes its file back byte for byte: the BOM-prefixed fr file still matches the pack's stamp
    srv.state.failWrite = /packs\/tr-physics\.json$/;
    const s3 = await tool('noema_save_translation', { subject_id: 'tr-physics', locale: 'fr', subject_json: JSON.stringify({ title: 'Physique' }) });
    delete srv.state.failWrite;
    ok(s3.isError && /taken back/.test(s3.content[0].text) && Buffer.compare(Buffer.from(srv.state.files[`${uid}/packs/tr-physics.tr.fr.json`].data), trC) === 0 && !(await tool('noema_finish_upload', { subject_id: 'tr-physics' })).isError,
      'a failed save restores the exact bytes of the earlier file (BOM kept), so it still matches the pack: ' + s3.content[0].text.split('\n')[0].slice(0, 120));
    // a stored file with the wrong locale: refused with a fresh link, not a dead end
    srv.state.files[`${uid}/packs/tr-physics.tr.ru.json`] = { ...srv.state.files[`${uid}/packs/tr-physics.tr.ru.json`], data: Buffer.from(A.replace('"locale":"ru"', '"locale":"el"')) };
    const s2t = (await tool('noema_save_translation', { subject_id: 'tr-physics', locale: 'ru' })).content[0].text;
    ok(/says locale "el"/.test(s2t) && /tr-physics\.tr\.ru\.json "http/.test(s2t), 'a stored file that names another locale: refused with a fresh upload link'); }
  const ru = { ...TRF, pack: 'tr-physics', locale: 'ru', chapters: TRF.chapters.map(c => ({ ...c, title: 'Энергия' })) };
  const t4 = await tool('noema_save_translation', { subject_id: 'tr-physics', locale: 'ru', translation_json: JSON.stringify(ru) });
  const saved = JSON.parse(Buffer.from(srv.state.files[`${uid}/packs/tr-physics.json`].data).toString());
  ok(!t4.isError && !!srv.state.files[`${uid}/packs/tr-physics.tr.ru.json`] && saved.translations.ru?.file === true && saved.translations.fr?.file === true && JSON.parse(srv.state.kv[uid]['a:packmeta:tr-physics'].value).contentLocales.includes('ru'), 'noema_save_translation (inline): stored beside the pack, the pack names it, contentLocales gains ru: ' + t4.content[0].text.split('\n')[0]);
  const t5 = await tool('noema_save_translation', { subject_id: 'tr-physics', locale: 'el' }); const elUrl = (t5.content[0].text.match(/curl [^\n]* "([^"]+)"/) || [])[1];
  ok(!t5.isError && /tr-physics\.tr\.el\.json/.test(t5.content[0].text) && !!elUrl, 'noema_save_translation without the JSON returns an upload command');
  await fetch(elUrl, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...ru, locale: 'el', chapters: TRF.chapters.map(c => ({ ...c, exercises: c.exercises.slice(1) })) }) });
  const t6 = await tool('noema_save_translation', { subject_id: 'tr-physics', locale: 'el' });
  ok(t6.isError && /missing/.test(t6.content[0].text) && /curl -sS -X PUT[^\n]*tr-physics\.tr\.el\.json "http/.test(t6.content[0].text) && !JSON.parse(Buffer.from(srv.state.files[`${uid}/packs/tr-physics.json`].data).toString()).translations.el, 'an uploaded translation with an exercise missing (an older file) is refused with a fresh upload link, and the pack does not name it: ' + t6.content[0].text.split('\n')[1]);
  const t7 = await tool('noema_save_translation', { subject_id: 'tr-physics', locale: 'en', translation_json: JSON.stringify({ ...ru, locale: 'en' }) });
  ok(t7.isError, 'a translation into the pack’s own language is refused: ' + t7.content[0].text.split('\n').slice(0, 2).join(' '));
  // 🌐 the subject's name in the translation's language (subject.i18n), added to a translation already saved
  const t8 = await tool('noema_save_translation', { subject_id: 'tr-physics', locale: 'ru', subject_json: JSON.stringify({ title: 'Переведённая физика' }) });
  const saved8 = JSON.parse(Buffer.from(srv.state.files[`${uid}/packs/tr-physics.json`].data).toString());
  ok(!t8.isError && saved8.subject.i18n?.ru?.title === 'Переведённая физика' && saved8.translations.ru?.file && saved8.translations.fr?.file && JSON.parse(srv.state.kv[uid]['a:packmeta:tr-physics'].value).i18n?.ru?.title === 'Переведённая физика' && JSON.parse(Buffer.from(srv.state.files[`${uid}/packs/tr-physics.tr.ru.json`].data).toString()).subject?.title === 'Переведённая физика',
    'noema_save_translation subject_json: the subject\'s name in ru goes into the translation file, the pack (subject.i18n.ru) and the synced card');
  // a CDN that hands back the copy it cached: the ru name above must survive saving the el one after it
  srv.state.cdn = {}; srv.state.cdn[`${uid}/packs/tr-physics.json`] = { data: Buffer.from(JSON.stringify({ ...saved8, subject: { ...saved8.subject, i18n: {} } })), type: 'application/json' };
  const t8b = await tool('noema_save_translation', { subject_id: 'tr-physics', locale: 'fr', subject_json: JSON.stringify({ title: 'Physique traduite' }) }); delete srv.state.cdn;
  const saved8b = JSON.parse(Buffer.from(srv.state.files[`${uid}/packs/tr-physics.json`].data).toString());
  ok(!t8b.isError && saved8b.subject.i18n?.fr?.title === 'Physique traduite' && saved8b.subject.i18n?.ru?.title === 'Переведённая физика' && saved8b.translations.ru?.file,
    'a save that a CDN would answer with an old copy reads past it: the other language\'s name stays (' + JSON.stringify(Object.keys(saved8b.subject.i18n || {})) + ')');
  const t9 = await tool('noema_save_translation', { subject_id: 'tr-physics', locale: 'ru', subject_json: JSON.stringify({ colour: 'x' }) });
  ok(t9.isError && /unknown field/.test(t9.content[0].text), 'an unknown field of the subject\'s name is refused');
  // 文A a bridge from a translation (docs/BRIDGE.md §2.4): ru → el of an en pack, only once the ru translation is saved
  const trb = { ...br, pack: 'tr-physics', source: 'ru', native: 'el', sections: {}, entries: [{ k: 'энергия', pos: 'NOUN', band: 2, senses: [{ id: '1', t: 'ενέργεια' }] }] };
  const tb1 = await tool('noema_save_bridge', { bridge_json: JSON.stringify(trb) });
  const bixT = srv.bridges(uid)['tr-physics'] || {};
  ok(!tb1.isError && srv.state.files[`${uid}/bridges/tr-physics.ru.el.json`] && bixT['ru.el']?.source === 'ru' && !bixT.el, 'a bridge from the ru translation is stored as the pair ru.el (file and index), apart from the en → el one: ' + tb1.content[0].text.split('\n')[0]);
  const tb2 = await tool('noema_save_bridge', { bridge_json: JSON.stringify({ ...trb, source: 'de' }) });
  ok(tb2.isError && /translation saved first/.test(tb2.content[0].text), 'a bridge from a language the pack has no translation into is refused (bridges come after the translations)');
  const tb3 = await tool('noema_save_bridge', { subject_id: 'tr-physics', native: 'el', source: 'ru' });
  ok(!tb3.isError && /source "ru"/.test(tb3.content[0].text), 'the upload command for a translation\'s bridge names its source: ' + tb3.content[0].text.split('\n').slice(-1)[0].slice(0, 120));

  const ls = (await tool('noema_list_subjects', {})).content[0].text;
  ok(/databricks/.test(ls) && /physics-by-claude/.test(ls) && /tiny-inline/.test(ls), 'list_subjects shows library + private packs');
  const gu = (await tool('noema_get_pack_url', { subject_id: 'physics-by-claude' })).content[0].text.match(/https?:\/\/\S+token=\S+/)[0];
  ok((await (await fetch(gu)).json()).subject.id === 'physics-by-claude', 'get_pack_url gives a working download link (for additive updates)');
  const gt = (await tool('noema_get_pack_url', { subject_id: 'tr-physics', locale: 'ru' })).content[0].text, gtu = (gt.match(/https?:\/\/\S+token=\S+/) || [])[0];
  const gtf = gtu ? await (await fetch(gtu)).json() : null;
  ok(gtf?.format === 'noema-translation' && gtf.locale === 'ru' && /--from ru/.test(gt), 'get_pack_url with locale: the translation file (what its bridges are made from)');
  ok((await tool('noema_get_pack_url', { subject_id: 'tr-physics', locale: 'de' })).isError, 'get_pack_url with a locale the pack has no translation into: refused');
  ok(/library\/subjects\/databricks\/pack\.json/.test((await tool('noema_get_pack_url', { subject_id: 'databricks' })).content[0].text), 'library packs are offered from the website');

  console.log('— 💬→📖 a lesson improved from a chat (docs/LESSON_UPDATES.md): the request the app wrote, the brief, the gate, the proposal');
  {
    const fx = JSON.parse(require('child_process').execFileSync(process.execPath, ['--experimental-strip-types', '--no-warnings', '--input-type=module', '-e',
      `import { base2, para, trBlocks, update } from ${JSON.stringify(path.join(ROOT, 'src/features/lesson-updates/application/lesson.fixture.ts'))};
       const b = base2(); const blocks = [para('Picture the current as the number of people who pass a door each second: the more who pass, the larger the current, whatever the size of the crowd.')];
       const slide = [para('Picture the voltage as the height of a slide: each coulomb that goes down it gets the same push, however many coulombs go down together in a minute.')];
       const multi = { format: 'noema-lesson-update', v: 1, pack: 'circ-demo', summary: 'A picture for current, and one for voltage in its own lesson.',
         parts: [{ chapter: 'ch02', ops: [{ op: 'blocks', section: 'ch02-s01', blocks: slide, i18n: trBlocks(slide) }] }, { chapter: 'ch01', ops: [{ op: 'blocks', section: 'ch01-s02', at: 1, blocks, i18n: trBlocks(blocks) }] }] };
       console.log(JSON.stringify({ b, good: update([{ op: 'blocks', section: 'ch01-s02', at: 1, blocks, i18n: trBlocks(blocks) }]), bad: update([{ op: 'blocks', section: 'ch01-s02', blocks }]), multi }));`], { encoding: 'utf8' }));
    const put = (k, v) => { srv.state.files[`${uid}/${k}`] = { data: Buffer.from(JSON.stringify(v)), type: 'application/json' }; };
    put('packs/circ-demo.json', fx.b.pack); put('packs/circ-demo.tr.el.json', fx.b.translations.el);
    const id = 'lu' + Date.now().toString(36) + '-test', at = new Date().toISOString();
    const req = { v: 1, id, at, subject: { id: 'circ-demo', title: 'Circuits', language: 'en' }, chapter: { id: 'ch01', title: 'Charge and current' }, conversation: { id: 'cv1', title: 'Current vs charge', turns: 2 }, note: 'the door picture', locale: 'el', files: [], state: 'open' };
    srv.state.kv[uid]['a:lessonreq:' + id] = { value: JSON.stringify(req), updated_at: at };
    put(`updates/${id}/chat.json`, { format: 'noema-lesson-chat', v: 1, id, text: '**Me:**\nIs current the same as charge?\n\n**Owl:**\nNo: like people passing a door each second.', cut: 0 });
    const list = (await tool('noema_lesson_update_task', {})).content[0].text;
    ok(list.includes(id) && /Charge and current/.test(list), 'noema_lesson_update_task lists the waiting request');
    const brief = (await tool('noema_lesson_update_task', { request_id: id })).content[0].text;
    ok(/people passing a door/.test(brief) && /noema-lesson-update/.test(brief) && /ch01-s02/.test(brief) && /translated into — el\b/.test(brief) && /the door picture/.test(brief), 'the brief: the chat as the source, the chapter, its languages, the note, the format');
    const bad = await tool('noema_lesson_update_submit', { request_id: id, update_json: JSON.stringify(fx.bad) });
    ok(bad.isError && /no "el" translation/.test(bad.content[0].text) && !srv.state.kv[uid]['a:lessonup:' + id], 'an update without the Greek text is refused with its problems; no card');
    const good = await tool('noema_lesson_update_submit', { request_id: id, update_json: JSON.stringify(fx.good) });
    const card = srv.state.kv[uid]['a:lessonup:' + id], prop = srv.state.files[`${uid}/updates/${id}/proposal.json`];
    ok(!good.isError && card && JSON.parse(card.value).rev === 1 && prop && JSON.parse(prop.data.toString()).format === 'noema-lesson-update', 'a good one: the proposal file and its card a:lessonup (rev 1): ' + good.content[0].text.slice(0, 120));
    ok(JSON.parse(srv.state.kv[uid]['a:lessonreq:' + id].value).state === 'open', 'the connector never rewrites the learner\'s request (one writer per key)');
    const again = await tool('noema_lesson_update_submit', { request_id: id, update_json: JSON.stringify(fx.good) });
    ok(!again.isError && /already saved by an earlier call/.test(again.content[0].text) && JSON.parse(srv.state.kv[uid]['a:lessonup:' + id].value).rev === 1, 'the same update again: nothing written twice');
    srv.state.kv[uid]['a:lessonreq:' + id] = { value: JSON.stringify({ ...req, state: 'declined' }), updated_at: at };
    ok((await tool('noema_lesson_update_submit', { request_id: id, update_json: JSON.stringify(fx.good) })).isError, 'a request the learner declined takes no update');
    // several lessons: one part per chapter, each where its topic is taught
    const id2 = 'lu' + Date.now().toString(36) + '-twoparts';
    srv.state.kv[uid]['a:lessonreq:' + id2] = { value: JSON.stringify({ ...req, id: id2 }), updated_at: at };
    put(`updates/${id2}/chat.json`, { format: 'noema-lesson-chat', v: 1, id: id2, text: '**Me:**\nAnd voltage?\n\n**Owl:**\nLike the height of a slide.', cut: 0 });
    const brief2 = (await tool('noema_lesson_update_task', { request_id: id2 })).content[0].text;
    ok(/one part per chapter/.test(brief2) && /"id":"ch02"/.test(brief2), 'the brief carries the other chapters too, and asks for one part per chapter');
    const two = await tool('noema_lesson_update_submit', { request_id: id2, update_json: JSON.stringify(fx.multi) });
    const card2 = JSON.parse(srv.state.kv[uid]['a:lessonup:' + id2]?.value ?? 'null');
    const prop2 = JSON.parse(srv.state.files[`${uid}/updates/${id2}/proposal.json`]?.data.toString() ?? 'null');
    ok(!two.isError && /“Charge and current”, “Voltage”/.test(two.content[0].text), 'a proposal of two lessons passes: ' + two.content[0].text.slice(0, 140));
    ok(card2?.chapters?.map(c => c.id).join() === 'ch01,ch02' && prop2?.parts?.map(p => p.chapter).join() === 'ch01,ch02', 'its card names both chapters, its parts in the order of the chapters');
    const early = { ...fx.multi, parts: [{ chapter: 'ch01', ops: [{ op: 'blocks', section: 'ch01-s02', blocks: [{ t: 'p', text: 'The current in a wire grows with the voltage across it, so a higher voltage pushes more charge each second through the same lamp in the room.' }], i18n: { el: [{ t: 'p', text: 'The current in a wire grows with the voltage across it, so a higher voltage pushes more charge each second through the same lamp in the room.' }] } }] }, fx.multi.parts[0]] };
    const q0 = await tool('noema_lesson_update_submit', { request_id: id2, update_json: JSON.stringify(early) });
    ok(q0.isError && /\[part ch01\].*voltage.*ch02 introduces later/.test(q0.content[0].text), 'Q0 across the lessons: a part that uses what a later chapter teaches is refused');
  }

  console.log('— 🪜 Roadmaps by level: levels proposed with the map, work of one level, a new arrangement for the learner to approve');
  { // a learner of its own: the Roadmaps stay out of the account whose picker the app side checks below
    const su2 = await (await fetch(BASE + '/auth/v1/signup', { method: 'POST', headers: { apikey: 'k', 'content-type': 'application/json' }, body: JSON.stringify({ email: 'levels-user@example.com', password: 'secret123' }) })).json();
    const uid = Object.values(srv.state.users).find(u => u.email === 'levels-user@example.com').id;
    const tool = async (name, args) => (await call({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name, arguments: args } }, su2.access_token)).json?.result;
    const T1 = r => r.content.map(x => x.text || '').join('\n');
    const kvOf = k => { const v = srv.state.kv[uid]?.[k]?.value; return typeof v === 'string' ? JSON.parse(v) : v; };
    const RM = { title: 'Physics I–II', summary: 'Two semesters.', levels: 'semester:2',
      steps: [{ ref: 'v', title: 'Vectors', role: 'foundation', level: 's1' }, { ref: 'm', title: 'Mechanics', role: 'aspect', prerequisites: ['v'], level: { from: 's1', to: 's2' } }, { ref: 'o', title: 'Optics', role: 'aspect', prerequisites: ['m'], level: 's2' }] };
    const badLv = await tool('noema_create_roadmap', { plan_json: JSON.stringify({ ...RM, steps: RM.steps.map(x => x.ref === 'o' ? { ...x, level: 's9' } : x) }), language: 'en' });
    ok(badLv.isError && /level "s9" is not a level of the Roadmap/.test(T1(badLv)), 'a step at a level the ladder does not have is refused: ' + T1(badLv).split('\n')[1]);
    const above = await tool('noema_create_roadmap', { plan_json: JSON.stringify({ ...RM, steps: RM.steps.map(x => x.ref === 'v' ? { ...x, level: 's2' } : x.ref === 'm' ? { ...x, level: 's1' } : x) }), language: 'en' });
    ok(above.isError, 'a prerequisite above the step that builds on it is refused');
    const made = await tool('noema_create_roadmap', { plan_json: JSON.stringify(RM), language: 'en', level_test: true });
    const cid = (/\((c[0-9a-z]+)\)/.exec(T1(made)) || [])[1];
    ok(!made.isError && /Levels: s1 = Semester 1 · s2 = Semester 2 \(a level test before moving up\)/.test(T1(made)), 'noema_create_roadmap keeps the ladder and the level test: ' + T1(made).split('\n').find(l => l.startsWith('Levels')));
    const rec = kvOf('a:curriculum:' + cid);
    const id = t => Object.values(rec.nodes).find(n => n.title === t)?.id;
    ok(rec.levelTest === true && rec.nodes[id('Mechanics')].level?.to === 's2' && rec.nodes[id('Optics')].level === 's2' && Object.values(rec.nodes).every(n => n.pack?.status === 'app'), 'the record: levels, each step at its level, every step queued');
    const map = T1(await tool('noema_roadmap_map', { curriculum_id: cid }));
    ok(/level s1–s2/.test(map) && /Levels \(lowest first\): s1 = Semester 1 · s2 = Semester 2/.test(map) && /noema_restructure_levels/.test(map), 'noema_roadmap_map shows each step\'s level and the ladder');
    const t2 = await tool('noema_curriculum_task', { curriculum_id: cid, level: 'Semester 2', peek: true });
    ok(!t2.isError && /## Level: Semester 2 \(level id "s2"\)/.test(T1(t2)) && /"levels": \["s2"\]/.test(T1(t2)) && !/“Vectors”/.test(T1(t2).split('## Level')[0].split('chapters of')[1] || ''), 'noema_curriculum_task level: only that level\'s steps, and what the level means for difficulty');
    const tBad = await tool('noema_curriculum_task', { curriculum_id: cid, level: 'Semester 9' });
    ok(tBad.isError && /Its levels: s1 = Semester 1/.test(T1(tBad)), 'an unknown level is refused with the ladder');
    const pl = await tool('noema_pipeline', { action: 'detect', facts: { step: true }, level: 's1', curriculum_id: cid });
    ok(!pl.isError && /Flow 2/.test(T1(pl)) && /Level s1 of “Physics I–II”/.test(T1(pl)) && /"levels": \["s1"\]/.test(T1(pl)), 'noema_pipeline level: the flow and what that level means');
    // a new arrangement: Optics moves up to a new third semester — only a proposal until the learner approves it
    const plan = { why: 'Optics is third-semester work at this university.', levels: 'semester:3', steps: [{ step: '@' + id('Optics'), level: 's3' }] };
    const badPlan = await tool('noema_restructure_levels', { curriculum_id: cid, plan_json: JSON.stringify({ why: 'x', steps: [{ step: '@' + id('Vectors'), level: 's2' }] }) });
    ok(badPlan.isError && /prerequisite/.test(T1(badPlan)), 'a plan that breaks the level rules goes back with its problems');
    const pr = await tool('noema_restructure_levels', { curriculum_id: cid, plan_json: JSON.stringify(plan) });
    ok(!pr.isError && /waits for the learner's approval in the app/.test(T1(pr)) && /“Optics” \(@optics\): s2 → s3/.test(T1(pr)), 'noema_restructure_levels proposes; the reply lists the changes: ' + T1(pr).split('\n')[1]);
    const rows = Object.keys(srv.state.kv[uid]).filter(k => k.startsWith('a:curin:' + cid + ':')).map(kvOf).filter(e => e.kind === 'restructure');
    ok(rows.length === 1 && rows[0].plan.levels.length === 3 && rows[0].plan.steps[0].level === 's3', 'the proposal goes to the inbox (kind restructure), the Roadmap itself is unchanged');
    ok(kvOf('a:curriculum:' + cid).nodes[id('Optics')].level === 's2', 'nothing changed before the learner decides');
    ok(/REPLAYED|already saved|nothing was written again/.test(T1(await tool('noema_restructure_levels', { curriculum_id: cid, plan_json: JSON.stringify(plan) }))), 'the same plan sent again is not a second proposal');
    const st = T1(await tool('noema_restructure_levels', { curriculum_id: cid, action: 'status' }));
    ok(/Waiting for the learner's decision/.test(st) && /s2 → s3/.test(st), 'action status: the proposal waiting');
    const ext = await tool('noema_extend_roadmap', { curriculum_id: cid, plan_json: JSON.stringify({ part: 'Semester 3', levels: 'semester:3', steps: [{ ref: 'w', title: 'Waves', role: 'aspect', prerequisites: ['@' + id('Mechanics')], level: 's3' }] }) });
    ok(!ext.isError && /Levels: s1 = Semester 1 · s2 = Semester 2 · s3 = Semester 3 \(1 new\)/.test(T1(ext)), 'noema_extend_roadmap adds a level at the top with the new part: ' + (T1(ext).split('\n').find(l => l.startsWith('Levels')) || T1(ext).slice(0, 200)));
    const extBad = await tool('noema_extend_roadmap', { curriculum_id: cid, plan_json: JSON.stringify({ part: 'Years', levels: 'year:2', steps: [{ ref: 'y', title: 'Relativity', role: 'aspect', prerequisites: ['@' + id('Optics')] }] }) });
    ok(extBad.isError && /ladder is semester/.test(T1(extBad)), 'a part cannot bring a ladder of another kind');
  }

  console.log('— the app side');
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } }); const p = await ctx.newPage(); const E = []; p.on('pageerror', e => E.push(e.message));
  srv.state.authz['az1'] = { redirect_uri: BASE + '/oauth-callback' };
  await p.goto(BASE + '/oauth/consent/?authorization_id=az1');
  await p.locator('button:has-text("Sign in")').waitFor({ state: 'visible' });
  ok(/Connect Claude/.test(await p.locator('body').innerText()), 'Supabase’s consent URL (/oauth/consent) opens the app’s consent screen');
  await p.click('button:has-text("Sign in")'); await wait(200);
  await p.fill('input[type=email]', 'claude-user@example.com'); await p.fill('input[type=password]', 'secret123'); await p.click('.noema-form button.primary'); await wait(900);
  ok(/Claude.*wants to use your Noema Academy account/.test(await p.locator('body').innerText()), 'after sign-in it shows who asks and what it may do');
  await p.screenshot({ path: '/tmp/noema_shots/c1_consent.png' });
  await p.click('button:has-text("Allow")'); await wait(900);
  ok(srv.state.consents.some(c => c.id === 'az1' && c.action === 'approve' && c.uid === uid) && /code=code-az1/.test(srv.state.callbacks.join()), 'Allow → consent approved and the browser returns to Claude’s callback');
  srv.state.authz['az2'] = { redirect_uri: BASE + '/oauth-callback' };
  await p.goto(BASE + '/oauth/consent/?authorization_id=az2');
  await p.locator('button:has-text("Deny")').waitFor({ state: 'visible' });
  await p.click('button:has-text("Deny")'); await wait(700);
  ok(srv.state.consents.some(c => c.id === 'az2' && c.action === 'deny') && /error=access_denied/.test(srv.state.callbacks.join()), 'Deny is passed on too');
  {
    // after a move to another backend (config.js supabaseUrl changed) the browser still holds the old sign-in
    const SK = 'noema1:cloud:session', soon = Math.floor(Date.now() / 1000) + 3600, user = { id: 'old-user', email: 'old@example.com', user_metadata: {} };
    const jwt = iss => 'x.' + Buffer.from(JSON.stringify({ iss, sub: 'old-user' })).toString('base64url') + '.y';
    const cases = [
      ['a saved base of another backend', { base: 'https://old.supabase.co', access_token: 'tok-x', refresh_token: 'r', expires_at: soon, user }, false],
      ['a saved base of this backend', { base: BASE, access_token: 'tok-x', refresh_token: 'r', expires_at: soon, user }, true],
      ['an older session whose token another backend issued', { access_token: jwt('https://old.supabase.co/auth/v1'), refresh_token: 'r', expires_at: soon, user }, false],
      ['an older session whose token this backend issued', { access_token: jwt(BASE + '/auth/v1'), refresh_token: 'r', expires_at: soon, user }, true],
      ['an older session whose token has no readable issuer', { access_token: 'opaque-token', refresh_token: 'r', expires_at: soon, user }, true],
    ];
    for (const [what, sess, kept] of cases) {
      const c = await browser.newContext(); const q = await c.newPage();
      await c.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem(k, v); } }, [SK, JSON.stringify(sess)]);
      await q.goto(BASE + '/'); await wait(800);
      const r = await q.evaluate(k => ({ signedIn: !!window.NoemaCloud?.status().signedIn, stored: localStorage.getItem(k) !== null }), SK);
      ok(r.signedIn === kept && r.stored === kept, `${what}: ${kept ? 'kept' : 'dropped and deleted'} (${JSON.stringify(r)})`);
      await c.close();
    }
    // a sign-in the server refuses on the consent page: sign in again, then the same authorization goes on
    const consentWithStale = async id => {
      const c = await browser.newContext(); const q = await c.newPage();
      await c.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem(k, v); } }, [SK, JSON.stringify({ access_token: 'stale-token', refresh_token: 'r', expires_at: soon, user })]);
      await q.goto(BASE + '/oauth/consent/?authorization_id=' + id);
      await q.locator('button:has-text("Sign in")').waitFor({ state: 'visible', timeout: 8000 });
      await q.click('button:has-text("Sign in")'); await wait(200);
      await q.fill('input[type=email]', 'claude-user@example.com'); await q.fill('input[type=password]', 'secret123'); await q.click('.noema-form button.primary'); await wait(900);
      return [c, q];
    };
    srv.state.authz['az3'] = { redirect_uri: BASE + '/oauth-callback' };
    let [c3, q3] = await consentWithStale('az3');
    ok(/Claude.*wants to use your Noema Academy account/.test(await q3.locator('body').innerText()), 'a refused old sign-in: the consent page asks to sign in again, then shows the same request');
    await q3.click('button:has-text("Allow")'); await wait(900);
    ok(srv.state.consents.some(c => c.id === 'az3' && c.action === 'approve' && c.uid === uid), 'and Allow approves that same authorization');
    await c3.close();
    srv.state.authz['az4'] = { redirect_uri: BASE + '/oauth-callback', badJwt: 1 };
    [c3, q3] = await consentWithStale('az4');
    const t4 = await q3.locator('body').innerText();
    ok(/invalid or has expired/.test(t4) && !(await q3.$('button:has-text("Sign in")')), 'refused again after signing in: it stops with the message instead of asking again');
    await c3.close();
  }
  // the subject Claude saved shows up in the picker and opens
  await p.goto(BASE + '/'); await wait(1200);
  const acc = await p.$('.noema-acc:has-text("claude-user")'); if (acc) { await acc.click(); await wait(1200); }
  ok(!!(await p.$('.noema-chip:has-text("Physics by Claude")')), 'the pack saved by Claude is in the subject picker');
  ok(!!(await p.$('button:has-text("Create with Claude")')), 'picker offers ✨ Create with Claude');
  await p.click('button:has-text("Create with Claude")'); await wait(300);
  await p.click('.cg-choice:has-text("In the Claude app")'); await wait(300);
  const guide = await p.locator('.noema-ovbox').last().innerText();
  ok(/Upload a skill/.test(guide) && guide.includes(BASE + '/mcp') && !!(await p.$('a[href$="/downloads/noema-pack-builder.zip"]')), 'the guide shows skill download, connector URL and prompt');
  const zip = await fetch(BASE + '/downloads/noema-pack-builder.zip'); ok(zip.ok && (await zip.arrayBuffer()).byteLength > 20000, 'the skill zip is served by the website');
  await p.screenshot({ path: '/tmp/noema_shots/k2_guide.png' });
  await p.click('.noema-ovbox button:has-text("Close")'); await wait(300);
  await p.click('.noema-chip:has-text("Physics by Claude")'); await wait(1800);
  ok(await p.evaluate(() => NoemaCore.studyUi.subject()?.SUBJ.id === 'physics-by-claude' && NoemaCore.studyUi.subject().ALL_EX.length === 14), 'it opens: downloaded from the user’s private storage');
  ok(await p.evaluate(async n => (await NoemaCore.sourceFiles.get(Noema.account.id, 'packaged-physics', 'ecb-2'))?.blob.size === n, F['ecb-2'].length), 'the app joins the parts Claude uploaded into the original file');
  ok(!E.length, 'no page errors ' + JSON.stringify(E.slice(0, 3)));
  await browser.close(); srv.close(); removeConnector(handler);
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
})();

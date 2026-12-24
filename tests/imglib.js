/* The skill's picture scripts (Python), without the network: fetch_image.py / find_images.py resolve Wikimedia links and
   pages the same way as the app's picture finder (src/features/images — its own rules are unit tests there:
   src/features/images/domain/pictures.test.ts, src/features/images/application/images.test.ts).
   Usage: node tests/imglib.js <repo-dir> */
const path = require('path'), fs = require('fs'), os = require('os'), http = require('http'), { execFileSync, spawnSync, spawn } = require('child_process');
const runPy = args => new Promise(res => { const c = spawn('python3', args); let out = ''; c.stdout.on('data', d => out += d); c.stderr.on('data', d => out += d); c.on('close', status => res({ status, stdout: out })); });   // async: the local test server must keep answering
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };

(async () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'imglib-'));
  execFileSync('python3', ['-c', `
import sys
from PIL import Image
Image.new('RGB', (321, 123), 'white').save(sys.argv[1] + '/p.png', 'PNG')`, T]);
  const PNG = fs.readFileSync(path.join(T, 'p.png'));

  console.log('— the skill’s scripts (Python): the same rules');
  const py = `
import sys, json; sys.path.insert(0, sys.argv[1])
import fetch_image as F
print(json.dumps([F.wiki_title('https://commons.wikimedia.org/wiki/File:DNA_Structure%2BKey%2BLabelled.pn_NoBB.png'),
  F.wiki_title('https://en.wikipedia.org/wiki/DNA#/media/File:Fork.png'), F.wiki_title('https://en.wikipedia.org/wiki/DNA'),
  F.bigger_thumb('https://upload.wikimedia.org/wikipedia/commons/thumb/4/4c/X.png/220px-X.png'),
  F.page_image('<meta property="og:image" content="https://s.org/logo.png"><img src="/f/big.jpg" width="900" height="600">', 'https://s.org/'),
  F.wikimedia_file('https://thumb.wikimedia.org/wikipedia/commons/thumb/8/8f/DNA_replication_en.svg/1920px-DNA_replication_en.svg.png?utm_source=x')]))`;
  const out = JSON.parse(execFileSync('python3', ['-c', py, path.join(ROOT, 'tools')]).toString());
  ok(out[0][0] === 'commons.wikimedia.org' && out[0][1] === 'File:DNA Structure+Key+Labelled.pn NoBB.png' && out[1][0] === 'commons.wikimedia.org' && out[2] === null, 'fetch_image.py: Commons and “#/media/File:” links → the file (API with author + licence)');
  ok(out[3].endsWith('/1600px-X.png') && out[4] === 'https://s.org/f/big.jpg', 'fetch_image.py: thumbnails enlarged; a page → its main picture (logos skipped)');
  ok(out[5] === 'File:DNA replication en.svg', 'fetch_image.py: a picture on Wikimedia (e.g. an article’s main picture) → its file, for author + licence');
  // fetch_image.py with a page on a local server: the picture is saved and registered with the page as its source
  const srv = http.createServer((q, r) => { if (q.url === '/page') { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<html><meta property="og:image" content="/pic.png"></html>'); } else if (q.url === '/pic.png') { r.writeHead(200, { 'content-type': 'image/png' }); r.end(PNG); } else { r.writeHead(404); r.end(); } });
  await new Promise(res => srv.listen(0, res)); const port = srv.address().port; const W = path.join(T, 'subj');
  const run = await runPy([path.join(ROOT, 'tools/fetch_image.py'), W, 'fork', `http://127.0.0.1:${port}/page`, '--alt', 'A fork']);
  const reg = fs.existsSync(path.join(W, 'media/media.json')) ? JSON.parse(fs.readFileSync(path.join(W, 'media/media.json'), 'utf8')) : { items: [] };
  ok(run.status === 0 && fs.existsSync(path.join(W, 'media/fork.png')) && reg.items[0]?.url === `http://127.0.0.1:${port}/page` && reg.items[0].license.includes('personal study'), 'fetch_image.py <page>: its picture saved as media/fork.png, the page recorded as the source ' + (run.status ? run.stdout : ''));
  const bad = await runPy([path.join(ROOT, 'tools/fetch_image.py'), W, 'x', 'http://127.0.0.1:1/none.png']);
  ok(bad.status === 2 && /noema_image_fetch/.test(bad.stdout), 'unreachable site → exit 2 and the way out (the connector’s noema_image_fetch)');
  srv.close();
  const fi = spawnSync('python3', [path.join(ROOT, 'tools/find_images.py')], { encoding: 'utf8' });
  ok(fi.status === 1 && /Bing Images and DuckDuckGo Images/.test(fi.stdout), 'find_images.py: usage');
  fs.rmSync(T, { recursive: true, force: true });
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

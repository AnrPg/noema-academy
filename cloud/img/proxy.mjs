/* noema-academy picture & document fetcher — GET /api/img?url=<image url>   GET /api/file?url=<document url>
   GET /api/imgsearch?q=…&n=12&sources=bing,commons — one picture search over the whole web and open collections
   (engine/imglib.js, prepended by tools/build.py; JSON { results, errors }).
   /api/img also takes a PAGE: Wikimedia / Wikipedia file pages are turned into the picture file, and any other web page
   into its main picture (og:image…), so “give the image url, not the page” is no longer needed.
   GET /api/frame?url=<web page> — may this site's pages show the page in a frame (👁 previews)? → JSON { frame: 'yes' | 'no' | 'unknown' }
   (its X-Frame-Options and CSP frame-ancestors, read after its redirects; nothing of the page is sent back).
   /api/file (for 👁 previews of web sources): PDFs, office documents, e-books, text, audio/video, archives — ≤ 25 MB.
   Used only when a browser cannot download a web picture itself (the image host sends no CORS header):
   "Create with Claude" inside the app, and importing packs whose web pictures are fetched by the app.
   Holds no secrets. Safety limits: http(s) only, no private / local addresses, images only, ≤ 15 MB,
   10 s timeout, at most 3 redirects (each re-checked), called from this site's pages only. */
const MAX = 15 * 1024 * 1024, MAX_FILE = 25 * 1024 * 1024;
const TYPES = /^image\/(png|jpeg|webp|gif|svg\+xml|avif)$/;
const FILE_TYPES = /^(image\/[\w.+-]+|audio\/[\w.+-]+|video\/[\w.+-]+|text\/(plain|csv|markdown|x-markdown|xml|tab-separated-values|calendar|rtf)|application\/(pdf|json|xml|zip|epub\+zip|rtf|msword|vnd\.ms-[\w.-]+|vnd\.openxmlformats-officedocument\.[\w.-]+|vnd\.oasis\.opendocument\.[\w.-]+|x-ipynb\+json|octet-stream|x-zip-compressed))$/;

export function blockedHost(h) {
  h = String(h || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || !h.includes('.') && !h.includes(':')) return true;
  const v4 = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [+v4[1], +v4[2]];
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  if (h.includes(':')) return h === '::1' || h === '::' || /^(fc|fd|fe8|fe9|fea|feb)/.test(h) || h.startsWith('::ffff:');
  return /^\d+$/.test(h);   // decimal IP tricks like http://2130706433/
}

/** Some hosts send pictures as application/octet-stream: recognise PNG, JPEG, GIF, WebP and SVG by their first bytes. */
export function sniff(b) {
  const t = new TextDecoder().decode(b.slice(0, 1024)).trim().toLowerCase();
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (t.startsWith('gif8')) return 'image/gif';
  if (t.slice(0, 4) === 'riff' && t.slice(8, 12) === 'webp') return 'image/webp';
  if (t.startsWith('<svg') || (t.startsWith('<?xml') && t.includes('<svg'))) return 'image/svg+xml';
  return null;
}

const IMG = () => globalThis.NoemaImgLib;
const out = (status, msg, extra = {}) => new Response(msg, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'access-control-allow-origin': '*', ...extra } });   // i18n-ignore
/** A refusal with a stable code (docs/i18n.md §6, contract v1; the app shows t('err.' + code, params)):
    a client that accepts JSON gets { error: { code, params, message } }; any other client (older apps, scripts) gets the English
    message as plain text, as before — with the code in x-error-code and the params (URI-encoded JSON) in x-error-params. */
const ERR_HEADERS = { 'x-error-code': '', 'x-error-params': '', 'access-control-expose-headers': 'x-error-code, x-error-params, x-final-url' };   // i18n-ignore
export function fail(req, status, code, params, message) {
  const h = { ...ERR_HEADERS, 'x-error-code': code, 'x-error-params': encodeURIComponent(JSON.stringify(params || {})) };
  if (/application\/json/i.test(req.headers.get('accept') || '')) return new Response(JSON.stringify({ error: { code, params: params || {}, message } }), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', ...h } });   // i18n-ignore
  return out(status, message, h);
}

/** One CSP source expression of frame-ancestors (CSP 3 §6.7.2.12) against the origin that wants to frame the page. */
function sourceMatches(src, us, page) {
  if (src === "'none'") return false;
  if (src === "'self'") return us.origin === page.origin;
  if (src === '*') return /^https?:$/.test(us.protocol);
  const scheme = src.match(/^([a-z][a-z0-9+.-]*):$/);
  if (scheme) return scheme[1] + ':' === us.protocol || (scheme[1] === 'http' && us.protocol === 'https:');
  const m = src.match(/^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*|\*\.[^:/]+|[^:/*]+)(?::(\d+|\*))?(?:\/.*)?$/);
  if (!m) return false;
  const [, sch, host, port] = m, usPort = us.port || (us.protocol === 'https:' ? '443' : '80');
  if (sch && !(sch + ':' === us.protocol || (sch === 'http' && us.protocol === 'https:'))) return false;
  if (!sch && !(page.protocol === us.protocol || (page.protocol === 'http:' && us.protocol === 'https:'))) return false;
  const h = us.hostname.toLowerCase();
  if (host !== '*' && (host.startsWith('*.') ? !h.endsWith(host.slice(1)) : h !== host)) return false;
  if (port && port !== '*' && port !== usPort) return false;
  if (!port) {   // no port: the default one of the source's scheme (http's 80 also matches https's 443)
    const sc = sch || page.protocol.slice(0, -1);
    if (usPort !== (sc === 'http' ? '80' : '443') && !(sc === 'http' && usPort === '443')) return false;
  }
  return true;
}

/** May `us` (an origin, URL) frame the page at `page` (URL) that answered with these headers? CSP frame-ancestors wins over
    X-Frame-Options (every policy that has the directive must allow it); X-Frame-Options DENY / SAMEORIGIN refuse another origin. */
export function frameAllowed(headers, us, page) {
  let csp = false;
  for (const policy of (headers.get('content-security-policy') || '').split(',')) {
    const d = policy.split(';').map(x => x.trim()).find(x => /^frame-ancestors(\s|$)/i.test(x));
    if (!d) continue;
    csp = true;
    if (!d.split(/\s+/).slice(1).some(src => sourceMatches(src.toLowerCase(), us, page))) return false;
  }
  if (csp) return true;
  const xfo = (headers.get('x-frame-options') || '').toLowerCase();
  if (/deny/.test(xfo)) return false;
  if (/sameorigin/.test(xfo)) return us.origin === page.origin;
  return true;
}

export default async function handler(req) {
  const me = new URL(req.url);
  const fileMode = me.pathname.endsWith('/api/file'); const LIMIT = fileMode ? MAX_FILE : MAX;
  if (req.method === 'OPTIONS') return out(204, '', { 'access-control-allow-methods': 'GET' });
  /* i18n-ignore-start */   // the English message of each code (i18n/errors/en.arb err.img.* has the same words)
  if (req.method !== 'GET') return fail(req, 405, 'img.method', {}, 'GET only');
  // only this site's own pages (browsers always send Origin or Referer for these requests)
  const from = req.headers.get('origin') || req.headers.get('referer') || '';
  try { if (from && new URL(from).host !== me.host) return fail(req, 403, 'img.origin', {}, 'only for Noema Academy pages'); } catch (e) { return fail(req, 403, 'img.bad_origin', {}, 'bad origin'); }
  if (me.pathname.endsWith('/api/imgsearch')) {
    const q = (me.searchParams.get('q') || '').slice(0, 200), n = Math.min(30, Math.max(1, +me.searchParams.get('n') || 12));
    const sources = (me.searchParams.get('sources') || '').split(',').map(x => x.trim()).filter(Boolean);
    if (!q) return fail(req, 400, 'img.no_query', {}, 'q parameter missing');
    const r = await IMG().searchImages(q, { n, sources: sources.length ? sources : null });
    return new Response(JSON.stringify(r), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=3600' } });
  }
  if (me.pathname.endsWith('/api/frame')) {
    const answer = frame => new Response(JSON.stringify({ frame }), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=3600' } });
    let page;
    try { page = new URL(me.searchParams.get('url') || ''); } catch (e) { return fail(req, 400, 'img.bad_url', {}, 'url parameter missing or invalid'); }
    let us; try { us = new URL(from || me.origin); } catch (e) { us = new URL(me.origin); }
    for (let hop = 0; hop < 6; hop++) {
      if (!/^https?:$/.test(page.protocol) || page.username || page.password) return fail(req, 400, 'img.scheme', {}, 'only plain http(s) urls');
      if (blockedHost(page.hostname) && !globalThis.NOEMA_IMG_ALLOW_LOCAL) return fail(req, 400, 'img.blocked', {}, 'this address is not allowed');
      let r;
      try { r = await fetch(page, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'user-agent': IMG()?.BROWSER_UA || 'Mozilla/5.0', accept: 'text/html,application/xhtml+xml,*/*;q=0.8' } }); }
      catch (e) { return answer('unknown'); }
      r.body?.cancel().catch(() => {});   // only the headers are read
      if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { page = new URL(r.headers.get('location'), page); continue; }
      if (!frameAllowed(r.headers, us, page)) return answer('no');
      return answer(r.ok ? 'yes' : 'unknown');   // a refusal of this server (403 to robots …) says nothing about the learner's browser
    }
    return answer('unknown');
  }
  let target;
  try { target = new URL(IMG() && !fileMode ? IMG().resolvePictureUrl(me.searchParams.get('url') || '') : me.searchParams.get('url') || ''); } catch (e) { return fail(req, 400, 'img.bad_url', {}, 'url parameter missing or invalid'); }
  let pageHops = 0;
  for (let hop = 0; hop < 6; hop++) {
    if (!/^https?:$/.test(target.protocol) || target.username || target.password) return fail(req, 400, 'img.scheme', {}, 'only plain http(s) urls');
    if (blockedHost(target.hostname) && !globalThis.NOEMA_IMG_ALLOW_LOCAL) return fail(req, 400, 'img.blocked', {}, 'this address is not allowed');   // (the flag exists only in the test emulator)
    let r;
    try {
      const wiki = /(^|\.)wiki[mp]edia\.org$/.test(target.hostname);   // Wikimedia asks for a descriptive user agent; other hosts get a browser's
      r = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { 'user-agent': wiki || !IMG() ? (IMG()?.UA || 'noema-academy-picture-fetcher/1.0 (personal study app)') : IMG().BROWSER_UA, accept: fileMode ? '*/*' : 'image/avif,image/webp,image/*,text/html;q=0.8,*/*;q=0.5' } });
      if (r.status === 429 && hop < 5) { await new Promise(res => setTimeout(res, 1200)); r = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { 'user-agent': IMG()?.UA || 'noema-academy' } }); }
    } catch (e) { return fail(req, 502, e.name === 'TimeoutError' ? 'img.timeout' : 'img.unreachable', { detail: e.message }, 'could not reach the picture: ' + e.message); }
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { target = new URL(r.headers.get('location'), target); continue; }
    if (!r.ok) return fail(req, 502, 'img.upstream', { status: r.status }, `the picture host answered ${r.status}`);
    let type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!fileMode && /^text\/html|application\/xhtml/.test(type) && IMG() && pageHops < 2) {   // a page: follow its main picture
      const html = (await r.text()).slice(0, 2e6); const pic = IMG().pageImage(html, target.href);
      if (!pic) return fail(req, 415, 'img.no_main_picture', {}, 'this page has no main picture — give the image file url');
      pageHops++; target = new URL(IMG().resolvePictureUrl(pic)); continue;
    }
    const generic = !type || /octet-stream/.test(type);
    if (fileMode ? !FILE_TYPES.test(type) && !generic : !TYPES.test(type) && !generic) return fileMode ? fail(req, 415, 'img.file_type', { type }, `this kind of file cannot be previewed (${type})`) : fail(req, 415, 'img.not_picture', { type }, `not a picture (${type}) — use the direct image url, not the page`);
    if (+r.headers.get('content-length') > LIMIT) return fail(req, 413, 'img.too_large', { max: LIMIT / 1048576 }, `larger than ${LIMIT / 1048576} MB`);
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.byteLength > LIMIT) return fail(req, 413, 'img.too_large', { max: LIMIT / 1048576 }, `larger than ${LIMIT / 1048576} MB`);
    if (generic && !fileMode) { type = sniff(buf); if (!type) return fail(req, 415, 'img.not_picture_bytes', {}, 'not a picture — use the direct image url, not the page'); }
    if (generic && fileMode) type = sniff(buf) || (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46 ? 'application/pdf' : 'application/octet-stream');
    return new Response(buf, { status: 200, headers: { 'content-type': type, 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=86400', 'x-final-url': target.href, 'access-control-expose-headers': 'x-final-url' } });
  }
  return fail(req, 508, 'img.redirects', {}, 'too many redirects');
  /* i18n-ignore-end */
}

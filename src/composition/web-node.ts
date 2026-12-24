/**
 * noema-web on Node (docs/adr/017, docs/API_SERVER.md "The app and the connector"): what Netlify served, from one container
 * in the cluster. `tools/build.py site` makes it: the app (dist/site, with its `_headers` rules) and the functions
 * (dist/functions/*.mjs: the Claude connector at /mcp and the picture fetcher at /api/img…), each a default
 * `(Request) => Response` with `export const config = { path: [...] }`. This server answers a function's paths with it and
 * every other path with the file under dist/site (/policy and /terms as their .html; a folder as its index.html).
 *
 * NOEMA_SITE_URL (the address it is served at, e.g. https://staging.noema-academy.com) replaces the build's `siteUrl` in
 * /config.js and in the connector (src/composition/connector.ts), so one image serves staging and production.
 * NOEMA_API_URL (noema-api's address) and NOEMA_INSTITUTIONS (on | off: the institutions area, docs/adr/054) are added to
 * /config.js as `apiUrl` and `institutions`. NOEMA_RUNNER_DESKTOPS (the API's setting, given to both: off | published | all,
 * docs/adr/072) is added as `tools.desktops`: with `off` the app hides Settings › Advanced (review 2 S11).
 * Self-contained (node: modules only): the image runs it with type stripping, without the rest of src/.
 */
import { createReadStream } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

type Fn = (req: Request) => Promise<Response> | Response;

export interface HeaderRule {
  readonly pattern: string;
  readonly headers: readonly (readonly [string, string])[];
}

/** Netlify's `_headers` file: a path pattern (`*` matches anything) then indented `Name: value` lines. */
export function parseHeaders(text: string): HeaderRule[] {
  const rules: { pattern: string; headers: [string, string][] }[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) rules.push({ pattern: line.trim(), headers: [] });
    else {
      const i = line.indexOf(':');
      const rule = rules[rules.length - 1];
      if (i > 0 && rule) rule.headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
    }
  }
  return rules;
}

const matches = (pattern: string, path: string): boolean =>
  new RegExp('^' + pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(path);

/** The headers of a path: every matching rule in order, a later one replacing an earlier value. */
export function headersFor(rules: readonly HeaderRule[], path: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rules) if (matches(r.pattern, path)) for (const [k, v] of r.headers) out[k.toLowerCase()] = v;
  return out;
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.zip': 'application/zip',
  '.whl': 'application/zip',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.data': 'application/octet-stream',
};

/** /config.js with `siteUrl` set to the address the app is served at. */
export const withSiteUrl = (configJs: string, siteUrl: string): string =>
  configJs.replace(/(siteUrl\s*:\s*)'[^']*'/, (_m, k: string) => `${k}'${siteUrl.replace(/'/g, '')}'`);

/** which desktops the API opens (its NOEMA_RUNNER_DESKTOPS; src/contracts/desktops.ts DesktopPolicy, repeated here: this
    file imports nothing of src/) */
export type DesktopsSetting = 'off' | 'published' | 'all';
export const desktopsSetting = (v: string | undefined): DesktopsSetting | undefined => {
  const t = v?.trim().toLowerCase();
  return t === 'off' || t === 'published' || t === 'all' ? t : undefined;
};

/** /config.js with the institutions area's settings (docs/adr/054): `apiUrl` (noema-api's address) and `institutions` (the
    flag: true shows the area), added after the build's object so one image serves staging and production. */
export const withInstitutions = (
  configJs: string,
  o: { readonly apiUrl?: string; readonly institutions?: boolean; readonly desktops?: DesktopsSetting },
): string => {
  const lines: string[] = [];
  if (o.apiUrl) lines.push(`window.NOEMA_CONFIG.apiUrl = ${JSON.stringify(o.apiUrl.replace(/\/+$/, ''))};`);
  if (o.institutions !== undefined) lines.push(`window.NOEMA_CONFIG.institutions = ${String(o.institutions)};`);
  if (o.desktops)
    lines.push(`window.NOEMA_CONFIG.tools = Object.assign({}, window.NOEMA_CONFIG.tools, { desktops: ${JSON.stringify(o.desktops)} });`);
  return lines.length ? `${configJs.replace(/\s*$/, '')}\n${lines.join('\n')}\n` : configJs;
};

const ALIASES: Record<string, string> = { '/policy': '/policy.html', '/terms': '/terms.html' };

export interface WebOptions {
  readonly site: string;
  readonly functions: ReadonlyMap<string, Fn>;
  readonly headers: readonly HeaderRule[];
  readonly siteUrl?: string;
  /** noema-api's address and the institutions flag, written into /config.js (NOEMA_API_URL, NOEMA_INSTITUTIONS) */
  readonly apiUrl?: string;
  readonly institutions?: boolean;
  /** NOEMA_RUNNER_DESKTOPS, written into /config.js as tools.desktops */
  readonly desktops?: DesktopsSetting;
  /** the largest request body a function is handed (default 1 MiB) */
  readonly maxBody?: number;
}

/** Load dist/functions/*.mjs: path → handler. */
export async function loadFunctions(dir: string): Promise<Map<string, Fn>> {
  const out = new Map<string, Fn>();
  for (const f of (await readdir(dir)).filter(n => n.endsWith('.mjs')).sort()) {
    const m = (await import(pathToFileURL(join(dir, f)).href)) as { default: Fn; config?: { path?: string | string[] } };
    const paths = m.config?.path ?? [];
    for (const p of Array.isArray(paths) ? paths : [paths]) out.set(p, m.default);
  }
  return out;
}

/** A request body over the limit: answered 413 before a function sees it. */
class TooLarge extends Error {}

async function toRequest(req: IncomingMessage, origin: string, maxBody: number): Promise<Request> {
  const chunks: Buffer[] = [];
  if (Number(req.headers['content-length'] ?? '0') > maxBody) throw new TooLarge();
  let size = 0;
  if (req.method !== 'GET' && req.method !== 'HEAD')
    for await (const c of req) {
      size += (c as Buffer).length;
      // over the limit (chunked bodies too): no more chunks are kept; the rest is drained so the 413 reaches the client
      if (size > maxBody) {
        req.resume();
        throw new TooLarge();
      }
      chunks.push(c as Buffer);
    }
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
  return new Request(new URL(req.url ?? '/', origin), {
    method: req.method ?? 'GET',
    headers,
    ...(chunks.length ? { body: Buffer.concat(chunks) } : {}),
  });
}

async function send(res: ServerResponse, r: Response): Promise<void> {
  const headers: Record<string, string | string[]> = {};
  r.headers.forEach((v, k) => {
    if (k !== 'set-cookie') headers[k] = v;
  });
  const cookies = r.headers.getSetCookie();
  if (cookies.length) headers['set-cookie'] = cookies;
  res.writeHead(r.status, headers);
  if (!r.body) return void res.end();
  const reader = r.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    res.write(value);
  }
  res.end();
}

/** The file a path names under `site`, or null (outside it, or missing). */
async function fileOf(site: string, path: string): Promise<string | null> {
  let rel: string;
  try {
    rel = decodeURIComponent(path);
  } catch {
    return null;
  }
  const full = resolve(site, '.' + normalize('/' + rel));
  if (full !== site && !full.startsWith(site + sep)) return null;
  try {
    const s = await stat(full);
    if (s.isFile()) return full;
    if (s.isDirectory()) {
      const index = join(full, 'index.html');
      if ((await stat(index)).isFile()) return index;
    }
  } catch {
    return null;
  }
  return null;
}

export function createWeb(o: WebOptions): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const site = resolve(o.site);
  return async (req, res) => {
    try {
      const origin = o.siteUrl ?? `http://${req.headers.host ?? 'localhost'}`;
      const url = new URL(req.url ?? '/', origin);
      if (url.pathname === '/healthz') return void res.writeHead(200, { 'content-type': 'application/json' }).end('{"status":"ok"}');
      const fn = o.functions.get(url.pathname);
      if (fn) {
        await send(res, await fn(await toRequest(req, origin, o.maxBody ?? 1 << 20)));
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405, { allow: 'GET, HEAD' }).end();
      const path = ALIASES[url.pathname] ?? url.pathname;
      // the plugin downloads name the connector's address: the copy built for this address (tools/build.py
      // NOEMA_SITE_URLS → downloads/sites/<host>/), when there is one
      const host = o.siteUrl ? new URL(o.siteUrl).host : '';
      const file =
        (host && path.startsWith('/downloads/')
          ? await fileOf(site, `/downloads/sites/${host}/${path.slice('/downloads/'.length)}`)
          : null) ?? (await fileOf(site, path));
      const extra = headersFor(o.headers, url.pathname);
      if (!file) {
        const notFound = await fileOf(site, '/404.html');
        res.writeHead(404, { 'content-type': 'text/html; charset=utf-8', ...extra });
        return void res.end(req.method === 'HEAD' || !notFound ? undefined : await readFile(notFound));
      }
      const type = TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
      const head = { 'content-type': type, 'cache-control': 'public, max-age=0, must-revalidate', ...extra };
      if (path === '/config.js' && (o.siteUrl || o.apiUrl || o.institutions !== undefined || o.desktops)) {
        const raw = await readFile(file, 'utf8');
        const body = withInstitutions(o.siteUrl ? withSiteUrl(raw, o.siteUrl) : raw, o);
        res.writeHead(200, { ...head, 'cache-control': 'no-cache' });
        return void res.end(req.method === 'HEAD' ? undefined : body);
      }
      const size = (await stat(file)).size;
      res.writeHead(200, { ...head, 'content-length': String(size) });
      if (req.method === 'HEAD') return void res.end();
      createReadStream(file).pipe(res);
    } catch (e) {
      if (e instanceof TooLarge) return void res.writeHead(413, { 'content-type': 'text/plain', connection: 'close' }).end();
      console.error('[web]', e instanceof Error ? e.message : String(e)); // i18n-ignore (server log)
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' });
      res.end();
    }
  };
}

export async function startWeb(env: NodeJS.ProcessEnv): Promise<{ close(): Promise<void> }> {
  const root = env['NOEMA_WEB_ROOT'] ?? 'dist';
  const site = join(root, 'site');
  const headers = parseHeaders(await readFile(join(site, '_headers'), 'utf8').catch(() => ''));
  const functions = await loadFunctions(join(root, 'functions')).catch(() => new Map<string, Fn>());
  const siteUrl = env['NOEMA_SITE_URL']?.replace(/\/+$/, '');
  const apiUrl = env['NOEMA_API_URL']?.trim();
  const flag = env['NOEMA_INSTITUTIONS']?.trim().toLowerCase();
  const institutions = flag ? ['1', 'on', 'true', 'yes'].includes(flag) : undefined;
  const desktops = desktopsSetting(env['NOEMA_RUNNER_DESKTOPS']);
  const handle = createWeb({
    site,
    functions,
    headers,
    ...(siteUrl ? { siteUrl } : {}),
    ...(apiUrl ? { apiUrl } : {}),
    ...(institutions !== undefined ? { institutions } : {}),
    ...(desktops ? { desktops } : {}),
  });
  const server = createServer((req, res) => void handle(req, res));
  const port = Number(env['PORT'] ?? '8080');
  await new Promise<void>(r => server.listen(port, r));
  console.log(`[web] ${site} on :${String(port)}, functions ${[...functions.keys()].join(' ')}`); // i18n-ignore (server log)
  const close = (): Promise<void> =>
    new Promise(r =>
      server.close(() => {
        r();
      }),
    );
  process.once('SIGTERM', () => void close().then(() => process.exit(0)));
  return { close };
}

if (import.meta.url === `file://${process.argv[1] ?? ''}`) await startWeb(process.env);

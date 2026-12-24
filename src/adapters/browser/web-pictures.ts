/**
 * The WebPictures port in the page: a picture is downloaded directly (CORS), else through the site's picture service
 * (/api/img, which also finds the main picture of a page), recognised by its first bytes when the host sends no picture
 * type, kept as a data URI (rasters over 700 KB or 2400 px stored at ≤ 2000 px) and previewed as a JPEG of ≤ 1568 px
 * (canvas). The search asks the site's /api/imgsearch (the whole web and open collections), else the collections that
 * allow browsers (engine/imglib.js through `fallbackSearch`).
 */
import { NoemaError, type ErrorCode, type ErrorParams } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import type { PictureHit, PictureQuery, WebPicture, WebPictures } from '../../ports/web-pictures.ts';
import type { HttpFetch } from '../local/http.ts';

interface Failure {
  readonly code: string | null;
  readonly params: Readonly<Record<string, unknown>>;
  readonly message: string;
}

export interface BrowserPicturesOptions {
  readonly fetch: HttpFetch;
  /** The site with the picture service ('' when none). */
  readonly site: () => string;
  /** A page or a Wikimedia file page → the picture file (engine/imglib.js resolvePictureUrl). */
  readonly resolve: (url: string) => string;
  /** A failure's words in the learner's language (NoemaI18n.err). */
  readonly explain: (f: Failure) => string;
  readonly fallbackSearch?: (
    q: string,
    o: { n: number; sources: string[] },
  ) => Promise<{ results: PictureHit[]; errors?: Record<string, string> }>;
}

/* i18n-ignore-start */ // English .message of each coded error (it also goes to Claude)
const coded = (code: ErrorCode, message: string, params: ErrorParams = {}): NoemaError => new NoemaError(code, message, { params });

async function sniff(b: Blob): Promise<string | null> {
  const a = new Uint8Array(await b.slice(0, 64).arrayBuffer());
  const t = new TextDecoder().decode(a).trim().toLowerCase();
  if (a[0] === 0x89 && a[1] === 0x50) return 'image/png';
  if (a[0] === 0xff && a[1] === 0xd8) return 'image/jpeg';
  if (t.startsWith('gif8')) return 'image/gif';
  if (t.slice(8, 12) === 'webp') return 'image/webp';
  if (
    t.startsWith('<svg') ||
    (t.startsWith('<?xml') && /<svg/.test(new TextDecoder().decode(new Uint8Array(await b.slice(0, 1024).arrayBuffer()))))
  )
    return 'image/svg+xml';
  return null;
}

/** A refused answer of a picture host or of /api/img: JSON { error: { code, params, message } }, or text (+ x-error-code / x-error-params). */
async function proxyError(r: Response): Promise<Failure> {
  let txt = '';
  try {
    txt = await r.text();
  } catch {
    txt = ''; // no body: the status says it
  }
  try {
    const j = JSON.parse(txt) as { error?: { code?: string; params?: Record<string, unknown>; message?: string } };
    if (j.error && typeof j.error === 'object' && j.error.message)
      return { code: j.error.code ?? null, params: j.error.params ?? {}, message: j.error.message.slice(0, 160) };
  } catch {
    txt = txt.trim(); // not JSON: an older picture service (plain text + headers)
  }
  let code: string | null = null,
    params: Record<string, unknown> = {};
  try {
    code = r.headers.get('x-error-code');
    params = JSON.parse(decodeURIComponent(r.headers.get('x-error-params') ?? '') || '{}') as Record<string, unknown>;
  } catch {
    params = {}; // unreadable parameters: the code alone
  }
  return txt
    ? { code, params, message: txt.slice(0, 160) }
    : { code: 'img.http', params: { status: r.status }, message: `HTTP ${r.status}` };
}

const blobToDataUrl = (b: Blob): Promise<string> =>
  new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => {
      res(typeof fr.result === 'string' ? fr.result : '');
    };
    fr.onerror = () => {
      rej(fr.error ?? new Error('unreadable'));
    };
    fr.readAsDataURL(b);
  });
const loadImg = (src: string): Promise<HTMLImageElement> =>
  new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => {
      res(i);
    };
    i.onerror = () => {
      rej(coded('img.unreadable', 'the file is not a readable picture'));
    };
    i.src = src;
  });
function encode(img: HTMLImageElement, maxSide: number, type = 'image/jpeg', q = 0.86): { url: string; w: number; h: number } {
  const s = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * s);
  c.height = Math.round(img.naturalHeight * s);
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
  }
  return { url: c.toDataURL(type, q), w: c.width, h: c.height };
}

export function browserPictures(o: BrowserPicturesOptions): WebPictures {
  async function download(url0: string): Promise<{ blob: Blob; finalUrl: string | null }> {
    const url = o.resolve(url0);
    const tries: Array<() => Promise<Response>> = [() => o.fetch(url, { mode: 'cors', referrerPolicy: 'no-referrer' })];
    const site = o.site();
    if (site)
      tries.push(() =>
        o.fetch(site + '/api/img?url=' + encodeURIComponent(url), { headers: { accept: 'image/*, application/json;q=0.5' } }),
      );
    let last: Failure | null = null;
    for (const t of tries) {
      try {
        const r = await t();
        if (!r.ok) {
          last = await proxyError(r);
          continue;
        }
        let b = await r.blob();
        const fin = r.headers.get('x-final-url') ?? (r.url && !/\/api\/img\?/.test(r.url) ? r.url : null);
        if (!b.type.startsWith('image/')) {
          const ty = await sniff(b);
          if (!ty) {
            const type = b.type || 'unknown type';
            last = {
              code: 'img.not_picture_page',
              params: { type },
              message: `not a picture (${type}) — the picture service finds the main picture of a page by itself; if this fails, give the image file url`,
            };
            continue;
          }
          b = new Blob([b], { type: ty });
        }
        return { blob: b, finalUrl: fin };
      } catch (e) {
        const x = e as { code?: string; params?: Record<string, unknown>; message?: string };
        last = { code: x.code ?? null, params: x.params ?? {}, message: String(x.message ?? e) };
      }
    }
    throw coded('img.download_failed', 'Could not download the picture: ' + (last ? last.message : ''), {
      detail: last ? o.explain(last) : '',
    });
  }

  return {
    async fetch(url): AsyncResult<WebPicture> {
      try {
        const { blob, finalUrl } = await download(url);
        if (blob.size > 15 * 1024 * 1024) return err(coded('img.picture_too_large', 'picture larger than 15 MB', { max: 15 }));
        let data = await blobToDataUrl(blob);
        const img = await loadImg(data);
        let w = img.naturalWidth || 0,
          h = img.naturalHeight || 0,
          mime = blob.type;
        if (/svg/.test(mime) && (!w || !h)) {
          w = 1200;
          h = 900;
        }
        // packs stay light: big rasters are stored at ≤ 2000 px (JPEG 88 %); region coordinates use the stored size
        if (!/svg/.test(mime) && (blob.size > 700 * 1024 || Math.max(w, h) > 2400)) {
          const e = encode(img, 2000, /png/.test(mime) && blob.size < 1.5e6 ? 'image/png' : 'image/jpeg', 0.88);
          data = e.url;
          w = e.w;
          h = e.h;
          mime = data.slice(5, data.indexOf(';'));
        }
        const pv = encode(img, 1568, 'image/jpeg', 0.85);
        return ok({ data, w, h, mime, url: finalUrl ?? o.resolve(url), preview: pv.url.split(',')[1] ?? '', pw: pv.w, ph: pv.h });
      } catch (e) {
        return err(NoemaError.from(e, 'img.download_failed'));
      }
    },
    async search(q: PictureQuery) {
      const query = q.query.trim();
      if (!query) return err(new NoemaError('img.no_query', 'query is empty'));
      const n = Math.min(30, Math.max(1, q.n ?? 12));
      const qs = new URLSearchParams({ q: query, n: String(n) });
      if (q.sources?.length) qs.set('sources', q.sources.join(','));
      let r: Response | null = null;
      try {
        r = await o.fetch(o.site() + '/api/imgsearch?' + qs.toString(), {});
      } catch {
        r = null; // no picture service here: the collections that allow browsers
      }
      try {
        if (r?.ok) return ok((await r.json()) as { results: PictureHit[]; errors: Record<string, string> });
        if (o.fallbackSearch) {
          const f = await o.fallbackSearch(query, { n, sources: ['commons', 'openverse', 'nasa', 'wellcome', 'artic'] });
          return ok({ results: f.results, errors: f.errors ?? {} });
        }
      } catch (e) {
        return err(NoemaError.from(e, 'img.unreachable'));
      }
      return err(new NoemaError('img.unreachable', 'image search is not available here'));
    },
  };
}
/* i18n-ignore-end */

/**
 * Pictures from the web, the pure part (docs/VISUAL.md §6, docs/adr/067): which address is the picture file, the main picture
 * of a page, a picture's size from its first bytes, the addresses never fetched, a smaller rendering to look at.
 *
 *   resolvePictureUrl(url)  Wikimedia file pages (commons / any wikipedia, any language, “#/media/File:…”, small
 *                           thumbnails) → the image file itself (Special:FilePath, a large rendering)
 *   pageImage(html, base)   a web page → its main picture (og:image, twitter:image, image_src, the largest <img>)
 *   imageSize(bytes)        PNG / JPEG / GIF / WebP / SVG → { w, h, mime }
 */

const IMG_EXT = /\.(png|jpe?g|gif|webp|svg|tiff?|bmp|avif)$/i;

const dec = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    // a malformed escape (a hand-typed link): the text as it is is the best reading
    return s;
  }
};
/** HTML entities of attributes and titles → text. */
export const unesc = (s: string | null | undefined): string =>
  (s ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
/** A bit of HTML → its text. */
export const strip = (s: string | null | undefined): string => unesc((s ?? '').replace(/<[^>]+>/g, '')).trim();

/** Wikimedia page / thumbnail urls → the picture file (a rendering ≤ 2400 px wide: originals can be 100 MB). Others unchanged. */
export function resolvePictureUrl(url: string): string {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    // not a url at all: the caller's own check refuses it
    return url;
  }
  const host = u.hostname.toLowerCase();
  if (/(^|\.)(wikipedia|wikimedia|wikibooks|wikiversity|wikivoyage|wiktionary)\.org$/.test(host) && host !== 'upload.wikimedia.org') {
    // …/wiki/Article#/media/File:Name.png  ·  …/wiki/File:Name.png  ·  …/wiki/Αρχείο:Name.png  ·  index.php?title=File:Name.png
    const media = /#\/media\/([^/]+)$/.exec(u.hash || '');
    const title =
      media?.[1] !== undefined
        ? dec(media[1])
        : u.pathname.startsWith('/wiki/')
          ? dec(u.pathname.slice(6))
          : (u.searchParams.get('title') ?? '');
    const m = /^[^:]{2,40}:(.+)$/.exec(title);
    if (m?.[1] !== undefined && IMG_EXT.test(m[1]) && !/^Special:FilePath$/i.test(title.split('/')[0] ?? '')) {
      // a wiki's own uploads stay on that wiki; Special:FilePath falls back to Commons
      const site = /commons\.wikimedia\.org$/.test(host) || media ? 'commons.wikimedia.org' : host;
      return `https://${site}/wiki/Special:FilePath/${encodeURIComponent(m[1].replace(/ /g, '_'))}?width=2400`;
    }
    return url;
  }
  if (host === 'upload.wikimedia.org') {
    // /wikipedia/commons/thumb/a/ab/Name.png/220px-Name.png → a large rendering of the same file
    const t = /^(\/[^/]+\/[^/]+)\/thumb\/([0-9a-f])\/([0-9a-f]{2})\/([^/]+)\/(\d+)px-([^/]+)$/.exec(u.pathname);
    if (t && +(t[5] ?? 0) < 1600) {
      const [, base = '', a = '', ab = '', file = '', px = '0', name = ''] = t;
      return `https://${host}${base}/thumb/${a}/${ab}/${file}/${String(/\.svg$/i.test(file) ? 1600 : Math.min(2400, Math.max(1600, +px)))}px-${name}`;
    }
  }
  return url;
}

/** A picture file on Wikimedia (Special:FilePath or upload.wikimedia.org). */
export const isWikimediaFile = (url: string): boolean => /Special:FilePath\//.test(url) || /upload\.wikimedia\.org/.test(url);

/** A smaller rendering for looking at (Wikimedia thumbnails) — or null. */
export function previewUrl(url: string, width = 1280): string | null {
  const m = /^https:\/\/upload\.wikimedia\.org(\/[^/]+\/[^/]+)\/([0-9a-f])\/([0-9a-f]{2})\/([^/?#]+)/.exec(url);
  if (!m || /\/thumb\//.test(url)) return null;
  const [, base = '', a = '', ab = '', file = ''] = m;
  return `https://upload.wikimedia.org${base}/thumb/${a}/${ab}/${file}/${String(width)}px-${file}${/\.svg$/i.test(file) ? '.png' : ''}`;
}

/** The main picture of an HTML page (absolute url) — or null. */
export function pageImage(html: string, base: string): string | null {
  const s = html.slice(0, 2e6);
  const abs = (x: string): string | null => {
    try {
      return new URL(unesc(x), base).href;
    } catch {
      // an address the page got wrong: not its picture
      return null;
    }
  };
  const meta = (k: string): string | null => {
    const tag = new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]*>`, 'i').exec(s)?.[0];
    const c = tag ? /content=["']([^"']+)["']/i.exec(tag)?.[1] : undefined;
    return c ? abs(c) : null;
  };
  const generic = (x: string | null): boolean =>
    !x ||
    /logo|favicon|sprite|default|placeholder|share|social|stumbleupon|facebook|twitter|banner|brand|avatar|icon/i.test(
      x.split('?')[0]?.split('/').pop() ?? '',
    );
  const og = [meta('og:image:secure_url'), meta('og:image'), meta('og:image:url'), meta('twitter:image'), meta('twitter:image:src')].find(
    x => x && !generic(x),
  );
  if (og) return og;
  const link = /<link[^>]+rel=["']image_src["'][^>]*>/i.exec(s)?.[0];
  const lh = link ? /href=["']([^"']+)["']/i.exec(link)?.[1] : undefined;
  if (lh) return abs(lh);
  // the largest <img> by its width / height attributes (or the first image that is not an icon)
  let best: string | null = null,
    bestA = 0;
  for (const tag of s.match(/<img\b[^>]*>/gi) ?? []) {
    const src = /\s(?:data-src|data-original|src)=["']([^"']+)["']/i.exec(tag)?.[1];
    if (!src || /^data:|sprite|logo|icon|avatar|pixel|spacer|\.gif($|\?)/i.test(src)) continue;
    const w = +(/\swidth=["']?(\d+)/i.exec(tag)?.[1] ?? 0),
      h = +(/\sheight=["']?(\d+)/i.exec(tag)?.[1] ?? 0);
    const a = (w || 300) * (h || 200);
    if (a > bestA) {
      bestA = a;
      best = abs(src);
    }
  }
  return best;
}

export interface PictureSize {
  readonly w: number;
  readonly h: number;
  readonly mime: string;
}

/** Size of a picture from its first bytes → { w, h, mime } or null. */
export function imageSize(bytes: Uint8Array | ArrayBuffer): PictureSize | null {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const at = (i: number): number => b[i] ?? 0;
  const u16 = (i: number, le = false): number => (le ? at(i) | (at(i + 1) << 8) : (at(i) << 8) | at(i + 1)),
    u32 = (i: number): number => ((at(i) << 24) | (at(i + 1) << 16) | (at(i + 2) << 8) | at(i + 3)) >>> 0;
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return { w: u32(16), h: u32(20), mime: 'image/png' };
  if (at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46) return { w: u16(6, true), h: u16(8, true), mime: 'image/gif' };
  if (at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46 && at(8) === 0x57 && at(9) === 0x45) {
    const f = String.fromCharCode(at(12), at(13), at(14), at(15));
    if (f === 'VP8X')
      return { w: 1 + (at(24) | (at(25) << 8) | (at(26) << 16)), h: 1 + (at(27) | (at(28) << 8) | (at(29) << 16)), mime: 'image/webp' };
    if (f === 'VP8 ') return { w: u16(26, true) & 0x3fff, h: u16(28, true) & 0x3fff, mime: 'image/webp' };
    if (f === 'VP8L') {
      const x = at(21) | (at(22) << 8) | (at(23) << 16) | (at(24) << 24);
      return { w: (x & 0x3fff) + 1, h: ((x >> 14) & 0x3fff) + 1, mime: 'image/webp' };
    }
  }
  if (at(0) === 0xff && at(1) === 0xd8) {
    for (let i = 2; i < b.length - 9;) {
      if (at(i) !== 0xff) {
        i++;
        continue;
      }
      const m = at(i + 1),
        len = u16(i + 2);
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { w: u16(i + 7), h: u16(i + 5), mime: 'image/jpeg' };
      i += 2 + len;
    }
    return { w: 0, h: 0, mime: 'image/jpeg' };
  }
  const t = new TextDecoder().decode(b.slice(0, 4096));
  if (/<svg[\s>]/i.test(t)) {
    const tag = /<svg[^>]*>/i.exec(t)?.[0] ?? '';
    const num = (k: string): number => +(new RegExp(`\\s${k}=["']?([\\d.]+)`, 'i').exec(tag)?.[1] ?? 0);
    const vb = /viewBox=["']\s*[\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(tag);
    return {
      w: Math.round(num('width') || +(vb?.[1] ?? 0) || 1200),
      h: Math.round(num('height') || +(vb?.[2] ?? 0) || 900),
      mime: 'image/svg+xml',
    };
  }
  return null;
}

/** Private / local addresses are never fetched (the picture service and the connector). */
export function blockedHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !h ||
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    (!h.includes('.') && !h.includes(':'))
  )
    return true;
  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (v4) {
    const a = +(v4[1] ?? 0),
      b = +(v4[2] ?? 0);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  if (h.includes(':')) return h === '::1' || h === '::' || /^(fc|fd|fe8|fe9|fea|feb)/.test(h) || h.startsWith('::ffff:');
  return /^\d+$/.test(h); // decimal IP tricks like http://2130706433/
}

/**
 * What a picture search finds (docs/adr/067): the hit of each source, read from its answer (pure), and the sources
 * interleaved — the best of each first, the same picture once.
 */
import { strip, unesc } from './pictures.ts';

/** One picture found: the file, the page it is on, what it shows, its size, where it came from, its licence and credit. */
export interface ImageHit {
  readonly url: string;
  readonly original?: string | undefined;
  readonly page?: string | null | undefined;
  readonly title?: string | undefined;
  readonly w?: number | undefined;
  readonly h?: number | undefined;
  readonly thumb?: string | null | undefined;
  readonly source: string;
  readonly license?: string | undefined;
  readonly credit?: string | undefined;
}

/* ---------- reading untyped JSON ---------- */
type J = Readonly<Record<string, unknown>>;
const obj = (x: unknown): J => (x && typeof x === 'object' && !Array.isArray(x) ? (x as J) : {});
const list = (x: unknown): readonly unknown[] => (Array.isArray(x) ? x : []);
const str = (x: unknown): string | undefined =>
  typeof x === 'string' ? x : typeof x === 'number' || typeof x === 'boolean' ? String(x) : undefined;
const num = (x: unknown): number | undefined => (typeof x === 'number' ? x : undefined);
const hostOf = (u: string): string => {
  try {
    return new URL(u).hostname;
  } catch {
    // no address to credit
    return '';
  }
};

/* i18n-ignore-start — licence notes stored with each found picture (data for Claude and the pack) */
const UNKNOWN = 'unknown — see the page';
const SEE = 'see the page';

/** Bing Images: the result page carries JSON per tile (m="{…}"). */
export function bingHits(html: string, n: number): ImageHit[] {
  const out: ImageHit[] = [];
  for (const m of html.matchAll(/\sm="(\{[^"]+\})"/g)) {
    let j: J;
    try {
      j = obj(JSON.parse(unesc(m[1])));
    } catch {
      // a tile that is not JSON: the others still count
      continue;
    }
    const murl = str(j['murl']);
    if (!murl) continue;
    const purl = str(j['purl']);
    out.push({
      url: murl,
      page: purl || null,
      title: strip(str(j['t']) || str(j['desc']) || ''),
      thumb: str(j['turl']) || null,
      source: 'bing',
      license: UNKNOWN,
      credit: hostOf(purl || murl),
    });
    if (out.length >= n) break;
  }
  return out;
}

/** DuckDuckGo: the page token of its image search (vqd), or null. */
export const duckToken = (page: string): string | null => /vqd=["']?([\d-]+)["']?/.exec(page)?.[1] ?? null;

export function duckHits(json: unknown, n: number): ImageHit[] {
  return list(obj(json)['results'])
    .slice(0, n)
    .map(x => {
      const r = obj(x);
      return {
        url: str(r['image']) as string,
        page: str(r['url']),
        title: strip(str(r['title'])),
        w: num(r['width']),
        h: num(r['height']),
        thumb: str(r['thumbnail']),
        source: 'duckduckgo',
        license: UNKNOWN,
        credit: str(r['source']) || '',
      };
    });
}

export function commonsHits(json: unknown, n: number): ImageHit[] {
  const pages = Object.values(obj(obj(obj(json)['query'])['pages'])).map(obj);
  return pages
    .sort((a, b) => (num(a['index']) || 0) - (num(b['index']) || 0))
    .map(p => {
      const i = obj(list(p['imageinfo'])[0]),
        md = obj(i['extmetadata']);
      return {
        url: (str(i['thumburl']) || str(i['url'])) as string,
        original: str(i['url']),
        page: str(i['descriptionurl']),
        title: (str(p['title']) ?? '').replace(/^File:/, ''),
        w: num(i['thumbwidth']) || num(i['width']),
        h: num(i['thumbheight']) || num(i['height']),
        source: 'commons',
        license: strip(str(obj(md['LicenseShortName'])['value'])) || SEE,
        credit: strip(str(obj(md['Artist'])['value'])).slice(0, 120),
      };
    })
    .filter(x => x.url)
    .slice(0, n);
}

export function openverseHits(json: unknown): ImageHit[] {
  return list(obj(json)['results']).map(x => {
    const r = obj(x);
    return {
      url: str(r['url']) as string,
      page: str(r['foreign_landing_url']),
      title: str(r['title']),
      w: num(r['width']),
      h: num(r['height']),
      thumb: str(r['thumbnail']),
      source: 'openverse:' + (str(r['source']) || ''),
      license: [str(r['license']), str(r['license_version'])].filter(Boolean).join(' ').toUpperCase(),
      credit: str(r['creator']) || '',
    };
  });
}

export function nasaHits(json: unknown, n: number): ImageHit[] {
  return list(obj(obj(json)['collection'])['items'])
    .slice(0, n)
    .map(x => {
      const it = obj(x),
        d = obj(list(it['data'])[0]),
        l = obj(list(it['links'])[0]);
      const href = str(l['href']);
      return {
        url: (href || '').replace(/~thumb\.jpg$/, '~large.jpg'),
        page: `https://images.nasa.gov/details/${str(d['nasa_id']) ?? 'undefined'}`,
        title: str(d['title']),
        thumb: href,
        source: 'nasa',
        license: 'NASA (public domain in most cases)',
        credit: str(d['center']) || 'NASA',
      };
    })
    .filter(x => x.url);
}

export function inaturalistHits(json: unknown): ImageHit[] {
  return list(obj(json)['results'])
    .map(obj)
    .filter(t => t['default_photo'])
    .map(t => {
      const ph = obj(t['default_photo']);
      return {
        url: (str(ph['medium_url']) ?? '').replace('/medium.', '/large.'),
        page: `https://www.inaturalist.org/taxa/${str(t['id']) ?? 'undefined'}`,
        title: `${str(t['preferred_common_name']) || ''} (${str(t['name']) ?? 'undefined'})`.trim(),
        source: 'inaturalist',
        license: (str(ph['license_code']) || SEE).toUpperCase(),
        credit: str(ph['attribution']) || '',
      };
    });
}

export function wellcomeHits(json: unknown): ImageHit[] {
  return list(obj(json)['results'])
    .map(x => {
      const r = obj(x),
        src = obj(r['source']);
      const iiif = (str(obj(r['thumbnail'])['url']) || '').replace(/\/info\.json$/, '');
      const id = str(src['id']);
      return {
        url: (iiif ? iiif + '/full/1600,/0/default.jpg' : null) as string,
        page: id ? `https://wellcomecollection.org/works/${id}` : null,
        title: str(src['title']) || '',
        source: 'wellcome',
        license: str(obj(obj(list(r['locations'])[0])['license'])['label']) || SEE,
        credit: 'Wellcome Collection',
      };
    })
    .filter(x => x.url);
}

export function articHits(json: unknown): ImageHit[] {
  return list(obj(json)['data'])
    .map(obj)
    .filter(a => a['image_id'])
    .map(a => ({
      url: `https://www.artic.edu/iiif/2/${str(a['image_id']) ?? ''}/full/1686,/0/default.jpg`,
      page: `https://www.artic.edu/artworks/${str(a['id']) ?? 'undefined'}`,
      title: str(a['title']),
      source: 'artic',
      license: a['is_public_domain'] ? 'Public domain (CC0)' : SEE,
      credit: strip(str(a['artist_display'])).slice(0, 120),
    }));
}
/* i18n-ignore-end */

/** The sources' lists interleaved (best of each first), without the same file twice, at most n. */
export function interleave(got: readonly (readonly ImageHit[])[], n: number): ImageHit[] {
  const out: ImageHit[] = [],
    seen = new Set<string>();
  for (let i = 0; out.length < n && got.some(g => g[i]); i++)
    for (const g of got) {
      const r = g[i];
      if (!r?.url) continue;
      const k = r.url.replace(/[?#].*$/, '');
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(r);
      if (out.length >= n) break;
    }
  return out;
}

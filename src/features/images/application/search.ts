/**
 * One picture search over many keyless sources (docs/VISUAL.md §6, docs/adr/067): web-wide (Bing Images, DuckDuckGo Images)
 * and open collections (Wikimedia Commons, Openverse, NASA, iNaturalist, Wellcome Collection, Art Institute of Chicago).
 * The sources run side by side; one failing does not stop the others (its error is listed).
 */
import type { Web } from '../../../ports/web.ts';
import {
  articHits,
  bingHits,
  commonsHits,
  duckHits,
  duckToken,
  inaturalistHits,
  interleave,
  nasaHits,
  openverseHits,
  wellcomeHits,
  type ImageHit,
} from '../domain/hits.ts';

/* i18n-ignore-start — request headers (data for the sites asked, never shown) */
/** Wikimedia asks for a descriptive user agent. */
export const UA = 'noema-academy/1.0 (https://noema-academy.com; personal study app; picture finder)';
/** Web pages and other hosts answer a browser's. */
export const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
/* i18n-ignore-end */

const Q = encodeURIComponent;

async function getJSON(web: Web, url: string, headers: Readonly<Record<string, string>> = {}): Promise<unknown> {
  const r = await web.get(url, { headers: { 'user-agent': UA, accept: 'application/json', ...headers }, timeoutMs: 9000 });
  if (!r.ok) throw new Error('HTTP ' + String(r.status));
  return r.json();
}
async function getText(web: Web, url: string, headers: Readonly<Record<string, string>> = {}): Promise<string> {
  const r = await web.get(url, {
    headers: { 'user-agent': BROWSER_UA, accept: 'text/html,application/xhtml+xml', 'accept-language': 'en-US,en;q=0.9', ...headers },
    timeoutMs: 9000,
  });
  if (!r.ok) throw new Error('HTTP ' + String(r.status));
  return r.text();
}

type Source = (web: Web, q: string, n: number) => Promise<ImageHit[]>;

export const SOURCES: Readonly<Record<string, Source>> = Object.freeze({
  /** Bing Images — the whole web (what a Google image search shows, too). */
  bing: async (web, q, n) =>
    bingHits(await getText(web, `https://www.bing.com/images/search?q=${Q(q)}&form=HDRSC2&first=1&qft=+filterui:imagesize-large`), n),
  /** DuckDuckGo Images — the whole web (Bing's index + its own); keyless with a page token. */
  duckduckgo: async (web, q, n) => {
    const vqd = duckToken(await getText(web, `https://duckduckgo.com/?q=${Q(q)}&iax=images&ia=images`));
    if (!vqd) throw new Error('no token');
    const j = await getJSON(web, `https://duckduckgo.com/i.js?l=us-en&o=json&q=${Q(q)}&vqd=${vqd}&f=size:Large,,,&p=1`, {
      referer: 'https://duckduckgo.com/',
      'user-agent': BROWSER_UA,
    });
    return duckHits(j, n);
  },
  commons: async (web, q, n) =>
    commonsHits(
      await getJSON(
        web,
        `https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=${String(Math.min(30, n * 2))}&gsrsearch=${Q(q + ' filetype:bitmap|drawing')}&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=1600`,
      ),
      n,
    ),
  openverse: async (web, q, n) =>
    openverseHits(await getJSON(web, `https://api.openverse.org/v1/images/?q=${Q(q)}&page_size=${String(Math.min(20, n))}`)),
  nasa: async (web, q, n) => nasaHits(await getJSON(web, `https://images-api.nasa.gov/search?media_type=image&q=${Q(q)}`), n),
  inaturalist: async (web, q, n) =>
    inaturalistHits(await getJSON(web, `https://api.inaturalist.org/v1/taxa?q=${Q(q)}&per_page=${String(Math.min(10, n))}`)),
  wellcome: async (web, q, n) =>
    wellcomeHits(
      await getJSON(web, `https://api.wellcomecollection.org/catalogue/v2/images?query=${Q(q)}&pageSize=${String(Math.min(20, n))}`),
    ),
  artic: async (web, q, n) =>
    articHits(
      await getJSON(
        web,
        `https://api.artic.edu/api/v1/artworks/search?q=${Q(q)}&limit=${String(Math.min(15, n))}&fields=id,title,image_id,artist_display,is_public_domain`,
      ),
    ),
});

/** The sources asked when the caller names none. */
export const DEFAULT_SOURCES: readonly string[] = Object.freeze(['bing', 'commons', 'openverse', 'duckduckgo']);

export interface SearchOptions {
  readonly n?: number;
  readonly sources?: readonly string[] | null;
}
export interface SearchResult {
  readonly results: ImageHit[];
  /** source → why it gave nothing ('query' → 'empty' for an empty query) */
  readonly errors: Record<string, string>;
}

/** → { results, errors } — the sources run in parallel; one failing does not stop the others. */
export async function searchImages(web: Web, query: string, o: SearchOptions = {}): Promise<SearchResult> {
  const q = query.trim();
  if (!q) return { results: [], errors: { query: 'empty' } };
  const n = o.n ?? 12;
  const list = (o.sources?.length ? o.sources : DEFAULT_SOURCES).filter(s => Object.hasOwn(SOURCES, s));
  const per = Math.max(4, Math.ceil(n / Math.max(1, list.length)) + 2),
    errors: Record<string, string> = {};
  const got = await Promise.all(
    list.map(s =>
      (SOURCES[s] as Source)(web, q, per).catch((e: unknown) => {
        errors[s] = String(e instanceof Error ? e.message : e).slice(0, 120);
        return [];
      }),
    ),
  );
  return { results: interleave(got, n), errors };
}

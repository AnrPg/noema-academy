/**
 * The picture finder in the browser app, for the pack builder (src/features/pack-builder, made by src/composition/browser.ts: "Create with Claude" resolves Wikimedia links and, without the
 * site's /api/imgsearch, searches the open collections itself). The link helper is here, in build/app.js; the search is
 * the lazy piece build/images.js (src/composition/images-piece.ts), loaded at the first search (docs/adr/067). The door
 * offers only what the page calls; the fetcher of one picture is the connector's (src/composition/images.ts).
 *
 *   pageImageLibrary(script) — resolvePictureUrl · searchImages (async; rejects when the piece cannot be loaded, as the
 *   pack builder's fallbackSearch expects)
 */
import type { SearchOptions, SearchResult } from '../features/images/application/index.ts';
import { resolvePictureUrl } from '../features/images/domain/pictures.ts';
import type { ImageLibrary } from './images.ts';
import { pieceLoader } from './pieces.ts';

/** Where build/images.js leaves the library (src/composition/images-piece.ts). */
export const IMAGES_PIECE_KEY = '__noemaImagesPiece';

export interface PageImageLibrary {
  readonly resolvePictureUrl: typeof resolvePictureUrl;
  searchImages(q: string, o?: SearchOptions): Promise<SearchResult>;
}

/** The library over a page; `script` is build/ui.js's own address (the piece is next to it). */
export function pageImageLibrary(script: string | undefined): PageImageLibrary {
  const load = pieceLoader<ImageLibrary>(script, 'images', IMAGES_PIECE_KEY);
  return Object.freeze({
    resolvePictureUrl,
    searchImages: async (q: string, o?: SearchOptions) => (await load()).searchImages(q, o),
  });
}

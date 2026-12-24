/**
 * The picture finder in the browser app, for the pack builder (src/features/pack-builder, made by src/composition/browser.ts: "Create with Claude" resolves Wikimedia links and, without the
 * site's /api/imgsearch, searches the open collections itself). The link helpers are here, in build/app.js; the search and
 * the fetcher are the lazy piece build/images.js (src/composition/images-piece.ts), loaded at the first search
 * (docs/adr/067).
 *
 *   pageImageLibrary(script) — resolvePictureUrl · isWikimediaFile · previewUrl · searchImages (async) · fetchPicture (async, a Result)
 */
import type { AsyncResult } from '../kernel/result.ts';
import type { FetchPictureOptions, Picture, SearchOptions, SearchResult } from '../features/images/application/index.ts';
import { isWikimediaFile, previewUrl, resolvePictureUrl } from '../features/images/domain/pictures.ts';
import type { ImageLibrary } from './images.ts';
import { pieceLoader } from './pieces.ts';

/** Where build/images.js leaves the library (src/composition/images-piece.ts). */
export const IMAGES_PIECE_KEY = '__noemaImagesPiece';

export interface PageImageLibrary {
  readonly resolvePictureUrl: typeof resolvePictureUrl;
  readonly isWikimediaFile: typeof isWikimediaFile;
  readonly previewUrl: typeof previewUrl;
  searchImages(q: string, o?: SearchOptions): Promise<SearchResult>;
  fetchPicture(url: string, o?: FetchPictureOptions): AsyncResult<Picture>;
}

/** The library over a page; `script` is build/ui.js's own address (the piece is next to it). */
export function pageImageLibrary(script: string | undefined): PageImageLibrary {
  const load = pieceLoader<ImageLibrary>(script, 'images', IMAGES_PIECE_KEY);
  return Object.freeze({
    resolvePictureUrl,
    isWikimediaFile,
    previewUrl,
    searchImages: async (q: string, o?: SearchOptions) => (await load()).searchImages(q, o),
    fetchPicture: async (url: string, o?: FetchPictureOptions) => (await load()).fetchPicture(url, o),
  });
}

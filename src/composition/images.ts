/**
 * The picture finder wired to the web (docs/VISUAL.md §6, docs/adr/062), for the three places that use it: the browser app
 * (window.NoemaImgLib: engine/claude.js, "Create with Claude"), the picture service /api/img + /api/imgsearch
 * (cloud/img/proxy.mjs) and the Claude connector (noema_image_search, noema_image_fetch: src/composition/connector.ts).
 *
 * The web is the platform's fetch, or globalThis.NOEMA_IMG_FETCH when a test scripts the web (tests/connector.js,
 * tests/claude_api.js); globalThis.NOEMA_IMG_ALLOW_LOCAL lets the test emulator's local servers be fetched.
 */
import { fetchWeb, type FetchFn } from '../adapters/web/fetch-web.ts';
import { systemClock } from '../adapters/browser/clock.ts';
import type { AsyncResult } from '../kernel/result.ts';
import type { Web } from '../ports/web.ts';
import {
  BROWSER_UA,
  DEFAULT_SOURCES,
  fetchPicture,
  searchImages,
  UA,
  type FetchPictureOptions,
  type Picture,
  type SearchOptions,
  type SearchResult,
} from '../features/images/application/index.ts';
import { blockedHost, imageSize, isWikimediaFile, pageImage, previewUrl, resolvePictureUrl } from '../features/images/domain/index.ts';

export interface ImageLibrary {
  readonly resolvePictureUrl: typeof resolvePictureUrl;
  readonly isWikimediaFile: typeof isWikimediaFile;
  readonly previewUrl: typeof previewUrl;
  readonly pageImage: typeof pageImage;
  readonly imageSize: typeof imageSize;
  readonly blockedHost: typeof blockedHost;
  searchImages(q: string, o?: SearchOptions): Promise<SearchResult>;
  fetchPicture(url: string, o?: FetchPictureOptions): AsyncResult<Picture>;
  readonly DEFAULT: readonly string[];
  readonly UA: string;
  readonly BROWSER_UA: string;
}

interface TestHooks {
  NOEMA_IMG_FETCH?: FetchFn;
  NOEMA_IMG_ALLOW_LOCAL?: boolean;
}
const hooks = (): TestHooks => globalThis as TestHooks;

/** The platform's fetch, unless a test scripts the web. */
export const pageWeb = (): Web => fetchWeb(() => hooks().NOEMA_IMG_FETCH ?? ((url, init) => fetch(url, init)));

export function imageLibrary(web: Web = pageWeb()): ImageLibrary {
  const deps = { web, clock: systemClock(), allowLocal: () => hooks().NOEMA_IMG_ALLOW_LOCAL === true };
  return Object.freeze({
    resolvePictureUrl,
    isWikimediaFile,
    previewUrl,
    pageImage,
    imageSize,
    blockedHost,
    searchImages: (q: string, o?: SearchOptions) => searchImages(web, q, o),
    fetchPicture: (url: string, o?: FetchPictureOptions) => fetchPicture(deps, url, o),
    DEFAULT: DEFAULT_SOURCES,
    UA,
    BROWSER_UA,
  });
}

/**
 * Web-pictures port: a picture of the web for a pack (the pack builder's "fetch": "app" pictures, docs/VISUAL.md §6) —
 * downloaded by the app, kept as a data URI (big rasters made lighter), with a small JPEG preview for the AI to look at —
 * and a search of pictures over the web and open collections.
 *
 * Errors carry the codes img.* (docs/i18n.md §6): .message in English (it also goes to the AI), the params in the
 * learner's language where a nested reason is given.
 */
import type { AsyncResult } from '../kernel/result.ts';

export interface WebPicture {
  /** The picture as a data URI (what the pack keeps). */
  readonly data: string;
  readonly w: number;
  readonly h: number;
  readonly mime: string;
  /** The picture file the url led to (a page or a Wikimedia file page resolved). */
  readonly url: string;
  /** A JPEG of at most 1568 px, base64 (no data: prefix), and its size. */
  readonly preview?: string;
  readonly pw?: number;
  readonly ph?: number;
}

export interface PictureHit {
  readonly url: string;
  readonly page?: string;
  readonly title?: string;
  readonly w?: number;
  readonly h?: number;
  readonly source: string;
  readonly license?: string;
  readonly credit?: string;
}

export interface PictureQuery {
  readonly query: string;
  readonly n?: number;
  readonly sources?: readonly string[];
}

export interface WebPictures {
  fetch(url: string): AsyncResult<WebPicture>;
  search(q: PictureQuery): AsyncResult<{ readonly results: readonly PictureHit[]; readonly errors: Readonly<Record<string, string>> }>;
}

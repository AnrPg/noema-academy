/**
 * Fetching one picture on a server (the connector's noema_image_fetch; docs/adr/067): safe — plain http(s) only, no private
 * or local address, every redirect checked again —, Wikimedia file pages and any other page resolved to their picture.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../../kernel/result.ts';
import type { Clock } from '../../../ports/clock.ts';
import type { Web, WebResponse } from '../../../ports/web.ts';
import { blockedHost, imageSize, pageImage, resolvePictureUrl } from '../domain/pictures.ts';
import { BROWSER_UA, UA } from './search.ts';

export interface Picture {
  readonly bytes: Uint8Array;
  readonly mime: string;
  readonly w: number;
  readonly h: number;
  /** the picture file */
  readonly url: string;
  /** the page it was found on (when a page was given) */
  readonly page: string | null;
}

export interface FetchPictureDeps {
  readonly web: Web;
  /** the short wait before asking again a site that answered 429 */
  readonly clock: Pick<Clock, 'sleep'>;
  /** the test emulator's local servers may be fetched (never on the site) */
  readonly allowLocal?: () => boolean;
}
export interface FetchPictureOptions {
  readonly maxBytes?: number;
  readonly allowLocal?: boolean;
}

/* i18n-ignore-start — the English message of each code goes to Claude; the app shows err.<code> in the UI language */
const ACCEPT = 'image/avif,image/webp,image/*,text/html;q=0.8,*/*;q=0.5';

/** → the picture, or an img.* error (its message is the English one Claude reads). */
export async function fetchPicture(deps: FetchPictureDeps, url: string, o: FetchPictureOptions = {}): AsyncResult<Picture> {
  const maxBytes = o.maxBytes ?? 15 * 1024 * 1024,
    mb = Math.round(maxBytes / 1048576);
  const tooLarge = (): NoemaError => new NoemaError('img.too_large', `larger than ${String(mb)} MB`, { params: { max: mb } });
  let target: URL;
  try {
    target = new URL(resolvePictureUrl(url));
  } catch (e) {
    return err(new NoemaError('img.bad_url', 'only plain http(s) urls', { cause: e }));
  }
  let page: string | null = null,
    pageHops = 0;
  for (let hop = 0; hop < 7; hop++) {
    if (!/^https?:$/.test(target.protocol) || target.username || target.password)
      return err(new NoemaError('img.bad_url', 'only plain http(s) urls'));
    if (blockedHost(target.hostname) && !o.allowLocal && !deps.allowLocal?.())
      return err(new NoemaError('img.blocked', 'this address is not allowed'));
    const wiki = /(^|\.)wiki[mp]edia\.org$/.test(target.hostname);
    let r: WebResponse;
    try {
      r = await deps.web.get(target.href, {
        redirect: 'manual',
        timeoutMs: 12000,
        headers: { 'user-agent': wiki ? UA : BROWSER_UA, accept: ACCEPT },
      });
      if (r.status === 429) {
        await deps.clock.sleep(1500);
        r = await deps.web.get(target.href, { redirect: 'manual', timeoutMs: 12000, headers: { 'user-agent': UA } });
      }
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      return err(
        new NoemaError(
          e instanceof Error && e.name === 'TimeoutError' ? 'img.timeout' : 'img.unreachable',
          'could not reach the picture: ' + detail,
          {
            params: { detail },
            cause: e,
            retryable: true,
          },
        ),
      );
    }
    const location = r.header('location');
    if (r.status >= 300 && r.status < 400 && location) {
      target = new URL(location, target);
      continue;
    }
    if (!r.ok)
      return err(new NoemaError('img.http', `the site answered ${String(r.status)}`, { params: { status: r.status }, status: r.status }));
    const type = (r.header('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    if (/^text\/html|application\/xhtml/.test(type)) {
      if (pageHops >= 2) return err(new NoemaError('img.no_main_picture', 'no picture found on this page'));
      const pic = pageImage(await r.text(), target.href);
      if (!pic) return err(new NoemaError('img.no_main_picture', 'this page has no main picture — give the image file url'));
      page = page ?? target.href;
      pageHops++;
      target = new URL(resolvePictureUrl(pic));
      continue;
    }
    if (+(r.header('content-length') ?? 0) > maxBytes) return err(tooLarge());
    const bytes = await r.bytes();
    if (bytes.byteLength > maxBytes) return err(tooLarge());
    const sz = imageSize(bytes);
    if (!sz) return err(new NoemaError('img.not_picture', `not a picture (${type || 'unknown type'})`, { params: { type } }));
    return ok({ bytes, mime: sz.mime, w: sz.w, h: sz.h, url: target.href, page });
  }
  return err(new NoemaError('img.redirects', 'too many redirects'));
}
/* i18n-ignore-end */

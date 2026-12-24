/* noema-academy — the multimedia of a pack (docs/MULTIMEDIA.md, noema.multimedia/v1): videos (YouTube, Vimeo, a file of the
   pack or a file on the web), audio and animations, each a canonical entity of pack.multimedia shown by a `media` or an
   `animation` block in the theory, or attached to an exercise ("attach"). Pure: the parsing of the providers' addresses, the
   check of the registry and of its uses, and the rules that every chapter has an explained animation (pack.animations) and
   that every chapter records its search for videos (pack.mediaSearch). */
import { has, isNum, isObj, isStr, list, obj, objs, qv, s, type Obj, type Report } from './util.ts';

export const MULTIMEDIA_FORMAT = 'noema.multimedia/v1';
/** the kinds of a multimedia item (a still picture is a `figure`, docs/VISUAL.md; an interactive page is an activity, external-embed@1) */
export const MEDIA_KINDS = ['youtube', 'vimeo', 'video', 'audio', 'animation'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];
/** how a block or an attachment shows its item: in the flow of the text, or in a frame with its title, credit and source */
export const DISPLAYS = ['inline', 'frame'] as const;
export const MEDIA_ID_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;
/** the files a pack may carry (embedded at build time) */
export const MEDIA_FILES: Readonly<Record<string, string>> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.wav': 'audio/wav',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};
/** which files fit which kind (an animation: an animated SVG, GIF, WebP or APNG, a short silent video, or frames) */
export const FILES_OF: Readonly<Record<MediaKind, readonly string[]>> = {
  youtube: [],
  vimeo: [],
  video: ['.mp4', '.webm'],
  audio: ['.mp3', '.m4a', '.ogg', '.oga', '.wav'],
  animation: ['.svg', '.gif', '.webp', '.png', '.mp4', '.webm'],
};
/** the size limits of an embedded file: above `warn` a warning, above `max` an error (put it on the web, or on YouTube) */
export const SIZE: Readonly<Record<'video' | 'audio' | 'animation', { readonly warn: number; readonly max: number }>> = {
  video: { warn: 4 * 1024 * 1024, max: 12 * 1024 * 1024 },
  audio: { warn: 3 * 1024 * 1024, max: 8 * 1024 * 1024 },
  animation: { warn: 1.5 * 1024 * 1024, max: 4 * 1024 * 1024 },
};
/** an animation of frames: at most this many */
export const FRAMES_MAX = 40;

const YT_RE = /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/|v\/))([\w-]{11})/;
const VIMEO_RE = /vimeo\.com\/(?:video\/|channels\/[\w-]+\/|groups\/[\w-]+\/videos\/)?(\d{6,12})(?:[/?#]|$)/;

/** the 11-character id of a YouTube video in any of its addresses (watch, youtu.be, shorts, embed, live), or null */
export function youtubeId(u: unknown): string | null {
  if (typeof u !== 'string') return null;
  const t = u.trim();
  if (/^[\w-]{11}$/.test(t)) return t;
  return YT_RE.exec(t)?.[1] ?? null;
}
/** the number of a Vimeo video in its address, or null */
export function vimeoId(u: unknown): string | null {
  if (typeof u !== 'string') return null;
  return VIMEO_RE.exec(u.trim())?.[1] ?? null;
}
/** a time in seconds from 90, "90", "1:30", "1m30s", "t=90s" (YouTube's t= and start=), or null */
export function seconds(v: unknown): number | null {
  if (isNum(v)) return v >= 0 ? Math.floor(v) : null;
  if (typeof v !== 'string') return null;
  const t = v.trim().replace(/^t=/, '');
  if (/^\d+(\.\d+)?s?$/.test(t)) return Math.floor(parseFloat(t));
  const hms = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
  if (hms && (hms[1] || hms[2] || hms[3])) return (Number(hms[1] ?? 0) * 60 + Number(hms[2] ?? 0)) * 60 + Number(hms[3] ?? 0);
  const col = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(t);
  if (col) return (Number(col[1] ?? 0) * 60 + Number(col[2])) * 60 + Number(col[3]);
  return null;
}
/** the start time written in a YouTube address (?t= / &t= / &start=), or null */
export function urlStart(u: unknown): number | null {
  if (typeof u !== 'string') return null;
  const m = /[?&#](?:t|start)=([\dhms:.]+)/.exec(u);
  return m ? seconds(m[1]) : null;
}

/** What a learner or an author gives: an address → the kind it is and what the player needs (null: not a media address). */
export interface ParsedLink {
  readonly kind: MediaKind;
  readonly yt?: string;
  readonly vimeo?: string;
  /** a direct file on the web (https) */
  readonly stream?: string;
  readonly start?: number;
}
/** an address the app can play: YouTube, Vimeo, or a direct https file of video or audio (by its extension) */
export function parseLink(u: unknown): ParsedLink | null {
  if (typeof u !== 'string') return null;
  const t = u.trim();
  const yt = youtubeId(t);
  if (yt && !/^[\w-]{11}$/.test(t)) {
    const st = urlStart(t);
    return { kind: 'youtube', yt, ...(st ? { start: st } : {}) };
  }
  const vm = /^https:\/\//.test(t) ? vimeoId(t) : null;
  if (vm) return { kind: 'vimeo', vimeo: vm };
  if (!/^https:\/\/[^\s]+$/.test(t)) return null;
  const ext = (/\.([a-z0-9]{2,4})(?:[?#]|$)/i.exec(t)?.[1] ?? '').toLowerCase();
  if (['mp4', 'webm', 'ogv', 'mov'].includes(ext)) return { kind: 'video', stream: t };
  if (['mp3', 'm4a', 'ogg', 'oga', 'wav', 'opus', 'flac'].includes(ext)) return { kind: 'audio', stream: t };
  return null;
}
/** the privacy-friendly player address of a YouTube video (no cookies until it plays), from `start` to `end` seconds */
export function youtubeEmbed(
  id: string,
  o: { readonly start?: number | null; readonly end?: number | null; readonly autoplay?: boolean } = {},
): string {
  const q = [
    'rel=0',
    'modestbranding=1',
    ...(o.start ? [`start=${String(Math.floor(o.start))}`] : []),
    ...(o.end ? [`end=${String(Math.floor(o.end))}`] : []),
    ...(o.autoplay ? ['autoplay=1'] : []),
  ];
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?${q.join('&')}`;
}
/** the player address of a Vimeo video (do-not-track) */
export function vimeoEmbed(id: string, o: { readonly start?: number | null; readonly autoplay?: boolean } = {}): string {
  return `https://player.vimeo.com/video/${encodeURIComponent(id)}?dnt=1${o.autoplay ? '&autoplay=1' : ''}${o.start ? `#t=${String(Math.floor(o.start))}s` : ''}`;
}
/** the page a learner opens to watch it on its own site */
export function watchUrl(m: Obj): string | null {
  if (isStr(m.yt)) return `https://www.youtube.com/watch?v=${m.yt}${isNum(m.start) && m.start ? `&t=${String(Math.floor(m.start))}s` : ''}`;
  if (isStr(m.vimeo)) return `https://vimeo.com/${m.vimeo}`;
  if (isStr(m.url) && /^https?:\/\//.test(m.url)) return m.url;
  if (isStr(m.stream)) return m.stream;
  return null;
}

/* ---------- the check of the registry (as built: pack.multimedia, {id: item}) ---------- */
const CORE = ['kind', 'title', 'alt', 'credit', 'license'] as const;
/** checkMultimediaItem(id, item) → its errors and warnings (the built item: data URIs instead of files) */
export function checkMultimediaItem(id: string, m: unknown): Report {
  const errors: string[] = [],
    warnings: string[] = [];
  const E = (x: string): void => {
    errors.push(`multimedia ${id}: ${x}`);
  };
  if (!MEDIA_ID_RE.test(id)) E('the id must be lower-case letters, digits and hyphens');
  if (!isObj(m)) {
    E('not an object');
    return { errors, warnings };
  }
  for (const k of CORE) if (!isStr(m[k])) E(`missing ${k}`);
  const kind = m.kind as MediaKind;
  if (!(MEDIA_KINDS as readonly string[]).includes(s(m.kind))) {
    E(`kind ${qv(m.kind)} is not one of ${MEDIA_KINDS.join(', ')}`);
    return { errors, warnings };
  }
  if (isStr(m.alt) && m.alt.trim().length < 20) E('alt (what it shows) has fewer than 20 characters: say what the learner sees and hears');
  for (const k of ['start', 'end', 'duration'] as const)
    if (has(m, k) && !(isNum(m[k]) && m[k] >= 0)) E(`${k} must be a number of seconds`);
  if (isNum(m.start) && isNum(m.end) && m.end <= m.start) E('end must come after start');
  const web = isStr(m.url) && /^https?:\/\//.test(m.url);
  if (kind === 'youtube' && !(isStr(m.yt) && /^[\w-]{11}$/.test(m.yt)))
    E('a YouTube video needs its address (url) or its 11-character id (yt)');
  if (kind === 'vimeo' && !(isStr(m.vimeo) && /^\d{6,12}$/.test(m.vimeo))) E('a Vimeo video needs its address (url)');
  if ((kind === 'youtube' || kind === 'vimeo') && !web) E('url: the address of the video page');
  const data = isStr(m.data) ? m.data : null,
    frames = list(m.frames);
  if (kind === 'video' || kind === 'audio') {
    if (!data && !(isStr(m.stream) && /^https:\/\//.test(m.stream))) E(`a ${kind} needs its file (file) or its https address (stream)`);
    if (data && !new RegExp(`^data:${kind}/`).test(data)) E(`its file is not ${kind === 'video' ? 'a video' : 'audio'}`);
    if (isStr(m.stream) && !web) E('url: the page the file comes from (and retrieved, the day)');
  }
  if (kind === 'animation') {
    if (!data && !frames.length) E('an animation needs its file (an animated SVG, GIF, WebP or PNG, or a short MP4/WebM) or its frames');
    if (data && !/^data:(image\/(svg\+xml|gif|webp|png)|video\/(mp4|webm))[;,]/.test(data))
      E('its file is not an animation (svg, gif, webp, png, mp4, webm)');
    if (frames.length) {
      if (frames.length < 2) E('frames: at least 2');
      if (frames.length > FRAMES_MAX) E(`frames: at most ${String(FRAMES_MAX)}`);
      frames.forEach((f, i) => {
        if (!isObj(f) || !(isStr(f.data) && /^data:image\//.test(f.data))) E(`frame ${String(i + 1)}: needs its picture (file)`);
        else if (has(f, 'ms') && !(isNum(f.ms) && f.ms >= 100 && f.ms <= 20000)) E(`frame ${String(i + 1)}: ms from 100 to 20000`);
      });
      if (!frames.some(f => isObj(f) && isStr(f.caption)))
        warnings.push(`multimedia ${id}: no frame has a caption (say what changes at each step)`);
    }
  }
  // the embedded files travel inside the pack: the same limits as tools/noema_lib.py (MM_SIZE), on the decoded bytes
  const lim = kind === 'video' || kind === 'audio' || kind === 'animation' ? SIZE[kind] : null;
  if (lim) {
    const bytes: number = data
      ? dataBytes(data)
      : frames.reduce<number>((n, f) => n + (isObj(f) && isStr(f.data) ? dataBytes(f.data) : 0), 0) +
        (isStr(m.poster) ? dataBytes(m.poster) : 0); // the poster travels with it
    const mb = (n: number): string => (n / 1048576).toFixed(1);
    if (bytes > lim.max)
      E(
        `${frames.length && !data ? 'its frames are' : 'its file is'} ${mb(bytes)} MB, more than ${mb(lim.max)} MB can travel in the pack: put it on the web (stream) or on YouTube, or draw the frames as SVG`,
      );
    else if (bytes > lim.warn)
      warnings.push(`multimedia ${id}: ${mb(bytes)} MB makes every download of the pack heavier (keep it under ${mb(lim.warn)} MB)`);
  }
  if (m.origin === 'web' && !(web && isStr(m.retrieved))) E('a web file needs url and retrieved (always record where it came from)');
  if (has(m, 'display') && !(DISPLAYS as readonly string[]).includes(s(m.display))) E(`display is inline or frame`);
  return { errors, warnings };
}

/** the decoded size of a data: URI in bytes (base64 or percent-encoded) */
function dataBytes(uri: string): number {
  const comma = uri.indexOf(',');
  if (comma < 0) return 0;
  const body = uri.slice(comma + 1);
  if (uri.slice(0, comma).endsWith(';base64'))
    return Math.floor((body.length * 3) / 4) - (body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0);
  return body.replace(/%[0-9a-f]{2}/gi, '_').length;
}
/** the uses of the registry in a pack: media / animation blocks, exercises' attach → errors (unknown ids, wrong kinds) */
export function multimediaRefs(p: unknown): Report & { readonly used: ReadonlySet<string> } {
  const errors: string[] = [],
    warnings: string[] = [],
    used = new Set<string>();
  const reg = obj(obj(p).multimedia);
  for (const c of objs(obj(p).chapters)) {
    for (const sec of objs(c.sections))
      objs(sec.blocks).forEach((b, i) => {
        if (b.t !== 'media' && b.t !== 'animation') return;
        const id = s(b.media);
        const m = reg[id];
        if (!isObj(m))
          errors.push(`${s(sec.id)} block ${String(i)}: ${s(b.t)} ${qv(b.media)} not in pack.multimedia (media/multimedia.json)`);
        else if (b.t === 'animation' && m.kind !== 'animation')
          errors.push(
            `${s(sec.id)} block ${String(i)}: an animation block shows an item of kind animation, not ${s(m.kind)} (use a media block)`,
          );
        if (has(b, 'display') && !(DISPLAYS as readonly string[]).includes(s(b.display)))
          errors.push(`${s(sec.id)} block ${String(i)}: display is inline or frame`);
        used.add(id);
      });
    for (const e of objs(c.exercises))
      for (const a of attachments(e)) {
        if (!isObj(reg[a.media])) errors.push(`${s(e.id)}: attach ${qv(a.media)} not in pack.multimedia (media/multimedia.json)`);
        used.add(a.media);
      }
  }
  for (const id of Object.keys(reg)) if (!used.has(id)) warnings.push(`multimedia ${id} is not used by any block or exercise`);
  return { errors, warnings, used };
}

/** an exercise's attachments: "attach": ["id", {"media": "id", "display": "frame"}] */
export function attachments(e: unknown): { media: string; display?: 'inline' | 'frame' }[] {
  return list(obj(e).attach)
    .map(a =>
      typeof a === 'string' ? { media: a } : isObj(a) && typeof a.media === 'string' ? { media: a.media, display: a.display } : null,
    )
    .filter((a): a is { media: string; display?: unknown } => a !== null)
    .map(a => ({ media: a.media, ...(a.display === 'inline' || a.display === 'frame' ? { display: a.display } : {}) }));
}

/* ---------- the rules of every chapter ---------- */
/** the text of the block right after the i-th block: its explanation (a p, list or callout) */
function explanationAfter(bs: readonly Obj[], i: number): string {
  const nx = bs[i + 1];
  if (!nx || !['p', 'list', 'callout'].includes(s(nx.t))) return '';
  const parts: string[] = [];
  const walk = (x: unknown): void => {
    if (typeof x === 'string') parts.push(x);
    else if (Array.isArray(x)) x.forEach(walk);
    else if (isObj(x)) Object.values(x).forEach(walk);
  };
  for (const k of ['title', 'text', 'items']) walk(nx[k]);
  return parts.join(' ').trim();
}

/** The animations of each chapter: how many, and which are not explained right after them (≥ minChars). */
export function animationUses(p: unknown, minChars: number): { id: string; animations: number; explained: number; bare: string[] }[] {
  const reg = obj(obj(p).multimedia);
  return objs(obj(p).chapters).map(c => {
    let animations = 0,
      explained = 0;
    const bare: string[] = [];
    for (const sec of objs(c.sections)) {
      const bs = objs(sec.blocks);
      bs.forEach((b, i) => {
        if (b.t !== 'animation' || obj(reg[s(b.media)]).kind !== 'animation') return;
        animations++;
        if (explanationAfter(bs, i).length >= minChars) explained++;
        else bare.push(`${s(sec.id)}: ${s(b.media)}`);
      });
    }
    return { id: s(c.id), animations, explained, bare };
  });
}

/** map.mediaSearch of a chapter: the search for videos and other media that every chapter records (docs/MULTIMEDIA.md §5) */
export interface MediaSearch {
  readonly queries: readonly string[];
  readonly verdict: 'used' | 'none';
  readonly why: string;
  readonly used: readonly string[];
}
/** the problems of a chapter's map.mediaSearch (none: it is complete) */
export function mediaSearchIssues(c: Obj, reg: Obj, o: { readonly reason: number; readonly queries: number }): string[] {
  const ms = obj(obj(c.map).mediaSearch);
  const out: string[] = [];
  if (!isObj(obj(c.map).mediaSearch)) return ['no map.mediaSearch (the search for videos and other media: queries, verdict, why)'];
  const q = list(ms.queries).filter(isStr);
  if (q.length < o.queries) out.push(`map.mediaSearch.queries: at least ${String(o.queries)} search(es) written down`);
  if (ms.verdict !== 'used' && ms.verdict !== 'none') out.push('map.mediaSearch.verdict is "used" or "none"');
  if (!(isStr(ms.why) && ms.why.trim().length >= o.reason))
    out.push(`map.mediaSearch.why: say why (>= ${String(o.reason)} characters): what each kept video teaches, or why none would help`);
  if (ms.verdict === 'used') {
    const ids = list(ms.used).filter(isStr);
    if (!ids.length) out.push('map.mediaSearch.used: the ids of the items kept (verdict "used")');
    const inCh = new Set<string>();
    for (const sec of objs(c.sections)) for (const b of objs(sec.blocks)) if (b.t === 'media' || b.t === 'animation') inCh.add(s(b.media));
    for (const e of objs(c.exercises)) for (const a of attachments(e)) inCh.add(a.media);
    for (const id of ids) {
      if (!isObj(reg[id])) out.push(`map.mediaSearch.used: ${qv(id)} is not in pack.multimedia`);
      else if (!inCh.has(id))
        out.push(`map.mediaSearch.used: ${qv(id)} is not shown in the chapter (a media block or an exercise's attach)`);
    }
  }
  return out;
}

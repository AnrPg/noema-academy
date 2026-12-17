/**
 * 🎬 The media a learner adds to a subject (docs/MULTIMEDIA.md §6): a YouTube or Vimeo video, a video or audio file on the web,
 * or a file of their own (a video, a recording, an animated GIF or SVG, a picture), placed after a block of a section, at the
 * end of a section, or with an exercise. Kept per subject as the account's a:usermedia:<subject> (synced: an object keyed by
 * id, each entry stamped, a removal a stamped tombstone — merged per entry like the bookmarks); the files themselves go with
 * the subject's source files (this device, then the private cloud folder). Pure: the record and its store.
 */
import type { MultimediaItem } from './pack.ts';

export type LearnerKind = MultimediaItem['kind'];
export interface LearnerPlace {
  readonly sec?: string;
  /** after this block (its stable id); none: at the end of the section */
  readonly after?: string;
  readonly ex?: string;
}
export interface LearnerMedia {
  readonly id: string;
  readonly kind: LearnerKind;
  readonly title: string;
  readonly note?: string;
  /** a web address (YouTube, Vimeo, or an https file) */
  readonly url?: string;
  readonly yt?: string;
  readonly vimeo?: string;
  readonly stream?: string;
  readonly start?: number;
  /** a file of the learner's: its name, type and size (the bytes are kept with the subject's files, id "um-<id>") */
  readonly file?: { readonly name: string; readonly type: string; readonly size: number };
  readonly display: 'inline' | 'frame';
  readonly at: LearnerPlace;
  readonly added: string;
  readonly upd: string;
}
type Entry = LearnerMedia | { readonly id: string; readonly del: true; readonly upd: string };
export type LearnerStore = Readonly<Record<string, Entry>>;

/** The largest file a learner adds (the cloud keeps big files in parts). */
export const LEARNER_FILE_MAX = 250 * 1024 * 1024;
/** the file key of an item with the subject's files */
export const fileKey = (id: string): string => 'um-' + id;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const isObj = (v: unknown): v is Readonly<Record<string, unknown>> => v !== null && typeof v === 'object' && !Array.isArray(v);
const KINDS: readonly LearnerKind[] = ['youtube', 'vimeo', 'video', 'audio', 'animation', 'image'];

/** the kind of a file the learner picks (null: not one the app shows) */
export function kindOfFile(type: string, name: string): LearnerKind | null {
  const t = type.toLowerCase(),
    n = name.toLowerCase();
  if (t.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogv)$/.test(n)) return 'video';
  if (t.startsWith('audio/') || /\.(mp3|m4a|ogg|oga|wav|opus|flac|aac)$/.test(n)) return 'audio';
  if (t === 'image/gif' || /\.gif$/.test(n) || t === 'image/svg+xml' || /\.svg$/.test(n)) return 'animation';
  if (t.startsWith('image/') || /\.(png|jpe?g|webp|avif)$/.test(n)) return 'image';
  return null;
}

export function asLearnerMedia(v: unknown): LearnerMedia | null {
  if (!isObj(v) || 'del' in v) return null;
  const id = str(v.id),
    kind = str(v.kind) as LearnerKind,
    title = str(v.title).slice(0, 200);
  const at = isObj(v.at) ? v.at : {};
  const place: LearnerPlace = {
    ...(str(at.sec) ? { sec: str(at.sec) } : {}),
    ...(str(at.after) ? { after: str(at.after) } : {}),
    ...(str(at.ex) ? { ex: str(at.ex) } : {}),
  };
  if (!id || !KINDS.includes(kind) || !(place.sec || place.ex)) return null;
  const f = isObj(v.file) ? v.file : null;
  const file = f && str(f.name) ? { name: str(f.name), type: str(f.type), size: typeof f.size === 'number' ? f.size : 0 } : undefined;
  const url = /^https:\/\//.test(str(v.url)) ? str(v.url) : '';
  const stream = /^https:\/\//.test(str(v.stream)) ? str(v.stream) : '';
  if (!file && !url) return null;
  return {
    id,
    kind,
    title: title || file?.name || url,
    display: v.display === 'inline' ? 'inline' : 'frame',
    at: place,
    added: str(v.added) || str(v.upd),
    upd: str(v.upd) || str(v.added),
    ...(str(v.note) ? { note: str(v.note).slice(0, 1000) } : {}),
    ...(url ? { url } : {}),
    ...(/^[\w-]{11}$/.test(str(v.yt)) ? { yt: str(v.yt) } : {}),
    ...(/^\d{6,12}$/.test(str(v.vimeo)) ? { vimeo: str(v.vimeo) } : {}),
    ...(stream ? { stream } : {}),
    ...(typeof v.start === 'number' && v.start > 0 ? { start: Math.floor(v.start) } : {}),
    ...(file ? { file } : {}),
  };
}
export function parseLearnerStore(raw: string | null): LearnerStore {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    if (!isObj(v)) return {};
    const out: Record<string, Entry> = {};
    for (const [k, e] of Object.entries(v)) {
      if (isObj(e) && e.del === true && str(e.upd)) out[k] = { id: k, del: true, upd: str(e.upd) };
      else {
        const m = asLearnerMedia(e);
        if (m && m.id === k) out[k] = m;
      }
    }
    return out;
  } catch {
    return {}; // not JSON: as if there were none
  }
}
export const learnerItems = (st: LearnerStore): LearnerMedia[] =>
  Object.values(st)
    .filter((e): e is LearnerMedia => !('del' in e))
    .sort((a, b) => (a.added < b.added ? -1 : a.added > b.added ? 1 : 0));
export const addLearner = (st: LearnerStore, m: LearnerMedia): LearnerStore => ({ ...st, [m.id]: m });
export const removeLearner = (st: LearnerStore, id: string, now: string): LearnerStore =>
  st[id] ? { ...st, [id]: { id, del: true, upd: now } } : st;

/** the item as the players take it (a file's bytes come as an address made on the device: `local`) */
export function asItem(m: LearnerMedia, local?: string): MultimediaItem {
  const kind = m.kind;
  return {
    kind,
    title: m.title,
    ...(m.note ? { caption: m.note } : {}),
    ...(m.url ? { url: m.url } : {}),
    ...(m.yt ? { yt: m.yt } : {}),
    ...(m.vimeo ? { vimeo: m.vimeo } : {}),
    ...(m.start ? { start: m.start } : {}),
    ...(m.file?.type ? { mime: m.file.type } : {}),
    ...(local ? (kind === 'video' || kind === 'audio' ? { stream: local } : { data: local }) : m.stream ? { stream: m.stream } : {}),
    display: m.display,
  };
}

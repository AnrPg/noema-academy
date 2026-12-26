/**
 * The original files of a subject's sources and the .h5p files of its activities (docs/SOURCES.md, docs/INTERACTIVE_H5P.md):
 * their pure rules. A source's file lives in three places — this device, the account's private folder
 * `<user>/sources/<subject>/<source>/file.<ext>`, and an index entry (`a:srcfiles:<subject>`, one row per file in the
 * cloud: the entry table source_files). An h5p@1 item's file travels beside its pack (`packs/<subject>/<entry>`).
 */
import { textOf } from '../../../kernel/text.ts';

/** One file of the index of a subject's sources. */
export interface SourceFileMeta {
  readonly name: string;
  readonly type: string;
  readonly size: number;
  readonly added: string;
  /** Also in the account's folder. */
  readonly cloud: boolean;
  /** Stored in parts (big files). */
  readonly chunks?: number;
  /** Why the upload failed (kept on this device only). */
  readonly cloudError?: string;
  /** A file stored elsewhere (a textbook shared by several Roadmap steps): no copy. */
  readonly ref?: { readonly subj: string; readonly src: string };
}
export type SourceIndex = Readonly<Record<string, SourceFileMeta>>;

/** A practical browser limit; the cloud stores big files in parts. */
export const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;

export const safeExt = (name: string): string => /\.([a-z0-9]{1,8})$/.exec(name.toLowerCase())?.[1] ?? 'bin';
/** The path of a source's file in the account's folder (after `<user>/`). */
export const cloudPath = (subj: string, src: string, name: string): string =>
  `sources/${subj}/${src.replace(/[^a-zA-Z0-9_-]/g, '_')}/file.${safeExt(name)}`;
/** The key of a source's file on this device. */
export const fileKey = (acc: string, subj: string, src: string): string => `${acc}|${subj}|${src}`;
/** The device key of a subject's index. */
export const indexKey = (acc: string, subj: string): string => `noema1:${acc}:a:srcfiles:${subj}`;

/** A source as far as these rules read it. */
export interface SourceLike {
  readonly id: string;
  readonly url?: string;
  readonly file?: string;
  readonly subtitle?: string;
  readonly title?: string;
  readonly fileName?: string;
  readonly mime?: string;
  readonly size?: number;
  readonly sha256?: string;
  readonly firstPage?: number | string;
  readonly pageCount?: number;
}

/** A web address for the source, if it has one (url field, or a link written in its subtitle / file / title). */
export function webUrl(s: SourceLike): string | null {
  for (const v of [s.url, s.file, s.subtitle, s.title]) {
    const m = /https?:\/\/[^\s)»"']+/.exec(v ?? '');
    if (m) return m[0];
  }
  return null;
}

/** What can be previewed for a source: its file, its web address, or nothing. */
export function available(ix: SourceIndex, s: SourceLike): { meta: SourceFileMeta } | { url: string } | null {
  const m = ix[s.id];
  if (m) return { meta: m };
  const u = webUrl(s);
  return u ? { url: u } : null;
}

/** The files the learner gave to "Create with Claude", matched with the sources Claude wrote (by file name, else by order). */
export function match<S extends SourceLike, F extends { readonly name: string }>(
  sources: readonly S[],
  files: readonly F[],
): Array<[S, F]> {
  const norm = (x: unknown): string =>
    (x === undefined || x === null ? '' : textOf(x))
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\.[a-z0-9]+$/, '')
      .replace(/[^a-z0-9α-ω]+/g, ' ')
      .trim();
  const pairs: Array<[S, F]> = [],
    left = new Set(files.map((_, i) => i)),
    used = new Set<number>();
  const score = (s: S, f: F): number => {
    const fn = norm(f.name),
      sf = norm((s.file ?? '').split('/').pop());
    if (sf && sf === fn) return 100;
    if (sf && (sf.includes(fn) || fn.includes(sf))) return 70;
    const a = new Set(fn.split(' ').filter(w => w.length > 2));
    const hit = norm(`${s.title ?? ''} ${s.subtitle ?? ''} ${s.file ?? ''}`)
      .split(' ')
      .filter(w => w.length > 2 && a.has(w)).length;
    return hit ? 20 + hit * 10 : 0;
  };
  const cands: Array<[number, number, number]> = [];
  sources.forEach((s, si) => {
    files.forEach((f, fi) => {
      const sc = score(s, f);
      if (sc) cands.push([sc, si, fi]);
    });
  });
  for (const [sc, si, fi] of cands.sort((a, b) => b[0] - a[0])) {
    const s = sources[si],
      f = files[fi];
    if (s && f && !used.has(si) && left.has(fi) && sc >= 30) {
      pairs.push([s, f]);
      used.add(si);
      left.delete(fi);
    }
  }
  // the same number of files and of file-like sources, nothing matched by name → keep their order
  const fileSrcs = sources.filter((s, i) => !used.has(i) && !webUrl(s));
  if (left.size && left.size === fileSrcs.length)
    [...left].forEach((fi, k) => {
      const s = fileSrcs[k],
        f = files[fi];
      if (s && f) pairs.push([s, f]);
    });
  return pairs;
}

/** The page of the FILE for a page the chapters cite: parts of a split PDF start at "firstPage" of the original. */
export function filePage(s: SourceLike | null | undefined, page: number | string | undefined): number | string | undefined {
  const p = parseInt(String(page), 10);
  if (!p) return page || undefined;
  const fp = parseInt(String(s?.firstPage), 10) || 1;
  let q = p - fp + 1;
  if (q < 1) q = p >= 1 && (!s?.pageCount || p <= s.pageCount) && fp > 1 ? p : 1; // already a page of the part
  if (s?.pageCount && q > s.pageCount) q = s.pageCount;
  return q;
}

/** May this file travel with a copy shared with others? Not the learner's own media (um-<id>, docs/MULTIMEDIA.md §6). */
export const shareable = (src: string): boolean => !src.startsWith('um-');

/* ---------- packs: their packaged sources and their h5p@1 items ---------- */

export interface PackLike {
  readonly subject: { readonly id: string };
  readonly sources?: { readonly sources?: readonly SourceLike[] };
  readonly activities?: { readonly items?: readonly H5pItemLike[] };
  readonly [k: string]: unknown;
}
export interface H5pItemLike {
  readonly id: string;
  readonly runtime?: string;
  readonly sha256?: string;
  readonly entry?: string;
  readonly bytes?: number;
  h5p?: unknown;
}
export type H5pItem = H5pItemLike & { readonly sha256: string; readonly entry: string };

/** The sources of a pack whose original file travels with it (written by make_pack.py: file + size + sha256). */
export const packaged = (p: PackLike | null | undefined): SourceLike[] =>
  (p?.sources?.sources ?? []).filter(s => !!s.sha256 && /^sources\//.test(s.file ?? ''));

const SHA = /^[0-9a-f]{64}$/;
/** The pack's h5p@1 items that name their .h5p file (entry activities/<id>/item.h5p, its sha256). */
export const h5pItems = (p: PackLike | null | undefined): H5pItem[] =>
  (p?.activities?.items ?? []).filter(
    (a): a is H5pItem =>
      a.runtime === 'h5p@1' &&
      SHA.test(a.sha256 ?? '') &&
      /^activities\/[^]+\.h5p$/.test(a.entry ?? '') &&
      !String(a.entry).split('/').includes('..'),
  );
/** A workspace task's starting file (phase 5, docs/adr/072: workspace.blobs {path: {sha256, bytes}}, built by
    tools/noema_lib.py from activities/<id>/files/<path>): published content-addressed beside the pack. */
export interface ToolBlob {
  readonly activityId: string;
  readonly path: string;
  /** where it is in the pack's folder: activities/<id>/files/<path> */
  readonly entry: string;
  readonly sha256: string;
  readonly bytes: number;
}
const BLOB_PATH = /^(?!\.noema(?:\/|$))(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9._+-]+(?:\/[A-Za-z0-9._+-]+)*$/;
/** The pack's tool tasks' starting files (each sha256 once). */
export const toolBlobs = (p: PackLike | null | undefined): ToolBlob[] => {
  const out: ToolBlob[] = [];
  const seen = new Set<string>();
  for (const a of (p?.activities?.items ?? []) as readonly (H5pItemLike & { readonly workspace?: unknown; readonly local?: unknown })[]) {
    if (a.runtime !== 'tool-task@1' || !/^[a-z0-9][a-z0-9-]{1,60}$/.test(a.id)) continue;
    // workspace.blobs, and local.blobs of a task on the learner's own computer (environment companion, docs/adr/084)
    const all = [a.workspace, a.local].flatMap(x => {
      const w = x && typeof x === 'object' ? (x as { readonly blobs?: unknown }) : null;
      return Object.entries(w?.blobs && typeof w.blobs === 'object' && !Array.isArray(w.blobs) ? (w.blobs as Record<string, unknown>) : {});
    });
    for (const [path, v] of all) {
      const b = v && typeof v === 'object' ? (v as { readonly sha256?: unknown; readonly bytes?: unknown }) : {};
      if (!BLOB_PATH.test(path) || typeof b.sha256 !== 'string' || !SHA.test(b.sha256) || typeof b.bytes !== 'number') continue;
      if (seen.has(b.sha256)) continue;
      seen.add(b.sha256);
      out.push({ activityId: a.id, path, entry: `activities/${a.id}/files/${path}`, sha256: b.sha256, bytes: b.bytes });
    }
  }
  return out;
};
/** The key of an item's .h5p file on this device. */
export const actKey = (acc: string, subj: string, sha: string): string => `act|${acc}|${subj}|${sha}`;
/** Its path in the account's folder (after `<user>/`; = src/connector/services/packfiles.ts actPath). */
export const actCloudPath = (subj: string, a: H5pItem): string => `packs/${subj}/${a.entry}`;

/** A package's file name for a source's file: no folder, no character a file system refuses, unique (case aside). */
export function packagedName(name: string, id: string, used: Set<string>): string {
  // eslint-disable-next-line no-control-regex -- control characters are exactly what a file name must not hold
  let fn =
    name
      .split(/[\\/]/)
      .pop()
      ?.replace(/[\u0000-\u001f<>:"|?*]/g, '_') || id;
  while (used.has(fn.toLowerCase())) fn = id + '-' + fn;
  used.add(fn.toLowerCase());
  return fn;
}
/** Stored as it is in a package (already compressed) or deflated. */
export const storedInZip = (mime: string): boolean => /pdf|zip|image|video|audio|openxml|epub/.test(mime);

/** A base64 text (or data: address) → its bytes. */
export function fromBase64(s: string, atob_: (x: string) => string): Uint8Array {
  const bin = atob_(s.replace(/^data:[^,]*;base64,/, '').replace(/\s+/g, ''));
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

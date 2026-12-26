/**
 * 👁 The original files of a subject's sources (PDFs, slides, documents…) and the .h5p files of its h5p@1 activities
 * (docs/SOURCES.md, docs/INTERACTIVE_H5P.md, docs/adr/001 D11): kept on this device (instant and offline), in the account's
 * private folder (every device) and in an index per subject (a:srcfiles:<subject>, one cloud row per file: the entry table
 * source_files). Packages (<id>.noema.zip = pack.json + sources/<file> + the activities' files, docs/SOURCES.md §3) are read
 * and written here, each packaged file checked against the size and SHA-256 make_pack.py recorded.
 *
 * The old screens reach it as NoemaCore.sourceFiles (src/composition/source-files.ts); its methods throw NoemaErrors as before.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import type { ErrorReporter } from '../../../ports/error-reporter.ts';
import type { EntryTable } from '../../../ports/cloud.ts';
import type { KeyValueStore } from '../../../ports/storage.ts';
import type { DeviceFile, DeviceFiles, FileHost, Packages } from '../../../ports/source-files.ts';
import {
  actCloudPath,
  actKey,
  available,
  cloudPath,
  fileKey,
  filePage,
  fromBase64,
  h5pItems,
  toolBlobs,
  indexKey,
  match,
  MAX_FILE_BYTES,
  packaged,
  packagedName,
  shareable,
  storedInZip,
  webUrl,
  type H5pItem,
  type PackLike,
  type SourceFileMeta,
  type SourceIndex,
  type SourceLike,
} from '../domain/files.ts';

/** The account's cloud as the files need it (NoemaCloud: tests may stand in for it). */
export interface SourceCloud {
  /** The signed-in user's id, or null. */
  user(): string | null;
  putFile(bucket: string, path: string, blob: Blob, type: string): Promise<{ readonly chunks: number }>;
  getFile(bucket: string, path: string, chunks: number, o: { readonly isPublic?: boolean; readonly type?: string }): Promise<Blob>;
  remove(bucket: string, paths: readonly string[]): Promise<void>;
  partPaths(path: string, chunks: number): string[];
  /** Into the user's private folder (`path` after `<user>/`). */
  upload(path: string, blob: Blob, type: string): Promise<void>;
  /** From the user's private folder; null when it is not there. */
  download(path: string): Promise<Blob | null>;
  /** Queues a change of the entry table's row (sent with the next push). */
  row(account: string, table: EntryTable, a: string, b: string, meta: SourceFileMeta | null): void;
}

export interface SourceFilesDeps {
  readonly kv: KeyValueStore;
  /** Writes a subject's index the way the app's store writes (its listeners, its change times); null: remove it. */
  readonly writeIndex: (key: string, value: string | null) => void;
  readonly files: DeviceFiles;
  readonly cloud: SourceCloud;
  readonly packages: Packages;
  readonly host: FileHost;
  readonly now: () => number;
  readonly errors: ErrorReporter;
  /** The UI language's words (the log lines of an import). */
  readonly t: (key: string, params?: Record<string, string>) => string;
  readonly errText: (e: unknown) => string;
  readonly atob: (s: string) => string;
}

const PRIVATE = 'noema-private';
type Log = (line: string) => void;
const quiet: Log = () => undefined;

export function createSourceFiles(d: SourceFilesDeps) {
  const iso = (): string => new Date(d.now()).toISOString();
  const report =
    (where: string, severity: 'info' | 'warning' = 'warning') =>
    (e: unknown) => {
      d.errors.report(e, { where, severity });
    };
  const cloudOn = (acc: string): string | null => {
    const u = d.cloud.user();
    return u && acc === 'u_' + u ? u : null;
  };

  function index(acc: string, subj: string): SourceIndex {
    const r = d.kv.get(indexKey(acc, subj));
    if (!r.ok || !r.value) return {};
    try {
      const v: unknown = JSON.parse(r.value);
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as SourceIndex) : {};
    } catch {
      // an index that is not JSON: no file known here (the files themselves stay where they are)
      return {};
    }
  }
  /** Writes a subject's index: this device's copy, and each changed entry to its row (signed in). */
  function setIndex(acc: string, subj: string, ix: Record<string, SourceFileMeta>): void {
    const was = index(acc, subj);
    d.writeIndex(indexKey(acc, subj), Object.keys(ix).length ? JSON.stringify(ix) : null);
    if (!cloudOn(acc)) return;
    for (const [src, m] of Object.entries(ix))
      if (JSON.stringify(was[src]) !== JSON.stringify(m)) d.cloud.row(acc, 'source_files', subj, src, m);
    for (const src of Object.keys(was)) if (!(src in ix)) d.cloud.row(acc, 'source_files', subj, src, null);
  }
  const fullPath = (user: string, subj: string, src: string, name: string): string => `${user}/${cloudPath(subj, src, name)}`;

  /** Attaches (or replaces) the file of a source. */
  async function put(
    acc: string,
    subj: string,
    src: string,
    file: Blob & { readonly name?: string },
    o: { readonly name?: string } = {},
  ): Promise<SourceFileMeta> {
    const name = o.name || file.name || 'file',
      type = file.type || '';
    if (file.size > MAX_FILE_BYTES) {
      const mb = Math.round(file.size / 1048576),
        limit = Math.round(MAX_FILE_BYTES / 1073741824);
      throw new NoemaError('files.too_big', `The file is ${mb} MB — too big for a browser to keep (limit ${limit} GB).`, {
        params: { mb, limit },
      });
    }
    await d.files.put(fileKey(acc, subj, src), { blob: file, name, type, size: file.size, added: iso() });
    let meta: SourceFileMeta = { name, type, size: file.size, added: iso(), cloud: false };
    const old = index(acc, subj)[src];
    const user = cloudOn(acc);
    if (user) {
      try {
        if (old?.cloud && (old.chunks || cloudPath(subj, src, old.name) !== cloudPath(subj, src, name)))
          await d.cloud
            .remove(PRIVATE, d.cloud.partPaths(fullPath(user, subj, src, old.name), old.chunks ?? 0))
            .catch(report('files.cloud.replace', 'info'));
        const r = await d.cloud.putFile(PRIVATE, fullPath(user, subj, src, name), file, type || 'application/octet-stream');
        meta = { ...meta, cloud: true, ...(r.chunks ? { chunks: r.chunks } : {}) };
      } catch (e) {
        report('files.cloud.upload')(e); // kept on this device; cloudError is stored, not shown
        meta = { ...meta, cloudError: e instanceof Error ? e.message : String(e) };
      }
    }
    const ix = { ...index(acc, subj), [src]: meta };
    setIndex(acc, subj, ix);
    return meta;
  }
  /** A source that uses a file stored elsewhere (a textbook shared by several Roadmap steps): no copy. */
  function link(
    acc: string,
    subj: string,
    src: string,
    ref: { readonly subj: string; readonly src: string },
    m: { name?: string; type?: string; size?: number } = {},
  ): SourceFileMeta {
    const entry: SourceFileMeta = {
      name: m.name || '',
      type: m.type || '',
      size: m.size || 0,
      added: iso(),
      cloud: true,
      ref: { subj: ref.subj, src: ref.src },
    };
    setIndex(acc, subj, { ...index(acc, subj), [src]: entry });
    return entry;
  }
  /** The file of a source: this device first, else the account's folder (then kept here). null when there is none. */
  async function get(acc: string, subj: string, src: string, depth = 0): Promise<DeviceFile | null> {
    const m0 = index(acc, subj)[src];
    if (m0?.ref && depth < 8) return get(acc, m0.ref.subj, m0.ref.src, depth + 1);
    const hit = await d.files.get(fileKey(acc, subj, src));
    if (hit?.blob) return hit;
    const meta = index(acc, subj)[src],
      user = cloudOn(acc);
    if (meta?.cloud && user) {
      const blob = await d.cloud
        .getFile(PRIVATE, fullPath(user, subj, src, meta.name), meta.chunks ?? 0, { type: meta.type })
        .catch((e: unknown) => (report('files.cloud.download', 'info')(e), null));
      if (blob) {
        const rec: DeviceFile = { blob, name: meta.name, type: meta.type || blob.type, size: blob.size, added: meta.added };
        await d.files.put(fileKey(acc, subj, src), rec).catch(report('files.device.keep', 'info')); // played from the download
        return rec;
      }
    }
    return null;
  }
  async function remove(acc: string, subj: string, src: string): Promise<void> {
    const meta = index(acc, subj)[src];
    if (!meta?.ref) {
      // a link: the file itself stays where it is
      await d.files.delete(fileKey(acc, subj, src)).catch(report('files.device.delete', 'info'));
      const user = cloudOn(acc);
      if (meta?.cloud && user)
        await d.cloud
          .remove(PRIVATE, d.cloud.partPaths(fullPath(user, subj, src, meta.name), meta.chunks ?? 0))
          .catch(report('files.cloud.delete', 'info'));
    }
    const ix = { ...index(acc, subj) };
    Reflect.deleteProperty(ix, src);
    setIndex(acc, subj, ix);
  }

  /* ---------- packages ---------- */

  /** Is this file a zip (a package)? */
  async function isZip(file: Blob & { readonly name?: string }): Promise<boolean> {
    if (/\.zip$/i.test(file.name ?? '')) return true;
    const b = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    return b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
  }
  /** Reads a package → { pack, file(path) → Blob | null }. */
  async function readBundle(
    blob: Blob,
  ): Promise<{ pack: PackLike & Record<string, unknown>; file: (path: string) => Promise<Blob | null> }> {
    let z;
    try {
      z = await d.packages.read(await blob.arrayBuffer());
    } catch (e) {
      throw new NoemaError('files.not_zip', 'This file is not a Noema Academy package (not a readable zip).', { cause: e });
    }
    const pj = z.paths.includes('pack.json') ? 'pack.json' : z.paths.find(p => /(^|\/)pack\.json$/.test(p));
    if (!pj) throw new NoemaError('files.no_pack_json', 'This zip is not a Noema Academy package (no pack.json inside).');
    let pack: PackLike & { translations?: Record<string, unknown> };
    try {
      pack = JSON.parse((await z.text(pj)) ?? '') as typeof pack;
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      throw new NoemaError('files.bad_pack_json', 'pack.json inside the package is not valid: ' + detail, { params: { detail } });
    }
    const root = pj.replace(/pack\.json$/, '');
    // a translation in its own file travels as translations/<locale>.json (docs/i18n.md §10)
    for (const [loc, t] of Object.entries(pack.translations ?? {})) {
      if (Array.isArray((t as { chapters?: unknown } | null)?.chapters)) continue;
      let x: { chapters?: unknown } | null = null;
      try {
        const text = await z.text(root + 'translations/' + loc + '.json');
        x = text ? (JSON.parse(text) as { chapters?: unknown }) : null;
      } catch (e) {
        report('files.bundle.translation', 'info')(e); // a translation that cannot be read is left out (the pack itself is whole)
      }
      if (pack.translations) {
        if (Array.isArray(x?.chapters)) pack.translations[loc] = { chapters: x.chapters };
        else Reflect.deleteProperty(pack.translations, loc);
      }
    }
    if (pack.translations && !Object.keys(pack.translations).length) delete pack.translations;
    return { pack, file: path => z.blob(root + path) };
  }

  /** The file the item names (its bytes and sha256)? */
  const isItemFile = async (a: H5pItem, blob: Blob | null): Promise<boolean> =>
    !!blob && (!a.bytes || blob.size === a.bytes) && (await d.host.sha256(blob).catch(report('files.sha256', 'info'))) === a.sha256; // a hash that failed reads as "not this file": the item's file is not kept unchecked
  // the bytes, not the Blob: WebKit refuses a Blob in IndexedDB in some places
  const keepActivityFile = async (acc: string, subj: string, a: H5pItem, blob: Blob): Promise<void> =>
    d.files.put(actKey(acc, subj, a.sha256), { bytes: await blob.arrayBuffer(), id: a.id, size: blob.size, added: iso() });
  /** Keeps the .h5p file of an item (checked against its bytes and sha256 first) → true when kept. */
  async function putActivityFile(
    acc: string,
    subj: string,
    a: H5pItem,
    blob: Blob,
    o: { readonly upload?: boolean } = {},
  ): Promise<boolean> {
    if (!(await isItemFile(a, blob))) return false;
    await keepActivityFile(acc, subj, a, blob);
    if (o.upload !== false && cloudOn(acc))
      await d.cloud.upload(actCloudPath(subj, a), blob, 'application/zip').catch(report('files.activity.upload')); // kept on this device
    return true;
  }
  /** The .h5p file of an item as bytes, from wherever it is: this device, the account (then kept here), the library's folder. */
  async function activityFile(
    acc: string,
    subj: string,
    a: H5pItem,
    o: { readonly base?: string | null } = {},
  ): Promise<Uint8Array | null> {
    const hit = await d.files.get(actKey(acc, subj, a.sha256));
    if (hit?.bytes) return new Uint8Array(hit.bytes);
    if (hit?.blob) return new Uint8Array(await hit.blob.arrayBuffer()); // (kept as a Blob by an earlier version)
    let blob: Blob | null = null;
    if (cloudOn(acc))
      blob = await d.cloud.download(actCloudPath(subj, a)).catch((e: unknown) => (report('files.activity.download', 'info')(e), null));
    if (!blob && o.base) blob = await d.host.fetchSite(o.base + a.entry);
    if (!blob || !(await isItemFile(a, blob))) return null; // none, or not the file the pack names: never played
    await keepActivityFile(acc, subj, a, blob).catch(report('files.activity.keep', 'info')); // played from the download
    return new Uint8Array(await blob.arrayBuffer());
  }
  /** The .h5p bytes of an item for a package or a share: what the app holds for it, else activityFile; checked by sha256. */
  async function itemBytes(
    acc: string,
    subj: string,
    a: H5pItem,
    held: H5pItem | undefined,
    base: string | null,
  ): Promise<Uint8Array | null> {
    let u: Uint8Array | null = null;
    try {
      const v = held?.h5p;
      if (typeof v === 'string') u = fromBase64(v, d.atob);
      else if (v && typeof v === 'object' && typeof (v as { data?: unknown }).data === 'string')
        u = fromBase64((v as { data: string }).data, d.atob);
      else if (typeof v === 'function') {
        const r: unknown = await (v as () => Promise<unknown>)();
        u =
          r instanceof Uint8Array
            ? r
            : r instanceof ArrayBuffer
              ? new Uint8Array(r)
              : r instanceof Blob
                ? new Uint8Array(await r.arrayBuffer())
                : null;
      }
    } catch (e) {
      report('files.activity.held', 'info')(e); // what the app holds cannot be read: the kept or downloaded copy is used
      u = null;
    }
    if (u && (await isItemFile(a, new Blob([u as Uint8Array<ArrayBuffer>])))) return u;
    return activityFile(acc, subj, a, { base }).catch((e: unknown) => (report('files.activity.read', 'info')(e), null));
  }
  async function activityFilesForSharing(acc: string, pack: PackLike, o: { readonly base?: string | null } = {}) {
    const files: Array<{ srcId: string; blob: Blob; name: string; type: string; act: true }> = [],
      missing: string[] = [];
    for (const a of h5pItems(pack)) {
      if (Object.keys(a).includes('h5p') && typeof a.h5p === 'string') continue; // inline in the pack itself: travels with it
      const u = await itemBytes(acc, pack.subject.id, a, a, o.base ?? null);
      if (u)
        files.push({
          srcId: 'act:' + a.id,
          blob: new Blob([u as Uint8Array<ArrayBuffer>], { type: 'application/zip' }),
          name: a.id + '.h5p',
          type: 'application/zip',
          act: true,
        });
      else missing.push(a.id);
    }
    return { files, missing };
  }

  /** A package of a subject: pack.json + every attached source file + its activities' .h5p files. */
  async function makeBundle(acc: string, pack: PackLike, o: { readonly live?: PackLike | null; readonly base?: string | null } = {}) {
    // live: the pack the app holds (its items carry their .h5p, not enumerable); read before the JSON copy below drops it
    const held = new Map([...h5pItems(o.live ?? null), ...h5pItems(pack)].filter(a => 'h5p' in a).map(a => [a.id, a] as const));
    const seen = new WeakSet<object>();
    const p = JSON.parse(
      JSON.stringify(pack, (_k, v: unknown) => {
        if (v && typeof v === 'object') {
          if (seen.has(v)) return undefined;
          seen.add(v);
        }
        return v;
      }),
    ) as PackLike & { sources?: { sources?: Array<SourceLike & Record<string, unknown>> }; counts?: Record<string, unknown> };
    const out: Array<{ path: string; data: Blob | Uint8Array | string; store: boolean }> = [];
    const used = new Set<string>();
    let n = 0;
    for (const s of p.sources?.sources ?? []) {
      const rec = await get(acc, p.subject.id, s.id).catch((e: unknown) => (report('files.bundle.source', 'info')(e), null));
      if (!rec?.blob) continue;
      const fn = packagedName(rec.name || s.fileName || s.id, s.id, used);
      const mime = rec.type || rec.blob.type || '';
      Object.assign(s, {
        file: 'sources/' + fn,
        fileName: rec.name || fn,
        size: rec.blob.size,
        mime,
        sha256: await d.host.sha256(rec.blob),
      });
      out.push({ path: 'sources/' + fn, data: rec.blob, store: storedInZip(mime) });
      n++;
    }
    const missing: string[] = [];
    for (const a of h5pItems(p)) {
      if (typeof a.h5p === 'string') continue; // inline in the pack itself
      const u = await itemBytes(acc, p.subject.id, a, held.get(a.id), o.base ?? null);
      if (u) out.push({ path: a.entry, data: u, store: true });
      else missing.push(a.id); // reported: the package plays its fallback there
    }
    p.counts = { ...(p.counts ?? {}), sourceFiles: n };
    out.push({ path: 'pack.json', data: JSON.stringify(p), store: false });
    return { blob: await d.packages.write(out), files: n, missing };
  }

  /** A pack's tool tasks' starting files (phase 5: workspace.blobs), for publishing: from the account's folder
      (packs/<subject>/activities/<id>/files/<path>) or the site the pack came from, each checked by its size and sha256; one
      that cannot be had is reported and left out (the published task then cannot be opened, and says so).
      Review P2: when any is left out, forSharing with tools refuses (files.tool_missing, naming them): a course is never
      published without a starting file its tasks open. */
  async function toolFilesForSharing(acc: string, pack: PackLike, o: { readonly base?: string | null } = {}) {
    const files: Array<{ srcId: string; blob: Blob; name: string; type: string; tool: string }> = [],
      missing: string[] = [];
    for (const b of toolBlobs(pack)) {
      let blob: Blob | null = null;
      if (cloudOn(acc))
        blob = await d.cloud
          .download(`packs/${pack.subject.id}/${b.entry}`)
          .catch((e: unknown) => (report('files.tool.download', 'info')(e), null));
      if (!blob && o.base)
        blob = await d.host.fetchSite(o.base + b.entry).catch((e: unknown) => (report('files.tool.fetch', 'info')(e), null));
      const sum = blob && blob.size === b.bytes ? await d.host.sha256(blob).catch(report('files.sha256', 'info')) : null;
      if (blob && sum === b.sha256)
        files.push({
          srcId: 'tool:' + b.sha256,
          blob,
          name: b.path.split('/').pop() ?? b.path,
          type: 'application/octet-stream',
          tool: b.sha256,
        });
      else missing.push(b.entry);
    }
    if (missing.length) report('files.tool.missing', 'warning')(new Error(`not published: ${missing.join(', ')}`));
    return { files, missing };
  }

  /** The attached files of a subject, ready to share (with the pack: its h5p@1 items' .h5p files too; with tools, its tool
      tasks' starting files, which only publishing carries). */
  async function forSharing(
    acc: string,
    subj: string,
    o: { readonly pack?: PackLike | null; readonly sources?: boolean; readonly base?: string | null; readonly tools?: boolean } = {},
  ) {
    const out: Array<{ srcId: string; blob: Blob; name: string; type: string; act?: true; tool?: string }> = [];
    if (o.sources !== false)
      for (const [src, m] of Object.entries(index(acc, subj))) {
        if (!shareable(src)) continue;
        const rec = await get(acc, subj, src).catch((e: unknown) => (report('files.share.source', 'info')(e), null));
        if (rec?.blob) out.push({ srcId: src, blob: rec.blob, name: rec.name || m.name, type: rec.type || m.type || '' });
      }
    if (o.pack) out.push(...(await activityFilesForSharing(acc, o.pack, { base: o.base ?? null })).files);
    if (o.pack && o.tools) {
      const t = await toolFilesForSharing(acc, o.pack, { base: o.base ?? null });
      if (t.missing.length) {
        const files = t.missing.join(', ');
        throw new NoemaError(
          'files.tool_missing',
          `These starting files of the course’s tasks could not be read, so it was not published: ${files}. Publish again in a moment; if it keeps happening, upload the course again with its files.`,
          { params: { files } },
        );
      }
      out.push(...t.files);
    }
    return out;
  }

  /** After importing a shared or public subject: fetches the files it came with into this account. */
  async function attachShared(
    acc: string,
    pack: PackLike & { sharedFiles?: Record<string, { path: string; name: string; type?: string; size?: number; chunks?: number }> },
    bucket: string,
    o: { readonly onLog?: Log } = {},
  ) {
    const onLog = o.onLog ?? quiet,
      res = { attached: 0, failed: [] as string[] };
    for (const [src, f] of Object.entries(pack.sharedFiles ?? {})) {
      try {
        onLog(`📎 ${f.name}…`);
        const blob = await d.cloud.getFile(bucket, f.path, f.chunks ?? 0, { isPublic: bucket === 'noema-public', type: f.type ?? '' });
        if (f.size && blob.size !== f.size) throw new Error('incomplete download');
        if (src.startsWith('act:')) {
          // an h5p@1 item's .h5p file: kept as the activity's file (checked against the item's sha256)
          const a = h5pItems(pack).find(x => 'act:' + x.id === src);
          if (!a || !(await putActivityFile(acc, pack.subject.id, a, blob))) throw new Error('not the file the item names');
          res.attached++;
          continue;
        }
        await put(acc, pack.subject.id, src, namedBlob(blob, f.name, f.type || blob.type || ''), { name: f.name });
        res.attached++;
      } catch (e) {
        report('files.shared.attach')(e); // listed in the answer: the subject works without the file
        res.failed.push(f.name);
      }
    }
    return res;
  }

  const namedBlob = (blob: Blob, name: string, type: string): Blob & { readonly name: string } => d.host.named(blob, name, type);

  return {
    MAX: MAX_FILE_BYTES,
    index,
    put,
    link,
    get: (acc: string, subj: string, src: string) => get(acc, subj, src),
    remove,
    /** Removes every file of a subject (when the subject is deleted). */
    async removeAll(acc: string, subj: string) {
      for (const src of Object.keys(index(acc, subj))) await remove(acc, subj, src);
    },
    available: (acc: string, subj: string, s: SourceLike) => available(index(acc, subj), s),
    webUrl,
    match,
    cloudPath,
    filePage,
    shareable,
    packaged,
    h5pItems,
    toolBlobs,
    isZip,
    readBundle,
    sha256: (blob: Blob) => d.host.sha256(blob),
    /** Attaches the packaged files of a pack to its sources, each checked against its size and SHA-256. */
    async attachPackaged(
      acc: string,
      pack: PackLike,
      fileOf: (path: string, s: SourceLike) => Blob | null | Promise<Blob | null>, // the caller's lookup may answer at once (a job's bundled files)
      o: { readonly onLog?: Log; readonly refFor?: ((s: SourceLike) => { subj: string; src: string } | null) | null } = {},
    ) {
      const onLog = o.onLog ?? quiet,
        res = { attached: [] as string[], missing: [] as string[], bad: [] as string[] };
      for (const s of packaged(pack)) {
        const file = String(s.file);
        const ref = o.refFor?.(s);
        if (ref) {
          // the same file is already stored (same SHA-256)
          link(acc, pack.subject.id, s.id, ref, {
            name: s.fileName || file.split('/').pop() || '',
            ...(s.mime ? { type: s.mime } : {}),
            ...(s.size ? { size: s.size } : {}),
          });
          res.attached.push(s.id);
          continue;
        }
        const blob = await Promise.resolve()
          .then(() => fileOf(file, s))
          .catch((e: unknown) => (report('files.packaged.read', 'info')(e), null));
        if (!blob) {
          res.missing.push(s.id);
          continue;
        }
        if (s.size && blob.size !== s.size) {
          res.bad.push(s.id);
          onLog('⚠️ ' + d.t('err.ui.files.sizeDiffers', { file }));
          continue;
        }
        const sum = await d.host.sha256(blob).catch(report('files.sha256', 'info')); // no hash (reported): the size check above stands, as when the browser cannot hash
        if (sum && sum !== s.sha256) {
          res.bad.push(s.id);
          onLog('⚠️ ' + d.t('err.ui.files.contentDiffers', { file }));
          continue;
        }
        const name = s.fileName || file.split('/').pop() || 'file';
        try {
          await put(acc, pack.subject.id, s.id, namedBlob(blob, name, s.mime || blob.type || ''), { name });
          res.attached.push(s.id);
        } catch (e) {
          res.bad.push(s.id);
          onLog('⚠️ ' + d.t('err.ui.files.attachFailed', { file: name, error: d.errText(e) }));
        }
      }
      return res;
    },
    putActivityFile,
    /** After importing a package: keeps the .h5p files that came with it. */
    async attachActivityFiles(acc: string, pack: PackLike, fileOf: (path: string, a: H5pItem) => Blob | null | Promise<Blob | null>) {
      const res = { attached: [] as string[], missing: [] as string[] };
      for (const a of h5pItems(pack)) {
        if (typeof a.h5p === 'string') continue; // inline (a one-file copy): nothing to keep
        const blob = await Promise.resolve()
          .then(() => fileOf(a.entry, a))
          .catch((e: unknown) => (report('files.activity.package', 'info')(e), null));
        (blob && (await putActivityFile(acc, pack.subject.id, a, blob)) ? res.attached : res.missing).push(a.id);
      }
      return res;
    },
    activityFile,
    activityFilesForSharing,
    /**
     * When a pack is opened: each h5p@1 item gets its loader (act.h5p, a function: never saved, never shared) and the files are
     * fetched early, so a slow first download is done before the item mounts.
     */
    wireActivities(acc: string, meta: { readonly path?: string } | null, pack: PackLike | null): number {
      const subj = pack?.subject.id,
        base = meta?.path && /\/pack\.js$/.test(meta.path) ? meta.path.replace(/pack\.js$/, '') : null;
      const items = h5pItems(pack).filter(a => !('h5p' in a));
      if (!subj || !items.length) return 0;
      for (const a of items) {
        let p: Promise<Uint8Array | null> | null = null;
        const load = (): Promise<Uint8Array | null> =>
          (p ??= activityFile(acc, subj, a, { base }).then(u => {
            if (!u) p = null;
            return u;
          }));
        Object.defineProperty(a, 'h5p', { value: load, enumerable: false, configurable: true, writable: true });
        d.host.later(() => {
          load().catch(report('files.activity.prefetch', 'info')); // tried again when the item mounts
        });
      }
      return items.length;
    },
    /** Removes the kept .h5p files of a subject (when the subject is deleted). */
    async removeActivityFiles(acc: string, pack: PackLike) {
      for (const a of h5pItems(pack))
        await d.files.delete(actKey(acc, pack.subject.id, a.sha256)).catch(report('files.activity.delete', 'info'));
      const user = cloudOn(acc);
      if (user) {
        const paths = h5pItems(pack).map(a => `${user}/${actCloudPath(pack.subject.id, a)}`);
        if (paths.length) await d.cloud.remove(PRIVATE, paths).catch(report('files.activity.delete', 'info'));
      }
    },
    /** Every file that travels with a pack in a package (its packaged sources and its activities' .h5p files). */
    async bundleFiles(b: { file(path: string): Promise<Blob | null> }, pack: PackLike) {
      const out: Record<string, Blob> = {};
      for (const path of [...packaged(pack).map(s => String(s.file)), ...h5pItems(pack).map(a => a.entry)]) {
        const f = await b.file(path).catch((e: unknown) => (report('files.bundle.file', 'info')(e), null));
        if (f) out[path] = f;
      }
      return out;
    },
    makeBundle,
    /** Saves a subject as a package file (a download). */
    async downloadBundle(acc: string, pack: PackLike, o: { readonly live?: PackLike | null; readonly base?: string | null } = {}) {
      const { blob, files, missing } = await makeBundle(acc, pack, o);
      d.host.save(blob, pack.subject.id + '.noema.zip');
      return { files, missing };
    },
    forSharing,
    attachShared,
  };
}

export type SourceFiles = ReturnType<typeof createSourceFiles>;

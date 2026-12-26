/* What travels with a pack in the learner's storage (docs/SOURCES.md §3, docs/i18n.md §10, docs/INTERACTIVE_H5P.md):
     sources       <uid>/sources/<subject>/<source>/file.<ext>  (big files in parts: file.pdf.p000, .p001…)   = NoemaCore.sourceFiles (src/features/source-files)
     translations  <uid>/packs/<subject>.tr.<locale>.json
     h5p@1 items   <uid>/packs/<subject>/activities/<id>/item.h5p                                          = NoemaCore.sourceFiles (src/features/source-files) actCloudPath
     tool files    <uid>/packs/<subject>/activities/<id>/files/<path>  (a desktop task's workspace.blobs)   = NoemaCore.sourceFiles toolFilesForSharing, which publishes them
   and the checks that every one is there, with the commands that upload the missing ones. */
import type { Pack, PackActivity, PackSource } from '../engine/api.ts';
import type { ToolContext } from '../tool.ts';
import { extOf, lang0, safeSeg, sha256Hex } from '../util.ts';
import type { SourceFileMeta } from './rows.ts';
import type { StorageObject } from './storage.ts';

/** The pack's own source files (make_pack.py packages them: file "sources/<name>" + size + sha256). */
export const packaged = (p: Pack): PackSource[] => (p.sources?.sources ?? []).filter(x => x.sha256 && /^sources\//.test(x.file ?? ''));
export const chunkBytes = (ctx: ToolContext): number => ctx.env.config.storageChunkBytes || 45 * 1024 * 1024; // = NoemaCloud (src/composition/cloud.ts) chunkBytes
export const chunksOf = (ctx: ToolContext, x: { size: number }): number =>
  x.size > chunkBytes(ctx) ? Math.ceil(x.size / chunkBytes(ctx)) : 0;
export const partNames = (name: string, n: number): string[] =>
  n ? Array.from({ length: n }, (_, i) => `${name}.p${String(i).padStart(3, '0')}`) : [name];
export const srcDir = (uid: string, sid: string, src: string): string => `${uid}/sources/${sid}/${safeSeg(src)}/`; // = NoemaCore.sourceFiles (src/features/source-files) cloudPath

/** A file the learner already has in the account (a curriculum's material, same SHA-256) → where it is. */
export type Known = Map<string, { subj: string; src: string }>;

/** Which packaged source files are in the account's storage with the right size → { ok, missing } */
export async function sourceFileStatus(
  ctx: ToolContext,
  sid: string,
  srcs: PackSource[],
  known: Known = new Map(),
): Promise<{ ok: PackSource[]; missing: PackSource[] }> {
  const out = { ok: [] as PackSource[], missing: [] as PackSource[] };
  await Promise.all(
    srcs.map(async x => {
      if (x.sha256 && known.has(x.sha256)) {
        out.ok.push(x);
        return;
      }
      const want = partNames('file.' + extOf(x.fileName || x.file), chunksOf(ctx, x));
      const list = await ctx.storage.list(srcDir(ctx.uid, sid, x.id));
      const got = want.map(n => list.find(o => o.name === n));
      const total = got.reduce((a, o) => a + (o?.metadata?.size ?? 0), 0);
      (got.every(Boolean) && total === x.size ? out.ok : out.missing).push(x);
    }),
  );
  return out;
}

/** The commands that upload the missing source files from Claude's sandbox (a big file: split into parts, one curl each). */
export async function uploadCommands(ctx: ToolContext, sid: string, srcs: PackSource[]): Promise<string> {
  const lines: string[] = [],
    key = ctx.sb.key,
    chunk = chunkBytes(ctx);
  for (const x of srcs) {
    const base = srcDir(ctx.uid, sid, x.id) + 'file.' + extOf(x.fileName || x.file);
    const n = chunksOf(ctx, x);
    const local = `work/${sid}/${x.file}`;
    if (!n) {
      lines.push(
        `# ${x.id} — ${x.fileName || x.file} (${(x.size / 1048576).toFixed(1)} MB)\ncurl -sS -X PUT -H "x-upsert: true" -H "Content-Type: ${x.mime || 'application/octet-stream'}" -H "apikey: ${key}" --data-binary @"${local}" "${await ctx.storage.uploadUrl(base)}"`,
      );
      continue;
    }
    // a big file: the storage takes ≤ 50 MB per object → upload it in n parts (the app joins them again)
    const tmp = `/tmp/noema-${safeSeg(x.id)}.p`;
    const cmds = [
      `# ${x.id} — ${x.fileName || x.file} (${(x.size / 1048576).toFixed(1)} MB, in ${n} parts)`,
      `split -b ${chunk} -d -a 3 "${local}" ${tmp}`,
    ];
    const names = partNames(base, n);
    for (let i = 0; i < n; i++)
      cmds.push(
        `curl -sS -X PUT -H "x-upsert: true" -H "Content-Type: application/octet-stream" -H "apikey: ${key}" --data-binary @${tmp}${String(i).padStart(3, '0')} "${await ctx.storage.uploadUrl(names[i] ?? '')}"`,
      );
    lines.push(cmds.join('\n'));
  }
  return lines.join('\n\n');
}

/** The rows of the learner's source-file index for these files (noema_source_files): every device shows 👁 for them. */
/** had: the rows saved before — an unchanged file (the same sha256) keeps its first `added` date (the 20-page gate exempts
    files added before it, src/connector/services/raggate.ts). */
export function sourceFileRows(
  ctx: ToolContext,
  srcs: PackSource[],
  known: Known = new Map(),
  had: Record<string, { added?: string; sha256?: string }> = {},
): Record<string, SourceFileMeta> {
  const now = new Date().toISOString(),
    out: Record<string, SourceFileMeta> = {};
  for (const x of srcs) {
    const name = x.fileName || String(x.file).split('/').pop() || x.id,
      ref = x.sha256 ? known.get(x.sha256) : undefined,
      n = chunksOf(ctx, x);
    out[x.id] = {
      name: extOf(name) === extOf(x.file) ? name : name + '.' + extOf(x.file),
      type: x.mime || '',
      size: x.size,
      sha256: x.sha256 ?? '',
      added: (x.sha256 && had[x.id]?.sha256 === x.sha256 ? had[x.id]?.added : undefined) ?? now,
      cloud: true,
      via: 'claude',
      ...(ref ? { ref } : n ? { chunks: n } : {}),
    };
  }
  return out;
}

/* ---------- translations in their own files ---------- */
export const trPath = (uid: string, sid: string, loc: string): string => `${uid}/packs/${sid}.tr.${loc}.json`;
export const trNamed = (p: Pack): string[] =>
  Object.entries(p.translations ?? {})
    .filter(([, t]) => t.file === true)
    .map(([loc]) => loc);
export const trCurl = async (ctx: ToolContext, sid: string, loc: string): Promise<string> =>
  `# translation ${loc}\ncurl -sS -X PUT -H "Content-Type: application/json" -H "x-upsert: true" -H "apikey: ${ctx.sb.key}" --data-binary @work/${sid}/build/${sid}.tr.${loc}.json "${await ctx.storage.uploadUrl(trPath(ctx.uid, sid, loc))}"`;
/** A pack version as text (a string; anything else as JSON; none: —). */
export const verStr = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '—' : JSON.stringify(v));

/* ---------- files read once: what a finish_upload already verified is not downloaded again ----------
   noema_finish_upload runs again and again on the same pack (a missing file uploaded, the time budget, a fix), and each run
   used to download the pack's every translation and .h5p file in full, past the CDN — the account's egress. Now a file that
   passed is remembered by its storage eTag and size (checks/<subject>.files.json, beside the pack's kept check) and the
   expectation it passed against; while a listing (no bytes) shows the same eTag and size, it is not read again. */
interface FileCheck {
  etag: string;
  size: number;
  /** what it was checked against: the pack's content (translations) or the activity's sha256 */
  for: string;
}
type FileChecks = Record<string, FileCheck>;
const fileChecksPath = (uid: string, sid: string): string => `${uid}/checks/${sid}.files.json`;
async function loadFileChecks(ctx: ToolContext, sid: string): Promise<FileChecks> {
  const j = await ctx.storage.json<FileChecks>(fileChecksPath(ctx.uid, sid)).catch(() => null);
  return j && typeof j === 'object' && !Array.isArray(j) ? j : {};
}
async function saveFileChecks(ctx: ToolContext, sid: string, c: FileChecks): Promise<void> {
  await ctx.storage.writeJson(fileChecksPath(ctx.uid, sid), JSON.stringify(c), { noCache: true }).catch(() => undefined);
}
const etagOf = (o: StorageObject | undefined): string => (typeof o?.metadata?.eTag === 'string' ? o.metadata.eTag : '');
const passed = (k: FileCheck | undefined, o: StorageObject | undefined, want: string): boolean =>
  !!k && !!etagOf(o) && k.etag === etagOf(o) && k.size === (o?.metadata?.size ?? -1) && k.for === want;
const remember = (o: StorageObject | undefined, want: string): FileCheck | null =>
  etagOf(o) ? { etag: etagOf(o), size: o?.metadata?.size ?? -1, for: want } : null;

/** The translation file in the account → its SHA-256 over the exact bytes (a byte-order mark included, as make_pack.py
    hashes the file) and its JSON (null: not JSON) — or null when there is none. */
export async function readTr(
  ctx: ToolContext,
  sid: string,
  loc: string,
): Promise<{ sha: string; text: string; json: (Record<string, unknown> & { version?: unknown; locale?: unknown }) | null } | null> {
  const b = await ctx.storage.bytes(trPath(ctx.uid, sid, loc));
  if (!b) return null;
  const text = new TextDecoder().decode(b); // drops a BOM: JSON.parse would refuse it
  let json: unknown = null;
  try {
    json = JSON.parse(text) as unknown;
  } catch {
    json = null;
  }
  return {
    sha: await sha256Hex(b),
    text,
    json: json && typeof json === 'object' && !Array.isArray(json) ? (json as Record<string, unknown>) : null,
  };
}

/** Every translation the pack names is in the account, is the very file the pack was built with, and matches it →
    { missing: [loc], stale: [{ loc, why }], bad: ["loc: errors"] }.
    stale: the stored file is an older one — the pack was rebuilt (make_pack.py stamps translations.<loc>.sha256, the SHA-256
    of build/<id>.tr.<loc>.json) or, in a pack without the stamp, the file says another pack version or no longer fits the
    pack. Its fix is always the same: upload the file the rebuild wrote (trCurl, a fresh link on every call). */
export async function translationStatus(
  ctx: ToolContext,
  sid: string,
  p: Pack,
): Promise<{ missing: string[]; stale: { loc: string; why: string }[]; bad: string[] }> {
  const out = { missing: [] as string[], stale: [] as { loc: string; why: string }[], bad: [] as string[] };
  const locs = trNamed(p);
  if (!locs.length) return out;
  const known = await loadFileChecks(ctx, sid),
    listed = new Map((await ctx.storage.list(`${ctx.uid}/packs/`, 100, `${sid}.tr.`)).map(o => [o.name, o])),
    packTag = (await sha256Hex(new TextEncoder().encode(JSON.stringify(p)))).slice(0, 32);
  let learned = false;
  for (const loc of locs) {
    const name = `${sid}.tr.${loc}.json`,
      o = listed.get(name),
      stamp = p.translations?.[loc]?.sha256,
      tag = `${packTag}:${typeof stamp === 'string' ? stamp : ''}`;
    if (passed(known[name], o, tag)) continue; // the very file that passed against this very pack: not read again
    const got = await readTr(ctx, sid, loc),
      f = got?.json ?? null;
    if (!got) {
      out.missing.push(loc);
      continue;
    }
    const want = p.translations?.[loc]?.sha256;
    if (typeof want === 'string' && want) {
      if (got.sha !== want) {
        out.stale.push({
          loc,
          why: `the file in the account (sha256 ${got.sha.slice(0, 12)}…) is not the one this pack was built with (${want.slice(0, 12)}…)`,
        });
        continue;
      }
    } else if (f && f.version && p.version && f.version !== p.version) {
      out.stale.push({
        loc,
        why: `the file in the account was made for pack version ${verStr(f.version)}; the pack is now ${verStr(p.version)}`,
      });
      continue;
    }
    const r = f ? ctx.engine.content.checkTranslation(f, p, { fresh: true }) : { errors: ['not valid JSON'] };
    if (!r.errors.length) {
      const k = remember(o, tag);
      if (k) {
        known[name] = k;
        learned = true;
      }
      continue;
    }
    // without the stamp, a file that no longer fits the pack is most likely the one before the rebuild: re-upload it first
    if (typeof want === 'string' && want) out.bad.push(`${loc}: ${r.errors.slice(0, 6).join('; ')}`);
    else out.stale.push({ loc, why: `the file in the account does not fit the pack (${r.errors.slice(0, 3).join('; ')})` });
  }
  if (learned) await saveFileChecks(ctx, sid, known);
  return out;
}
/** The pack with its translations inline (a shared copy stands alone). */
export async function withTranslations(ctx: ToolContext, sid: string, p: Pack): Promise<Pack> {
  const locs = trNamed(p);
  if (!locs.length) return p;
  const loaded = new Map<string, unknown>(); // a named translation whose file is not there is left out
  for (const loc of locs) {
    const f = await ctx.storage.json<{ chapters?: unknown }>(trPath(ctx.uid, sid, loc));
    if (f?.chapters) loaded.set(loc, f.chapters);
  }
  const translations = Object.fromEntries(
    Object.entries(p.translations ?? {}).flatMap(([loc, t]) =>
      !locs.includes(loc) ? [[loc, t]] : loaded.has(loc) ? [[loc, { chapters: loaded.get(loc) }]] : [],
    ),
  );
  return { ...p, translations };
}

/* ---------- h5p@1: each activity's .h5p file travels beside the pack ---------- */
export const actItems = (p: Pack): PackActivity[] =>
  (p.activities?.items ?? []).filter(
    a => a.runtime === 'h5p@1' && typeof a.h5p !== 'string' && /^activities\/[a-z0-9][a-z0-9-]{1,60}\/[^/]+\.h5p$/.test(a.entry ?? ''),
  );
export const actPath = (uid: string, sid: string, a: PackActivity): string => `${uid}/packs/${sid}/${a.entry}`; // = NoemaCore.sourceFiles (src/features/source-files) actCloudPath
export const actCurl = async (ctx: ToolContext, sid: string, a: PackActivity): Promise<string> =>
  `# activity ${a.id} — ${a.entry} (${Math.ceil((a.bytes || 0) / 1024)} KB)\ncurl -sS -X PUT -H "Content-Type: application/zip" -H "x-upsert: true" -H "apikey: ${ctx.sb.key}" --data-binary @"work/${sid}/${a.entry}" "${await ctx.storage.uploadUrl(actPath(ctx.uid, sid, a))}"`;
/** Every .h5p file the pack names is in the account with its size, its sha256 and the package rules (the h5p@1 checks of
    src/runtimes/h5p through checkActivityPackages, the same rules as make_pack.py) → { missing: [item], errors: [text] } */
export async function activityFileStatus(ctx: ToolContext, sid: string, p: Pack): Promise<{ missing: PackActivity[]; errors: string[] }> {
  const out = { missing: [] as PackActivity[], errors: [] as string[] },
    bytes: Record<string, Uint8Array> = {},
    seen: Record<string, StorageObject> = {},
    tags: Record<string, string> = {};
  const items = actItems(p);
  if (!items.length) return out;
  const known = await loadFileChecks(ctx, sid);
  for (const a of items) {
    const path = actPath(ctx.uid, sid, a),
      dir = path.replace(/[^/]+$/, ''),
      name = String(a.entry).split('/').pop();
    const o = (await ctx.storage.list(dir, 100)).find(x => x.name === name);
    if (!o || (o.metadata?.size ?? 0) !== a.bytes) {
      out.missing.push(a);
      continue;
    }
    const tag = (await sha256Hex(new TextEncoder().encode(JSON.stringify(a)))).slice(0, 32); // every input of its check (h5pByLocale too)
    tags[a.id] = tag;
    if (passed(known[`act:${a.entry}`], o, tag)) continue; // passed before, unchanged: not read again
    seen[a.id] = o;
    try {
      bytes[a.id] = new Uint8Array(await (await ctx.storage.readFresh(path)).arrayBuffer());
    } catch {
      out.missing.push(a);
    }
  }
  const have = items.filter(a => bytes[a.id]);
  if (have.length) {
    const r = await ctx.engine.content.checkActivityPackages(
      { activities: { items: have } },
      a => (typeof a.id === 'string' ? bytes[a.id] : undefined) ?? null,
    );
    out.errors.push(...r.errors);
    if (!r.errors.length) {
      let learned = false;
      for (const a of have) {
        const k = remember(seen[a.id], tags[a.id] ?? '');
        if (k) {
          known[`act:${a.entry}`] = k;
          learned = true;
        }
      }
      if (learned) await saveFileChecks(ctx, sid, known);
    }
  }
  return out;
}

/* ---------- tool-task@1: a desktop task's starting files (phase 5, docs/adr/072: workspace.blobs) travel beside the pack ----------
   tools/noema_lib.py writes workspace.blobs {path: {sha256, bytes}} from activities/<id>/files/<path> and leaves the bytes out of
   the pack; the app reads them from the account's folder when the pack is published (src/features/source-files toolBlobs and
   toolFilesForSharing: each sha256 once, at activities/<id>/files/<path> of the first task that names it) and publishes them
   content-addressed beside the published pack, where the server reads them when it opens the task's desktop. */
export interface ToolFile {
  readonly activity: string;
  readonly path: string;
  /** activities/<id>/files/<path>: where it is in the pack's folder and in the account's */
  readonly entry: string;
  readonly sha256: string;
  readonly bytes: number;
}
const TOOL_FILE_PATH = /^(?!\.noema(?:\/|$))(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9._+-]+(?:\/[A-Za-z0-9._+-]+)*$/; // = toolBlobs' BLOB_PATH
/** The pack's tool tasks' starting files, each sha256 once (= toolBlobs, src/features/source-files/domain/files.ts). */
export const toolFiles = (p: Pack): ToolFile[] => {
  const out: ToolFile[] = [];
  const seen = new Set<string>();
  for (const a of p.activities?.items ?? []) {
    if (a.runtime !== 'tool-task@1' || !/^[a-z0-9][a-z0-9-]{1,60}$/.test(a.id)) continue;
    // workspace.blobs, and local.blobs of a task on the learner's own computer (environment companion, docs/adr/078)
    const lists = [a['workspace'], a['local']].map(w =>
      w && typeof w === 'object' && !Array.isArray(w) ? (w as { blobs?: unknown }).blobs : undefined,
    );
    for (const blobs of lists) {
      if (!blobs || typeof blobs !== 'object' || Array.isArray(blobs)) continue;
      for (const [path, v] of Object.entries(blobs as Record<string, unknown>)) {
        const b = v && typeof v === 'object' ? (v as { sha256?: unknown; bytes?: unknown }) : {};
        if (!TOOL_FILE_PATH.test(path) || typeof b.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(b.sha256)) continue;
        if (typeof b.bytes !== 'number' || !Number.isInteger(b.bytes) || b.bytes < 0 || seen.has(b.sha256)) continue;
        seen.add(b.sha256);
        out.push({ activity: a.id, path, entry: `activities/${a.id}/files/${path}`, sha256: b.sha256, bytes: b.bytes });
      }
    }
  }
  return out;
};
export const toolFilePath = (uid: string, sid: string, f: ToolFile): string => `${uid}/packs/${sid}/${f.entry}`;
export const toolFileCurl = async (ctx: ToolContext, sid: string, f: ToolFile): Promise<string> =>
  `# tool file ${f.activity} — ${f.entry} (${Math.ceil(f.bytes / 1024)} KB)\ncurl -sS -X PUT -H "Content-Type: application/octet-stream" -H "x-upsert: true" -H "apikey: ${ctx.sb.key}" --data-binary @"work/${sid}/${f.entry}" "${await ctx.storage.uploadUrl(toolFilePath(ctx.uid, sid, f))}"`;
/** Every starting file of the pack's tool tasks is in the account with its size and its sha256 → { missing, wrong: [text] }
    (a file that passed before and is unchanged in the listing is not read again: checks/<subject>.files.json) */
export async function toolFileStatus(ctx: ToolContext, sid: string, p: Pack): Promise<{ missing: ToolFile[]; wrong: string[] }> {
  const out = { missing: [] as ToolFile[], wrong: [] as string[] };
  const files = toolFiles(p);
  if (!files.length) return out;
  const known = await loadFileChecks(ctx, sid);
  let learned = false;
  for (const f of files) {
    const path = toolFilePath(ctx.uid, sid, f),
      name = f.entry.split('/').pop();
    const o = (await ctx.storage.list(path.replace(/[^/]+$/, ''), 1000)).find(x => x.name === name);
    if (!o || (o.metadata?.size ?? -1) !== f.bytes) {
      out.missing.push(f);
      continue;
    }
    if (passed(known[`tool:${f.entry}`], o, f.sha256)) continue;
    let sum = '';
    try {
      sum = await sha256Hex(new Uint8Array(await (await ctx.storage.readFresh(path)).arrayBuffer()));
    } catch {
      out.missing.push(f);
      continue;
    }
    if (sum !== f.sha256) {
      out.wrong.push(`${f.entry}: its sha256 (${sum.slice(0, 12)}…) is not the one workspace.blobs names (${f.sha256.slice(0, 12)}…)`);
      out.missing.push(f);
      continue;
    }
    const k = remember(o, f.sha256);
    if (k) {
      known[`tool:${f.entry}`] = k;
      learned = true;
    }
  }
  if (learned) await saveFileChecks(ctx, sid, known);
  return out;
}

/* ---------- the languages a new pack still needs ---------- */
/** A bridge is one pair (the language read → the native one): the pack's own language → key "<native>", a translation →
    "<source>.<native>"; its file is bridges/<pack>.<key>.json (= pairKey, src/features/bridges/domain/lookup.ts). */
export const brKey = (src: unknown, nat: unknown, own: unknown): string =>
  !src || lang0(src) === lang0(own) ? lang0(nat) : `${lang0(src)}.${lang0(nat)}`;

/** What a new pack (subject.authoring.rules >= 2) still needs at the end of its flow: translations and 文A bridges — the
    languages of its Roadmap (scope: services/roadmap.ts scopeOfPack), else the pack rules' languages (CONTENT_SPEC.md). */
export async function languagesTodo(ctx: ToolContext, p: Pack, scope: unknown = null): Promise<string> {
  if (!(Number(p.subject.authoring?.rules) >= 2)) return '';
  const own = lang0(p.subject.language || 'en'),
    want = ctx.engine.content.requiredLocales(own, scope),
    have = Object.keys(p.translations ?? {}).map(lang0);
  const br = Object.keys((await ctx.bridges.all(p.subject.id))[p.subject.id] ?? {});
  const i18n = p.subject.i18n ?? {};
  const mt = want.translations.filter(l => !have.includes(l)),
    mn = have.filter(l => !i18n[l]?.title && !Object.keys(i18n).some(k => lang0(k) === l && i18n[k]?.title));
  // 文A: every (content language → native) pair — the pack's own language and each translation (languages.bridgesFrom)
  const mb = want.bridgePairs.filter(x => !br.includes(brKey(x.source, x.native, own))).map(x => `${x.source}→${x.native}`);
  const todo = [
    mt.length
      ? `full translations into ${mt.join(', ')} (translations/<locale>/chNN.json → make_pack.py → noema_finish_upload again, or noema_save_translation)`
      : '',
    mn.length
      ? `the subject's name in ${mn.join(', ')} (subject.i18n.<locale>: title, description, hero, … — put "subject" in the translation file and save it again with noema_save_translation)`
      : '',
    mb.length
      ? `文A bridges ${mb.join(', ')} (a bridge from a translation is made from that translation's text, after it: tools/bridge.py --from <locale> → noema_save_bridge with source)`
      : '',
  ].filter(Boolean);
  return todo.length
    ? `\n🌐 Still to do before this subject's flow ends (${scope ? 'the languages of its Roadmap' : 'every new pack gets them'}, docs/PIPELINES.md §4b): ${todo.join('; ')}.`
    : `\n🌐 Translations (${want.translations.join(', ') || '—'}), the subject's name in each, and every 文A bridge (${want.bridgePairs.map(x => x.source + '→' + x.native).join(', ')}) are all there.`;
}

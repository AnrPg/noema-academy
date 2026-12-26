/**
 * The account's cloud (docs/SYNC.md, docs/SHARING.md, docs/PROFILE.md): signing up and in, the profile, the UI language kept
 * with the account, restore snapshots of the whole account, files of any size (stored in parts), public subjects and
 * shares with one person, the page others see, and the self-test against the real project. Every use case answers a Result;
 * the old screens' NoemaCloud (src/composition/cloud.ts) turns them into promises.
 */
import { textOf } from '../../../kernel/text.ts';
import { sha256Hex } from '../../../kernel/bytes.ts';
import { NoemaError } from '../../../kernel/errors.ts';
import { err, fromPromise, ok, OK_VOID, unwrap, type AsyncResult } from '../../../kernel/result.ts';
import type { Auth } from '../../../ports/auth.ts';
import type { CloudRecord, CloudServer, CloudUser } from '../../../ports/cloud.ts';
import type { Json } from '../../../ports/common.ts';
import type { ErrorReporter } from '../../../ports/error-reporter.ts';
import type { I18n } from '../../../ports/i18n.ts';
import type { KeyValueStore } from '../../../ports/storage.ts';
import {
  CHUNK_BYTES,
  chunksOf,
  extOf,
  hintOf,
  isEmail,
  partPaths,
  safeId,
  SNAPSHOT_DAILY,
  SNAPSHOT_EVERY_MS,
  SNAPSHOT_MANUAL,
  SNAPSHOTS_KEPT,
  type SelfTestHint,
} from '../domain/cloud.ts';

export interface CloudAccountDeps {
  readonly auth: Auth;
  readonly server: CloudServer;
  readonly kv: KeyValueStore;
  readonly now: () => number;
  readonly errors: ErrorReporter;
  /** The UI language now (null: not known yet). */
  readonly locale: () => string | null;
  /** The whole account as a backup (no secrets), for a snapshot. */
  readonly collect: (account: string) => Promise<Json>;
  /** The size of a part of a big file (default: CHUNK_BYTES). */
  readonly chunkBytes?: number;
  /** The UI language's words: the self-test's step names and hints, and an error's words. */
  readonly i18n: Pick<I18n, 't' | 'err'>;
  /** The sha256 (hex) of a file, off the page's main thread where the platform can (WebCrypto; review P7: a starting file of
      32 MB hashed in plain JS holds the page for a third of a second). Default: the pure-JS sha256Hex. */
  readonly sha256?: (b: Blob) => Promise<string>;
}

/** the tool-files paths a pack names (its tool tasks' workspace.blobs, by sha256): a republish never deletes one of them, even
    when this publish did not upload it (review P2) */
export function namedToolFiles(base: string, pack: unknown): string[] {
  const out = new Set<string>();
  const items = (pack as { activities?: { items?: unknown } } | null)?.activities?.items;
  for (const a of Array.isArray(items) ? (items as unknown[]) : []) {
    const blobs = (a as { workspace?: { blobs?: unknown } } | null)?.workspace?.blobs;
    if (!blobs || typeof blobs !== 'object') continue;
    for (const b of Object.values(blobs as Record<string, unknown>)) {
      const sha = (b as { sha256?: unknown } | null)?.sha256;
      if (typeof sha === 'string' && /^[0-9a-f]{64}$/.test(sha)) out.add(`${base}/tool-files/${sha}`);
    }
  }
  return [...out];
}

/** A file to share: a source's file, an h5p@1 item's .h5p file (`act`), or a workspace task's starting file (`tool`: its
    sha256; phase 5, workspace.blobs), which only publishing carries: content-addressed at <owner>/<subject>/tool-files/<sha256>,
    where the API reads it when it opens the task's desktop. */
export interface ShareFile {
  readonly srcId: string;
  readonly blob: Blob;
  readonly name: string;
  readonly type?: string;
  readonly act?: boolean;
  readonly tool?: string;
}
export interface SharedFile {
  readonly path: string;
  readonly name: string;
  readonly type: string;
  readonly size: number;
  readonly chunks: number;
}
export type Progress = (done: number, total: number, name?: string) => void;

export interface SelfTestStep {
  readonly name: string;
  readonly running?: boolean;
  readonly ok?: boolean;
  readonly ms?: number;
  readonly note?: string;
  readonly error?: string;
  readonly errorInfo?: { readonly code: string; readonly params: Readonly<Record<string, unknown>>; readonly message: string };
  readonly hint?: string;
}

/** A pack as far as sharing reads it. */
export interface SharedPack {
  readonly subject: {
    readonly id: string;
    readonly title?: string;
    readonly emoji?: string;
    readonly description?: string;
    readonly language?: string;
  };
  readonly [k: string]: unknown;
}
export type ShareMeta = Readonly<Record<string, unknown>> & { readonly ownerName?: string; readonly filePaths?: readonly string[] };

const json = (x: unknown): Json => JSON.parse(JSON.stringify(x)) as Json;
const metaOf = (row: CloudRecord | undefined): Readonly<Record<string, unknown>> =>
  row?.['meta'] && typeof row['meta'] === 'object' && !Array.isArray(row['meta']) ? (row['meta'] as Record<string, unknown>) : {};
const pathsOf = (row: CloudRecord | undefined): string[] => {
  const p = metaOf(row)['filePaths'];
  return Array.isArray(p) ? p.filter((x): x is string => typeof x === 'string') : [];
};

export function createCloudAccount(d: CloudAccountDeps) {
  const { server } = d;
  const chunk = d.chunkBytes ?? CHUNK_BYTES;
  const failure = (e: unknown): NoemaError => NoemaError.from(e, 'cloud.unknown');
  const run = <T>(f: () => Promise<T>): AsyncResult<T> => fromPromise(f(), failure);
  const me = (): CloudUser => {
    const u = server.user();
    if (!u) throw new NoemaError('auth.not_signed_in', 'Not signed in');
    return u;
  };
  const accountOf = (u: CloudUser): string => 'u_' + u.id;
  const sent = new Set<string>();
  const report = (where: string) => (e: NoemaError) => d.errors.report(e, { where, severity: 'warning' });

  /* ---------- files of any size ---------- */

  async function putFile(bucket: string, path: string, blob: Blob, type: string, onProgress?: Progress): Promise<{ chunks: number }> {
    const n = chunksOf(blob.size, chunk),
      parts = partPaths(path, n);
    for (const [i, p] of parts.entries()) {
      const body = n ? blob.slice(i * chunk, Math.min(blob.size, (i + 1) * chunk), 'application/octet-stream') : blob;
      unwrap(await server.objects.put(bucket, p, body, n ? 'application/octet-stream' : type || 'application/octet-stream'));
      onProgress?.(i + 1, parts.length);
    }
    return { chunks: n };
  }
  async function getFile(
    bucket: string,
    path: string,
    chunks: number,
    o: { readonly isPublic?: boolean; readonly type?: string },
  ): Promise<Blob> {
    const blobs: Blob[] = [];
    for (const p of partPaths(path, chunks)) blobs.push(unwrap(await server.objects.get(bucket, p, { public: !!o.isPublic })));
    return new Blob(blobs, { type: o.type || blobs[0]?.type || '' });
  }
  async function uploadShareFiles(
    bucket: string,
    pathOf: (f: ShareFile & { readonly safe: string; readonly ext: string }) => string,
    files: readonly ShareFile[],
    onProgress?: Progress,
  ): Promise<{ map: Record<string, SharedFile>; paths: string[] }> {
    const map: Record<string, SharedFile> = {},
      paths: string[] = [];
    for (const [k, f] of files.entries()) {
      const path = pathOf({ ...f, safe: safeId(f.srcId), ext: extOf(f.name) });
      const r = await putFile(bucket, path, f.blob, f.type ?? '', (i, n) => onProgress?.(k + i / n, files.length, f.name));
      map[f.srcId] = { path, name: f.name, type: f.type ?? '', size: f.blob.size, chunks: r.chunks };
      paths.push(...partPaths(path, r.chunks));
    }
    return { map, paths };
  }
  /** a workspace task's starting files, each one object (no parts: the API reads it whole) at <base>/tool-files/<sha256>,
      checked against its sha256 first (d.sha256: WebCrypto in the page, review P7); the same bytes twice go once → their paths */
  const hashOf = d.sha256 ?? (async (b: Blob): Promise<string> => sha256Hex(new Uint8Array(await b.arrayBuffer())));
  async function publishToolFiles(base: string, files: readonly ShareFile[]): Promise<string[]> {
    const paths: string[] = [];
    for (const f of files) {
      const sha = f.tool ?? '';
      const path = `${base}/tool-files/${sha}`;
      if (paths.includes(path)) continue;
      if (!/^[0-9a-f]{64}$/.test(sha) || (await hashOf(f.blob)) !== sha)
        throw new NoemaError('input.invalid', `the file ${f.name} is not the one its task names (its sha256 differs)`, {
          params: { path: '/files' },
        });
      unwrap(await server.objects.put('noema-public', path, f.blob, 'application/octet-stream'));
      paths.push(path);
    }
    return paths;
  }
  const fileMeta = (files: readonly ShareFile[], up: { paths: string[] }) => ({
    filePaths: up.paths,
    sourceFiles: files.filter(f => !f.act).length,
    sourceBytes: files.reduce((a, f) => a + f.blob.size, 0),
  });
  const jsonBlob = (x: unknown): Blob => new Blob([JSON.stringify(x)], { type: 'application/json' });

  /* ---------- snapshots ---------- */

  const lastSnapshotKey = (u: CloudUser): string => `noema1:${accountOf(u)}:meta:lastSnapshot`;
  async function snapshot(label = SNAPSHOT_MANUAL): Promise<void> {
    const u = me();
    unwrap(await server.snapshots.add(label, await d.collect(accountOf(u))));
    d.kv.set(lastSnapshotKey(u), JSON.stringify(d.now()));
  }

  /* ---------- the UI language kept with the account ---------- */

  /** Once per page and language, when the account keeps another one → true when sent. */
  async function syncLocale(): Promise<boolean> {
    const u = server.user(),
      loc = d.locale();
    if (!u || !loc) return false;
    const key = u.id + '|' + loc;
    if (u.metadata['locale'] === loc || sent.has(key)) return false;
    sent.add(key);
    const r = await server.saveLocale(loc);
    if (!r.ok) {
      report('cloud.locale')(r.error); // the e-mails stay in the language kept before; tried again on the next page
      return false;
    }
    return true;
  }

  const steps = async (onStep: (s: SelfTestStep) => void): Promise<SelfTestStep[]> => {
    const out: SelfTestStep[] = [];
    const step = async (name: string, f: () => AsyncResult<unknown>): Promise<void> => {
      const t0 = d.now();
      onStep({ name, running: true });
      const r = await f().catch((e: unknown) => err(failure(e)));
      const s: SelfTestStep = r.ok
        ? { name, ok: true, ms: d.now() - t0, note: typeof r.value === 'string' ? r.value : '' }
        : {
            name,
            ok: false,
            ms: d.now() - t0,
            error: d.i18n.err(r.error),
            errorInfo: { code: r.error.code, params: r.error.params, message: r.error.message },
            hint: d.i18n.t(`err.ui.selftest.hint.${hintOf(r.error) satisfies SelfTestHint}`),
          };
      out.push(s);
      onStep(s);
    };
    const T = d.now().toString(36),
      at = new Date(d.now()).toISOString(),
      p = server.probes;
    await step(d.i18n.t('err.ui.selftest.step.signIn'), async () => {
      const r = await server.refreshNow();
      return r.ok ? ok(r.value.email) : r;
    });
    await step(d.i18n.t('err.ui.selftest.step.profile'), p.profiles);
    await step(d.i18n.t('err.ui.selftest.step.progress'), () => p.kv('meta:selftest-' + T, T));
    await step(d.i18n.t('err.ui.selftest.step.sync'), p.sync);
    await step(d.i18n.t('err.ui.selftest.step.conversations'), () => p.conversations('cv_selftest' + T, at));
    await step(d.i18n.t('err.ui.selftest.step.snapshots'), () => p.snapshots('self-test ' + T));
    await step(d.i18n.t('err.ui.selftest.step.files'), () => p.files(`selftest/${T}.json`, JSON.stringify({ T })));
    await step(d.i18n.t('err.ui.selftest.step.public'), () => p.publicFiles(`selftest-${T}.json`));
    await step(d.i18n.t('err.ui.selftest.step.sharing'), p.sharing);
    await step(d.i18n.t('err.ui.selftest.step.curricula'), p.curricula);
    return out;
  };

  return {
    chunkBytes: chunk,
    partPaths,
    putFile: (bucket: string, path: string, blob: Blob, type: string, onProgress?: Progress) =>
      run(() => putFile(bucket, path, blob, type, onProgress)),
    getFile: (bucket: string, path: string, chunks: number, o: { readonly isPublic?: boolean; readonly type?: string } = {}) =>
      run(() => getFile(bucket, path, chunks, o)),
    uploadShareFiles: (
      bucket: string,
      pathOf: (f: ShareFile & { readonly safe: string; readonly ext: string }) => string,
      files: readonly ShareFile[],
      onProgress?: Progress,
    ) => run(() => uploadShareFiles(bucket, pathOf, files, onProgress)),

    /** A new account; signed in at once unless it must confirm its e-mail first (then { session: false }). */
    signUp: (email: string, password: string, name: string | null) =>
      run(async () => {
        const nm = name || email.split('@')[0] || email;
        const loc = d.locale();
        const s = unwrap(await d.auth.signUp({ email, password, name: nm, ...(loc ? { locale: loc } : {}) }));
        if (!s) return { session: false };
        unwrap(await saveProfile({ name: nm }));
        return { session: true };
      }),
    signIn: (email: string, password: string) =>
      run(async () => {
        unwrap(await d.auth.signIn(email, password));
        void syncLocale();
        return true;
      }),
    syncLocale: () => run(syncLocale),
    saveProfile: (p: { readonly name?: string | null; readonly emoji?: string | null; readonly learner?: string | null }) => saveProfile(p),

    snapshot: (label?: string) => run(() => snapshot(label)),
    listSnapshots: () => server.snapshots.list(),
    getSnapshot: (id: string) => server.snapshots.get(id),
    deleteSnapshot: (id: string) => server.snapshots.remove(id),
    /** A daily snapshot at most every 20 hours; the daily ones beyond the newest 30 are deleted. */
    autoSnapshot: () =>
      run(async () => {
        const u = me();
        const k = d.kv.get(lastSnapshotKey(u));
        const last = k.ok && k.value ? Number(JSON.parse(k.value)) || 0 : 0;
        if (d.now() - last < SNAPSHOT_EVERY_MS) return;
        await snapshot(SNAPSHOT_DAILY);
        const list = unwrap(await server.snapshots.list());
        for (const s of list.filter(x => x.label === SNAPSHOT_DAILY).slice(SNAPSHOTS_KEPT)) {
          const r = await server.snapshots.remove(s.id);
          if (!r.ok) report('cloud.snapshot.prune')(r.error);
        }
      }),

    /** 🌍 Publishes a subject (its files beside it) for everyone; the files of an earlier version that are no longer named go. */
    publish: (pack: SharedPack, meta: ShareMeta, o: { readonly files?: readonly ShareFile[]; readonly onProgress?: Progress } = {}) =>
      run(async () => {
        const u = me(),
          id = pack.subject.id,
          files = (o.files ?? []).filter(f => !f.tool),
          tools = (o.files ?? []).filter(f => !!f.tool);
        let p: SharedPack = pack,
          m: ShareMeta = { ...meta, filePaths: [], sourceFiles: 0 };
        if (files.length) {
          const up = await uploadShareFiles('noema-public', f => `${u.id}/${id}/sources/${f.safe}/file.${f.ext}`, files, o.onProgress);
          p = { ...pack, sharedFiles: up.map };
          m = { ...meta, ...fileMeta(files, up) };
        }
        if (tools.length) m = { ...m, filePaths: [...(m.filePaths ?? []), ...(await publishToolFiles(`${u.id}/${id}`, tools))] };
        const mine = await server.publicPacks.mine();
        const old = mine.ok ? mine.value.find(r => r['subject_id'] === id) : undefined;
        // what the new version names stays: its files, and every starting file its tool tasks name, uploaded now or not (review
        // P2: a republish never deletes the copy a published task still opens)
        const named = new Set(namedToolFiles(`${u.id}/${id}`, p));
        const kept = pathsOf(old).filter(x => named.has(x) && !(m.filePaths ?? []).includes(x));
        // a kept one is still this version's, so its cleanup names it
        if (kept.length) m = { ...m, filePaths: [...(m.filePaths ?? []), ...kept] };
        const keep = new Set(m.filePaths ?? []);
        const stale = pathsOf(old).filter(x => !keep.has(x));
        if (stale.length) {
          const r = await server.objects.remove('noema-public', stale);
          if (!r.ok) report('cloud.page.cleanup')(r.error);
        }
        unwrap(await server.objects.put('noema-public', `${u.id}/${id}.json`, jsonBlob(p), 'application/json'));
        unwrap(
          await server.publicPacks.save(
            json({
              owner: u.id,
              subject_id: id,
              owner_name: m.ownerName ?? null,
              title: pack.subject.title,
              emoji: pack.subject.emoji ?? null,
              description: pack.subject.description ?? null,
              language: pack.subject.language ?? null,
              meta: m,
              updated_at: new Date(d.now()).toISOString(),
            }) as CloudRecord,
          ),
        );
      }),
    unpublish: (id: string) =>
      run(async () => {
        const u = me();
        const mine = await server.publicPacks.mine();
        const old = mine.ok ? mine.value.find(r => r['subject_id'] === id) : undefined;
        unwrap(await server.publicPacks.remove(id));
        const r = await server.objects.remove('noema-public', [`${u.id}/${id}.json`, ...pathsOf(old)]);
        if (!r.ok) report('cloud.page.cleanup')(r.error);
      }),

    /** 📬 Shares a subject with one person (by e-mail): the row first, then its files; a failure takes the row back. */
    shareWith: (
      email: string,
      pack: SharedPack,
      meta: ShareMeta,
      message: string | null,
      o: { readonly files?: readonly ShareFile[]; readonly onProgress?: Progress } = {},
    ) =>
      run(async () => {
        const to = (email || '').trim().toLowerCase();
        if (!isEmail(to)) throw new NoemaError('share.invalid_email', 'Please type a valid e-mail address.');
        const u = me();
        if (to === u.email.toLowerCase()) throw new NoemaError('share.own_email', 'That is your own e-mail address.');
        const name = typeof u.metadata['name'] === 'string' ? u.metadata['name'] : null;
        const row = unwrap(
          await server.shares.add(
            json({
              from_user: u.id,
              from_email: u.email,
              from_name: meta.ownerName || name || u.email,
              to_email: to,
              subject_id: pack.subject.id,
              title: pack.subject.title,
              meta,
              message: message || null,
            }) as CloudRecord,
          ),
        );
        const id = textOf(row['id']);
        try {
          let p: SharedPack = pack;
          const files = (o.files ?? []).filter(f => !f.tool); // a task's starting files are read from the published pack only
          if (files.length) {
            // files are named <share-id>.<source>.<ext>: the storage rules give them to exactly the same two people as the pack
            const up = await uploadShareFiles('noema-shared', f => `${id}.src-${f.safe}.${f.ext}`, files, o.onProgress);
            p = { ...pack, sharedFiles: up.map };
            unwrap(await server.shares.update(id, json({ meta: { ...meta, ...fileMeta(files, up) } }) as CloudRecord));
          }
          unwrap(await server.objects.put('noema-shared', `${id}.json`, jsonBlob(p), 'application/json'));
        } catch (e) {
          const r = await server.shares.remove(id);
          if (!r.ok) report('cloud.share.rollback')(r.error);
          throw e;
        }
        return row;
      }),
    incomingShares: () =>
      run(async () => {
        const u = server.user();
        return u ? unwrap(await server.shares.incoming(u.email.toLowerCase())) : [];
      }),
    outgoingShares: () => server.shares.outgoing(),
    answerShare: (id: string, accept: boolean) =>
      server.shares.update(id, { status: accept ? 'accepted' : 'rejected', responded_at: new Date(d.now()).toISOString() }),
    revokeShare: (id: string, filePaths: readonly string[] = []) =>
      run(async () => {
        unwrap(await server.shares.update(id, { status: 'revoked' }));
        const r = await server.objects.remove('noema-shared', [`${id}.json`, ...filePaths]);
        if (!r.ok) report('cloud.share.cleanup')(r.error);
      }),

    /** The page others see (docs/PROFILE.md). */
    myPage: () =>
      run(async () => {
        const u = server.user();
        return u ? unwrap(await server.pages.get(u.id)) : null;
      }),
    saveMyPage: (p: Readonly<Record<string, unknown>>) =>
      run(async () => {
        const u = me();
        const row = json({
          owner: u.id,
          published: !!p['published'],
          display_name: p['display_name'] || null,
          emoji: p['emoji'] || null,
          bio: p['bio'] || null,
          avatar: p['avatar'] || null,
          show: p['show'] || {},
          card: p['card'] || {},
          updated_at: new Date(d.now()).toISOString(),
        }) as CloudRecord;
        unwrap(await server.pages.save(row));
        return row;
      }),

    /** 🩺 Every table and bucket of the real project with the signed-in account (it cleans up after itself). */
    selfTest: (onStep: (s: SelfTestStep) => void = () => undefined) => run(() => steps(onStep)),
  };

  async function saveProfile(p: {
    readonly name?: string | null;
    readonly emoji?: string | null;
    readonly learner?: string | null;
  }): AsyncResult<void> {
    const u = server.user();
    if (!u) return err(new NoemaError('auth.not_signed_in', 'Not signed in'));
    const r = await server.saveProfile({
      name: p.name || null,
      emoji: p.emoji || null,
      learner: p.learner || null,
      at: new Date(d.now()).toISOString(),
    });
    if (!r.ok) return r;
    d.kv.set(`noema1:${accountOf(u)}:a:profile`, JSON.stringify({ name: p.name, emoji: p.emoji, learner: p.learner }));
    return OK_VOID;
  }
}

export type CloudAccount = ReturnType<typeof createCloudAccount>;

/* noema-lite — 👥 shared curricula (docs/CURRICULUM.md §8): the rules of a step through any Supabase caller (the core the
   connector runs too) and the app's side — share, join, take the owner's changes, reserve, publish and get prepared steps.
   The rules of the map are the domain's (domain/share.ts). Published as NoemaCore.roadmaps.share (window.NoemaCurShare keeps
   the older callers' API: errors are thrown, with readable text). */
import { isCloudAccount } from '../../../ports/auth.ts';
import type { TimerHandle } from '../../../ports/clock.ts';
import type { CurApi, JsonObject, ShareFile } from '../../../ports/roadmap-world.ts';
import { curStore, packId } from '../domain/graph.ts';
import type { Roadmap, SharedFile, Step, StepPack } from '../domain/model.ts';
import {
  BUCKET,
  SHARE_LEASE,
  TABLES as T,
  changes,
  duplicate,
  filePath,
  hash,
  isMember,
  merge,
  remoteOf,
  stepPath,
  strip,
  take,
  taken,
  type MapChange,
  type MapRecord,
  type RemoteView,
  type StepRow,
} from '../domain/share.ts';
import { asText, textsOr, type Translate } from '../domain/texts.ts';
import { plainErr, refusal, type ServiceDeps } from './services.ts';

const enc = encodeURIComponent;
const one = (cid: string, nid: string): string => `${T.steps}?curriculum=eq.${enc(cid)}&node_id=eq.${enc(nid)}`; // i18n-ignore (REST queries)
const rowsOf = <R>(v: unknown): R[] => (Array.isArray(v) ? (v as R[]) : []);

/** The rules of a step, through any Supabase caller api(path, { method, body, headers }) → JSON. now: the clock. */
export function shareCore(now: () => number, t?: Translate) {
  const iso = (ms: number): string => new Date(ms).toISOString();
  const Core = {
    BUCKET,
    LEASE: SHARE_LEASE,
    T,
    strip,
    merge,
    changes: (local: MapRecord, rec: MapRecord, declined: Readonly<Record<string, string>> = {}) => changes(local, rec, declined, t),
    take: (local: MapRecord, rec: MapRecord, keys: readonly string[] = [], list: readonly MapChange[] = []) =>
      take(local, rec, keys, list, now()),
    hash,
    remoteOf: (rows: readonly StepRow[] | null | undefined, me: string | null, at: number = now()) => remoteOf(rows, me, at),
    taken,
    isMember,
    stepPath,
    filePath,
    rows: async (api: CurApi, cid: string): Promise<StepRow[]> =>
      rowsOf<StepRow>(await api(`${T.steps}?select=*&curriculum=eq.${enc(cid)}&order=node_id`)), // i18n-ignore (REST queries)
    async row(api: CurApi, cid: string, nid: string): Promise<StepRow | null> {
      return rowsOf<StepRow>(await api(one(cid, nid) + '&select=*'))[0] ?? null; // i18n-ignore (REST queries)
    },
    /** Reserve a step for preparing it → { ok, row } — or { ok: false, row } when somebody else has it (prepared, or
        reserved and not run out). An expired reservation is taken over; my own one is renewed. */
    async claim(
      api: CurApi,
      {
        cid,
        nid,
        me,
        name = '',
        packId: pid = null,
        lease = SHARE_LEASE,
      }: { cid: string; nid: string; me: string; name?: string; packId?: string | null; lease?: number },
    ): Promise<{ ok: boolean; row: StepRow | null }> {
      const until = iso(now() + lease);
      try {
        const ins = rowsOf<StepRow>(
          await api(T.steps, {
            method: 'POST',
            body: [
              { curriculum: cid, node_id: nid, status: 'preparing', author: me, author_name: name, pack_id: pid, claimed_until: until },
            ],
            headers: { Prefer: 'return=representation' },
          }),
        );
        if (ins[0]) return { ok: true, row: ins[0] };
      } catch (e) {
        if (!duplicate(e)) throw e;
      }
      const row = await Core.row(api, cid, nid);
      if (!row) return { ok: false, row: null };
      if (row.author === me && row.status === 'preparing')
        return { ok: true, row: (await Core.renew(api, { cid, nid, me, lease })) ?? row };
      if (row.status === 'preparing' && Date.parse(row.claimed_until ?? '') < now()) {
        const upd = rowsOf<StepRow>(
          await api(one(cid, nid) + `&status=eq.preparing&claimed_until=lt.${enc(iso(now()))}`, {
            method: 'PATCH',
            body: { author: me, author_name: name, pack_id: pid, claimed_until: until },
            headers: { Prefer: 'return=representation' },
          }),
        ); // i18n-ignore (REST queries)
        if (upd[0]) return { ok: true, row: upd[0] };
      }
      return { ok: false, row };
    },
    async renew(
      api: CurApi,
      { cid, nid, me, lease = SHARE_LEASE }: { cid: string; nid: string; me: string; lease?: number },
    ): Promise<StepRow | null> {
      const upd = rowsOf<StepRow>(
        await api(one(cid, nid) + `&author=eq.${enc(me)}&status=eq.preparing`, {
          method: 'PATCH',
          body: { claimed_until: iso(now() + lease) },
          headers: { Prefer: 'return=representation' },
        }),
      ); // i18n-ignore (REST queries)
      return upd[0] ?? null;
    },
    /** Give a reservation back (preparing failed / stopped). A prepared step is never released this way. */
    release: (api: CurApi, { cid, nid, me }: { cid: string; nid: string; me: string }): Promise<unknown> =>
      api(one(cid, nid) + `&author=eq.${enc(me)}&status=eq.preparing`, { method: 'DELETE' }), // i18n-ignore (REST queries)
    /** The step is prepared and its pack uploaded → the row says so (my reservation or my earlier version; a new row if
        there is none; an expired reservation of someone else is taken over). → { ok, row } | { ok: false, row } (someone else's) */
    async ready(
      api: CurApi,
      {
        cid,
        nid,
        me,
        name = '',
        packId: pid,
        version = null,
        path,
        meta = {},
      }: { cid: string; nid: string; me: string; name?: string; packId: string; version?: string | null; path: string; meta?: JsonObject },
    ): Promise<{ ok: boolean; row: StepRow | null }> {
      const body = { status: 'ready', author: me, author_name: name, pack_id: pid, version, path, meta, claimed_until: null };
      const mine = rowsOf<StepRow>(
        await api(one(cid, nid) + `&author=eq.${enc(me)}`, { method: 'PATCH', body, headers: { Prefer: 'return=representation' } }),
      ); // i18n-ignore (REST queries)
      if (mine[0]) return { ok: true, row: mine[0] };
      try {
        const ins = rowsOf<StepRow>(
          await api(T.steps, {
            method: 'POST',
            body: [{ curriculum: cid, node_id: nid, ...body }],
            headers: { Prefer: 'return=representation' },
          }),
        );
        if (ins[0]) return { ok: true, row: ins[0] };
      } catch (e) {
        if (!duplicate(e)) throw e;
      }
      const upd = rowsOf<StepRow>(
        await api(one(cid, nid) + `&status=eq.preparing&claimed_until=lt.${enc(iso(now()))}`, {
          method: 'PATCH',
          body,
          headers: { Prefer: 'return=representation' },
        }),
      ); // i18n-ignore (REST queries)
      if (upd[0]) return { ok: true, row: upd[0] };
      return { ok: false, row: await Core.row(api, cid, nid) };
    },
  };
  return Core;
}
export type ShareCore = ReturnType<typeof shareCore>;

/* ======================= in the app ======================= */
/** c.shared of a shared Roadmap (docs/CURRICULUM.md §8). */
interface Shared {
  id?: string;
  role?: string;
  owner?: string | null;
  ownerName?: string;
  public?: boolean;
  version?: number;
  seen?: number;
  at?: string | null;
  hash?: string;
  files?: Record<string, SharedFile>;
  declined?: Record<string, string>;
  incoming?: { version?: number; at?: string; count: number; lines: string[] } | null;
  ended?: boolean;
  [k: string]: unknown;
}
/** A row of noema_curricula_shared. */
interface SharedRow {
  id?: string;
  owner?: string;
  owner_name?: string | null;
  title?: string;
  description?: string | null;
  language?: string | null;
  public?: boolean;
  record?: MapRecord;
  version?: number;
  updated_at?: string;
  published_at?: string;
  meta?: JsonObject & { files?: Record<string, SharedFile> };
  prepared?: number;
}
interface MemberRow {
  curriculum: string;
  email?: string;
  status?: string;
  message?: string | null;
  [k: string]: unknown;
}
/** The owner's newest map, as changes a member may take. */
interface Incoming {
  list: MapChange[];
  record?: MapRecord;
  version?: number | undefined;
  at?: string | undefined;
  files?: Record<string, SharedFile>;
}
const sharedOf = (c: Roadmap | null | undefined): Shared | null => (c?.shared ? c.shared : null);
const remoteAt = (c: Roadmap | null | undefined, nid: string): RemoteView | undefined =>
  (c?.remote as Record<string, RemoteView> | undefined)?.[nid];
const asRec = (c: Roadmap): MapRecord => c;
const asRoadmap = (r: MapRecord): Roadmap => r as unknown as Roadmap;
const filesOfStep = (n: Step | undefined): { fileId?: string; srcId?: string; name?: string; type?: string; size?: number }[] =>
  n?.material?.files ?? [];

export function createShare(deps: ServiceDeps) {
  const rt: Translate = (k, p) => textsOr(deps.texts?.()?.t)(k, p);
  const errW = (e: unknown): string => deps.texts?.()?.err(e) ?? plainErr(e);
  const refuse = refusal(rt);
  const Core = shareCore(() => deps.clock.now(), rt);
  const C = () => deps.curriculum(),
    W = deps.world;
  const CL = () => {
    const c = W.cloud();
    if (!c) throw refuse('dependency.unavailable', 'roadmap.share.needCloud');
    return c;
  };
  const SF = () => W.sourceFiles();
  const api: CurApi = (p, o) => CL().api(p, o);
  const me = (): string | null => W.cloud()?.user()?.id ?? null;
  const cloudOn = (acc: string): boolean => {
    const u = W.cloud()?.user();
    return isCloudAccount(acc, u);
  };
  const myName = (acc: string): string => {
    const u = W.cloud()?.user();
    return W.library().accountName(acc) || u?.user_metadata?.name || (u?.email ?? '').split('@')[0] || '';
  };
  const toast = (m: string, ms?: number): void => {
    W.library().toast(m, ms);
  };
  const nowIso = (): string => new Date(deps.clock.now()).toISOString();
  const listeners = new Set<() => void>();
  const emit = (): void => {
    for (const f of listeners)
      try {
        f();
      } catch (e) {
        W.warn('roadmap.share.listener', e);
      }
  };
  const need = (acc: string): void => {
    if (!cloudOn(acc)) throw refuse('dependency.unavailable', 'roadmap.share.needCloud');
  };
  const save = (acc: string, c: Roadmap): void => {
    C().save(acc, c);
  };
  const logLine = (c: Roadmap, m: string): void => {
    (c.log ??= []).push({ t: deps.clock.now(), m });
  };
  function patchNode(acc: string, cid: string, nid: string, pack: StepPack): Roadmap | null {
    const c = C().get(acc, cid),
      n = c?.nodes[nid];
    if (!c || !n) return null;
    n.pack = { ...(n.pack ?? {}), ...pack };
    save(acc, c);
    return c;
  }
  const stats = (c: Roadmap) => ({
    steps: Object.keys(c.nodes).length,
    files: Object.keys(c.files ?? {}).length,
    chapters: Object.values(c.nodes).reduce((a, n) => a + (n.chapters?.length ?? 0), 0),
  });
  const quiet =
    (where: string) =>
    (e: unknown): null => {
      W.warn(where, e);
      return null;
    };
  const state = { acc: null as string | null, timer: null as TimerHandle | null };

  /* ---------- the owner: share, change, stop ---------- */
  /** Upload the curriculum's material files that are not in the shared bucket yet → the files map (meta.files). */
  async function uploadFiles(
    acc: string,
    c: Roadmap,
    have: Readonly<Record<string, SharedFile>> = {},
    onLog: (m: string) => void = () => undefined,
  ): Promise<Record<string, SharedFile>> {
    const out: Record<string, SharedFile> = { ...have };
    const files = c.files ?? {};
    for (const [fid, f] of Object.entries(files)) {
      const o = out[fid];
      if (o && (!f.sha256 || o.sha256 === f.sha256)) continue;
      const rec = await (SF()?.get(acc, curStore(c.id), fid) ?? Promise.resolve(null)).catch(quiet('roadmap.share.file'));
      if (!rec?.blob) {
        onLog('⚠️ ' + rt('roadmap.share.fileMissing', { name: f.name }));
        continue;
      }
      onLog(`📎 ${f.name ?? ''}…`);
      const path = Core.filePath(c.id, fid, f.name || rec.name);
      const r = await CL().putFile(BUCKET, path, rec.blob, rec.type || f.type || 'application/octet-stream');
      out[fid] = {
        path,
        chunks: r.chunks || 0,
        name: f.name || rec.name || '',
        type: rec.type || f.type || '',
        size: rec.blob.size,
        sha256: f.sha256 || null,
      };
    }
    for (const fid of Object.keys(out)) if (!files[fid]) Reflect.deleteProperty(out, fid); // removed from the map
    return out;
  }

  const Share = {
    core: Core,
    BUCKET,
    LEASE: SHARE_LEASE,
    taken,
    isMember,
    strip,
    merge,
    remoteOf: Core.remoteOf,
    get acc(): string | null {
      return state.acc;
    },
    get timer(): TimerHandle | null {
      return state.timer;
    },
    onChange(f: () => void): () => boolean {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    /** Share one of my curricula (or change how): isPublic, the steps prepared so far, the material files. */
    async publish(
      acc: string,
      cid: string,
      {
        isPublic = false,
        steps = true,
        onLog = () => undefined,
      }: { isPublic?: boolean; steps?: boolean; onLog?: (m: string) => void } = {},
    ): Promise<Roadmap | null> {
      need(acc);
      let c = C().get(acc, cid);
      if (!c) throw refuse('state.not_found', 'roadmap.notFound');
      const sh = sharedOf(c);
      if (isMember(c))
        throw refuse('auth.forbidden', 'roadmap.share.notOwner', { owner: sh?.ownerName ?? '', known: sh?.ownerName ? 'yes' : 'no' });
      if (!Object.keys(c.nodes).length || (!c['imported'] && ['dag', 'audit', 'expand'].includes(c.stage ?? '') && c.status !== 'ready'))
        throw refuse('input.constraint', 'roadmap.share.notReady');
      if (!/^c[a-z0-9]{2,30}$/.test(c.id)) throw refuse('input.constraint', 'roadmap.share.oldId');
      const rec = Core.strip(asRec(c)),
        h = Core.hash(rec),
        at = nowIso();
      onLog('🗺️ ' + rt('roadmap.share.uploading'));
      const base = {
        id: cid,
        owner: me(),
        owner_name: myName(acc),
        title: c.title || c.goal,
        description: c.goal !== c.title ? c.goal : (c['scope'] as string | undefined) || null,
        language: c.language || null,
        public: isPublic,
        record: rec,
      };
      const old = rowsOf<SharedRow>(
        await api(`${T.cur}?select=id,version,meta&id=eq.${enc(cid)}`).catch(quiet('roadmap.share.publish')),
      )[0]; // i18n-ignore (REST queries)
      const meta: JsonObject = { ...(old?.meta ?? {}), counts: stats(c), domain: C().domainOf(c) };
      if (old)
        await api(`${T.cur}?id=eq.${enc(cid)}`, {
          method: 'PATCH',
          body: { ...base, meta, version: (old.version || 1) + 1 },
          headers: { Prefer: 'return=minimal' },
        }); // i18n-ignore (REST queries)
      else await api(T.cur, { method: 'POST', body: [{ ...base, meta, version: 1 }], headers: { Prefer: 'return=minimal' } });
      const files = await uploadFiles(acc, c, old?.meta?.files ?? {}, onLog);
      meta['files'] = files;
      await api(`${T.cur}?id=eq.${enc(cid)}`, { method: 'PATCH', body: { meta }, headers: { Prefer: 'return=minimal' } }); // i18n-ignore (REST queries)
      c = C().get(acc, cid);
      if (!c) throw refuse('state.not_found', 'roadmap.notFound');
      c.shared = {
        id: cid,
        role: 'owner',
        owner: me(),
        ownerName: myName(acc),
        public: isPublic,
        version: (old?.version || 0) + 1,
        at,
        hash: h,
        files,
      };
      logLine(c, '👥 ' + rt('roadmap.share.logShared', { pub: isPublic ? 'yes' : 'no' }));
      save(acc, c);
      emit();
      if (steps)
        for (const [nid, n] of Object.entries(c.nodes))
          if (n.pack?.status === 'ready' && !n.pack.assigned && !(n.pack['author'] && n.pack['author'] !== me())) {
            onLog('⚡ ' + rt('roadmap.share.logStep', { title: n.title }));
            try {
              await Share.contribute(acc, cid, nid);
            } catch (e) {
              onLog('⚠️ ' + rt('roadmap.share.logStepFailed', { title: n.title, error: errW(e) }));
            }
          }
      await Share.refresh(acc, cid).catch(quiet('roadmap.share.refresh'));
      onLog('✅ ' + rt('roadmap.share.shared'));
      return C().get(acc, cid);
    },
    async setPublic(acc: string, cid: string, isPublic: boolean): Promise<void> {
      need(acc);
      await api(`${T.cur}?id=eq.${enc(cid)}`, { method: 'PATCH', body: { public: isPublic }, headers: { Prefer: 'return=minimal' } }); // i18n-ignore (REST queries)
      const c = C().get(acc, cid);
      if (c?.shared) {
        c.shared = { ...c.shared, public: isPublic };
        save(acc, c);
      }
      emit();
    },
    /** The owner's map changed → the shared map (new material files too). Called by itself shortly after every change. */
    async push(acc: string, cid: string): Promise<boolean> {
      const c = C().get(acc, cid),
        sh = sharedOf(c);
      if (!c || sh?.role !== 'owner' || !cloudOn(acc)) return false;
      const rec = Core.strip(asRec(c)),
        h = Core.hash(rec);
      if (h === sh.hash) return false;
      const files = await uploadFiles(acc, c, sh.files ?? {});
      const [row] = rowsOf<SharedRow>(
        await api(`${T.cur}?id=eq.${enc(cid)}`, {
          method: 'PATCH',
          body: {
            record: rec,
            title: c.title || c.goal,
            meta: { counts: stats(c), files, domain: C().domainOf(c) },
            version: (sh.version || 1) + 1,
          },
          headers: { Prefer: 'return=representation' },
        }),
      ); // i18n-ignore (REST queries)
      const cur = C().get(acc, cid);
      if (!cur?.shared) return false;
      if (!row) {
        // the sharing was stopped elsewhere
        cur.shared = null;
        Reflect.set(cur, 'remote', null);
        save(acc, cur);
        emit();
        return false;
      }
      cur.shared = { ...cur.shared, hash: h, version: row.version, at: row.updated_at, files };
      save(acc, cur);
      emit();
      return true;
    },
    /** 🔔 The owner's newest map, as changes I may take → { list, record, version, at } (list empty: nothing new). */
    async incoming(acc: string, cid: string): Promise<Incoming> {
      const c = C().get(acc, cid),
        sh = sharedOf(c);
      if (!c || sh?.role !== 'member' || sh.ended) return { list: [] };
      const full = rowsOf<SharedRow>(await api(`${T.cur}?select=record,version,updated_at,meta&id=eq.${enc(cid)}`))[0]; // i18n-ignore (REST queries)
      if (!full?.record) return { list: [] };
      return {
        list: Core.changes(asRec(c), full.record, sh.declined ?? {}),
        record: full.record,
        version: full.version,
        at: full.updated_at,
        files: full.meta?.files ?? {},
      };
    },
    /** Take some of the owner's changes (keys from Share.incoming; [] = keep my copy). The others are not offered again until they change. */
    async takeChanges(acc: string, cid: string, keys: readonly string[], inc0?: Incoming): Promise<Roadmap | null> {
      const inc = inc0 ?? (await Share.incoming(acc, cid));
      const cur = C().get(acc, cid),
        sh = sharedOf(cur);
      if (!cur || !sh || !inc.record) return cur;
      const { c: r, declined } = Core.take(asRec(cur), inc.record, keys, inc.list);
      const c = asRoadmap(r);
      const dec = { ...(sh.declined ?? {}) };
      for (const k of keys) Reflect.deleteProperty(dec, k);
      Object.assign(dec, declined);
      c.shared = {
        ...sh,
        version: inc.version,
        seen: inc.version,
        at: inc.at,
        files: inc.files ?? sh.files ?? {},
        incoming: null,
        declined: dec,
      };
      c['autoApprove'] = true;
      const owner = { owner: sh.ownerName ?? '', known: sh.ownerName ? 'yes' : 'no' };
      logLine(
        c,
        '👥 ' +
          (keys.length
            ? rt('roadmap.share.logTook', { took: keys.length, n: inc.list.length, ...owner })
            : rt('roadmap.share.logKept', owner)),
      );
      save(acc, c);
      emit();
      return C().get(acc, cid);
    },
    /** Keep the version of a prepared step I have (its author made a new one) — until they make another. */
    keepStep(acc: string, cid: string, nid: string): void {
      const c = C().get(acc, cid),
        x = remoteAt(c, nid),
        n = c?.nodes[nid];
      if (!c || !n?.pack) return;
      n.pack = { ...n.pack, stale: false, keptAt: x?.at ?? null };
      save(acc, c);
      emit();
    },
    /** 🔔 What waits for me in my shared curricula: the owner's changes, new versions of prepared steps I have. */
    updates(acc: string): JsonObject[] {
      const out: JsonObject[] = [];
      for (const c of C().list(acc)) {
        const sh = sharedOf(c);
        if (!sh || sh.ended) continue;
        const t = c.title || c.goal;
        if (sh.incoming)
          out.push({
            id: 'curup:' + c.id,
            kind: 'curupdate',
            curriculum: c.id,
            title: t,
            from_name: sh.ownerName ?? '',
            count: sh.incoming.count,
            lines: sh.incoming.lines,
          });
        for (const [nid, n] of Object.entries(c.nodes))
          if (n.pack?.['stale'])
            out.push({
              id: `stepup:${c.id}:${nid}`,
              kind: 'stepupdate',
              curriculum: c.id,
              node: nid,
              title: n.title,
              curTitle: t,
              from_name: n.pack.by ?? '',
            });
      }
      return out;
    },
    /** Stop sharing: the members keep their copies (and the steps they downloaded); the shared steps and files go. */
    async unpublish(acc: string, cid: string): Promise<void> {
      need(acc);
      const rows = rowsOf<StepRow>(await Core.rows(api, cid).catch(quiet('roadmap.share.unpublish')));
      const row = rowsOf<SharedRow>(await api(`${T.cur}?select=meta&id=eq.${enc(cid)}`).catch(quiet('roadmap.share.unpublish')))[0]; // i18n-ignore (REST queries)
      const paths: string[] = [];
      for (const r of rows) {
        const m = r.meta ?? {};
        if (r.path) paths.push(...CL().partPaths(r.path, Number(m['chunks']) || 0));
        paths.push(...((m['filePaths'] as string[] | undefined) ?? []));
      }
      for (const f of Object.values(row?.meta?.files ?? {})) paths.push(...CL().partPaths(f.path, f.chunks || 0));
      for (let i = 0; i < paths.length; i += 100)
        await CL()
          .deleteObjects(BUCKET, paths.slice(i, i + 100))
          .catch(quiet('roadmap.share.unpublish'));
      await api(`${T.cur}?id=eq.${enc(cid)}`, { method: 'DELETE' }); // i18n-ignore (REST queries)
      const c = C().get(acc, cid);
      if (c) {
        c.shared = null;
        Reflect.set(c, 'remote', null);
        logLine(c, '👥 ' + rt('roadmap.share.logStopped'));
        save(acc, c);
      }
      emit();
    },
    async invite(acc: string, cid: string, email: string, message = ''): Promise<void> {
      need(acc);
      const to = (email || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) throw refuse('share.invalid_email', 'roadmap.share.badEmail');
      if (to === (CL().user()?.email ?? '').toLowerCase()) throw refuse('share.own_email', 'roadmap.share.ownEmail');
      const old = rowsOf<MemberRow>(
        await api(`${T.mem}?select=status&curriculum=eq.${enc(cid)}&email=eq.${enc(to)}`).catch(quiet('roadmap.share.invite')),
      )[0]; // i18n-ignore (REST queries)
      if (old?.status === 'joined') throw refuse('input.constraint', 'roadmap.share.alreadyIn', { email: to });
      if (old) await api(`${T.mem}?curriculum=eq.${enc(cid)}&email=eq.${enc(to)}`, { method: 'DELETE' }); // invited again (after a “no”, leaving or removal) · i18n-ignore (REST queries)
      await api(T.mem, {
        method: 'POST',
        body: [{ curriculum: cid, email: to, message: message || null, status: 'pending', invited_by: me() }],
        headers: { Prefer: 'return=minimal' },
      });
      emit();
    },
    members: async (cid: string): Promise<MemberRow[]> =>
      rowsOf<MemberRow>(await api(`${T.mem}?select=*&curriculum=eq.${enc(cid)}&order=created_at.asc`)), // i18n-ignore (REST queries)
    async removeMember(cid: string, email: string, { pending = false }: { pending?: boolean } = {}): Promise<void> {
      if (pending)
        await api(`${T.mem}?curriculum=eq.${enc(cid)}&email=eq.${enc(email)}`, { method: 'DELETE' }); // i18n-ignore (REST queries)
      else
        await api(`${T.mem}?curriculum=eq.${enc(cid)}&email=eq.${enc(email)}`, {
          method: 'PATCH',
          body: { status: 'revoked' },
          headers: { Prefer: 'return=minimal' },
        }); // i18n-ignore (REST queries)
      emit();
    },
    /** The owner removes a step someone prepared (it can be prepared again). */
    async removeStep(acc: string, cid: string, nid: string): Promise<void> {
      const r = await Core.row(api, cid, nid);
      if (!r) return;
      const m = r.meta ?? {};
      const paths = [
        ...(r.path ? CL().partPaths(r.path, Number(m['chunks']) || 0) : []),
        ...((m['filePaths'] as string[] | undefined) ?? []),
      ];
      if (paths.length) await CL().deleteObjects(BUCKET, paths).catch(quiet('roadmap.share.removeStep'));
      await api(one(cid, nid), { method: 'DELETE' });
      await Share.refresh(acc, cid);
    },

    /* ---------- everybody: what is there, join, leave ---------- */
    /** 🌍 Public curricula (also for signed-out visitors), with how many steps are prepared. */
    async explore(): Promise<SharedRow[]> {
      const auth = !!W.cloud()?.user();
      const list = rowsOf<SharedRow>(
        await api(
          `${T.cur}?select=id,owner,owner_name,title,description,language,meta,version,updated_at,published_at&public=eq.true&order=updated_at.desc&limit=200`,
          { auth },
        ),
      ); // i18n-ignore (REST queries)
      if (list.length) {
        const st = rowsOf<{ curriculum?: string }>(
          await api(`${T.steps}?select=curriculum,status&status=eq.ready&curriculum=in.(${list.map(x => enc(x.id ?? '')).join(',')})`, {
            auth,
          }).catch(quiet('roadmap.share.explore')),
        ); // i18n-ignore (REST queries)
        for (const x of list) x.prepared = st.filter(s => s.curriculum === x.id).length;
      }
      return list;
    },
    /** Invitations waiting for me → [{ curriculum, title, owner_name, message, meta, … }] */
    async invites(): Promise<JsonObject[]> {
      const em = (W.cloud()?.user()?.email ?? '').toLowerCase();
      if (!em) return [];
      const inv = rowsOf<MemberRow>(await api(`${T.mem}?select=*&email=eq.${enc(em)}&status=eq.pending`)); // i18n-ignore (REST queries)
      if (!inv.length) return [];
      const curs = rowsOf<SharedRow>(
        await api(
          `${T.cur}?select=id,owner,owner_name,title,description,language,meta,updated_at&id=in.(${inv.map(x => enc(x.curriculum)).join(',')})`,
        ),
      ); // i18n-ignore (REST queries)
      return inv
        .map(i => {
          const c = curs.find(x => x.id === i.curriculum);
          return c
            ? {
                ...i,
                title: c.title,
                owner_name: c.owner_name,
                owner: c.owner,
                description: c.description,
                language: c.language,
                meta: c.meta ?? {},
              }
            : null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
    },
    /** Join (an invitation, or a public curriculum) → this person's copy of the map; their progress is their own.
        viaRoom: shared in a conversation or study group (docs/SOCIAL.md). */
    async join(acc: string, cid: string, { viaRoom = false }: { viaRoom?: boolean } = {}): Promise<Roadmap | null> {
      need(acc);
      const row = rowsOf<SharedRow>(await api(`${T.cur}?select=*&id=eq.${enc(cid)}`))[0]; // i18n-ignore (REST queries)
      if (!row) throw refuse('state.not_found', 'roadmap.share.gone');
      if (row.owner === me()) throw refuse('input.constraint', 'roadmap.share.own');
      const em = (CL().user()?.email ?? '').toLowerCase(),
        body = { status: 'joined', user_id: me(), name: myName(acc), responded_at: nowIso() };
      const upd = rowsOf<MemberRow>(
        await api(`${T.mem}?curriculum=eq.${enc(cid)}&email=eq.${enc(em)}`, {
          method: 'PATCH',
          body,
          headers: { Prefer: 'return=representation' },
        }).catch((e: unknown) => {
          throw /row-level|403|permission/i.test(plainErr(e)) ? refuse('auth.forbidden', 'roadmap.share.cannotJoin') : e;
        }),
      ); // i18n-ignore (REST queries)
      if (!upd.length) {
        if (!row.public && !viaRoom) throw refuse('auth.forbidden', 'roadmap.share.inviteOnly');
        await api(T.mem, { method: 'POST', body: [{ curriculum: cid, email: em, ...body }], headers: { Prefer: 'return=minimal' } }).catch(
          (e: unknown) => {
            throw duplicate(e) || /row-level|403/i.test(plainErr(e)) ? refuse('auth.forbidden', 'roadmap.share.removed') : e;
          },
        );
      }
      const local = C().get(acc, cid);
      const provider = local?.provider || (W.llm().pick(acc, 'auto') ? 'auto' : 'claudeapp');
      const base: MapRecord = local
        ? asRec(local)
        : {
            prefetch: 0,
            nodeBudget: 8,
            provider,
            model: '',
            autoApprove: true,
            log: [],
            usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          };
      const c = asRoadmap(Core.merge(base, row.record ?? {}));
      Object.assign(c, {
        format: 'noema.curriculum/v1',
        id: cid,
        status: c.status === 'waiting' ? 'ready' : c.status || 'ready',
        autoApprove: true,
        shared: {
          id: cid,
          role: 'member',
          owner: row.owner,
          ownerName: row.owner_name || '',
          public: !!row.public,
          version: row.version,
          at: row.updated_at,
          files: row.meta?.files ?? {},
        },
      });
      logLine(c, '👥 ' + rt('roadmap.share.logJoined', { owner: row.owner_name || '', known: row.owner_name ? 'yes' : 'no' }));
      save(acc, c);
      emit();
      await Share.refresh(acc, cid).catch(quiet('roadmap.share.join'));
      return C().get(acc, cid);
    },
    async decline(cid: string): Promise<void> {
      const em = (CL().user()?.email ?? '').toLowerCase();
      await api(`${T.mem}?curriculum=eq.${enc(cid)}&email=eq.${enc(em)}`, {
        method: 'PATCH',
        body: { status: 'rejected', user_id: me(), responded_at: nowIso() },
        headers: { Prefer: 'return=minimal' },
      }); // i18n-ignore (REST queries)
      emit();
    },
    /** Leave a curriculum someone shared: my copy of the map goes, the steps I studied stay in my subjects (with my progress). */
    async leave(acc: string, cid: string): Promise<void> {
      if (cloudOn(acc)) {
        const em = (CL().user()?.email ?? '').toLowerCase();
        await api(`${T.mem}?curriculum=eq.${enc(cid)}&email=eq.${enc(em)}`, {
          method: 'PATCH',
          body: { status: 'left', user_id: me() },
          headers: { Prefer: 'return=minimal' },
        }).catch(quiet('roadmap.share.leave')); // i18n-ignore (REST queries)
      }
      C().remove(acc, cid);
      emit();
    },

    /* ---------- keeping a copy up to date ---------- */
    /** The newest shared map (for members) and who prepared / is preparing which step (everybody) → saved when it changed. */
    async refresh(acc: string, cid: string): Promise<Roadmap | null> {
      let c = C().get(acc, cid);
      if (!c?.shared || sharedOf(c)?.ended || !cloudOn(acc)) return c;
      const head = rowsOf<SharedRow>(await api(`${T.cur}?select=id,owner_name,public,version,updated_at,title,meta&id=eq.${enc(cid)}`))[0]; // i18n-ignore (REST queries)
      if (!head) {
        // no longer shared (stopped, or I was removed): my copy stays, as my own curriculum
        c = C().get(acc, cid);
        if (!c) return null;
        const sh = sharedOf(c);
        if (sh?.role === 'member') {
          c.shared = { ...sh, ended: true };
          logLine(c, '👥 ' + rt('roadmap.share.logEnded'));
        } else c.shared = null;
        Reflect.set(c, 'remote', null);
        save(acc, c);
        emit();
        return c;
      }
      const newer = (x: Roadmap): boolean => {
        const sh = sharedOf(x);
        return sh?.role === 'member' && head.version !== (sh.seen || sh.version);
      };
      const full = newer(c) ? rowsOf<SharedRow>(await api(`${T.cur}?select=record,version,updated_at,meta&id=eq.${enc(cid)}`))[0] : null; // i18n-ignore (REST queries)
      const rows = rowsOf<StepRow>(await Core.rows(api, cid));
      c = C().get(acc, cid);
      if (!c?.shared || sharedOf(c)?.ended) return c; // every await is done: from here on the newest copy (an edit made meanwhile — a subject attached, a plan — stays)
      const before = JSON.stringify([c.shared, c.remote, c.nodes]);
      if (full?.record && newer(c)) {
        // 🔔 the owner changed the map: nothing changes here until I take it
        const sh = sharedOf(c) ?? {};
        const list = Core.changes(asRec(c), full.record, sh.declined ?? {});
        if (list.length)
          c.shared = {
            ...sh,
            seen: full.version,
            files: full.meta?.files ?? {},
            incoming: { version: full.version, at: full.updated_at, count: list.length, lines: list.slice(0, 3).map(x => x.text) },
          };
        else {
          // nothing I would see
          c = asRoadmap(Core.take(asRec(c), full.record).c);
          c.shared = {
            ...(sharedOf(c) ?? {}),
            version: full.version,
            seen: full.version,
            at: full.updated_at,
            files: full.meta?.files ?? {},
            incoming: null,
          };
          c['autoApprove'] = true;
        }
      }
      const sh = sharedOf(c) ?? {};
      const ownerName = head.owner_name || sh.ownerName;
      c.shared = { ...sh, ...(ownerName !== undefined ? { ownerName } : {}), public: !!head.public };
      const remote = Core.remoteOf(rows, me());
      Reflect.set(c, 'remote', remote);
      for (const [nid, n] of Object.entries(c.nodes)) {
        const x = remote[nid];
        if (n.pack?.status === 'app' && Core.taken(c, nid)) n.pack = { ...n.pack, status: null, queuedAt: null }; // someone else has it: out of my Claude app's queue
        const p = n.pack;
        if (
          p?.status === 'ready' &&
          x?.status === 'ready' &&
          p['shared'] &&
          x.author === p['author'] &&
          x.at &&
          p['sharedAt'] &&
          x.at > asText(p['sharedAt']) &&
          x.at !== p['keptAt'] &&
          !x.mine
        )
          n.pack = { ...p, stale: true }; // its author replaced it: 🔔, it waits for me
      }
      if (JSON.stringify([c.shared, c.remote, c.nodes]) !== before) {
        save(acc, c);
        emit();
      }
      return c;
    },
    async refreshAll(acc: string): Promise<void> {
      for (const c0 of C().list(acc)) {
        if (!c0.shared || sharedOf(c0)?.ended) continue;
        const c = await Share.refresh(acc, c0.id).catch(quiet('roadmap.share.refreshAll'));
        for (const [nid, n] of Object.entries(c?.nodes ?? {}))
          if (c && n.pack?.status === 'ready' && n.pack['shareError']) {
            // sharing a step failed earlier: again
            const r = await Share.contribute(acc, c.id, nid).catch((e: unknown) => ({ error: plainErr(e) }));
            if (!('error' in r)) patchNode(acc, c.id, nid, { shareError: null });
          }
      }
    },

    /* ---------- a step: reserve, publish, get ---------- */
    /** Before preparing a step of a shared curriculum: reserve it → true, or false when somebody else has it. */
    async claim(acc: string, c: Roadmap | null | undefined, nid: string): Promise<boolean> {
      if (!c?.shared || sharedOf(c)?.ended) return true;
      if (!cloudOn(acc)) return false;
      let r: { ok: boolean };
      try {
        r = await Core.claim(api, { cid: c.id, nid, me: me() ?? '', name: myName(acc), packId: packId(c, nid) });
      } catch (e) {
        W.warn('roadmap.share.claim', e);
        const m = plainErr(e);
        toast(/row-level|403|permission/i.test(m) ? '👥 ' + rt('roadmap.share.cannotPrepare') : '⚠️ ' + m, 6000);
        r = { ok: false };
      }
      if (!r.ok) await Share.refresh(acc, c.id).catch(quiet('roadmap.share.claim'));
      return r.ok;
    },
    renew: (acc: string, c: Roadmap | null | undefined, nid: string): Promise<StepRow | null> | null =>
      c?.shared && !sharedOf(c)?.ended && cloudOn(acc)
        ? Core.renew(api, { cid: c.id, nid, me: me() ?? '' }).catch(quiet('roadmap.share.renew'))
        : null,
    release: (acc: string, c: Roadmap | null | undefined, nid: string): Promise<unknown> | null =>
      c?.shared && !sharedOf(c)?.ended && cloudOn(acc)
        ? Core.release(api, { cid: c.id, nid, me: me() ?? '' }).catch(quiet('roadmap.share.release'))
        : null,
    /** A step I prepared (here, in my Claude app, or imported) → everybody gets it. → { ok } | { taken: row } */
    async contribute(acc: string, cid: string, nid: string): Promise<{ ok: boolean } | { taken: StepRow | null }> {
      let c = C().get(acc, cid);
      const n = c?.nodes[nid];
      if (!c?.shared || sharedOf(c)?.ended || !n || n.pack?.status !== 'ready' || n.pack.assigned || !cloudOn(acc)) return { ok: false }; // 📦 a subject of my own on the step is never shared
      const pid = packId(c, nid),
        uid = me() ?? '';
      const cur = await Core.row(api, cid, nid);
      if (cur && cur.author !== uid && (cur.status === 'ready' || Date.parse(cur.claimed_until ?? '') > deps.clock.now())) {
        // somebody else's: I keep my own version, theirs is the shared one
        patchNode(acc, cid, nid, { own: true });
        await Share.refresh(acc, cid).catch(quiet('roadmap.share.contribute'));
        return { taken: cur };
      }
      const L = W.library();
      const raw = await L.getPackById(acc, pid);
      if (!raw) throw refuse('state.not_found', 'roadmap.share.notPrepared');
      const pack = await L.inlineTranslations(acc, raw); // the shared copy carries its translations (docs/i18n.md §10)
      const store = curStore(cid),
        S = SF(),
        ix = S ? S.index(acc, pid) : {};
      const files: ShareFile[] = []; // its own source files (the curriculum's material travels once, with the map)
      if (S) {
        for (const [src, m] of Object.entries(ix)) {
          if (m.ref?.subj === store || S.shareable(src) === false) continue; // not the learner's own media (docs/MULTIMEDIA.md §6)
          const rec = await S.get(acc, pid, src).catch(quiet('roadmap.share.contribute'));
          if (rec?.blob) files.push({ srcId: src, blob: rec.blob, name: rec.name || m.name || '', type: rec.type || m.type || '' });
        }
        files.push(...(await S.activityFilesForSharing(acc, pack)).files); // h5p@1: the items' .h5p files (the activity itself; attachShared keeps them)
      }
      const up = files.length
        ? await CL().uploadShareFiles(BUCKET, f => `${cid}/steps/${uid}/${nid}/src-${f.safe}.${f.ext}`, files)
        : { map: {}, paths: [] };
      const out: JsonObject = { ...pack, sharedFiles: up.map };
      Reflect.deleteProperty(out, '_sharedFiles');
      const path = Core.stepPath(cid, uid, nid);
      const w = await CL().putFile(BUCKET, path, new Blob([JSON.stringify(out)], { type: 'application/json' }), 'application/json');
      const counts = pack['counts'] ?? { chapters: Array.isArray(pack['chapters']) ? pack['chapters'].length : 0 };
      const old = cur && cur.author === uid ? cur : null;
      const r = await Core.ready(api, {
        cid,
        nid,
        me: uid,
        name: myName(acc),
        packId: pid,
        version: (pack['version'] as string | undefined) || null,
        path,
        meta: { chunks: w.chunks || 0, counts, sharedFiles: up.map, filePaths: up.paths, sourceFiles: files.filter(f => !f.act).length },
      });
      if (!r.ok) {
        // taken a moment earlier by somebody else
        await CL()
          .deleteObjects(BUCKET, [...CL().partPaths(path, w.chunks || 0), ...up.paths])
          .catch(quiet('roadmap.share.contribute'));
        patchNode(acc, cid, nid, { own: true });
        await Share.refresh(acc, cid).catch(quiet('roadmap.share.contribute'));
        return { taken: r.row };
      }
      const oldPaths = (old?.meta?.['filePaths'] as string[] | undefined) ?? [];
      if (oldPaths.length) {
        const stale = oldPaths.filter(x => !up.paths.includes(x));
        if (stale.length) await CL().deleteObjects(BUCKET, stale).catch(quiet('roadmap.share.contribute'));
      }
      patchNode(acc, cid, nid, { shared: true, author: uid, by: myName(acc), sharedAt: r.row?.updated_at, own: false, stale: false });
      c = C().get(acc, cid);
      if (c) {
        Reflect.set(c, 'remote', { ...((c.remote ?? {}) as JsonObject), ...Core.remoteOf(r.row ? [r.row] : [], uid) });
        save(acc, c);
      }
      emit();
      return { ok: true };
    },
    /** The curriculum's material file → this device / my account (members need it to prepare a step from it). */
    async ensureFile(acc: string, c: Roadmap, fid: string): Promise<boolean> {
      const store = curStore(c.id),
        S = SF();
      if (!S) return false;
      if (S.index(acc, store)[fid]) return true;
      const f = sharedOf(c)?.files?.[fid];
      if (!f) return false;
      const blob = await CL().getFile(BUCKET, f.path, f.chunks || 0, { type: f.type ?? '' });
      await S.put(acc, store, fid, W.page().file(blob, f.name || fid, f.type || blob.type || ''), { name: f.name ?? fid });
      return true;
    },
    async ensureNodeFiles(acc: string, c: Roadmap, nid: string): Promise<void> {
      if (!isMember(c)) return;
      for (const f of filesOfStep(c.nodes[nid])) if (f.fileId) await Share.ensureFile(acc, c, f.fileId).catch(quiet('roadmap.share.file'));
    },
    /** Somebody prepared this step: get it into my account (the same subject id for everybody) and study it. */
    download(acc: string, cid: string, nid: string): Promise<string> {
      const k = cid + '/' + nid,
        running = getting.get(k);
      if (running) return running;
      const job = (async (): Promise<string> => {
        const c = await Share.refresh(acc, cid);
        const x = remoteAt(c, nid);
        if (c?.nodes[nid]?.pack?.assigned) throw refuse('input.constraint', 'roadmap.share.ownSubject');
        if (!c || x?.status !== 'ready' || !x.path) throw refuse('state.not_found', 'roadmap.share.notPrepared');
        const pid = packId(c, nid);
        const blob = await CL().getFile(BUCKET, x.path, Number(x.meta['chunks']) || 0, { type: 'application/json' });
        const pack = JSON.parse(await blob.text()) as JsonObject & {
          subject: JsonObject;
          chapters: { sections?: { id: string }[]; exercises?: unknown[] }[];
        };
        const shared = (pack['sharedFiles'] ?? x.meta['sharedFiles'] ?? {}) as JsonObject;
        pack.subject['id'] = pid;
        pack['curriculum'] = { id: cid, node: nid };
        await W.library().importPack(acc, pack, { curriculum: cid, node: nid, curTitle: c.title, sharedBy: x.by || '', via: 'shared' });
        const S = SF();
        if (S && Object.keys(shared).length)
          await S.attachShared(acc, { ...pack, sharedFiles: shared }, BUCKET).catch(quiet('roadmap.share.files'));
        // the curriculum's material: one copy for every step that uses it
        const n = C().get(acc, cid)?.nodes[nid];
        const sources = (pack['sources'] as { sources?: { id: string }[] } | undefined)?.sources ?? [];
        for (const f of filesOfStep(n)) {
          if (!S || !f.fileId || !f.srcId || !sources.some(s => s.id === f.srcId) || S.index(acc, pid)[f.srcId]) continue;
          if (await Share.ensureFile(acc, c, f.fileId).catch(() => false /* not there: the step opens without it */))
            S.link(
              acc,
              pid,
              f.srcId,
              { subj: curStore(cid), src: f.fileId },
              { name: f.name ?? '', type: f.type ?? '', size: f.size ?? 0 },
            );
        }
        const secs = pack.chapters.flatMap(ch => (ch.sections ?? []).map(s => s.id)),
          exN = pack.chapters.reduce((a, ch) => a + (ch.exercises ?? []).length, 0);
        patchNode(acc, cid, nid, {
          id: pid,
          status: 'ready',
          version: (pack['version'] as string | undefined) || null,
          sections: secs,
          exercises: exN,
          chapters: pack.chapters.length,
          generatedAt: x.at,
          error: null,
          shared: true,
          author: x.author,
          by: x.by,
          sharedAt: x.at,
          stale: false,
          own: false,
        });
        emit();
        return pid;
      })();
      getting.set(k, job);
      job.finally(() => getting.delete(k)).catch(() => undefined /* the caller of download() hears the failure */);
      return job;
    },
    /** Get the next prepared steps ahead (in study order), so they open at once. */
    async prefetch(acc: string, cid: string, n = 2): Promise<void> {
      const c = C().get(acc, cid);
      if (!c?.remote) return;
      const want = C()
        .nextUp(acc, c)
        .filter(id => remoteAt(c, id)?.status === 'ready' && c.nodes[id]?.pack?.status !== 'ready' && !c.nodes[id]?.pack?.['own'])
        .slice(0, n); // a new version of one I have waits for me (🔔)
      for (const id of want) await Share.download(acc, cid, id).catch(quiet('roadmap.share.prefetch'));
    },

    /* ---------- by itself: the owner's changes go out, everybody's view comes in ---------- */
    start(acc: string): void {
      if (state.acc === acc) return;
      stop(); // the previous account's listeners, interval and pending pushes
      if (!cloudOn(acc)) return;
      state.acc = acc;
      const P = W.page(),
        T = deps.clock;
      const offChange = C().onChange((a, c) => {
        if (a !== acc || sharedOf(c)?.role !== 'owner') return;
        const t = pushT.get(c.id);
        if (t !== undefined) T.clearTimeout(t);
        pushT.set(
          c.id,
          T.setTimeout(() => {
            pushT.delete(c.id);
            Share.push(acc, c.id).catch(quiet('roadmap.share.push'));
          }, 2500),
        );
      });
      const tick = (): void => {
        if (P.visible()) Share.refreshAll(acc).catch(quiet('roadmap.share.refreshAll'));
      };
      const offVisible = P.onVisible(tick);
      const timer = T.setInterval(tick, 60000);
      state.timer = timer;
      offs = [
        () => {
          offChange();
        },
        offVisible,
        () => {
          T.clearInterval(timer);
        },
      ];
      tick();
    },
  };
  const getting = new Map<string, Promise<string>>();
  const pushT = new Map<string, TimerHandle>();
  /** what start() listens to for its account: let go when the account changes */
  let offs: (() => void)[] = [];
  function stop(): void {
    for (const off of offs) off();
    offs = [];
    for (const t of pushT.values()) deps.clock.clearTimeout(t);
    pushT.clear();
    state.acc = null;
    state.timer = null;
  }
  return Share;
}
export type ShareService = ReturnType<typeof createShare>;

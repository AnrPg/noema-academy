/* noema-academy — 👥 shared curricula, the operations that run when the learner asks (docs/CURRICULUM.md §8): the owner shares,
   changes how, stops, invites and removes members and steps; anybody looks at the public ones, reads their invitations,
   joins or declines. createShare (share.ts) hands them its kit — the same helpers as its own operations — so the app can
   load them with build/roadmap-services.js, off the start path (review L-2); the connector's and the node suites' services
   have them at once. Errors are thrown, with readable text (window.NoemaCurShare's API). */
import type { CurApi, JsonObject } from '../../../ports/roadmap-world.ts';
import type { Roadmap, SharedFile } from '../domain/model.ts';
import { BUCKET, TABLES as T, duplicate, isMember, type MapRecord, type StepRow } from '../domain/share.ts';
import type { Translate, TextParams } from '../domain/texts.ts';
import type { ErrorCode, NoemaError } from '../../../kernel/errors.ts';
import { plainErr } from './services.ts';
import type { ShareCore } from './share.ts';
import { asRec, asRoadmap, enc, one, rowsOf, sharedOf, type MemberRow, type SharedRow } from './share-rows.ts';
import type { RoadmapWorld } from '../../../ports/roadmap-world.ts';
import type { CurriculumApi } from './curriculum-api.ts';

/** What the operations use of createShare: its helpers, read at the call. */
export interface ShareKit {
  Core: ShareCore;
  C: () => CurriculumApi;
  W: RoadmapWorld;
  CL: () => NonNullable<ReturnType<RoadmapWorld['cloud']>>;
  api: CurApi;
  rt: Translate;
  refuse: (code: ErrorCode, key: string, params?: TextParams) => NoemaError;
  errW: (e: unknown) => string;
  quiet: (where: string) => (e: unknown) => null;
  me: () => string | null;
  myName: (acc: string) => string;
  need: (acc: string) => void;
  save: (acc: string, c: Roadmap) => void;
  emit: () => void;
  logLine: (c: Roadmap, m: string) => void;
  nowIso: () => string;
  stats: (c: Roadmap) => { steps: number; files: number; chapters: number };
  uploadFiles: (
    acc: string,
    c: Roadmap,
    have?: Readonly<Record<string, SharedFile>>,
    onLog?: (m: string) => void,
  ) => Promise<Record<string, SharedFile>>;
  contribute: (acc: string, cid: string, nid: string) => Promise<unknown>;
  refresh: (acc: string, cid: string) => Promise<Roadmap | null>;
}

export function shareOwnerOps(k: ShareKit) {
  const { Core, C, W, CL, api, rt, refuse, errW, quiet, me, myName, need, save, emit, logLine, nowIso, stats, uploadFiles } = k;
  return {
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
              await k.contribute(acc, cid, nid);
            } catch (e) {
              onLog('⚠️ ' + rt('roadmap.share.logStepFailed', { title: n.title, error: errW(e) }));
            }
          }
      await k.refresh(acc, cid).catch(quiet('roadmap.share.refresh'));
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
      await k.refresh(acc, cid);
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
      await k.refresh(acc, cid).catch(quiet('roadmap.share.join'));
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
  };
}
export type ShareOwnerOps = ReturnType<typeof shareOwnerOps>;

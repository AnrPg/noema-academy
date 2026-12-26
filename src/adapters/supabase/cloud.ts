/**
 * The Cloud port and the sync's entry tables and conversations over Supabase (GoTrue, PostgREST, Storage): the tables and
 * columns of cloud/supabase.sql stop here (docs/adr/006). Every row is owned by the signed-in user and protected by
 * row-level security; the page only ever holds the project's publishable key.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, OK_VOID, type AsyncResult, type Result } from '../../kernel/result.ts';
import type {
  CloudObject,
  CloudRecord,
  CloudServer,
  CloudSnapshotInfo,
  CloudUser,
  ConversationServer,
  Entry,
  EntryTable,
  EntryTableServer,
  SyncConversation,
} from '../../ports/cloud.ts';
import type { Json } from '../../ports/common.ts';
import type { SendOptions } from '../../ports/remote.ts';
import type { Answer, CallOptions, StoredSession, SupabaseClient } from './client.ts';
import { failedAnswer, networkError, notSignedIn } from './errors.ts';

const enc = encodeURIComponent;
const objectPath = (path: string): string => path.split('/').map(enc).join('/');
const MINIMAL = { Prefer: 'return=minimal' } as const;
const MERGE = { Prefer: 'resolution=merge-duplicates,return=minimal' } as const;
const REPRESENTATION = { Prefer: 'return=representation' } as const;
/** Rows asked for at a time (PostgREST's usual max-rows). */
const PAGE = 1000;

type Row = Record<string, unknown>;
const rowsOf = (body: unknown): Row[] => (Array.isArray(body) ? (body as Row[]) : []);
const str = (x: unknown): string => (typeof x === 'string' ? x : x == null ? '' : JSON.stringify(x));

/** The stored session's user → the port's user. */
const userOf = (s: StoredSession): CloudUser =>
  Object.freeze({ id: s.user.id, email: s.user.email, metadata: { ...(s.user.user_metadata ?? {}) } as { readonly [k: string]: Json } });

/** The entry tables' tables and columns (cloud/supabase.sql §17). */
const ENTRY: { readonly [t in EntryTable]: { readonly path: string; readonly a: string; readonly b: string | null } } = {
  source_files: { path: 'noema_source_files', a: 'subject_id', b: 'source_id' },
  bridges: { path: 'noema_bridges', a: 'pack_id', b: 'pair' },
  bookmarks: { path: 'noema_bookmarks', a: 'bookmark_id', b: null },
  user_media: { path: 'noema_user_media', a: 'subject_id', b: 'media_id' },
};

export interface SupabaseCloud {
  readonly cloud: CloudServer;
  readonly tables: EntryTableServer;
  readonly conversations: ConversationServer;
}

export function supabaseCloud(client: SupabaseClient, fetchPublic: (url: string) => Promise<Response>): SupabaseCloud {
  const uid = (): string | null => client.session()?.user.id ?? null;
  const call = (path: string, o: CallOptions = {}): AsyncResult<Answer> => client.call(path, o);
  const body = async (path: string, o: CallOptions = {}): AsyncResult<unknown> => {
    const r = await call(path, o);
    return r.ok ? ok(r.value.body) : r;
  };
  const rows = async (path: string, o: CallOptions = {}): AsyncResult<Row[]> => {
    const r = await body(path, o);
    return r.ok ? ok(rowsOf(r.value)) : r;
  };
  const done = async (path: string, o: CallOptions): AsyncResult<void> => {
    const r = await call(path, o);
    return r.ok ? OK_VOID : r;
  };
  const me = (): Result<string> => {
    const u = uid();
    return u ? ok(u) : err(notSignedIn());
  };
  const signedIn = (answer: unknown): Result<CloudUser> => {
    const s = client.setSession(answer, 'signed_in');
    return s ? ok(userOf(s)) : err(notSignedIn());
  };
  const blobOf = async (r: Answer): AsyncResult<Blob> => {
    try {
      return ok(await r.response.blob());
    } catch (e) {
      return err(
        new NoemaError('cloud.network', 'the file could not be read: ' + (e instanceof Error ? e.message : 'unknown'), { cause: e }),
      );
    }
  };
  const record = (r: Row): CloudRecord => r as CloudRecord;

  const objects: CloudServer['objects'] = {
    put: (bucket, path, b, contentType) =>
      done(`/storage/v1/object/${bucket}/${objectPath(path)}`, {
        method: 'POST',
        body: b,
        headers: { 'Content-Type': contentType || 'application/octet-stream', 'x-upsert': 'true' },
      }),
    async get(bucket, path, o = {}) {
      if (o.public) {
        const url = objects.publicUrl(bucket, path);
        let res: Response;
        try {
          res = await fetchPublic(url);
        } catch (e) {
          return err(networkError('/storage/v1/object', e));
        }
        if (!res.ok) return err(failedAnswer('/storage/v1/object', null, res.status));
        return blobOf({ status: res.status, body: null, response: res });
      }
      const r = await call(`/storage/v1/object/authenticated/${bucket}/${objectPath(path)}`, { raw: true });
      return r.ok ? blobOf(r.value) : r;
    },
    async list(bucket, prefix) {
      const r = await rows(`/storage/v1/object/list/${bucket}`, {
        method: 'POST',
        body: { prefix: prefix.replace(/\/+$/, ''), limit: 1000, offset: 0, sortBy: { column: 'name', order: 'asc' } },
      });
      if (!r.ok) return r;
      return ok(
        r.value.map((x): CloudObject =>
          Object.freeze({
            name: str(x['name']),
            size: typeof (x['metadata'] as Row | null)?.['size'] === 'number' ? ((x['metadata'] as Row)['size'] as number) : null,
          }),
        ),
      );
    },
    remove: (bucket, paths) =>
      paths.length ? done(`/storage/v1/object/${bucket}`, { method: 'DELETE', body: { prefixes: [...paths] } }) : Promise.resolve(OK_VOID),
    publicUrl: (bucket, path) => `${client.base}/storage/v1/object/public/${bucket}/${objectPath(path)}`,
  };

  const step = async (f: () => AsyncResult<unknown>): AsyncResult<void> => {
    const r = await f();
    return r.ok ? OK_VOID : r;
  };
  const coded = (
    code:
      | 'cloud.selftest.value_missing'
      | 'cloud.selftest.row_missing'
      | 'cloud.selftest.column_missing'
      | 'cloud.selftest.not_listed'
      | 'cloud.selftest.content_differs'
      | 'cloud.selftest.public_unreadable',
    message: string,
  ): NoemaError => new NoemaError(code, message);

  const cloud: CloudServer = {
    user() {
      const s = client.session();
      return s ? userOf(s) : null;
    },
    async providers() {
      const r = await body('/auth/v1/settings', { auth: false });
      if (!r.ok) return r;
      const ext = (r.value as { external?: Record<string, unknown> } | null)?.external ?? {};
      return ok(Object.keys(ext).filter(k => k !== 'email' && k !== 'phone' && ext[k] === true));
    },
    recover: email => done('/auth/v1/recover', { method: 'POST', auth: false, body: { email } }),
    async saveLocale(locale) {
      const r = await body('/auth/v1/user', { method: 'PUT', body: { data: { locale } } });
      if (!r.ok) return r;
      const id = uid();
      const u = (r.value ?? {}) as { user_metadata?: Record<string, unknown> };
      const kept = id ? client.keepUser({ id, user_metadata: { ...(u.user_metadata ?? {}), locale } }) : null;
      return kept ? ok(userOf(kept)) : err(notSignedIn());
    },
    authorizeUrl: (provider, redirectTo, challenge) =>
      `${client.base}/auth/v1/authorize?provider=${enc(provider)}&redirect_to=${enc(redirectTo)}&code_challenge=${enc(challenge)}&code_challenge_method=s256`,
    async exchangeCode(code, verifier) {
      const r = await body('/auth/v1/token?grant_type=pkce', {
        method: 'POST',
        auth: false,
        body: { auth_code: code, code_verifier: verifier },
      });
      return r.ok ? signedIn(r.value) : r;
    },
    async refreshNow() {
      const s = client.session();
      if (!s) return err(notSignedIn());
      const r = await body('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        auth: false,
        body: { refresh_token: s.refresh_token },
      });
      if (!r.ok) return r;
      const kept = client.setSession(r.value, 'refreshed');
      return kept ? ok(userOf(kept)) : err(notSignedIn());
    },
    async adoptSession(refreshToken) {
      if (!refreshToken) return err(notSignedIn());
      const r = await body('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        auth: false,
        body: { refresh_token: refreshToken },
      });
      return r.ok ? signedIn(r.value) : r;
    },
    oauthAuthorization: async id => {
      const r = await body('/auth/v1/oauth/authorizations/' + enc(id));
      return r.ok ? ok((r.value ?? null) as Json) : r;
    },
    oauthConsent: async (id, action) => {
      const r = await body('/auth/v1/oauth/authorizations/' + enc(id) + '/consent', { method: 'POST', body: { action } });
      return r.ok ? ok((r.value ?? null) as Json) : r;
    },
    async saveProfile(p) {
      const u = me();
      if (!u.ok) return u;
      return done('/rest/v1/noema_profiles?on_conflict=user_id', {
        method: 'POST',
        body: [{ user_id: u.value, display_name: p.name, emoji: p.emoji, learner: p.learner, updated_at: p.at }],
        headers: MERGE,
      });
    },
    snapshots: {
      async add(label, data) {
        const u = me();
        if (!u.ok) return u;
        return done('/rest/v1/noema_snapshots', {
          method: 'POST',
          body: [{ user_id: u.value, label, data, size_bytes: JSON.stringify(data).length }],
          headers: MINIMAL,
        });
      },
      async list() {
        const r = await rows('/rest/v1/noema_snapshots?select=id,label,created_at,size_bytes&order=created_at.desc&limit=60');
        if (!r.ok) return r;
        return ok(
          r.value.map((x): CloudSnapshotInfo => ({
            id: str(x['id']),
            label: str(x['label']),
            createdAt: str(x['created_at']),
            sizeBytes: typeof x['size_bytes'] === 'number' ? x['size_bytes'] : null,
          })),
        );
      },
      async get(id) {
        const r = await rows('/rest/v1/noema_snapshots?select=data&id=eq.' + enc(id));
        return r.ok ? ok((r.value[0]?.['data'] ?? null) as Json) : r;
      },
      remove: id => done('/rest/v1/noema_snapshots?id=eq.' + enc(id), { method: 'DELETE' }),
    },
    objects,
    publicPacks: {
      list: () =>
        rows('/rest/v1/noema_public_packs?select=*&order=updated_at.desc', { auth: !!uid() }).then(r =>
          r.ok ? ok(r.value.map(record)) : r,
        ),
      rows: async ids =>
        ids.length
          ? rows(
              `/rest/v1/noema_public_packs?select=owner,subject_id,owner_name,title,updated_at,meta&subject_id=in.(${ids.map(enc).join(',')})`,
              { auth: !!uid() },
            ).then(r => (r.ok ? ok(r.value.map(record)) : r))
          : ok([]),
      async mine() {
        const u = me();
        if (!u.ok) return u;
        const r = await rows(`/rest/v1/noema_public_packs?select=subject_id,title,updated_at,meta&owner=eq.${u.value}`);
        return r.ok ? ok(r.value.map(record)) : r;
      },
      save: row => done('/rest/v1/noema_public_packs?on_conflict=owner,subject_id', { method: 'POST', body: [row], headers: MERGE }),
      async remove(subjectId) {
        const u = me();
        if (!u.ok) return u;
        return done(`/rest/v1/noema_public_packs?owner=eq.${u.value}&subject_id=eq.${enc(subjectId)}`, { method: 'DELETE' });
      },
    },
    shares: {
      async add(row) {
        const r = await rows('/rest/v1/noema_shares', { method: 'POST', body: [row], headers: REPRESENTATION });
        if (!r.ok) return r;
        const got = r.value[0];
        return got
          ? ok(record(got))
          : err(new NoemaError('cloud.unknown', 'the share was not stored', { params: { status: 200, detail: 'no row' } }));
      },
      update: (id, patch) => done(`/rest/v1/noema_shares?id=eq.${enc(id)}`, { method: 'PATCH', body: patch, headers: MINIMAL }),
      remove: id => done(`/rest/v1/noema_shares?id=eq.${enc(id)}`, { method: 'DELETE' }),
      incoming: email =>
        rows(`/rest/v1/noema_shares?select=*&to_email=eq.${enc(email)}&status=eq.pending&order=created_at.desc`).then(r =>
          r.ok ? ok(r.value.map(record)) : r,
        ),
      async outgoing() {
        const u = me();
        if (!u.ok) return u;
        const r = await rows(
          `/rest/v1/noema_shares?select=id,to_email,subject_id,title,status,created_at,responded_at,meta&from_user=eq.${u.value}&order=created_at.desc&limit=200`,
        );
        return r.ok ? ok(r.value.map(record)) : r;
      },
    },
    pages: {
      async get(owner) {
        const r = await rows(`/rest/v1/noema_public_profiles?select=*&owner=eq.${enc(owner)}`, { auth: !!uid() });
        return r.ok ? ok(r.value[0] ? record(r.value[0]) : null) : r;
      },
      save: row => done('/rest/v1/noema_public_profiles?on_conflict=owner', { method: 'POST', body: [row], headers: MERGE }),
    },
    probes: {
      profiles: () => step(() => call('/rest/v1/noema_profiles?select=user_id&limit=1')),
      async kv(key, value) {
        const u = me();
        if (!u.ok) return u;
        const w = await done('/rest/v1/noema_kv?on_conflict=user_id,key', {
          method: 'POST',
          body: [{ user_id: u.value, key, value, updated_at: new Date(client.now()).toISOString() }],
          headers: MERGE,
        });
        if (!w.ok) return w;
        const r = await rows(`/rest/v1/noema_kv?select=value&key=eq.${enc(key)}`);
        if (!r.ok) return r;
        if (r.value[0]?.['value'] !== value) return err(coded('cloud.selftest.value_missing', 'value did not come back'));
        return done(`/rest/v1/noema_kv?key=eq.${enc(key)}`, { method: 'DELETE' });
      },
      async sync() {
        const a = await call('/rest/v1/rpc/noema_events_since', { method: 'POST', body: { after: null, max_rows: 1 } });
        if (!a.ok) return a;
        return step(() => call('/rest/v1/rpc/noema_settings_since', { method: 'POST', body: { after: null, max_rows: 1 } }));
      },
      async conversations(id, at) {
        const u = me();
        if (!u.ok) return u;
        const w = await done('/rest/v1/noema_conversations?on_conflict=user_id,id', {
          method: 'POST',
          body: [{ user_id: u.value, id, kind: 'tutor', created_at: at, updated_at: at, record: { id, selftest: true } }],
          headers: MERGE,
        });
        if (!w.ok) return w;
        const r = await rows(`/rest/v1/noema_conversations?select=id,synced_at&id=eq.${enc(id)}`);
        const gone = await done(`/rest/v1/noema_conversations?id=eq.${enc(id)}`, { method: 'DELETE' });
        if (!r.ok) return r;
        if (!gone.ok) return gone;
        if (!r.value[0]) return err(coded('cloud.selftest.row_missing', 'row did not come back'));
        if (!r.value[0]['synced_at']) return err(coded('cloud.selftest.column_missing', 'column synced_at missing'));
        return OK_VOID;
      },
      async snapshots(label) {
        const u = me();
        if (!u.ok) return u;
        const r = await rows('/rest/v1/noema_snapshots', {
          method: 'POST',
          body: [{ user_id: u.value, label, data: { selftest: true }, size_bytes: 20 }],
          headers: REPRESENTATION,
        });
        if (!r.ok) return r;
        return done('/rest/v1/noema_snapshots?id=eq.' + enc(str(r.value[0]?.['id'])), { method: 'DELETE' });
      },
      async files(path, text) {
        const u = me();
        if (!u.ok) return u;
        const full = `${u.value}/${path}`;
        const w = await objects.put('noema-private', full, new Blob([text], { type: 'application/json' }), 'application/json');
        if (!w.ok) return w;
        const folder = full.slice(0, full.lastIndexOf('/')),
          name = full.slice(full.lastIndexOf('/') + 1);
        const l = await objects.list('noema-private', folder);
        if (!l.ok) return l;
        if (!l.value.some(o => o.name === name)) return err(coded('cloud.selftest.not_listed', 'uploaded file not listed'));
        const back = await objects.get('noema-private', full);
        if (!back.ok) return back;
        if ((await back.value.text()) !== text) return err(coded('cloud.selftest.content_differs', 'downloaded content differs'));
        return objects.remove('noema-private', [full]);
      },
      async publicFiles(path) {
        const u = me();
        if (!u.ok) return u;
        const l = await call('/rest/v1/noema_public_packs?select=subject_id&limit=1');
        if (!l.ok) return l;
        const full = `${u.value}/${path}`;
        const w = await objects.put('noema-public', full, new Blob(['{"ok":1}'], { type: 'application/json' }), 'application/json');
        if (!w.ok) return w;
        const back = await objects.get('noema-public', full, { public: true });
        const gone = await objects.remove('noema-public', [full]);
        if (!gone.ok) return gone;
        return back.ok ? OK_VOID : err(coded('cloud.selftest.public_unreadable', 'public file not readable (bucket must be public)'));
      },
      async sharing() {
        const a = await call('/rest/v1/noema_shares?select=id&limit=1');
        if (!a.ok) return a;
        return step(() => call('/storage/v1/object/list/noema-shared', { method: 'POST', body: { prefix: '', limit: 1 } }));
      },
      async curricula() {
        for (const path of [
          'noema_curricula_shared?select=id',
          'noema_curriculum_steps?select=node_id',
          'noema_curriculum_members?select=email',
        ]) {
          const r = await call(`/rest/v1/${path}&limit=1`);
          if (!r.ok) return r;
        }
        return step(() => call('/storage/v1/object/list/noema-curricula', { method: 'POST', body: { prefix: '', limit: 1 } }));
      },
    },
  };

  const cols = (t: EntryTable): string => {
    const d = ENTRY[t];
    return d.b ? `${d.a},${d.b}` : d.a;
  };
  const tables: EntryTableServer = {
    async list(t) {
      const d = ENTRY[t],
        out: Entry[] = [];
      for (let off = 0; ; off += PAGE) {
        const r = await rows(`/rest/v1/${d.path}?select=${cols(t)},meta&order=${cols(t)}&limit=${PAGE}&offset=${off}`);
        if (!r.ok) return r;
        for (const x of r.value) out.push([str(x[d.a]), d.b ? str(x[d.b]) : null, x['meta']]);
        if (r.value.length < PAGE) return ok(out);
      }
    },
    async put(t, a, b, meta, o: SendOptions = {}) {
      const u = me();
      if (!u.ok) return u;
      const d = ENTRY[t];
      return done(`/rest/v1/${d.path}?on_conflict=user_id,${cols(t)}`, {
        method: 'POST',
        body: [{ user_id: u.value, [d.a]: a, ...(d.b ? { [d.b]: b } : {}), meta }],
        headers: MERGE,
        ...(o.keepalive ? { keepalive: true } : {}),
      });
    },
    remove(t, a, b, upd, o: SendOptions = {}) {
      const d = ENTRY[t];
      return done(
        `/rest/v1/${d.path}?${d.a}=eq.${enc(a)}${d.b ? `&${d.b}=eq.${enc(b ?? '')}` : ''}${upd ? `&meta->>upd=eq.${enc(upd)}` : ''}`,
        { method: 'DELETE', ...(o.keepalive ? { keepalive: true } : {}) },
      );
    },
  };

  const conversations: ConversationServer = {
    async put(records, o: SendOptions = {}) {
      const u = me();
      if (!u.ok) return u;
      const rowOf = (r: SyncConversation): Row => {
        const subject = r['subject'] as { id?: unknown } | null | undefined,
          context = r['context'] as { label?: unknown } | null | undefined,
          stats = r['stats'] as { messages?: unknown } | null | undefined;
        return {
          user_id: u.value,
          id: r.id,
          subject_id: subject?.id ?? null,
          kind: r['kind'],
          mode: r['mode'],
          title: r['title'],
          context_label: context?.label ?? null,
          message_count: stats?.messages,
          deleted: r['deleted'],
          created_at: r['createdAt'],
          updated_at: r.updatedAt,
          record: r,
        };
      };
      return done('/rest/v1/noema_conversations?on_conflict=user_id,id', {
        method: 'POST',
        body: records.map(rowOf),
        headers: MERGE,
        ...(o.keepalive ? { keepalive: true } : {}),
      });
    },
    async since(cursor) {
      const read = (col: string): AsyncResult<Row[]> =>
        rows(
          `/rest/v1/noema_conversations?select=record,updated_at${col === 'synced_at' ? ',synced_at' : ''}&order=${col}.asc` +
            (cursor ? `&${col}=gt.${enc(cursor)}` : ''),
        );
      let col = 'synced_at',
        r = await read(col);
      if (!r.ok && /synced_at/.test(r.error.message)) {
        col = 'updated_at'; // a project from before the column: by the time the row was written
        r = await read(col);
      }
      if (!r.ok) return r;
      const records: SyncConversation[] = [];
      let last = cursor;
      for (const row of r.value) {
        const rec = row['record'] as SyncConversation | null;
        if (!rec || typeof rec !== 'object' || !rec.id) continue;
        records.push(rec);
        last = str(row[col] ?? row['updated_at']);
      }
      return ok({ records, cursor: last });
    },
  };

  return { cloud, tables, conversations };
}

/**
 * The account's cloud for the older pages: window.NoemaCloud (= NoemaCore.cloud), the API engine/cloud.js had, now over the
 * typed pieces — sign-in and the account's files, snapshots, sharing and self-test (src/features/cloud), the key/value and
 * conversation channels of the sync (src/features/sync: compare-and-swap, merged copies, changed-rows-only pulls), the
 * Supabase adapters (src/adapters/supabase) and the sync loop with its lease (NoemaCore.sync, src/composition/sync.ts).
 *
 * The object is plain and mutable on purpose: the browser suites stand in for some of its methods (tests/notices.js,
 * tests/activities_app.js, tests/curriculum_app.js), and NoemaCore.sourceFiles calls it through the same object.
 * Every method that fails rejects with a NoemaError (code, params, the English catalog text as message; .network on a
 * network failure), as the old code threw.
 *
 * Page events it sends, as before (listeners: engine/engine.js, engine/app/study.js, the language courses (build/lang-activities.js),
 * src/features/subject (the results inbox), src/features/bookmarks/ui, src/composition/{ui-root,lesson-updates-door,shell/learning}.ts):
 *   'noema:remote' { acc, keys }            device keys another device changed (a pull, a combined copy of a push)
 *   'noema:pulled' { acc, changed, keys }   a pull of the key/value channel ended
 */
import { NoemaError } from '../kernel/errors.ts';
import type { AsyncResult } from '../kernel/result.ts';
import {
  createCloudAccount,
  type CloudAccount,
  type SelfTestStep,
  type ShareFile,
  type SharedPack,
  type ShareMeta,
} from '../features/cloud/application/account.ts';
import { createConversationsChannel, type ConversationsChannel } from '../features/sync/application/conversations-channel.ts';
import { createKvChannel, type KvChannel } from '../features/sync/application/kv-channel.ts';
import type { ConversationStore, SyncConversation } from '../features/sync/application/ports.ts';
import type { EntryTable } from '../features/sync/domain/entry-tables.ts';
import { mergeLang, mergeValue, type CurriculumMerge } from '../features/sync/domain/kv-merge.ts';
import { createSupabase } from '../adapters/supabase/index.ts';
import { SESSION_KEY } from '../adapters/supabase/client.ts';
import { openSubject } from './engine-scope.ts';
import type { Json } from '../ports/common.ts';
import type { BridgeExtension } from './bridge.ts';
import type { Resolver } from './container.ts';
import { keepIfAbsent, LEGACY_PROGRESS, SETTINGS_SYNC, SYNC } from './sync.ts';
import { CLOCK, CLOUD, CONFIG, ERRORS, I18N, STORAGE, type Cloud, type CoreConfig } from './tokens.ts';
import { fromCore, i18nRuntime } from './page-core.ts';

type Rec = Record<string, unknown>;
interface CloudConfig extends CoreConfig {
  readonly storageChunkBytes?: number;
}

/** What the facade reads of the page (the older scripts' globals), each at call time. */
interface Page {
  Noema?: {
    kv?: { accountData?(acc: string): Rec; listeners?: ((key: string, acc: string) => void)[]; set?(k: string, v: string): void };
    backup?: {
      collect(acc: string, o: { includeSecrets: boolean }): Promise<Json>;
      restorePoint(acc: string, label: string, o: Rec): Promise<unknown>;
    };
    geminiKey?: { get(acc: string): string | null; set(acc: string, key: string): void };
  };
  NoemaCurriculum?: { mergePlans?(c: unknown, o: unknown): boolean };
  dispatchEvent?: (e: Event) => boolean;
  CustomEvent?: typeof CustomEvent;
  confirm?: (message: string) => boolean;
  location?: Location;
  history?: History;
  sessionStorage?: Storage;
  crypto?: Crypto;
}
/** the conversations with the AI (NoemaCore.conversations, src/composition/conversations.ts) */
interface Convos {
  get(acc: string, id: string): Promise<SyncConversation | null | undefined>;
  put(acc: string, r: SyncConversation, o: { silent: boolean; keepUpdatedAt: boolean }): Promise<unknown>;
  onChange(f: (acc: string, r: { id: string }) => void): void;
}
/** the interface-language runtime (NoemaCore.i18nRuntime) */
interface Locale {
  onChange?(f: () => void): void;
  ready?: unknown;
}

const PKCE = 'noema1:cloud:pkce';
const b64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/** A failure as the old code threw it: the NoemaError, marked .network when the network failed (tests/i18n_errors.js). */
const thrown = (e: NoemaError): NoemaError => {
  if (/\.network$/.test(e.code) && !('network' in e)) Object.defineProperty(e, 'network', { value: true, enumerable: false });
  return e;
};
const value = async <T>(r: AsyncResult<T>): Promise<T> => {
  const x = await r;
  if (x.ok) return x.value;
  throw thrown(x.error);
};

/** An object whose methods are those of get()'s object at each call (a part that init() may replace). */
function late<T extends object>(get: () => T): T {
  return new Proxy({} as T, {
    get(_, name) {
      const target = get();
      const v: unknown = Reflect.get(target, name);
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  });
}

/** The note a tab keeps while it signs in with another account (sessionStorage), or null. */
function pkceNote(text: string | null): { readonly verifier?: string; readonly back?: string } | null {
  try {
    const v: unknown = JSON.parse(text ?? 'null');
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null; // a broken note: not a sign-in this tab started
  }
}

/** The sync's state as the old UI shows it (src/features/account): error = its words in the UI language. */
export interface CloudStatus {
  readonly signedIn: boolean;
  readonly syncing: boolean;
  readonly lastSync: number | null;
  readonly error: string | null;
  readonly errorInfo: { readonly code: string; readonly params: Readonly<Record<string, unknown>>; readonly message: string } | null;
  readonly pending: number;
}

/** The session as engine/cloud.js stored and returned it: { access_token, refresh_token, expires_at, user: { id, email, user_metadata } }. */
export interface LegacySession {
  readonly user: { readonly id: string; readonly email: string; readonly user_metadata: Rec };
  readonly expires_at: number;
  readonly [k: string]: unknown;
}

export function createCloudFacade(r: Resolver, page: Page = globalThis) {
  let parts: Cloud | null = null;
  let cfg: CloudConfig = {};
  let account: CloudAccount | null = null;
  let kvCh: KvChannel | null = null;
  let convos: ConversationsChannel | null = null;
  let autoAcc: string | null = null;
  let wired = false;
  let localeHook = false;
  let oauthError: unknown = null;
  let justSignedIn = false;
  let providers: Promise<string[]> | null = null;

  const kv = () => r.get(STORAGE).kv;
  const errors = () => r.get(ERRORS);
  const now = (): number => r.get(CLOCK).now();
  const report =
    (where: string, severity: 'debug' | 'info' | 'warning' = 'warning') =>
    (e: unknown) => {
      errors().report(e, { where, severity });
    };

  /** The cloud parts: the root's (config.js) or those init() made for the config it was given. */
  const cloud = (): Cloud => {
    parts ??= r.get(CLOUD);
    if (!parts) throw new NoemaError('auth.not_signed_in', 'Not signed in');
    return parts;
  };
  const server = () => {
    const s = cloud().server;
    if (!s) throw new NoemaError('cloud.unknown', 'this cloud has no account server');
    return s;
  };
  const acct = (): CloudAccount =>
    (account ??= createCloudAccount({
      auth: cloud().auth,
      server: server(),
      kv: kv(),
      now,
      errors: errors(),
      locale: () => {
        const l = r.get(I18N).locale();
        return l || null;
      },
      collect: acc => {
        const b = page.Noema?.backup;
        if (!b) throw new NoemaError('internal.unexpected', 'the backup of the account is not on this page');
        return b.collect(acc, { includeSecrets: false });
      },
      ...(cfg.storageChunkBytes ? { chunkBytes: cfg.storageChunkBytes } : {}),
      i18n: r.get(I18N),
      // WebCrypto's sha256 for a tool task's starting files at publish (review P7), where the page has it
      ...(page.crypto?.subtle
        ? {
            sha256: async (b: Blob) =>
              [...new Uint8Array(await (page.crypto as Crypto).subtle.digest('SHA-256', await b.arrayBuffer()))]
                .map(x => x.toString(16).padStart(2, '0'))
                .join(''),
          }
        : {}),
    }));

  const session = (): LegacySession | null => {
    let have: Cloud | null = parts;
    if (!have) {
      try {
        have = parts = r.get(CLOUD);
      } catch {
        have = null; // no cloud set up for the root yet (init gives one): the stored session as it is
      }
    }
    if (have?.server && !have.server.user()) return null;
    const t = kv().get(SESSION_KEY);
    if (!t.ok || !t.value) return null;
    try {
      const s = JSON.parse(t.value) as LegacySession | null;
      return s?.user ? s : null;
    } catch {
      // a broken copy: signed out (the next sign-in writes a good one)
      return null;
    }
  };
  const uid = (): string | undefined => session()?.user.id;
  const me = (): string => {
    const u = uid();
    if (!u) throw new NoemaError('auth.not_signed_in', 'Not signed in');
    return u;
  };
  const accId = (): string => 'u_' + (uid() ?? '');

  /* ---------- the sync: NoemaCore.sync's service, this facade's channels ---------- */
  const service = () => r.get(SYNC);
  const svc = () => {
    const s = service();
    if (!s) throw new NoemaError('auth.not_signed_in', 'Not signed in: no cloud is set up');
    return s;
  };
  const changed = (): void => {
    service()?.changed();
  };
  const emit = (name: 'noema:remote' | 'noema:pulled' | 'noema:signout', detail: Rec): void => {
    try {
      const E = page.CustomEvent;
      if (E && page.dispatchEvent) page.dispatchEvent(new E(name, { detail }));
    } catch (e) {
      report('cloud.event.' + name.slice(6), 'debug')(e);
    }
  };
  const mergeCurriculum: CurriculumMerge = (key, base, other) => {
    const cur = page.NoemaCurriculum;
    if (!key.startsWith('a:curriculum:') || !cur?.mergePlans) return null;
    try {
      const c: unknown = JSON.parse(base),
        o: unknown = JSON.parse(other);
      return cur.mergePlans(c, o) ? JSON.stringify(c) : null;
    } catch {
      return null; // a copy that is not JSON: nothing combined (the usual rules choose)
    }
  };
  /* The channels are made once per page and handed to the sync service (startAutoSync), so they read the cloud's parts at
     each call: an init() that changes the parts (another config) is followed by the same channels, with their queues. */
  const rows = late(() => cloud().remote.rows);
  const tables = late(() => {
    const t = cloud().tables;
    if (!t) throw new NoemaError('cloud.unknown', 'this cloud has no entry tables');
    return t;
  });
  const convoServer = late(() => {
    const c = cloud().conversations;
    if (!c) throw new NoemaError('cloud.unknown', 'this cloud has no conversations');
    return c;
  });
  const kvChannel = (): KvChannel =>
    (kvCh ??= createKvChannel({
      kv: kv(),
      rows,
      tables,
      now,
      errors: errors(),
      host: {
        accountKeys: acc => Object.keys(page.Noema?.kv?.accountData?.(acc) ?? {}),
        async restorePoint(acc) {
          // i18n-ignore (the stored label for older apps; k: shown in the UI language, src/features/account)
          await page.Noema?.backup
            ?.restorePoint(acc, 'Before combining changes from another device', { k: 'engine.bk.pointCombine' })
            .catch(report('cloud.restorepoint'));
        },
        mergeCurriculum,
        geminiKey: acc => ({
          get: () => page.Noema?.geminiKey?.get(acc) ?? null,
          set: key => page.Noema?.geminiKey?.set(acc, key),
        }),
        async importLegacySettings(acc, text, version) {
          const ch = r.get(SETTINGS_SYNC);
          if (!ch) return [];
          const keys = await value(ch.importLegacy(acc, 'settings', text, version));
          changed();
          return keys;
        },
        legacyProgress: (acc, key, text) =>
          value((r.has(LEGACY_PROGRESS) ? r.get(LEGACY_PROGRESS) : keepIfAbsent(r.get(STORAGE))).accept(acc, key, text)),
        settingsChanged(acc) {
          const ch = r.get(SETTINGS_SYNC);
          if (!ch) return;
          void ch.noteLocal(acc).then(x => {
            if (!x.ok) report('sync.settings.note')(x.error);
            else if (x.value) changed();
          });
        },
        changed,
        remote: (acc, keys) => {
          emit('noema:remote', { acc, keys });
        },
        pulled: (acc, keys) => {
          emit('noema:pulled', { acc, changed: keys.length, keys });
        },
        beforeLeave: () => openSubject()?.flushSave(), // what the open page holds is saved first (src/features/subject/application/page-state.ts), then sent
      },
    }));
  const convoStore: ConversationStore = {
    get: async (acc, id) => (await fromCore<Convos>('conversations', page)?.get(acc, id)) ?? null,
    keep: async (acc, rec) => {
      await fromCore<Convos>('conversations', page)?.put(acc, rec, { silent: true, keepUpdatedAt: true });
    },
  };
  const conversations = (): ConversationsChannel =>
    (convos ??= createConversationsChannel({
      kv: kv(),
      server: convoServer,
      store: convoStore,
      now,
      changed,
      errors: errors(),
    }));

  /* ---------- outside accounts (Google): OAuth with PKCE, docs/adr/031 ---------- */
  /** Back from the provider: ?code=… (with the verifier this tab saved) becomes the session; ?error=… is kept for the picker. */
  async function finishRedirect(): Promise<void> {
    const loc = page.location,
      ss = page.sessionStorage;
    if (!loc || !ss) return;
    const q = new URLSearchParams(loc.search),
      h = new URLSearchParams(loc.hash.replace(/^#/, ''));
    const code = q.get('code'),
      error = q.get('error_description') ?? q.get('error') ?? h.get('error_description');
    if (!code && !error) return;
    const saved = pkceNote(ss.getItem(PKCE));
    if (!saved) return; // a ?code= that is not ours (no sign-in started in this tab)
    ss.removeItem(PKCE);
    // back to the address the sign-in started from (its ?subject=… and #/route), without the provider's parameters
    page.history?.replaceState(page.history.state, '', loc.pathname + (saved.back ?? ''));
    if (error) throw new NoemaError('auth.oauth_failed', error, { params: { detail: error } });
    await value(server().exchangeCode(code ?? '', saved.verifier ?? ''));
    void acct().syncLocale();
    justSignedIn = true; // the start opens this account, not the profile that was open before (takeSignedIn)
  }

  const self = {
    session,
    status(): CloudStatus {
      const s = service()?.status();
      return {
        signedIn: !!session(),
        syncing: s?.syncing ?? false,
        lastSync: s?.lastSync ?? null,
        error: s?.error ? r.get(I18N).err(s.error) : null,
        errorInfo: s?.error ? { code: s.error.code, params: s.error.params, message: s.error.message } : null,
        pending: s?.pending ?? 0,
      };
    },
    onStatus(f: (s: CloudStatus) => void): () => void {
      return (
        service()?.onStatus(() => {
          f(self.status());
        }) ?? (() => undefined)
      );
    },
    /** A raw Supabase call as the signed-in user (row-level security applies) — e.g. engine/curshare.js. */
    api: (path: string, o?: { method?: string; body?: unknown; headers?: Record<string, string>; auth?: boolean; keepalive?: boolean }) => {
      const call = cloud().call;
      if (!call) throw new NoemaError('cloud.unknown', 'this cloud has no REST door');
      return value(call(path, o));
    },
    uid,
    /** A session noema-api handed over at a launch from a learning platform (#/lti, docs/adr/103) becomes this device's. */
    async adoptSession(refreshToken: string): Promise<void> {
      await value(server().adoptSession(refreshToken));
    },
    /** The signed-in user's access token, refreshed when it is about to expire; null when signed out (noema-api's Bearer: src/composition/inst-door.ts).
        A refresh that failed for a passing reason (no network) throws instead, so no unsigned call goes out (phase-2 review S3-17). */
    async token(): Promise<string | null> {
      if (!session()) return null;
      const auth = parts?.auth;
      if (auth) {
        const x = await auth.refresh(); // refreshes only when it ends within a minute (src/adapters/supabase/client.ts fresh)
        if (!x.ok) {
          if (!session()) return null; // signed out on the server: noema-api's call goes without
          throw thrown(x.error); // still signed in (no network): the caller does not send the call unsigned
        }
      }
      const t = session()?.['access_token'];
      return typeof t === 'string' ? t : null;
    },
    async init(c: CloudConfig) {
      cfg = c;
      const base = (c.supabaseUrl ?? '').replace(/\/+$/, ''),
        key = c.supabaseKey || c.supabaseAnonKey || '';
      const root = r.get(CLOUD);
      const rootCfg = r.get(CONFIG);
      parts =
        root && (rootCfg.supabaseUrl ?? '').replace(/\/+$/, '') === base
          ? root
          : base && key
            ? createSupabase({ url: base, key, fetch: (u, i) => fetch(u, i), store: kv() })
            : root;
      account = null; // the channels stay: the sync service holds them (see late above)
      await finishRedirect().catch((e: unknown) => {
        oauthError = e;
        report('cloud.oauth.finish')(e);
      });
      if (parts?.server?.user()) {
        const x = await parts.auth.refresh();
        if (!x.ok) report('cloud.session.refresh', 'info')(x.error); // offline: the stored session goes on, the next call refreshes
      }
      const I = i18nRuntime<Locale>(page);
      if (I && !localeHook) {
        localeHook = true;
        I.onChange?.(() => {
          void self.syncLocale();
        });
        Promise.resolve(I.ready).then(
          () => self.syncLocale(),
          () => undefined, // no catalogs: the language is sent with the next change
        );
      }
    },
    /** Saves the UI language in user_metadata.locale when it differs (→ true when sent). */
    syncLocale: () => (session() ? value(acct().syncLocale()) : Promise.resolve(false)),
    signUp: (email: string, password: string, name?: string) => value(acct().signUp(email, password, name ?? null)),
    signIn: (email: string, password: string) => value(acct().signIn(email, password)),
    /** The sign-in providers the server has switched on besides e-mail, e.g. ['google']; [] when it cannot be asked. */
    providers(): Promise<string[]> {
      providers ??= server()
        .providers()
        .then(x => (x.ok ? x.value : []));
      return providers;
    },
    /** Sign in with an outside account: the page goes to the provider and comes back with ?code=…, which init() exchanges. */
    async signInWith(provider: string) {
      const c = page.crypto,
        loc = page.location,
        ss = page.sessionStorage;
      if (!c || !loc || !ss)
        throw new NoemaError('auth.oauth_failed', 'this page cannot sign in with another account', { params: { detail: 'no page' } });
      const verifier = b64url(c.getRandomValues(new Uint8Array(48)));
      const challenge = b64url(new Uint8Array(await c.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
      // the provider comes back to this page's plain address; its query and route are restored from here
      ss.setItem(
        PKCE,
        JSON.stringify({ verifier, base: (cfg.supabaseUrl ?? '').replace(/\/+$/, ''), at: now(), back: loc.search + loc.hash }),
      );
      loc.assign(server().authorizeUrl(provider, loc.origin + loc.pathname, challenge));
    },
    /** An error of the last outside sign-in (shown once by the account picker), then forgotten. */
    takeOAuthError() {
      const e = oauthError;
      oauthError = null;
      return e;
    },
    /** true once, right after an outside sign-in came back with a session: the start picks the cloud account. */
    takeSignedIn() {
      const y = justSignedIn;
      justSignedIn = false;
      return y;
    },
    recover: (email: string) => value(server().recover(email)),
    /** Signs out. Hand-ins of the institutions area still waiting on this device (noema-inst:outbox:<person>) are dropped
        with the account (src/composition/pwa.ts), so the person is asked first; false: they chose to stay signed in
        (phase-2 review S3-24, R2-S3-10). */
    async signOut(): Promise<boolean | undefined> {
      const me = uid() ?? null;
      let unsent = 0;
      if (me) {
        const v = kv().get('noema-inst:outbox:' + me);
        try {
          const list: unknown = v.ok && v.value ? JSON.parse(v.value) : [];
          unsent = Array.isArray(list) ? list.length : 0;
        } catch {
          unsent = 0; // a broken outbox: nothing that could still be sent
        }
      }
      if (unsent && page.confirm && !page.confirm(r.get(I18N).t('loader.signout.unsent', { n: unsent }))) return false;
      // this device stops receiving the account's notifications (src/composition/pwa.ts) and drops its linked tools' keys (account u_<uid>, src/composition/shell/tools-page.ts)
      emit('noema:signout', { person: me, account: me ? 'u_' + me : null });
      service()?.stop();
      autoAcc = null;
      const x = await cloud().auth.signOut();
      if (!x.ok) report('cloud.signout', 'info')(x.error);
      return undefined;
    },
    saveProfile: (p: { name?: string | null; emoji?: string | null; learner?: string | null }) => value(acct().saveProfile(p)),

    /* ---------- the sync (docs/SYNC.md): NoemaCore.sync runs it; pull/push are its 🔄 Sync now ---------- */
    async pull(acc: string = accId()) {
      self.startAutoSync(acc);
      return value(svc().pull('manual'));
    },
    async push(acc: string = accId(), o: { keepalive?: boolean } = {}) {
      if (!session()) return 0;
      self.startAutoSync(acc);
      return value(svc().push({ keepalive: !!o.keepalive }));
    },
    /** Combines two copies of a key (this device's and the cloud's) → { value, lost }. */
    mergeValue: (k: string, local: string, remote: string, localNewer: boolean) =>
      mergeValue(k, local, remote, localNewer, mergeCurriculum),
    mergeLang,
    /** Rows whose key starts with `prefix` (e.g. the Claude app's answers, a:curin:) — read directly, not mirrored locally. */
    async kvRows(prefix: string) {
      const rows = await value(cloud().remote.rows.list('kv', { prefix }));
      return rows.map(x => ({ key: x.key, value: x.value, updated_at: x.version }));
    },
    kvDelete: (key: string) => value(cloud().remote.rows.delete('kv', key)),
    /** Entry tables: NoemaCore.sourceFiles and NoemaCore.bridges queue their changes here (the signed-in account only). */
    rows: {
      put(acc: string, table: EntryTable, a: string, b: string | null, m: unknown) {
        kvChannel().queueRow(acc, table, a, b, { op: 'put', meta: m });
        changed();
      },
      del(acc: string, table: EntryTable, a: string, b: string | null) {
        kvChannel().queueRow(acc, table, a, b, { op: 'del' });
        changed();
      },
    },
    /** Starts the sync of a signed-in cloud account on this page (NoemaCore.sync: the loop, the lease, these channels). */
    startAutoSync(acc: string) {
      const N = page.Noema;
      if (!N || autoAcc === acc) return;
      autoAcc = acc;
      const s = service();
      if (!wired && s) {
        // once per page
        wired = true;
        s.addChannel(kvChannel());
        s.addChannel(conversations());
        s.onRemote((a, keys) => {
          emit('noema:remote', { acc: a, keys });
        });
        N.kv?.listeners?.push((key, a) => {
          if (a === autoAcc) kvChannel().noteLocal(a, key);
        });
        fromCore<Convos>('conversations', page)?.onChange((a, rec) => {
          if (a !== autoAcc) return;
          conversations().note(a, rec.id);
        });
      }
      try {
        svc().start(acc);
      } catch (e) {
        report('cloud.sync.start')(e); // no cloud set up for the core: this page works on its own
      }
      self.autoSnapshot().catch(report('cloud.snapshot.auto'));
    },

    /* ---------- conversations (noema.conversation/v1 records, one row each) ---------- */
    pullConvos: (acc: string = accId()) => value(conversations().pullSince(acc)),
    async pushConvos(acc: string = accId(), o: { keepalive?: boolean } = {}) {
      if (!session()) return 0;
      return value(conversations().push(acc, { keepalive: !!o.keepalive }));
    },

    /* ---------- snapshots (cloud restore points of the whole account) ---------- */
    snapshot: (label?: string) => value(acct().snapshot(label)),
    async listSnapshots() {
      const l = await value(acct().listSnapshots());
      return l.map(s => ({ id: s.id, label: s.label, created_at: s.createdAt, size_bytes: s.sizeBytes }));
    },
    getSnapshot: (id: string) => value(acct().getSnapshot(id)),
    deleteSnapshot: (id: string) => value(acct().deleteSnapshot(id)),
    autoSnapshot: () => value(acct().autoSnapshot()),

    /* ---------- private storage: imported subject packs + database backups ---------- */
    uploadObject: (path: string, blob: Blob, type: string) => value(server().objects.put('noema-private', `${me()}/${path}`, blob, type)),
    /** → a Response (json(), blob(), ok); rejects when the file is not there. */
    async downloadObject(path: string) {
      const b = await value(server().objects.get('noema-private', `${me()}/${path}`));
      return new Response(b, { status: 200, headers: { 'content-type': b.type || 'application/octet-stream' } });
    },
    chunkBytes: () => acct().chunkBytes,
    partPaths: (path: string, chunks: number) => acct().partPaths(path, chunks),
    /** A blob of any size to bucket/path (in parts when big) → { chunks } (0 = one object). */
    putFile: (
      bucket: string,
      path: string,
      blob: Blob,
      type = 'application/octet-stream',
      o: { onProgress?: (i: number, n: number) => void } = {},
    ) => value(acct().putFile(bucket, path, blob, type, o.onProgress)),
    /** What putFile stored (public buckets need no sign-in) → Blob */
    getFile: (bucket: string, path: string, chunks = 0, o: { isPublic?: boolean; type?: string } = {}) =>
      value(acct().getFile(bucket, path, chunks, o)),
    async listObjects(prefix: string) {
      const l = await value(server().objects.list('noema-private', `${me()}/${prefix}`.replace(/\/+$/, '')));
      return l.map(o => ({ name: o.name, metadata: { size: o.size } }));
    },
    deleteObjects: (bucket: string, paths: readonly string[]) => value(server().objects.remove(bucket, paths)),
    uploadPack: (p: SharedPack) =>
      self.uploadObject(`packs/${p.subject.id}.json`, new Blob([JSON.stringify(p)], { type: 'application/json' }), 'application/json'),
    downloadPack: async (id: string): Promise<unknown> => (await self.downloadObject(`packs/${id}.json`)).json(),
    async listPacks() {
      return (await self.listObjects('packs/')).filter(o => o.name.endsWith('.json')).map(o => o.name.replace(/\.json$/, ''));
    },

    /* ---------- sharing: public packs (everyone) and shares with one person (docs/SHARING.md) ---------- */
    publicPackUrl: (owner: string, id: string) => server().objects.publicUrl('noema-public', `${owner}/${id}.json`),
    listPublic: () => value(server().publicPacks.list()),
    /** The public rows of some subject ids (🔔 a new version of a subject taken from 🌍 Explore). */
    publicRows: async (ids: readonly string[]) => (ids.length ? value(server().publicPacks.rows(ids)) : []),
    publish: (
      pack: SharedPack,
      meta: ShareMeta,
      o: { files?: readonly ShareFile[]; onProgress?: (d: number, t: number, n?: string) => void } = {},
    ) => value(acct().publish(pack, meta, o)),
    unpublish: (id: string) => value(acct().unpublish(id)),
    myPublished: () => value(server().publicPacks.mine()),
    /* ---------- the page others see (Me › Me, docs/PROFILE.md) ---------- */
    myPage: () => value(acct().myPage()),
    saveMyPage: (p: Rec) => value(acct().saveMyPage(p)),
    publicPage: (owner: string) => value(server().pages.get(owner)),
    uploadShareFiles: (
      bucket: string,
      pathOf: (f: ShareFile & { safe: string; ext: string }) => string,
      files: readonly ShareFile[],
      onProgress?: (d: number, t: number, n?: string) => void,
    ) => value(acct().uploadShareFiles(bucket, pathOf, files, onProgress)),
    shareWith: (
      email: string,
      pack: SharedPack,
      meta: ShareMeta,
      message?: string | null,
      o: { files?: readonly ShareFile[]; onProgress?: (d: number, t: number, n?: string) => void } = {},
    ) => value(acct().shareWith(email, pack, meta, message ?? null, o)),
    incomingShares: () => value(acct().incomingShares()),
    outgoingShares: () => value(acct().outgoingShares()),
    async downloadShared(id: string): Promise<unknown> {
      const b = await value(server().objects.get('noema-shared', `${id}.json`));
      return JSON.parse(await b.text()) as unknown;
    },
    answerShare: (id: string, accept: boolean) => value(acct().answerShare(id, accept)),
    revokeShare: (id: string, filePaths: readonly string[] = []) => value(acct().revokeShare(id, filePaths)),

    /** 🩺 self-test against the real project with the signed-in account (cleans up after itself). */
    selfTest: (onStep?: (s: SelfTestStep) => void) => value(acct().selfTest(onStep)),

    /* ---------- OAuth consent for the Claude connector (docs/CLAUDE_CONNECTOR.md) ---------- */
    oauthDetails: (id: string) => value(server().oauthAuthorization(id)),
    oauthConsent: (id: string, action: string) => value(server().oauthConsent(id, action)),
    uploadFile: (folder: string, file: File) => self.uploadObject(`${folder}/${file.name}`, file, file.type || 'application/octet-stream'),
  };
  return self;
}

export type CloudFacade = ReturnType<typeof createCloudFacade>;

/** NoemaCore.cloud: the same object as window.NoemaCloud (published by start(), src/composition/browser.ts). */
export const cloudBridge: BridgeExtension = { name: 'cloud', build: r => createCloudFacade(r) };

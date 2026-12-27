/**
 * Cloud port: the account's cloud beyond the Auth and Remote ports (docs/ARCHITECTURE.md §4, docs/SYNC.md, docs/SHARING.md,
 * docs/PROFILE.md): the sign-in extras (outside accounts, the language kept with the account, password reset), the account's
 * rows (profile, restore snapshots, conversations, the entry tables, public subjects, shares, the public page) and its
 * files in the storage buckets. Adapter: src/adapters/supabase/cloud.ts. Errors are the contract codes of the Remote port
 * and auth.* (docs/i18n.md §6.2).
 *
 * Buckets are named as the cloud names them (noema-private, noema-public, noema-shared, noema-curricula); a path in
 * noema-private starts with the user's id (`<user>/packs/…`), as the storage rules want.
 */
import type { AsyncResult } from '../kernel/result.ts';
import type { Json } from './common.ts';
import type { SendOptions } from './remote.ts';

export interface CloudUser {
  readonly id: string;
  readonly email: string;
  /** What the account keeps about its person (name, locale …), as the server gave it. */
  readonly metadata: { readonly [key: string]: Json };
}

/** An object of a bucket, as a listing gives it. */
export interface CloudObject {
  /** Its name in the folder listed. */
  readonly name: string;
  readonly size: number | null;
}

export interface CloudSnapshotInfo {
  readonly id: string;
  readonly label: string;
  readonly createdAt: string;
  readonly sizeBytes: number | null;
}

/** A row of the cloud as the old screens read it (sharing, public subjects, public pages: their columns are the app's). */
export type CloudRecord = { readonly [column: string]: Json };

export interface CloudServer {
  /** The signed-in user (this device's copy, no network), or null. */
  user(): CloudUser | null;
  /** The sign-in providers switched on besides e-mail (e.g. ['google']); [] when it cannot be asked. */
  providers(): AsyncResult<string[]>;
  recover(email: string): AsyncResult<void>;
  /** Keeps the UI language with the account (its e-mails are written in it). */
  saveLocale(locale: string): AsyncResult<CloudUser>;
  /** Where the browser goes to sign in with an outside account (OAuth 2.1 with PKCE). */
  authorizeUrl(provider: string, redirectTo: string, challenge: string): string;
  /** The code the provider sent back, with this tab's verifier → the session. */
  exchangeCode(code: string, verifier: string): AsyncResult<CloudUser>;
  /** A new token now (whatever the old one's time). */
  refreshNow(): AsyncResult<CloudUser>;
  /**
   * A session handed over by noema-api (a launch from a learning platform, docs/adr/103): its refresh token is traded for
   * a fresh session, which becomes this device's signed-in one (whoever was signed in before).
   */
  adoptSession(refreshToken: string): AsyncResult<CloudUser>;
  /** An OAuth consent the Claude connector asks for (docs/CLAUDE_CONNECTOR.md) and its answer. */
  oauthAuthorization(id: string): AsyncResult<Json>;
  oauthConsent(id: string, action: string): AsyncResult<Json>;

  saveProfile(profile: {
    readonly name: string | null;
    readonly emoji: string | null;
    readonly learner: string | null;
    readonly at: string;
  }): AsyncResult<void>;

  snapshots: {
    add(label: string, data: Json): AsyncResult<void>;
    /** The newest first (at most 60). */
    list(): AsyncResult<CloudSnapshotInfo[]>;
    get(id: string): AsyncResult<Json>;
    remove(id: string): AsyncResult<void>;
  };

  objects: {
    put(bucket: string, path: string, body: Blob, contentType: string): AsyncResult<void>;
    /** The object (signed in; `public`: through its public address). A missing one is an error with status 404. */
    get(bucket: string, path: string, options?: { readonly public?: boolean }): AsyncResult<Blob>;
    list(bucket: string, prefix: string): AsyncResult<CloudObject[]>;
    /** Missing paths are fine. */
    remove(bucket: string, paths: readonly string[]): AsyncResult<void>;
    publicUrl(bucket: string, path: string): string;
  };

  /** Public subjects (🌍 Explore, docs/SHARING.md): rows of noema_public_packs. */
  publicPacks: {
    list(): AsyncResult<CloudRecord[]>;
    /** The rows of some subject ids. */
    rows(subjectIds: readonly string[]): AsyncResult<CloudRecord[]>;
    mine(): AsyncResult<CloudRecord[]>;
    save(row: CloudRecord): AsyncResult<void>;
    remove(subjectId: string): AsyncResult<void>;
  };

  /** Shares with one person (docs/SHARING.md): rows of noema_shares. */
  shares: {
    /** → the row as stored (with its id). */
    add(row: CloudRecord): AsyncResult<CloudRecord>;
    update(id: string, patch: CloudRecord): AsyncResult<void>;
    remove(id: string): AsyncResult<void>;
    incoming(email: string): AsyncResult<CloudRecord[]>;
    outgoing(): AsyncResult<CloudRecord[]>;
  };

  /** The page others see (docs/PROFILE.md): one row per person. */
  pages: {
    get(owner: string): AsyncResult<CloudRecord | null>;
    save(row: CloudRecord): AsyncResult<void>;
  };

  /** The probes of the self-test (🩺): each reaches one table or bucket of the real project; a failure says what is missing. */
  probes: {
    readonly profiles: () => AsyncResult<void>;
    readonly kv: (key: string, value: string) => AsyncResult<void>;
    readonly sync: () => AsyncResult<void>;
    readonly conversations: (id: string, at: string) => AsyncResult<void>;
    readonly snapshots: (label: string) => AsyncResult<void>;
    readonly files: (path: string, text: string) => AsyncResult<void>;
    readonly publicFiles: (path: string) => AsyncResult<void>;
    readonly sharing: () => AsyncResult<void>;
    readonly curricula: () => AsyncResult<void>;
  };
}

/* ---------- the sync's rows beside the key/value rows (docs/SYNC.md) ---------- */

/** The entry tables (cloud/supabase.sql §17): one row per entry (src/features/sync/domain/entry-tables.ts). */
export type EntryTable = 'source_files' | 'bridges' | 'bookmarks' | 'user_media';
/** One entry: its first id, its second (null for a table of one id) and its meta (JSON). */
export type Entry = readonly [a: string, b: string | null, meta: unknown];

export interface EntryTableServer {
  /** Every row of the table (every page: a partial list would drop the rest on this device). */
  list(table: EntryTable): AsyncResult<Entry[]>;
  /** Writes the entry (the server keeps the later change of an entry that carries meta.upd). */
  put(table: EntryTable, a: string, b: string | null, meta: unknown, options?: SendOptions): AsyncResult<void>;
  /** Removes the entry; with `upd`, only at that version (a row changed since stays). Missing is fine. */
  remove(table: EntryTable, a: string, b: string | null, upd: string | null, options?: SendOptions): AsyncResult<void>;
}

/** A conversation as the sync sees it: the canonical noema.conversation/v1 record (docs/CONVERSATIONS.md). */
export interface SyncConversation {
  readonly id: string;
  readonly updatedAt: string;
  readonly [field: string]: Json;
}

/** The cloud's conversations (noema_conversations, one row per record). */
export interface ConversationServer {
  /** Writes the records (an upsert by id). */
  put(records: readonly SyncConversation[], options?: SendOptions): AsyncResult<void>;
  /** The records written after the cursor (null: all), in that order, and the cursor of the last one. */
  since(cursor: string | null): AsyncResult<{ readonly records: readonly SyncConversation[]; readonly cursor: string | null }>;
}

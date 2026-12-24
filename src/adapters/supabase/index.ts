/** Supabase behind its anti-corruption layer: one client, the Auth and Remote ports over it. */
import { ok, type AsyncResult } from '../../kernel/result.ts';
import type { Auth } from '../../ports/auth.ts';
import type { CloudServer, ConversationServer, EntryTableServer } from '../../ports/cloud.ts';
import type { Remote } from '../../ports/remote.ts';
import { supabaseAuth } from './auth.ts';
import { SupabaseClient, type CallOptions, type SupabaseConfig } from './client.ts';
import { supabaseCloud } from './cloud.ts';
import { supabaseRemote, type SupabaseRemoteOptions } from './remote.ts';

export interface SupabaseParts {
  readonly auth: Auth;
  readonly remote: Remote;
  readonly server: CloudServer;
  readonly tables: EntryTableServer;
  readonly conversations: ConversationServer;
  /**
   * A REST call as the signed-in user → its JSON answer: the old screens' raw door (NoemaCloud.api, engine/curshare.js),
   * kept until the Roadmaps' sharing moves to src/features/roadmaps.
   */
  readonly call: (path: string, options?: CallOptions) => AsyncResult<unknown>;
}

export function createSupabase(config: SupabaseConfig, options: SupabaseRemoteOptions = {}): SupabaseParts {
  const client = new SupabaseClient(config);
  const parts = supabaseCloud(client, url => config.fetch(url, { method: 'GET', headers: {} }));
  return {
    auth: supabaseAuth(client),
    remote: supabaseRemote(client, options),
    server: parts.cloud,
    tables: parts.tables,
    conversations: parts.conversations,
    call: async (path, o) => {
      const r = await client.call(path, o);
      return r.ok ? ok(r.value.body) : r;
    },
  };
}

export { SESSION_KEY, versionAfter, type CallOptions, type FetchLike, type SupabaseConfig } from './client.ts';
export { BUCKETS, TABLES } from './remote.ts';

/* One MCP tool = one module under tools/: its definition (name, description, input schema — what tools/list shows Claude)
   and its handler. The handler gets arguments that passed the schema (validate.ts) and a context bound to the signed-in user. */
import type { ConnectorEnv } from './env.ts';
import type { EngineApi } from './engine/api.ts';
import type { Embedder } from './services/embed.ts';
import type { KvStore } from './services/kv.ts';
import type { RagStore } from './services/rag.ts';
import type { AppGlossary, Bridges, SourceFiles } from './services/rows.ts';
import type { Sagas } from './services/sagas.ts';
import type { Storage } from './services/storage.ts';
import type { AuthUser, Supabase } from './services/supabase.ts';
import { str } from './util.ts';
import type { JsonSchema } from './validate.ts';

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean };
}
export type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
export interface ToolResult {
  content: Content[];
  isError?: boolean;
}

export interface ToolContext {
  env: ConnectorEnv;
  engine: EngineApi;
  user: AuthUser;
  uid: string;
  sb: Supabase;
  kv: KvStore;
  storage: Storage;
  sourceFiles: SourceFiles;
  bridges: Bridges;
  /** the index of glossary cards shared across packs (cloud/supabase.sql §21) */
  glossary: AppGlossary;
  sagas: Sagas;
  /** the index of study sources (RAG, docs/RAG.md) */
  rag: RagStore;
  /** the Gemini embeddings (null: the server has no key — lexical search only) */
  embedder: Embedder | null;
}

/** Arguments as the schema let them through: properties of the declared types, nothing required missing. */
export type Args = Record<string, unknown>;

export interface Tool {
  definition: ToolDefinition;
  /** What to do with the tool's answer: sentences moved word for word out of its description (every turn of a session carries
   *  the descriptions; only an answer of this tool carries these). Added to each of its answers (docs/audits/token-usage-2026-12.md). */
  after?: string;
  /** when "after" applies (default: every answer): e.g. not to a peek that claims nothing */
  afterIf?: (args: Args, answer: string) => boolean;
  handler(args: Args, ctx: ToolContext): Promise<ToolResult>;
}

export const text = (t: string): ToolResult => ({ content: [{ type: 'text', text: t }] });
export const fail = (t: string): ToolResult => ({ content: [{ type: 'text', text: '❌ ' + t }], isError: true });

/** An argument as a trimmed string ('' when absent). */
export const argStr = (args: Args, k: string): string => str(args[k]).trim();
/** A yes/no argument given as a boolean or as "true" / "false". */
export const argFlag = (args: Args, k: string): boolean => args[k] === true || args[k] === 'true';
export const argOff = (args: Args, k: string): boolean => args[k] === false || args[k] === 'false';

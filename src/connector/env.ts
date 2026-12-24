/* What the connector is built with: the public configuration (no secrets), the documents it hands Claude, and the app's
   own engine code (docs/CLAUDE_CONNECTOR.md). tools/connector_bundle.mjs writes the first two into the bundle. */
import type { EngineApi } from './engine/api.ts';

export interface LibrarySubject {
  id: string;
  title?: string;
  kind?: string;
  counts?: { chapters?: number; exercises?: number } | null;
  version?: string | null;
  bridgeLocales?: Record<string, { coverage?: number; status?: string; path?: string }>;
}
export interface LibraryLanguage {
  id: string;
  title?: string;
  languages?: string[];
  path: string;
  profiles?: string | null;
}

export interface ConnectorConfig {
  siteUrl: string;
  supabaseUrl: string;
  supabaseKey: string;
  /** = NoemaCloud (src/composition/cloud.ts) chunkBytes: big files are stored in parts (tests use a small one) */
  storageChunkBytes?: number;
  library?: LibrarySubject[];
  languages?: LibraryLanguage[];
}

export interface PipelineStep {
  title?: string;
  what?: string;
  gate?: string;
  /** done once per chapter (true, "chapter") or per source ("source") */
  per?: boolean | string;
  deferrable?: boolean;
  doc?: string;
  check?: { local?: unknown; run?: unknown; mcp?: string; manual?: string };
  /** the model a step needs on a model handoff run: opus · sonnet · none · any (docs/PIPELINES.md §3b) */
  tier?: string;
  /** the plugin's subagent that does the step in Claude Code (agents/<role>.md) */
  role?: string;
}
export interface PipelineFlow {
  id: string;
  title: string;
  when: string;
  steps: string[];
}

export interface ConnectorDocs {
  workflow?: string;
  content?: string;
  visual?: string;
  interactive?: string;
  /** the full list of engines, short: each chapter's title and opening paragraph (tools/build.py engines_catalogue) */
  engines?: string;
  /** the content rules of every pack (docs/CONNECTOR_RULES.md): noema_pipeline detect / resume and a step of noema_curriculum_task hand them over */
  rules?: string;
  bridge?: string;
  pipelines?: string;
  languages?: string;
  /** tutor mode's core rules: skill/noema-tutor/SKILL.md (docs/TUTOR_MODE.md) */
  tutor?: string;
  pipelineSteps?: Record<string, PipelineStep>;
  pipelineFlows?: Record<string, PipelineFlow>;
}

export interface ConnectorData {
  config: ConnectorConfig;
  docs: ConnectorDocs;
}

/** The server's own secrets (Netlify environment variables, read by the composition root only — docs/RAG.md §8). */
export interface ConnectorSecrets {
  /** NOEMA_GEMINI_API_KEY: the embeddings of the index of sources (none: lexical search only) */
  geminiKey?: string;
  /** NOEMA_EMBED_MODEL (default gemini-embedding-2) */
  embedModel?: string;
  /** NOEMA_TUTOR_PAYWALL=1: tutor mode needs a plan after the free trial (docs/TUTOR_MODE.md §5); off: open to every account */
  tutorPaywall?: boolean;
}

export interface ConnectorEnv extends ConnectorData {
  engine: EngineApi;
  secrets?: ConnectorSecrets;
  /** the network (tests replace it); defaults to the runtime's fetch */
  fetch: typeof fetch;
}

export const trimSlash = (u: string): string => u.replace(/\/+$/, '');
export const siteFile = (cfg: ConnectorConfig, rel: string): string => trimSlash(cfg.siteUrl) + '/' + rel.replace(/^\//, '');

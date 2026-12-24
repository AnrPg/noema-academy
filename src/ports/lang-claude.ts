/**
 * The in-lesson Claude of the language courses (docs/LANGUAGES.md §7.4, §8, §10.1): what talks to an AI or to the
 * connector. Two ports, both answered in the page by the older clients until phase P4 moves them (engine/llm.js
 * NoemaCore.ai.llm, engine/cloud.js NoemaCloud: src/adapters/browser/lang-claude.ts), and by memory fakes in tests.
 *
 *  • LangLlm — one JSON answer from the learner's own model on this device (their Claude or Gemini key): the answer is
 *    checked against the schema and the caller's `validate`, and the model is asked to repair it up to `repairs` times.
 *    It REJECTS with the client's error, as the older callers expect (ADR 004's exception for the phase bridge): an
 *    Error with `code` (ai.no_key.any, ai.not_json, …) and `params`, read by NoemaI18n.err.
 *  • LangInbox — the connector's answers to the course's tasks (a:langin:<course>:<seq> rows of the account's cloud
 *    key-value table, written by the MCP connector): read, deleted once merged; the account's synced records are pulled
 *    before and pushed after a merge.
 */
import type { AiProviderId } from './ai.ts';

export interface LlmJsonRequest<T = unknown> {
  readonly acc: string;
  /** a provider the caller insists on; else the learner's (Claude first, then Gemini) */
  readonly provider?: AiProviderId;
  readonly system?: string;
  readonly prompt: string;
  /** the JSON Schema of the answer */
  readonly schema: object;
  /** the answer's name for the model (the forced tool's name) */
  readonly name: string;
  /** the client's default when left out (Claude: 32000) */
  readonly maxTokens?: number;
  /** the client's default when left out (2) */
  readonly repairs?: number;
  /** more checks than the schema: the problems found (empty: accepted) */
  readonly validate?: (data: T) => readonly string[];
  /** a repair is asked for these problems */
  readonly onRepair?: (problems: readonly string[]) => void;
  readonly signal?: AbortSignal;
}

export interface LlmJsonAnswer<T> {
  readonly data: T;
  readonly provider: AiProviderId;
}

export interface LangLlm {
  /** the provider the learner can use now (a key on this device), or null */
  provider(acc: string): AiProviderId | null;
  json<T>(req: LlmJsonRequest<T>): Promise<LlmJsonAnswer<T>>;
  /** a text pasted by the learner (a fence or prose around it is dropped); throws when it is not JSON */
  parseJSON(text: string): unknown;
}

/** A row of the inbox: its key, the stored text, when it was written (ISO). */
export interface InboxRow {
  readonly key: string;
  readonly value: string;
  readonly updatedAt: string;
}

export interface LangInbox {
  /** the account is the one signed in to the cloud (only then has it an inbox) */
  signedIn(acc: string): boolean;
  rows(prefix: string): Promise<readonly InboxRow[]>;
  remove(key: string): Promise<void>;
  /** the account's newest synced records (another device may have merged some answers) */
  pull(acc: string): Promise<void>;
  /** the account's records to the cloud (before their answers leave the inbox) */
  push(acc: string): Promise<void>;
}

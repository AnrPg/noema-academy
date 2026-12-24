/**
 * Code-agent port: an AI that works for many turns in a code-execution sandbox of its vendor, with a skill uploaded to the
 * learner's own workspace, the learner's files, web search and the app's client tools (docs/CLAUDE_CONNECTOR.md §A:
 * "Create with Claude" inside the app). Today one vendor offers it: the Claude API (src/adapters/claude/agent.ts).
 *
 * The conversation of a job is the vendor's own transcript: its messages are opaque values (TranscriptMessage) that the
 * application keeps, stores and hands back, and only the adapter makes or reads them. Everything else crosses the port
 * in its own vocabulary: the first message, the tool results, the progress steps, the stop reason, the usage, the
 * refusals the application can work around.
 */
import type { NoemaError } from '../kernel/errors.ts';
import type { AsyncResult } from '../kernel/result.ts';
import type { ToolCall, ToolSpec, Usage } from './ai.ts';
import type { Json } from './common.ts';

/** One message of the vendor's transcript (opaque outside the adapter; JSON, so a job can be stored). */
export type TranscriptMessage = Json;

/** A file of the learner, uploaded to the vendor's file store. */
export interface AgentFile {
  readonly fileId: string;
  readonly name: string;
  readonly type: string;
}

/** The first message of a job: the text, then the files (into the sandbox; PDFs as documents when the sandbox refuses them). */
export interface FirstMessage {
  readonly text: string;
  readonly files: readonly AgentFile[];
  readonly pdfAsDocuments: boolean;
  /** A text after the files. */
  readonly note?: string;
}

export interface AgentToolResult {
  readonly callId: string;
  readonly text: string;
  readonly isError?: boolean;
  /** A picture the agent looks at (JPEG, base64). */
  readonly image?: { readonly mediaType: string; readonly data: string };
}

export interface AgentTurnRequest {
  readonly model: string;
  readonly system: string;
  readonly skillId: string;
  readonly containerId: string | null;
  /** The app's tools (answered with toolResults). */
  readonly tools: readonly ToolSpec[];
  /** Web search with at most this many searches (null: none). */
  readonly webSearch: number | null;
  /** Reading web pages, at most this many (null: none). */
  readonly webFetch: number | null;
  readonly transcript: readonly TranscriptMessage[];
  readonly maxTokens?: number;
  readonly signal?: AbortSignal;
}

/** What the agent did in a turn, for the progress lines. */
export type AgentStep =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'search'; readonly query: string }
  | { readonly kind: 'fetch'; readonly url: string }
  | { readonly kind: 'command'; readonly command: string }
  | { readonly kind: 'file'; readonly view: boolean; readonly path: string }
  | { readonly kind: 'tool'; readonly name: string; readonly input: Json };

/** end: done talking · pause: a long server-side turn, send again · tool_call: answer toolCalls · max_tokens: say "Continue." */
export type AgentStop = 'end' | 'pause' | 'tool_call' | 'max_tokens' | 'refused' | 'other';

export interface AgentTurn {
  /** The agent's message, appended to the transcript as it is. */
  readonly message: TranscriptMessage;
  readonly steps: readonly AgentStep[];
  readonly toolCalls: readonly ToolCall[];
  /** Files the sandbox wrote this turn. */
  readonly outputFiles: readonly string[];
  readonly text: string;
  readonly stop: AgentStop;
  readonly usage: Usage & { readonly searches: number };
  readonly containerId: string | null;
}

export interface AgentFileInfo {
  readonly id: string;
  readonly filename: string;
  readonly size: number;
}

/** A refusal of the vendor the application works around: PDFs not taken in the sandbox, search or page reading off for
    this key, the sandbox expired. */
export type AgentRefusal = 'pdf_in_container' | 'web_search' | 'web_fetch' | 'container_gone';

export interface CodeAgent {
  /** The skill in the key's workspace, uploaded once and as a new version when it changed. onStep says which happens. */
  ensureSkill(name: string, zip: Blob, onStep?: (step: 'adding' | 'updating') => void): AsyncResult<string>;
  upload(file: Blob, name: string, signal?: AbortSignal): AsyncResult<string>;
  turn(request: AgentTurnRequest): AsyncResult<AgentTurn>;
  fileInfo(id: string): AsyncResult<AgentFileInfo>;
  download(id: string): AsyncResult<Blob>;
  /** What a refusal of the vendor may be that the application can do without (none: a real failure); the application
      takes the first one that applies to the job. */
  refusals(e: NoemaError): readonly AgentRefusal[];
  /* the transcript's messages */
  firstMessage(m: FirstMessage): TranscriptMessage;
  userText(text: string): TranscriptMessage;
  toolResults(results: readonly AgentToolResult[]): TranscriptMessage;
  /** The app's tool calls of a message (an assistant turn that was cut by a reload). */
  pendingCalls(message: TranscriptMessage | undefined): readonly ToolCall[];
}

/** Makes the agent of a key. */
export type CodeAgentFactory = (apiKey: string) => CodeAgent;

/**
 * The CodeAgent port over the Claude API (docs/CLAUDE_CONNECTOR.md §A), behind its anti-corruption layer: the skill in the
 * key's workspace (Skills API, uploaded once and as a new version when it changes), the learner's files (Files API),
 * turns of the Messages API with the code-execution container, the skill, web search / web fetch and the app's tools,
 * prompt caching on the system text and the newest user turn. The transcript is Anthropic's messages as they are
 * (stored with the job); the turn's content blocks become the port's steps, tool calls, output files and stop reason.
 */
import type { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import type { ToolCall } from '../../ports/ai.ts';
import type {
  AgentFileInfo,
  AgentRefusal,
  AgentStep,
  AgentStop,
  AgentToolResult,
  AgentTurn,
  AgentTurnRequest,
  CodeAgent,
  FirstMessage,
  TranscriptMessage,
} from '../../ports/code-agent.ts';
import type { Json } from '../../ports/common.ts';
import type { KeyValueStore } from '../../ports/storage.ts';
import type { HttpFetch, Sleep } from '../local/http.ts';
import { claudeHttp } from './http.ts';

export interface ClaudeAgentOptions {
  readonly apiKey: string;
  readonly fetch: HttpFetch;
  readonly baseUrl?: string;
  readonly sleep?: Sleep;
  /** Where the skill's id and version are remembered per key (this device). */
  readonly store: KeyValueStore;
}

type Block = { readonly [k: string]: Json };
interface Message {
  readonly role: 'user' | 'assistant';
  readonly content: Json;
}

async function sha(buf: ArrayBuffer | Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', buf as BufferSource);
  return [...new Uint8Array(d)]
    .slice(0, 8)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Prompt caching: the system text and the newest user turn (≤ 4 breakpoints in all). */
export function withCache(messages: readonly TranscriptMessage[]): Json[] {
  const ms = (messages as unknown as readonly Message[]).map(m => ({
    ...m,
    content: Array.isArray(m.content)
      ? (m.content as Block[]).map(b => {
          if (!('cache_control' in b)) return b;
          return Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'cache_control'));
        })
      : m.content,
  }));
  for (let i = ms.length - 1; i >= 0; i--) {
    const m = ms[i];
    if (m?.role === 'user' && Array.isArray(m.content) && m.content.length) {
      const c = m.content as Json[];
      c[c.length - 1] = { ...(c[c.length - 1] as Block), cache_control: { type: 'ephemeral' } };
      break;
    }
  }
  return ms;
}

/** A content block → the step it shows ('' blocks show none). */
export function stepOf(b: Block): AgentStep | null {
  const input = (b['input'] ?? {}) as { [k: string]: Json };
  const str = (v: Json | undefined): string => (typeof v === 'string' ? v : '');
  if (b['type'] === 'text') return str(b['text']).trim() ? { kind: 'text', text: str(b['text']) } : null;
  if (b['type'] === 'server_tool_use') {
    const name = str(b['name']);
    if (name === 'web_search') return { kind: 'search', query: str(input['query']) };
    if (name === 'web_fetch') return { kind: 'fetch', url: str(input['url']) };
    if (/bash/.test(name)) return { kind: 'command', command: str(input['command']) };
    if (/text_editor/.test(name)) return { kind: 'file', view: input['command'] === 'view', path: str(input['path']) };
  }
  if (b['type'] === 'tool_use') return { kind: 'tool', name: str(b['name']), input: b['input'] ?? null };
  return null;
}

const fileIdsIn = (blocks: readonly Block[]): string[] => {
  const ids: string[] = [];
  for (const b of blocks) {
    const c = b['content'] as { content?: Array<{ file_id?: string }> } | undefined;
    if (typeof b['type'] === 'string' && /code_execution_tool_result$/.test(b['type']) && c && Array.isArray(c.content))
      for (const x of c.content) if (x.file_id) ids.push(x.file_id);
  }
  return ids;
};

const STOPS: { readonly [k: string]: AgentStop } = {
  end_turn: 'end',
  stop_sequence: 'end',
  pause_turn: 'pause',
  tool_use: 'tool_call',
  max_tokens: 'max_tokens',
  refusal: 'refused',
};

const toolCallsIn = (blocks: readonly Block[]): ToolCall[] =>
  blocks
    .filter(b => b['type'] === 'tool_use')
    .map(b => ({
      id: typeof b['id'] === 'string' ? b['id'] : '',
      name: typeof b['name'] === 'string' ? b['name'] : '',
      input: b['input'] ?? null,
    }));

export function claudeAgent(o: ClaudeAgentOptions): CodeAgent {
  const http = claudeHttp(o);
  async function call<T>(
    path: string,
    {
      method = 'GET',
      json,
      form,
      raw = false,
      signal,
      retries = 6,
    }: { method?: string; json?: Json; form?: FormData; raw?: boolean; signal?: AbortSignal; retries?: number } = {},
  ): AsyncResult<T> {
    return http.withRetries(signal, retries, async () => {
      const res = await o.fetch(http.base + path, {
        method,
        headers: http.headers(json !== undefined),
        ...(json !== undefined ? { body: JSON.stringify(json) } : form ? { body: form } : {}),
        ...(signal ? { signal } : {}),
      });
      if (!res.ok) throw await http.failure(res);
      return (raw ? res : res.status === 204 ? null : await res.json()) as T;
    });
  }

  return {
    async ensureSkill(name, zip, onStep) {
      const ver = await sha(await zip.arrayBuffer());
      const sk = 'noema-device:claudeSkill:' + (await sha(new TextEncoder().encode(o.apiKey)));
      let cached: { id?: string; ver?: string } | null = null;
      const c = o.store.get(sk);
      try {
        cached = c.ok && c.value ? (JSON.parse(c.value) as { id?: string; ver?: string }) : null;
      } catch {
        cached = null; // an unreadable note: asked again
      }
      // the multipart field is "files[]" in the API reference and "files" in some examples: both are tried
      let field = 'files[]';
      const form = (extra: (f: FormData) => FormData): FormData => {
        const f = new FormData();
        f.append(field, new Blob([zip], { type: 'application/zip' }), name + '.zip');
        return extra(f);
      };
      const post = async (path: string, extra: (f: FormData) => FormData): AsyncResult<{ id: string }> => {
        const r = await call<{ id: string }>(path, { method: 'POST', form: form(extra) });
        if (r.ok || r.error.status !== 400 || field === 'files') return r;
        field = 'files';
        return call<{ id: string }>(path, { method: 'POST', form: form(extra) });
      };
      const remember = (id: string): string => {
        o.store.set(sk, JSON.stringify({ id, ver }));
        return id;
      };
      let id = cached?.id ?? null;
      if (id) {
        const r = await call(`/v1/skills/${id}`, { retries: 2 });
        if (!r.ok) {
          if (r.error.status === 404) id = null;
          else return r;
        }
      }
      if (!id) {
        // maybe uploaded from another device or browser: found by its name
        const l = await call<{ data?: Array<{ id: string; name?: string; display_title?: string; display_name?: string }> }>(
          '/v1/skills?source=custom&limit=100',
          { retries: 2 },
        );
        if (l.ok)
          id = (l.value.data ?? []).find(s => (s.display_title ?? s.display_name ?? s.name) === name || s.name === name)?.id ?? null;
      }
      if (id && cached?.id === id && cached.ver === ver) return ok(id);
      if (id) {
        onStep?.('updating');
        const r = await post(`/v1/skills/${id}/versions`, f => f);
        return r.ok ? ok(remember(id)) : r;
      }
      onStep?.('adding');
      const r = await post('/v1/skills', f => {
        f.append('display_title', name);
        return f;
      });
      return r.ok ? ok(remember(r.value.id)) : r;
    },
    async upload(file, name, signal) {
      const f = new FormData();
      f.append('file', file, name);
      const r = await call<{ id: string }>('/v1/files', { method: 'POST', form: f, retries: 3, ...(signal ? { signal } : {}) });
      return r.ok ? ok(r.value.id) : r;
    },
    async turn(q: AgentTurnRequest): AsyncResult<AgentTurn> {
      const tools: Json[] = [
        { type: 'code_execution_20250825', name: 'code_execution' },
        ...(q.webSearch != null ? [{ type: 'web_search_20250305', name: 'web_search', max_uses: q.webSearch }] : []),
        ...(q.webFetch != null ? [{ type: 'web_fetch_20250910', name: 'web_fetch', max_uses: q.webFetch }] : []),
        ...q.tools.map(t => ({ name: t.name, description: t.description, input_schema: t.inputSchema })),
      ];
      const body: Json = {
        model: q.model,
        max_tokens: q.maxTokens ?? 16000,
        system: [{ type: 'text', text: q.system, cache_control: { type: 'ephemeral' } }],
        container: {
          ...(q.containerId ? { id: q.containerId } : {}),
          skills: [{ type: 'custom', skill_id: q.skillId, version: 'latest' }],
        },
        tools,
        messages: withCache(q.transcript),
      };
      const r = await call<{
        content?: Block[];
        stop_reason?: string;
        container?: { id?: string };
        usage?: {
          input_tokens?: number;
          output_tokens?: number;
          cache_read_input_tokens?: number;
          cache_creation_input_tokens?: number;
          server_tool_use?: { web_search_requests?: number };
        };
      }>('/v1/messages', { method: 'POST', json: body, ...(q.signal ? { signal: q.signal } : {}) });
      if (!r.ok) return r;
      const content = r.value.content ?? [],
        u = r.value.usage ?? {};
      return ok({
        message: { role: 'assistant', content },
        steps: content.flatMap(b => {
          const s = stepOf(b);
          return s ? [s] : [];
        }),
        toolCalls: toolCallsIn(content),
        outputFiles: fileIdsIn(content),
        text: content
          .filter(b => b['type'] === 'text')
          .map(b => (typeof b['text'] === 'string' ? b['text'] : ''))
          .join('\n')
          .trim(),
        stop: STOPS[r.value.stop_reason ?? ''] ?? 'other',
        usage: {
          input: u.input_tokens ?? 0,
          output: u.output_tokens ?? 0,
          cacheRead: u.cache_read_input_tokens ?? 0,
          cacheWrite: u.cache_creation_input_tokens ?? 0,
          searches: u.server_tool_use?.web_search_requests ?? 0,
        },
        containerId: r.value.container?.id ?? null,
      });
    },
    async fileInfo(id): AsyncResult<AgentFileInfo> {
      const r = await call<{ filename?: string; size_bytes?: number }>('/v1/files/' + id, { retries: 3 });
      return r.ok ? ok({ id, filename: r.value.filename ?? '', size: r.value.size_bytes ?? 0 }) : r;
    },
    async download(id): AsyncResult<Blob> {
      const r = await call<Response>(`/v1/files/${id}/content`, { raw: true, retries: 3 });
      if (!r.ok) return r;
      try {
        return ok(await r.value.blob());
      } catch (e) {
        return err(http.networkError(e));
      }
    },
    refusals(e: NoemaError): AgentRefusal[] {
      const m = e.message,
        out: AgentRefusal[] = [];
      if (e.status === 400 && /container_upload|file type|not supported/i.test(m)) out.push('pdf_in_container');
      if (e.status === 400 && /web.?search/i.test(m)) out.push('web_search');
      if (e.status === 400 && /web.?fetch/i.test(m)) out.push('web_fetch');
      if (e.status === 404 && /container/i.test(m)) out.push('container_gone');
      return out;
    },
    firstMessage(m: FirstMessage): TranscriptMessage {
      const blocks: Json[] = [{ type: 'text', text: m.text }];
      for (const f of m.files)
        blocks.push(
          m.pdfAsDocuments && /pdf/.test(f.type)
            ? { type: 'document', source: { type: 'file', file_id: f.fileId }, title: f.name }
            : { type: 'container_upload', file_id: f.fileId },
        );
      if (m.note) blocks.push({ type: 'text', text: m.note });
      return { role: 'user', content: blocks };
    },
    userText: text => ({ role: 'user', content: [{ type: 'text', text }] }),
    toolResults: (results: readonly AgentToolResult[]) => ({
      role: 'user',
      content: results.map(x =>
        x.image
          ? {
              type: 'tool_result',
              tool_use_id: x.callId,
              content: [
                { type: 'text', text: x.text },
                { type: 'image', source: { type: 'base64', media_type: x.image.mediaType, data: x.image.data } },
              ],
              ...(x.isError ? { is_error: true } : {}),
            }
          : { type: 'tool_result', tool_use_id: x.callId, content: x.text, ...(x.isError ? { is_error: true } : {}) },
      ),
    }),
    pendingCalls(message) {
      const m = message as Message | undefined;
      return m?.role === 'assistant' && Array.isArray(m.content) ? toolCallsIn(m.content as Block[]) : [];
    },
  };
}

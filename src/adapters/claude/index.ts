/**
 * The AI port over the Claude Messages API, behind its anti-corruption layer: the port's parts, tools and tool choice →
 * Anthropic's content blocks; its streamed events (always streamed, so long answers never time out) → the port's
 * answer, stop reason and usage; its HTTP failures → the contract codes ai.* with the English words the app
 * always used (docs/i18n.md §6.2). Transient failures (429, 529, 5xx, a dropped connection) are retried with back-off.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult, type Result } from '../../kernel/result.ts';
import type { AI, ChatRequest, ChatResponse, ContentPart, ModelInfo, StopReason, ToolCall, WebSource } from '../../ports/ai.ts';
import type { Json } from '../../ports/common.ts';
import { sseData, type HttpFetch, type Sleep } from '../local/http.ts';
import { claudeError, claudeHttp } from './http.ts';

export { CLAUDE_API_VERSION, claudeError } from './http.ts';

export interface ClaudeOptions {
  readonly apiKey: string;
  readonly fetch: HttpFetch;
  readonly baseUrl?: string;
  /** The model when a request names none; left out: the newest Sonnet this key can use (else its newest model). */
  readonly defaultModel?: string;
  readonly maxRetries?: number;
  readonly sleep?: Sleep;
}

const noKey = (): NoemaError => new NoemaError('ai.no_key.device', 'No Claude API key on this device.');

/* ---------- the port's request → the Messages API body ---------- */
type Block = { [key: string]: Json };
function toBlock(p: ContentPart): Block {
  switch (p.type) {
    case 'text':
      return { type: 'text', text: p.text };
    case 'image':
      return { type: 'image', source: { type: 'base64', media_type: p.mediaType, data: p.data } };
    case 'document':
      return {
        type: 'document',
        source: { type: 'base64', media_type: p.mediaType, data: p.data },
        ...(p.title ? { title: p.title } : {}),
      };
    case 'media': // the Messages API reads no sound or video
      return { type: 'text', text: `[${p.title ?? 'file'} (${p.mediaType}): this model cannot read sound or video]` }; // i18n-ignore (words for the AI)
    case 'tool_call':
      return { type: 'tool_use', id: p.id, name: p.name, input: p.input };
    case 'tool_result':
      return { type: 'tool_result', tool_use_id: p.callId, content: p.content, ...(p.isError ? { is_error: true } : {}) };
  }
}
export function claudeBody(r: ChatRequest, model: string): Block {
  const jsonRule = r.json
    ? `\n\nAnswer with exactly one JSON value (no prose, no code fence)${r.jsonSchema ? ` that matches this JSON Schema:\n${JSON.stringify(r.jsonSchema)}` : '.'}`
    : '';
  const system = (r.system ?? '') + jsonRule;
  const body: Block = {
    model,
    max_tokens: r.maxTokens ?? 16000,
    stream: true,
    messages: r.messages.map(m => ({ role: m.role, content: m.content.map(toBlock) })),
  };
  if (system) body['system'] = [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }];
  if (r.temperature !== undefined) body['temperature'] = r.temperature;
  const tools: Json[] = (r.tools ?? []).map(t => ({ name: t.name, description: t.description, input_schema: t.inputSchema }));
  if (r.webSearch) tools.push({ type: 'web_search_20250305', name: 'web_search', max_uses: 8 });
  if (tools.length) body['tools'] = tools;
  if (r.toolChoice && r.tools?.length) {
    const c = r.toolChoice;
    body['tool_choice'] = typeof c === 'object' ? { type: 'tool', name: c.tool } : { type: c };
  }
  return body;
}

const STOPS: { readonly [k: string]: StopReason } = {
  end_turn: 'end',
  stop_sequence: 'end',
  max_tokens: 'max_tokens',
  tool_use: 'tool_call',
  refusal: 'refused',
  pause_turn: 'other',
};

interface Draft {
  kind: 'text' | 'tool' | 'other';
  text: string;
  id: string;
  name: string;
  json: string;
}

/** The streamed events → the port's answer. Throws a NoemaError (an `error` event, a broken tool input). */
async function readStream(res: Response, r: ChatRequest, model: string): Promise<ChatResponse> {
  if (!res.body) throw new NoemaError('ai.api', 'Claude sent an empty answer', { params: { status: res.status, detail: 'empty body' } });
  const drafts: Array<Draft | undefined> = []; // by the stream's block index (a block may never start)
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const sources: WebSource[] = [];
  let stop: StopReason = 'other',
    seenModel = model;
  for await (const data of sseData(res.body, r.signal)) {
    let d: { [k: string]: unknown };
    try {
      d = JSON.parse(data) as { [k: string]: unknown };
    } catch {
      continue;
    } // a keep-alive or a line that is not an event
    const t = d['type'];
    if (t === 'message_start') {
      const m = d['message'] as { model?: string; usage?: Record<string, number> } | undefined;
      if (m?.model) seenModel = m.model;
      usage.input += m?.usage?.['input_tokens'] ?? 0;
      usage.cacheRead += m?.usage?.['cache_read_input_tokens'] ?? 0;
      usage.cacheWrite += m?.usage?.['cache_creation_input_tokens'] ?? 0;
      usage.output += m?.usage?.['output_tokens'] ?? 0;
    } else if (t === 'content_block_start') {
      const b = d['content_block'] as
        { type?: string; text?: string; id?: string; name?: string; content?: Array<{ url?: string; title?: string }> } | undefined;
      if (b?.type === 'web_search_tool_result' && Array.isArray(b.content))
        for (const w of b.content) if (w.url) sources.push({ title: w.title ?? w.url, url: w.url });
      drafts[d['index'] as number] = {
        kind: b?.type === 'text' ? 'text' : b?.type === 'tool_use' ? 'tool' : 'other',
        text: b?.text ?? '',
        id: b?.id ?? '',
        name: b?.name ?? '',
        json: '',
      };
    } else if (t === 'content_block_delta') {
      const x = drafts[d['index'] as number],
        delta = d['delta'] as { type?: string; text?: string; partial_json?: string } | undefined;
      if (!x || !delta) continue;
      if (delta.type === 'text_delta' && delta.text) {
        x.text += delta.text;
        r.onDelta?.({ type: 'text', text: delta.text });
      } else if (delta.type === 'input_json_delta' && delta.partial_json) {
        x.json += delta.partial_json;
        r.onDelta?.({ type: 'tool_input', callId: x.id, name: x.name, partialJson: delta.partial_json });
      }
    } else if (t === 'message_delta') {
      const delta = d['delta'] as { stop_reason?: string } | undefined,
        u = d['usage'] as { output_tokens?: number } | undefined;
      if (delta?.stop_reason) stop = STOPS[delta.stop_reason] ?? 'other';
      if (u?.output_tokens) usage.output = Math.max(usage.output, u.output_tokens);
    } else if (t === 'error') {
      const e = d['error'] as { type?: string; message?: string } | undefined;
      throw claudeError(0, e?.type ?? '', e?.message ?? 'stream error');
    }
  }
  const content: ContentPart[] = [],
    toolCalls: ToolCall[] = [];
  for (const x of drafts) {
    if (!x) continue;
    if (x.kind === 'text' && x.text) content.push({ type: 'text', text: x.text });
    if (x.kind === 'tool') {
      let input: Json;
      try {
        input = x.json ? (JSON.parse(x.json) as Json) : {};
      } catch (e) {
        if (stop === 'max_tokens') {
          input = null;
        } // cut off by the token limit: the caller sees stop = max_tokens
        else throw new NoemaError('ai.not_json', 'The answer was not valid JSON.', { cause: e });
      }
      content.push({ type: 'tool_call', id: x.id, name: x.name, input });
      toolCalls.push({ id: x.id, name: x.name, input });
    }
  }
  const text = content.flatMap(p => (p.type === 'text' ? [p.text] : [])).join('');
  return { provider: 'claude', model: seenModel, content, text, toolCalls, stop, usage, ...(sources.length ? { sources } : {}) };
}

export function claudeAI(o: ClaudeOptions): AI {
  const http = claudeHttp(o),
    base = http.base,
    maxRetries = o.maxRetries ?? 5;
  const headers = (json: boolean): Record<string, string> => http.headers(json);
  const withRetries = <T>(signal: AbortSignal | undefined, attempt: (n: number) => Promise<T>): AsyncResult<T> =>
    http.withRetries(signal, maxRetries, attempt);
  const failure = (res: Response): Promise<NoemaError> => http.failure(res);

  let chosen: AsyncResult<string> | null = null;
  /** The model of a request: its own, the configured default, else the newest Sonnet of the key's models (asked once). */
  const modelFor = async (r: ChatRequest): AsyncResult<string> => {
    if (r.model) return ok(r.model);
    if (o.defaultModel) return ok(o.defaultModel);
    const pick: AsyncResult<string> = (chosen ??= ai.models().then((ms): Result<string> => {
      if (!ms.ok) {
        chosen = null;
        return ms;
      } // asked again next time (the key may be fixed meanwhile)
      const id = (ms.value.find(m => /sonnet/i.test(m.id)) ?? ms.value[0])?.id;
      return id ? ok(id) : err(new NoemaError('ai.api', 'this key can use no model', { params: { status: 0, detail: 'no models' } }));
    }));
    return pick;
  };

  const ai: AI = {
    provider: 'claude',
    async chat(r) {
      if (!o.apiKey) return err(noKey());
      const m = await modelFor(r);
      if (!m.ok) return m;
      const model = m.value;
      const body = JSON.stringify(claudeBody(r, model));
      return withRetries(r.signal, async () => {
        const res = await o.fetch(base + '/v1/messages', {
          method: 'POST',
          headers: headers(true),
          body,
          ...(r.signal ? { signal: r.signal } : {}),
        });
        if (!res.ok) throw await failure(res);
        return readStream(res, r, model);
      });
    },
    async models(): AsyncResult<ModelInfo[]> {
      if (!o.apiKey) return err(noKey());
      return withRetries(undefined, async () => {
        const res = await o.fetch(base + '/v1/models?limit=100', { method: 'GET', headers: headers(false) });
        if (!res.ok) throw await failure(res);
        const j = (await res.json()) as { data?: Array<{ id: string; display_name?: string }> };
        return (j.data ?? []).map(m => ({ id: m.id, name: m.display_name ?? m.id }));
      });
    },
  };
  return ai;
}

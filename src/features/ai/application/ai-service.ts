/**
 * The learner's own AI, for the app's agents (Roadmaps, the pack generator, the language lessons, translation): which
 * keys this device has, the Claude model to use, one JSON answer that matches a schema — validated and repaired by the
 * model itself — and a research brief grounded in a web search. Keys never leave the browser (docs/i18n.md §10).
 *
 * Claude answers through a tool call (forced when the model allows it); a model that refuses a forced tool call is asked
 * with tool choice auto, one that refuses tools with the schema in the prompt, and what works is remembered per model
 * (`noema-device:claude-json-mode:<model>`). Gemini answers in JSON mode with the schema in the prompt.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type AsyncResult, type Result } from '../../../kernel/result.ts';
import type { AI, AiProviderId, ChatMessage, ModelInfo, Usage, WebSource } from '../../../ports/ai.ts';
import type { Json } from '../../../ports/common.ts';
import type { KeyValueStore } from '../../../ports/storage.ts';
import { checkJson, type Schema } from '../domain/json-check.ts';
import { parseJsonText } from '../domain/json-text.ts';
import { defaultClaudeModel, pickProvider, type Availability } from '../domain/providers.ts';

/** The account's AI settings (a:settings): the Gemini key typed there, its models, the reply language. */
export interface AiSettings {
  readonly apiKey?: string;
  readonly model?: string;
  readonly models?: readonly string[];
  readonly chatLang?: string;
}

export interface AiServiceDeps {
  /** This device's store (the Claude key when remembered, the Gemini key, the JSON mode per model). */
  readonly device: KeyValueStore;
  /** This tab's store (the Claude key when not remembered). */
  readonly session: KeyValueStore;
  /** The account's settings. */
  readonly settings: (acc: string) => AiSettings;
  /** The account's chosen Claude model (⚙️ Settings → Claude), '' when none. */
  readonly chosenClaudeModel: (acc: string) => string;
  /** A Gemini key the app or the account carries when the device has none ('' when none). */
  readonly fallbackGeminiKey: () => string;
  /** The AI of a provider for a key (the AI port). */
  readonly ai: (provider: AiProviderId, apiKey: string) => AI;
}

export interface JsonRequest {
  readonly acc: string;
  readonly provider?: AiProviderId | 'auto' | null;
  readonly model?: string | null;
  readonly system: string;
  readonly prompt: string;
  readonly schema: Schema;
  /** The tool's name (Claude). */
  readonly name?: string;
  readonly toolDescription?: string;
  /** A semantic check after the schema's: its problems go back to the model. */
  readonly validate?: (data: unknown) => readonly string[] | null | undefined;
  /** Rounds of repair after the first answer (default 2). */
  readonly repairs?: number;
  readonly maxTokens?: number;
  readonly signal?: AbortSignal;
  /** The answer's length so far, now and then while it streams. */
  readonly onProgress?: (chars: number) => void;
  readonly onRepair?: (problems: readonly string[], round: number) => void;
}

export interface JsonAnswer {
  readonly data: unknown;
  readonly usage: Usage;
  readonly provider: AiProviderId;
}

export interface ResearchRequest {
  readonly system: string;
  readonly prompt: string;
  readonly model?: string;
  readonly signal?: AbortSignal;
}

type JsonMode = 'forced' | 'auto' | 'text';
const MODES: readonly JsonMode[] = ['forced', 'auto', 'text'];

/* i18n-ignore-start */ // the English .message of each coded error and the prompts for the model
const noKeyAny = (): NoemaError => new NoemaError('ai.no_key.any', 'Add a Claude API key or a Gemini key first.');
const noKeyClaude = (): NoemaError => new NoemaError('ai.no_key.claude', 'Add a Claude API key first (⚙️ Settings → Claude).');
const noKeyGemini = (): NoemaError => new NoemaError('ai.no_key.gemini', 'No Gemini key (⚙️ Settings).');

export function createAiService(d: AiServiceDeps) {
  const claudeKeyName = (acc: string): string => 'noema-device:anthropicKey:' + acc;
  const read = (s: KeyValueStore, k: string): string => {
    const r = s.get(k);
    return r.ok ? (r.value ?? '') : '';
  };

  /** The learner's Claude API key: on THIS device only (never synced, never in backups), for this tab or remembered. */
  const claudeKey = {
    get: (acc: string): string => read(d.session, claudeKeyName(acc)) || read(d.device, claudeKeyName(acc)),
    set(acc: string, key: string, remember: boolean): Result<void> {
      claudeKey.forget(acc);
      return (remember ? d.device : d.session).set(claudeKeyName(acc), key.trim());
    },
    remembered: (acc: string): boolean => !!read(d.device, claudeKeyName(acc)),
    forget(acc: string): void {
      d.device.delete(claudeKeyName(acc));
      d.session.delete(claudeKeyName(acc));
    },
  };
  const geminiKey = (acc: string): string =>
    read(d.device, 'noema-device:geminiKey:' + acc) || d.settings(acc).apiKey || d.fallbackGeminiKey();
  const keys = (acc: string): { claude: string; gemini: string } => ({ claude: claudeKey.get(acc), gemini: geminiKey(acc) });
  const available = (acc: string): Availability => {
    const k = keys(acc);
    return { claude: !!k.claude, gemini: !!k.gemini };
  };
  const pick = (acc: string, pref = 'auto'): AiProviderId | null => pickProvider(available(acc), pref);

  /** The models a Claude key can use, best first. */
  const claudeModels = (key: string): AsyncResult<ModelInfo[]> => d.ai('claude', key).models();
  const modelCache = new Map<string, AsyncResult<string>>();
  /** A Claude call's model: the one chosen in ⚙️ Settings → Claude, else the newest Sonnet the key can use. */
  async function claudeModel(acc: string): AsyncResult<string> {
    const chosen = d.chosenClaudeModel(acc);
    if (chosen) return ok(chosen);
    const key = claudeKey.get(acc);
    if (!key) return err(noKeyClaude());
    let p = modelCache.get(key);
    if (!p) {
      p = claudeModels(key).then(ms => {
        if (!ms.ok) modelCache.delete(key); // asked again next time
        return ms.ok ? ok(defaultClaudeModel(ms.value)) : ms;
      });
      modelCache.set(key, p);
    }
    return p;
  }
  const geminiModel = (acc: string, want?: string | null): string => {
    if (want) return want;
    const s = d.settings(acc);
    return s.model || s.models?.[0] || 'gemini-flash-latest';
  };
  const modeKey = (m: string): string => 'noema-device:claude-json-mode:' + m;
  const modeOf = (m: string): JsonMode => {
    const v = read(d.device, modeKey(m));
    return (MODES as readonly string[]).includes(v) ? (v as JsonMode) : 'forced';
  };

  /** Ask for one JSON object that matches `schema` (repaired by the model up to `repairs` times). */
  async function json(o: JsonRequest): AsyncResult<JsonAnswer> {
    const provider = o.provider && o.provider !== 'auto' ? o.provider : pick(o.acc);
    if (!provider) return err(noKeyAny());
    const apiKey = provider === 'claude' ? claudeKey.get(o.acc) : geminiKey(o.acc);
    if (!apiKey)
      return err(provider === 'claude' ? new NoemaError('ai.no_key.device', 'No Claude API key on this device.') : noKeyGemini());
    let model: string;
    if (provider === 'claude') {
      const m = o.model ? ok(o.model) : await claudeModel(o.acc);
      if (!m.ok) return m;
      model = m.value;
    } else model = geminiModel(o.acc, o.model);
    const ai = d.ai(provider, apiKey);
    const name = o.name || 'submit';
    const schemaJson = o.schema as unknown as { [k: string]: Json };
    const tool = {
      name,
      description: o.toolDescription || 'Submit the answer (the whole JSON object) with this tool.',
      inputSchema: schemaJson,
    };
    const total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    let history: ChatMessage[] = [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text:
              o.prompt +
              (provider === 'gemini'
                ? `\n\nReturn exactly one JSON object that matches this JSON Schema (no prose, no code fence):\n${JSON.stringify(o.schema)}`
                : `\n\nSubmit the result by calling the tool "${name}".`),
          },
        ],
      },
    ];
    let mode: JsonMode = provider === 'claude' ? modeOf(model) : 'text';
    let errs: readonly string[] = [];
    for (let round = 0; round <= (o.repairs ?? 2); round++) {
      let n = 0,
        chars = 0;
      const onDelta = o.onProgress
        ? (x: { type: string; text?: string; partialJson?: string }): void => {
            chars += (x.text ?? x.partialJson ?? '').length;
            if (++n % 40 === 0) o.onProgress?.(chars);
          }
        : undefined;
      const r =
        provider === 'claude'
          ? await ai.chat({
              model,
              system:
                o.system +
                (mode === 'text'
                  ? `\n\nAnswer with exactly one JSON object (no prose, no code fence) that matches this JSON Schema:\n${JSON.stringify(o.schema)}`
                  : mode === 'auto'
                    ? `\n\nAlways answer by calling the tool "${name}" with the complete result — never in plain text.`
                    : ''),
              messages: history,
              ...(mode === 'text' ? {} : { tools: [tool], toolChoice: mode === 'forced' ? { tool: name } : ('auto' as const) }),
              maxTokens: o.maxTokens || 32000,
              ...(o.signal ? { signal: o.signal } : {}),
              ...(onDelta ? { onDelta } : {}),
            })
          : await ai.chat({
              model,
              system: o.system,
              messages: history,
              json: true,
              temperature: 0.6,
              ...(o.maxTokens ? { maxTokens: o.maxTokens } : {}),
              ...(o.signal ? { signal: o.signal } : {}),
              ...(onDelta ? { onDelta } : {}),
            });
      if (!r.ok) {
        const e = r.error;
        // the model does not take a forced tool call (or tools at all): asked again without, and remembered for this model
        if (
          provider === 'claude' &&
          e.code === 'ai.unsupported' &&
          mode !== 'text' &&
          (e.params['feature'] === 'tools' || mode === 'forced')
        ) {
          mode = e.params['feature'] === 'tools' ? 'text' : 'auto';
          d.device.set(modeKey(model), mode);
          round--;
          continue;
        }
        if (e.code !== 'ai.not_json') return r;
        errs = [e.message];
      } else {
        const a = r.value;
        for (const k of ['input', 'output', 'cacheRead', 'cacheWrite'] as const) total[k] += a.usage[k];
        const call = a.toolCalls.find(c => c.name === name) ?? a.toolCalls[0];
        const truncated = a.stop === 'max_tokens';
        const last = call && call.input !== null ? JSON.stringify(call.input) : a.text;
        const parsed: Result<unknown> = call && call.input !== null ? ok(call.input) : parseJsonText(a.text);
        if (!parsed.ok)
          errs = [truncated ? 'The answer was cut off (too long). Be more concise: shorter texts, same structure.' : parsed.error.message];
        else {
          errs = checkJson(o.schema, parsed.value);
          if (!errs.length && o.validate) errs = o.validate(parsed.value) ?? [];
          if (!errs.length) return ok({ data: parsed.value, usage: total, provider });
        }
        history = history.concat({ role: 'assistant', content: [{ type: 'text', text: last.slice(0, 60000) || '(no answer)' }] });
      }
      o.onRepair?.(errs, round);
      if (history[history.length - 1]?.role !== 'assistant')
        history = history.concat({ role: 'assistant', content: [{ type: 'text', text: '(no answer)' }] });
      history = history.concat({
        role: 'user',
        content: [
          {
            type: 'text',
            text: `Your answer has these problems:\n- ${errs.slice(0, 30).join('\n- ')}\nFix ALL of them and ${provider === 'claude' && mode !== 'text' ? `call the tool "${name}" again with the complete corrected object` : 'return the complete corrected JSON object'}.`,
          },
        ],
      });
    }
    const vendor = provider === 'claude' ? 'Claude' : 'Gemini';
    return err(
      new NoemaError('ai.invalid', `The ${vendor} answer still had problems: ${errs.slice(0, 5).join('; ')}`, {
        params: { provider: vendor, problems: errs.slice(0, 5).join('; ') },
      }),
    );
  }

  /** Gemini + Google Search: a research brief with its sources (in-browser generation of new material). */
  async function research(acc: string, q: ResearchRequest): AsyncResult<{ text: string; sources: readonly WebSource[]; usage: Usage }> {
    const key = geminiKey(acc);
    if (!key) return err(noKeyGemini());
    const r = await d.ai('gemini', key).chat({
      model: geminiModel(acc, q.model),
      system: q.system,
      messages: [{ role: 'user', content: [{ type: 'text', text: q.prompt }] }],
      webSearch: true,
      temperature: 0.6,
      maxTokens: 16000,
      ...(q.signal ? { signal: q.signal } : {}),
    });
    return r.ok ? ok({ text: r.value.text, sources: r.value.sources ?? [], usage: r.value.usage }) : r;
  }

  return { claudeKey, geminiKey, keys, available, pick, claudeModels, claudeModel, geminiModel, json, research };
}
/* i18n-ignore-end */

export type AiService = ReturnType<typeof createAiService>;

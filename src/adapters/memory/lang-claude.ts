/**
 * The in-lesson Claude's ports for tests (src/ports/lang-claude.ts): a model whose answers the test scripts (each answer
 * checked by the request's validate, repaired from the next scripted answer like the real client), and an inbox in memory.
 */
import type { AiProviderId } from '../../ports/ai.ts';
import type { InboxRow, LangInbox, LangLlm, LlmJsonRequest } from '../../ports/lang-claude.ts';

export interface MemoryLlm extends LangLlm {
  /** the learner's key on every account (null: none) */
  key: AiProviderId | null;
  /** an account's own key (wins over key) */
  readonly keys: Map<string, AiProviderId | null>;
  /** the next answers, in order (a function answers from the request) */
  readonly answers: unknown[];
  /** every request, in order */
  readonly asked: LlmJsonRequest[];
}

export function memoryLlm(key: AiProviderId | null = 'claude'): MemoryLlm {
  const m: MemoryLlm = {
    key,
    keys: new Map(),
    answers: [],
    asked: [],
    provider: acc => (m.keys.has(acc) ? (m.keys.get(acc) ?? null) : m.key),
    async json<T>(req: LlmJsonRequest<T>) {
      await Promise.resolve();
      const provider = req.provider ?? m.provider(req.acc);
      if (!provider) throw Object.assign(new Error('Add a Claude API key or a Gemini key first.'), { code: 'ai.no_key.any', params: {} });
      m.asked.push(req as LlmJsonRequest);
      let problems: readonly string[] = [];
      for (let round = 0; round <= (req.repairs ?? 2); round++) {
        if (req.signal?.aborted) throw Object.assign(new Error('Stopped.'), { code: 'ai.aborted', params: {} });
        const next = m.answers.shift();
        if (next === undefined) throw Object.assign(new Error('no answer scripted'), { code: 'ai.network', params: {} });
        const data = (typeof next === 'function' ? (next as (r: LlmJsonRequest) => unknown)(req as LlmJsonRequest) : next) as T;
        problems = req.validate?.(data) ?? [];
        if (!problems.length) return { data, provider };
        req.onRepair?.(problems);
      }
      throw Object.assign(new Error(`The answer still had problems: ${problems.slice(0, 5).join('; ')}`), {
        code: 'ai.invalid',
        params: { problems: problems.slice(0, 5).join('; ') },
      });
    },
    parseJSON(text) {
      const t = text
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```\s*$/, '')
        .trim();
      return JSON.parse(t) as unknown;
    },
  };
  return m;
}

export interface MemoryInbox extends LangInbox {
  /** the signed-in account (null: none) */
  account: string | null;
  readonly table: Map<string, InboxRow>;
  pulls: number;
  pushes: number;
  /** the order of pushes and removals, to check that records reach the cloud first */
  readonly log: string[];
}

export function memoryInbox(account: string | null = null): MemoryInbox {
  const m: MemoryInbox = {
    account,
    table: new Map(),
    pulls: 0,
    pushes: 0,
    log: [],
    signedIn: acc => !!m.account && acc === m.account,
    rows: prefix => Promise.resolve([...m.table.values()].filter(r => r.key.startsWith(prefix)).sort((a, b) => a.key.localeCompare(b.key))),
    remove(key) {
      m.table.delete(key);
      m.log.push('remove ' + key);
      return Promise.resolve();
    },
    pull() {
      m.pulls++;
      return Promise.resolve();
    },
    push() {
      m.pushes++;
      m.log.push('push');
      return Promise.resolve();
    },
  };
  return m;
}

/**
 * The in-lesson Claude's ports in the page (src/ports/lang-claude.ts), over the older clients until phase P4 moves them:
 * LangLlm over engine/llm.js (NoemaCore.ai.llm: the learner's Claude or Gemini key on this device, JSON with repairs),
 * LangInbox over engine/cloud.js (window.NoemaCloud: the signed-in account's key-value rows, pull and push).
 * The globals are looked up at each call (they load after build/app.js).
 */
import type { AiProviderId } from '../../ports/ai.ts';
import type { InboxRow, LangInbox, LangLlm, LlmJsonAnswer, LlmJsonRequest } from '../../ports/lang-claude.ts';

/** What the adapters use of the page. */
export interface LangClaudePage {
  NoemaCore?: {
    cloud?: {
      session?(): { readonly user: { readonly id: string } } | null;
      kvRows?(prefix: string): Promise<readonly { key: string; value: string; updated_at?: string }[] | null>;
      kvDelete?(key: string): Promise<unknown>;
      pull?(acc: string): Promise<unknown>;
      push?(acc: string): Promise<unknown>;
    };
    ai?: {
      llm?: {
        pick?(acc: string): string | null;
        json(o: Readonly<Record<string, unknown>>): Promise<{ data: unknown; provider: string }>;
        parseJSON(text: string): unknown;
      };
    };
  };
}

type PageLlm = NonNullable<NonNullable<NonNullable<LangClaudePage['NoemaCore']>['ai']>['llm']>;
type PageCloud = NonNullable<LangClaudePage['NoemaCore']>['cloud'];
const page = (): LangClaudePage => globalThis as unknown as LangClaudePage;
const asProvider = (p: unknown): AiProviderId | null => (p === 'claude' || p === 'gemini' ? p : null);

export function browserLangLlm(g: () => LangClaudePage = page): LangLlm {
  const client = (): PageLlm => {
    const L = g().NoemaCore?.ai?.llm;
    if (!L) throw Object.assign(new Error('No AI client loaded.'), { code: 'ai.no_key.any', params: {} }); // the learner is asked for a key
    return L;
  };
  return {
    provider: acc => asProvider(g().NoemaCore?.ai?.llm?.pick?.(acc) ?? null),
    async json<T>(req: LlmJsonRequest<T>): Promise<LlmJsonAnswer<T>> {
      const o: Record<string, unknown> = { acc: req.acc, prompt: req.prompt, schema: req.schema, name: req.name };
      if (req.provider) o['provider'] = req.provider;
      if (req.system !== undefined) o['system'] = req.system;
      if (req.maxTokens !== undefined) o['maxTokens'] = req.maxTokens;
      if (req.repairs !== undefined) o['repairs'] = req.repairs;
      if (req.validate) o['validate'] = req.validate;
      if (req.onRepair) o['onRepair'] = req.onRepair;
      if (req.signal) o['signal'] = req.signal;
      const r = await client().json(o);
      return { data: r.data as T, provider: asProvider(r.provider) ?? 'claude' };
    },
    parseJSON: text => client().parseJSON(text),
  };
}

export function browserLangInbox(g: () => LangClaudePage = page): LangInbox {
  const cloud = (): PageCloud => g().NoemaCore?.cloud;
  return {
    signedIn(acc) {
      const C = cloud();
      if (!C?.kvRows) return false;
      try {
        const s = C.session?.();
        return !!s && acc === 'u_' + s.user.id;
      } catch {
        return false; // a session that cannot be read: not signed in
      }
    },
    async rows(prefix): Promise<readonly InboxRow[]> {
      const rows = (await cloud()?.kvRows?.(prefix)) ?? [];
      return rows.map(r => ({ key: r.key, value: r.value, updatedAt: r.updated_at ?? '' }));
    },
    async remove(key) {
      await cloud()?.kvDelete?.(key);
    },
    async pull(acc) {
      await cloud()?.pull?.(acc);
    },
    async push(acc) {
      await cloud()?.push?.(acc);
    },
  };
}

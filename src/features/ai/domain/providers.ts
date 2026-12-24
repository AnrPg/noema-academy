/** Which AI the learner's keys reach, and the Claude models' prices (for the on-screen estimates; Console → Usage is exact). */
import type { AiProviderId } from '../../../ports/ai.ts';

export interface Availability {
  readonly claude: boolean;
  readonly gemini: boolean;
}
export type ProviderPref = AiProviderId | 'auto';

/** The provider of a request: the one asked for when its key is here, else Claude (best quality), else Gemini, else none. */
export function pickProvider(a: Availability, pref: string = 'auto'): AiProviderId | null {
  if ((pref === 'claude' || pref === 'gemini') && a[pref]) return pref;
  return a.claude ? 'claude' : a.gemini ? 'gemini' : null;
}

/** The form of a Claude API key (sk-ant-…). */
export const looksLikeClaudeKey = (k: unknown): boolean => typeof k === 'string' && /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(k.trim());

/** The default Claude model of a key's list: the newest Sonnet (good quality per dollar), else the newest model. */
export const defaultClaudeModel = (list: readonly { readonly id: string }[]): string =>
  (list.find(m => /sonnet/i.test(m.id)) ?? list[0])?.id ?? '';

export interface Price {
  readonly in: number;
  readonly out: number;
}
export type Prices = Partial<Record<'opus' | 'sonnet' | 'haiku', Price>>;
const PRICES: Record<'opus' | 'sonnet' | 'haiku', Price> = {
  opus: { in: 5, out: 25 },
  sonnet: { in: 3, out: 15 },
  haiku: { in: 1, out: 5 },
};

/** Dollars per million tokens of a model's family (the deployment's prices first). */
export function claudePrice(model: string, configured: Prices = {}): Price {
  const fam = /opus/i.test(model) ? 'opus' : /haiku/i.test(model) ? 'haiku' : 'sonnet';
  return configured[fam] ?? PRICES[fam];
}

export interface CostUsage {
  readonly input?: number;
  readonly output?: number;
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
  readonly searches?: number;
}
/** Dollars spent: tokens (cache writes 1.25×, reads 0.1× the input price) and web searches ($0.01 each). */
export function claudeCost(u: CostUsage | null | undefined, model: string, configured: Prices = {}): number {
  const p = claudePrice(model, configured),
    x = u ?? {};
  return (
    ((x.input ?? 0) * p.in + (x.cacheWrite ?? 0) * p.in * 1.25 + (x.cacheRead ?? 0) * p.in * 0.1 + (x.output ?? 0) * p.out) / 1e6 +
    (x.searches ?? 0) * 0.01
  );
}

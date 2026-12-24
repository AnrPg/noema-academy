/**
 * The AI providers' adapters (src/adapters/claude, src/adapters/gemini) behind the app's AI port: their code is the lazy
 * piece build/ai.js (src/composition/ai-piece.ts), run the first time an AI is asked something (no first paint needs it;
 * P4 review 1 R5). The factory hands out an AI at once (its provider is known); its calls load the piece first, and a piece
 * that does not load answers `piece.unavailable` (the learner reads loader.piece.unavailable; a later call tries again), or
 * `piece.stale` when it is of another build than the page's build/app.js.
 */
import type { ClaudeOptions } from '../adapters/claude/index.ts';
import type { GeminiOptions } from '../adapters/gemini/index.ts';
import { NoemaError } from '../kernel/errors.ts';
import { err, type AsyncResult } from '../kernel/result.ts';
import type { AI, AiFactory, AiProviderId } from '../ports/ai.ts';
import { token } from './container.ts';

/** Where build/ai.js leaves its adapters. */
export const AI_PIECE_KEY = '__noemaAiPiece';

/** what build/ai.js hands over: one maker per provider */
export interface AiPiece {
  readonly claude: (o: ClaudeOptions) => AI;
  readonly gemini: (o: GeminiOptions) => AI;
}

/** the load of build/ai.js (registered by the browser root, next to build/app.js) */
export const AI_PIECE = token<() => Promise<AiPiece>>('ai.piece', 'the load of build/ai.js');

/** how the root makes a provider's AI: its fetch and its base address (the site's config) */
export interface LazyAiOptions {
  readonly fetch: () => ClaudeOptions['fetch'];
  readonly baseUrl: (provider: AiProviderId) => string | undefined;
}

/** The AI factory over build/ai.js. */
export function lazyAiFactory(load: () => Promise<AiPiece>, o: LazyAiOptions): AiFactory {
  return (provider, apiKey) => {
    let made: Promise<AI> | null = null;
    const ai = (): Promise<AI> =>
      (made ??= load().then(p => {
        const base = o.baseUrl(provider);
        const opts = { apiKey, fetch: o.fetch(), ...(base ? { baseUrl: base } : {}) };
        return provider === 'claude' ? p.claude(opts) : p.gemini(opts);
      }));
    const call = async <T>(f: (a: AI) => AsyncResult<T>): AsyncResult<T> => {
      let a: AI;
      try {
        a = await ai();
      } catch (e) {
        made = null; // a failed load may be tried again
        const why = NoemaError.from(e, 'piece.unavailable');
        return err(
          why.code === 'piece.stale'
            ? why
            : new NoemaError('piece.unavailable', `the AI adapters (build/ai.js) did not load: ${why.message}`, { cause: e }),
        );
      }
      return f(a);
    };
    return { provider, chat: request => call(a => a.chat(request)), models: () => call(a => a.models()) };
  };
}

/**
 * The learner's own AI in the page (src/features/ai, src/features/pack-builder), composed for build/app.js:
 *
 *   NoemaCore.ai.llm      the agents' client: available · pick · keys · json · research · check · parseJSON · claudeModel ·
 *                         LLMError · langLabel · replyLang · chatRule · fieldsRule · sameLang
 *   NoemaCore.ai.claude   "Create with Claude": Key.{get, set, remembered, forget, looksValid} · models · defaultModel · cost ·
 *                         priceOf · create · run · answer · jobs · getJob · deleteJob · saveJob · webImage · fillWebPictures
 *
 * window.NoemaLLM and window.NoemaClaude are these two objects, with the API engine/llm.js and engine/claude.js had, for
 * the older scripts that still call them (engine/cur*.js, sourceplan.js, packgen.js, engine/app/*.js, engine/lang/*,
 * engine/src/70_account.js) and the Roadmap screens' data port. They speak the old code's language: exceptions instead of
 * Results. The pack builder's code (its prompts, the agent, the pictures) is the lazy piece build/pack-builder.js
 * (src/composition/pack-builder.ts), run the first time a job is made, run or listed.
 */
import { webKv } from '../adapters/browser/web-kv.ts';
import type { NoemaError } from '../kernel/errors.ts';
import { type ErrorParams } from '../kernel/errors.ts';
import type { AsyncResult } from '../kernel/result.ts';
import type { AiErrorKind } from '../ports/ai.ts';
import { aiErrorKind, type AiProviderId } from '../ports/ai.ts';
import type { KeyValueStore } from '../ports/storage.ts';
import {
  createAiService,
  type AiService,
  type AiSettings,
  type JsonRequest,
  type ResearchRequest,
} from '../features/ai/application/ai-service.ts';
import { checkJson, type Schema } from '../features/ai/domain/json-check.ts';
import { parseJsonText } from '../features/ai/domain/json-text.ts';
import {
  claudeCost,
  claudePrice,
  defaultClaudeModel,
  looksLikeClaudeKey,
  type CostUsage,
  type Prices,
} from '../features/ai/domain/providers.ts';
import { chatRule, fieldsRule, langLabel, replyLanguage, sameLang, type ReplyLang } from '../features/ai/domain/reply-language.ts';
import type { NewJob, Pack, PackJob } from '../features/pack-builder/domain/job.ts';
import type { CreateOptions, RunOptions } from '../features/pack-builder/application/pack-builder.ts';
import type { BridgeExtension } from './bridge.ts';
import { token, type Registration, type Resolver } from './container.ts';
import type { PackBuilderPiece } from './pack-builder-root.ts';
import { AI, CLOCK, CONFIG, ERRORS, I18N, STORAGE } from './tokens.ts';

/** What the AI reads of the page's globals (looked up at each call: the older scripts load after build/app.js). */
interface AiGlobals {
  NOEMA_CONFIG?: { claudePrices?: Prices; siteUrl?: string };
  DEFAULT_GEMINI_KEY?: string;
  Noema?: { account?: { id?: string } | null; local?: { geminiKey?: string } };
  NoemaI18n?: { locale?: string };
  location?: { protocol?: string; origin?: string };
}
const G = (): AiGlobals => globalThis;

/** The account's JSON value in a store ('' / {} when missing or not JSON). */
function jsonOf<T>(kv: KeyValueStore, key: string, fallback: T): T {
  const r = kv.get(key);
  if (!r.ok || !r.value) return fallback;
  try {
    return (JSON.parse(r.value) as T | null) ?? fallback;
  } catch {
    return fallback; // a hand-edited value: as if missing
  }
}

/** The AI service over this device's stores, the account's settings and the AI port. */
export function aiServiceOf(r: Resolver, session: KeyValueStore = webKv('sessionStorage')): AiService {
  const kv = r.get(STORAGE).kv;
  return createAiService({
    device: kv,
    session,
    settings: acc => jsonOf<AiSettings>(kv, `noema1:${acc}:a:settings`, {}),
    chosenClaudeModel: acc => jsonOf<string>(kv, `noema1:${acc}:a:claudeModel`, ''),
    fallbackGeminiKey: () => G().Noema?.local?.geminiKey || G().DEFAULT_GEMINI_KEY || '',
    ai: (provider, key) => r.get(AI)(provider, key),
  });
}

export const AI_SERVICE = token<AiService>('ai.service', "the learner's own AI: keys, models, JSON answers, research");
/** the load of build/pack-builder.js (registered by the browser root, next to build/app.js) */
export const PACK_BUILDER_PIECE = token<() => Promise<PackBuilderPiece>>('ai.packBuilderPiece', 'the load of build/pack-builder.js');

export const registerAi: Registration = c => {
  c.register(AI_SERVICE, r => aiServiceOf(r));
};

/* ---------- the old API: exceptions with .kind, .status, .code, .params ---------- */
const OLD_KIND: Partial<Record<AiErrorKind, string>> = {
  aborted: 'aborted',
  no_key: 'nokey',
  network: 'network',
  overloaded: 'overloaded',
};
/** The error engine/llm.js threw (its .kind tells "Stopped." from a failure; NoemaI18n.err(e) reads .code and .params). */
export class LLMError extends Error {
  readonly status: number;
  readonly kind: string;
  readonly code: string | null;
  readonly params: ErrorParams;
  constructor(message: string, status = 0, kind = 'api', code: string | null = null, params: ErrorParams = {}) {
    super(message);
    this.status = status;
    this.kind = kind;
    this.code = code;
    this.params = params;
  }
  static of(e: NoemaError): LLMError {
    const kind = e.code === 'ai.not_json' ? 'json' : e.code === 'ai.invalid' ? 'invalid' : (OLD_KIND[aiErrorKind(e)] ?? 'api');
    return new LLMError(e.message, e.status ?? 0, kind, e.code, e.params);
  }
}
const orThrow = async <T>(p: AsyncResult<T>): Promise<T> => {
  const r = await p;
  if (r.ok) return r.value;
  throw LLMError.of(r.error);
};

export interface LegacyLlmOptions {
  readonly service: AiService;
  /** The account's AI settings (the reply language). */
  readonly settings: (acc: string) => AiSettings;
  /** The open account when none is named. */
  readonly openAccount: () => string | null;
  readonly uiLocale: () => string;
}

/** window.NoemaLLM (engine/llm.js's API). */
export function legacyLlm(o: LegacyLlmOptions) {
  const s = o.service;
  return Object.freeze({
    available: (acc: string) => s.available(acc),
    pick: (acc: string, pref = 'auto') => s.pick(acc, pref),
    keys: (acc: string) => s.keys(acc),
    json: (q: JsonRequest & { provider?: AiProviderId | 'auto' | null }) => orThrow(s.json(q)),
    research: (acc: string, q: ResearchRequest) => orThrow(s.research(acc, q)),
    check: (schema: Schema, v: unknown) => checkJson(schema, v),
    parseJSON: (t: unknown): unknown => {
      const r = parseJsonText(t);
      if (r.ok) return r.value;
      throw LLMError.of(r.error);
    },
    claudeModel: (acc: string) => orThrow(s.claudeModel(acc)),
    LLMError,
    langLabel,
    /** → { code, auto, name, address }. pref: the chatLang setting ('' = automatic); without it, the account's (acc, else the open one). */
    replyLang(acc: string | null, pref?: string | null, uiLocale?: string): ReplyLang {
      const a = pref == null && !acc ? o.openAccount() : acc;
      const set = pref != null ? pref : a ? (o.settings(a).chatLang ?? '') : '';
      return replyLanguage(set, uiLocale || o.uiLocale());
    },
    chatRule,
    fieldsRule,
    sameLang,
  });
}
export type LegacyLlm = ReturnType<typeof legacyLlm>;

/** window.NoemaClaude (engine/claude.js's API). */
export function legacyClaude(service: AiService, prices: () => Prices, piece: () => Promise<PackBuilderPiece>) {
  const builder = async () => (await piece()).builder;
  const unwrapErr = (e: NoemaError): Error =>
    Object.assign(new Error(e.message), {
      code: e.code,
      params: e.params,
      status: e.status ?? 0,
      type: e.code === 'ai.aborted' ? 'aborted' : '',
    });
  const must = async <T>(p: AsyncResult<T>): Promise<T> => {
    const r = await p;
    if (r.ok) return r.value;
    throw unwrapErr(r.error);
  };
  return Object.freeze({
    Key: Object.freeze({
      get: (acc: string) => service.claudeKey.get(acc),
      set: (acc: string, key: string, remember: boolean) => {
        service.claudeKey.set(acc, key, remember);
      },
      remembered: (acc: string) => service.claudeKey.remembered(acc),
      forget: (acc: string) => {
        service.claudeKey.forget(acc);
      },
      looksValid: looksLikeClaudeKey,
    }),
    models: async (key: string) => (await must(service.claudeModels(key))).map(m => ({ id: m.id, name: m.name })),
    defaultModel: defaultClaudeModel,
    cost: (usage: CostUsage | null | undefined, model: string) => claudeCost(usage, model, prices()),
    priceOf: (model: string) => claudePrice(model, prices()),
    create: async (o: CreateOptions & NewJob) => must((await builder()).create(o)),
    run: async (job: PackJob, key: string, o?: RunOptions) => (await builder()).run(job, key, o),
    answer: async (job: PackJob, key: string, text: string, o?: RunOptions) => (await builder()).answer(job, key, text, o),
    jobs: async (acc: string) => (await builder()).jobs(acc),
    getJob: async (id: string) => must((await piece()).store.get(id)),
    deleteJob: async (id: string) => must((await piece()).store.delete(id)),
    saveJob: async (job: PackJob) => must((await piece()).store.put(job)),
    webImage: async (url: string) => must((await piece()).pictures.fetch(url)),
    fillWebPictures: async (pack: Pack, cache?: PackJob['images'], onLog?: (line: string) => void) =>
      (await builder()).fillWebPictures(pack, cache, onLog),
  });
}
export type LegacyClaude = ReturnType<typeof legacyClaude>;

export interface AiBridge {
  readonly llm: LegacyLlm;
  readonly claude: LegacyClaude;
}

/** NoemaCore.ai: the two old clients over the new code (published as window.NoemaLLM and window.NoemaClaude). */
export const aiBridge: BridgeExtension = {
  name: 'ai',
  build: (r): AiBridge => {
    const service = r.get(AI_SERVICE),
      kv = r.get(STORAGE).kv;
    const settings = (acc: string): AiSettings => jsonOf<AiSettings>(kv, `noema1:${acc}:a:settings`, {});
    const llm = legacyLlm({
      service,
      settings,
      openAccount: () => G().Noema?.account?.id || jsonOf<{ acc?: string }>(kv, 'noema1:current', {}).acc || null,
      uiLocale: () => G().NoemaI18n?.locale || 'en',
    });
    const prices = (): Prices => G().NOEMA_CONFIG?.claudePrices ?? {};
    return Object.freeze({ llm, claude: legacyClaude(service, prices, r.get(PACK_BUILDER_PIECE)) });
  },
};

/** What the pack builder's piece needs of the page (src/composition/pack-builder-root.ts). */
export function packBuilderNeeds(r: Resolver) {
  const cfg = r.get(CONFIG),
    i18n = r.get(I18N),
    clock = r.get(CLOCK),
    errors = r.get(ERRORS);
  return {
    kv: r.get(STORAGE).kv,
    anthropicBase: cfg.anthropicBase ?? '',
    site: (): string => {
      const g = G(),
        loc = g.location;
      return (g.NOEMA_CONFIG?.siteUrl || (loc?.protocol?.startsWith('http') ? (loc.origin ?? '') : '')).replace(/\/$/, '');
    },
    t: (key: string, params?: ErrorParams) => i18n.t(key, params),
    explain: (e: unknown) => i18n.err(e),
    usd: (x: number, d: number) =>
      i18n.format.number(x, {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: d,
        maximumFractionDigits: Math.max(d, 2),
        useGrouping: false,
      }),
    prices: (): Prices => G().NOEMA_CONFIG?.claudePrices ?? {},
    now: () => clock.now(),
    today: () => clock.today(),
    warn: (where: string, e: unknown) => {
      errors.report(e, { where, severity: 'warning' });
    },
  };
}
export type PackBuilderNeeds = ReturnType<typeof packBuilderNeeds>;

/** Publishes window.NoemaLLM and window.NoemaClaude (the old scripts' names) for NoemaCore.ai; writable like the old globals (suites stub them). */
export function publishAiGlobals(page: object, ai: AiBridge): void {
  for (const [name, value] of [
    ['NoemaLLM', ai.llm],
    ['NoemaClaude', ai.claude],
  ] as const)
    Object.defineProperty(page, name, { value, writable: true, enumerable: false, configurable: true });
}

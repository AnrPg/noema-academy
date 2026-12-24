/* The world of the Roadmaps' services in the connector (src/ports/roadmap-world.ts): what the tasks, their checks and the
   connector's tools use of it — engine/llm.js's checks (NoemaLLM, in the engine's scope) and the content rules' languages
   (NoemaCore.content). There is no learner's device here: no cloud of the app, no files, no viewer, no library, no page;
   what only the app's screens reach fails if it is ever called. */
import { NoemaError } from '../../kernel/errors.ts';
import type { LlmJsonRequest, RoadmapContent, RoadmapWorld } from '../../ports/roadmap-world.ts';
import type { LegacyScope } from './legacy.ts';

interface LlmGlobal {
  check(schema: unknown, data: unknown): string[];
  parseJSON(text: string): unknown;
  pick(account: string, provider: string): unknown;
  json<T>(o: LlmJsonRequest<T>): Promise<{ data: T }>;
  replyLang?(): { code: string; name: string; address?: string } | null;
}
interface ContentChecks {
  checkPack(pack: unknown): { errors: string[] };
  requiredLocales(language: string, scope: unknown): ReturnType<RoadmapContent['requiredLocales']>;
}

const notHere = (what: string): NoemaError => new NoemaError('dependency.unavailable', `${what} is not in the connector`);

/** scope: the engine's scope (read at the call: it is filled by the files after the services are made). */
export function connectorWorld(scope: () => LegacyScope, content: ContentChecks): RoadmapWorld {
  const L = (): LlmGlobal => {
    const l = scope()['NoemaLLM'] as LlmGlobal | undefined;
    if (!l) throw notHere('engine/llm.js');
    return l;
  };
  return {
    cloud: () => null,
    sourceFiles: () => null,
    viewer: () => null,
    bridges: () => null,
    library: () => {
      throw notHere("the learner's library");
    },
    learning: () => {
      throw notHere('the learning log');
    },
    page: () => {
      throw notHere('a page');
    },
    llm: () => ({
      check: (s, d) => L().check(s, d),
      parseJSON: t => L().parseJSON(t),
      pick: (a, p) => L().pick(a, p),
      json: o => L().json(o),
      replyLang: () => L().replyLang?.() ?? null,
    }),
    content: () => ({
      checkPack: pack => Promise.resolve(content.checkPack(pack)),
      requiredLocales(language, sc) {
        try {
          return content.requiredLocales(language, sc);
        } catch (e) {
          console.warn('[connector] requiredLocales', e); // a scope the rules refuse: the default languages
          return null;
        }
      },
    }),
    warn(where, e) {
      console.warn(`[connector] ${where}`, e);
    },
  };
}

/**
 * The pack builder's piece (build/pack-builder.js, src/composition/pack-builder.ts): the Claude agent, the web pictures and
 * the jobs' store wired to the pack builder (src/features/pack-builder). NoemaCore.ai.claude (src/composition/ai.ts) runs it
 * the first time a job is made, run or listed, with what the page gives it (packBuilderNeeds).
 */
import { browserPictures } from '../adapters/browser/web-pictures.ts';
import { idbJobStore } from '../adapters/browser/job-store.ts';
import { claudeAgent } from '../adapters/claude/agent.ts';
import { NoemaError } from '../kernel/errors.ts';
import { err, ok } from '../kernel/result.ts';
import type { JobStore } from '../ports/job-store.ts';
import type { PictureHit, WebPictures } from '../ports/web-pictures.ts';
import type { PackJob } from '../features/pack-builder/domain/job.ts';
import { createPackBuilder, SKILL_NAME, type PackBuilder } from '../features/pack-builder/application/pack-builder.ts';
import type { PackBuilderNeeds } from './ai.ts';

/** What the page hands the piece besides the root's services. */
export interface PackBuilderPage extends PackBuilderNeeds {
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** engine/imglib.js: a page or a Wikimedia file page → its picture; the collections that allow browsers. */
  readonly imgLib: () =>
    | {
        resolvePictureUrl?(url: string): string;
        searchImages?(q: string, o: { n: number; sources: string[] }): Promise<{ results: PictureHit[]; errors?: Record<string, string> }>;
      }
    | null
    | undefined;
  /** engine/srcfiles.js: a package → its pack and files. */
  readonly srcFiles: () =>
    | { readBundle(b: Blob): Promise<{ pack: unknown }>; bundleFiles(b: unknown, p: unknown): Promise<Record<string, Blob>> }
    | null
    | undefined;
}

export interface PackBuilderPiece {
  readonly builder: PackBuilder;
  readonly store: JobStore<PackJob>;
  readonly pictures: WebPictures;
}

export function packBuilderPiece(p: PackBuilderPage): PackBuilderPiece {
  const store = idbJobStore<PackJob>({
    name: 'noema-claude',
    store: 'jobs',
    indexedDB: () => (globalThis as { indexedDB?: IDBFactory }).indexedDB,
  });
  const pictures = browserPictures({
    fetch: p.fetch,
    site: p.site,
    resolve: url => p.imgLib()?.resolvePictureUrl?.(url) ?? url,
    explain: f => p.explain(f),
    fallbackSearch: (q, o) => {
      const lib = p.imgLib();
      return lib?.searchImages
        ? lib.searchImages(q, o)
        : Promise.reject(new NoemaError('img.unreachable', 'image search is not available here')); // i18n-ignore (English .message)
    },
  });
  const builder = createPackBuilder({
    agent: apiKey => claudeAgent({ apiKey, fetch: p.fetch, store: p.kv, ...(p.anthropicBase ? { baseUrl: p.anthropicBase } : {}) }),
    store,
    pictures,
    skillZip: async () => {
      const url = p.site() + `/downloads/${SKILL_NAME}.zip`;
      try {
        const r = await p.fetch(url, { cache: 'no-cache' });
        if (r.ok) return ok(await r.blob());
        return err(
          new NoemaError('ai.skill_unavailable', `Could not load the skill from Noema Academy (${r.status}).`, {
            params: { status: r.status },
          }),
        ); // i18n-ignore (English .message)
      } catch (e) {
        return err(
          new NoemaError('ai.skill_unavailable', 'Could not load the skill from Noema Academy (0).', { params: { status: 0 }, cause: e }),
        ); // i18n-ignore (English .message)
      }
    },
    readPackage: async zip => {
      const S = p.srcFiles();
      if (!S) throw new NoemaError('internal.unexpected', 'engine/srcfiles.js is not loaded');
      const b = await S.readBundle(zip);
      return { pack: b.pack, files: await S.bundleFiles(b, b.pack) };
    },
    now: p.now,
    today: p.today,
    newId: () => 'cj_' + p.now().toString(36) + Math.random().toString(36).slice(2, 6),
    t: p.t,
    explain: p.explain,
    usd: p.usd,
    prices: p.prices,
    warn: p.warn,
  });
  return { builder, store, pictures };
}

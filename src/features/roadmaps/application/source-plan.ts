/* noema-academy — 📚 From your sources (docs/FROM_SOURCES.md): the inventory of the material on this device and the AI's
   proposal; the rules are the domain's (domain/source-plan.ts). Published as NoemaCore.roadmaps.sourcePlan
   (window.NoemaSourcePlan keeps the older callers' API: errors are thrown, with readable text). */
import { relPath, type MaterialLike } from '../domain/import.ts';
import type { Roadmap } from '../domain/model.ts';
import {
  COURSE_MAX,
  MEDIA,
  S_SOURCE_PLAN,
  SOURCES_EN,
  SOURCE_PLAN_SYSTEM,
  checkPlan,
  courseBrief,
  courseMessage,
  estimate,
  extendFromClaude,
  fromAnswer,
  fromClaude,
  linkFromClaude,
  mapText,
  natural,
  prompt,
  roadmapImport,
  task,
  tidy,
  units,
  type CheckedDraft,
  type PromptOptions,
  type SourceItem,
  type SourcePlanResult,
} from '../domain/source-plan.ts';
import { textsOr, type Translate } from '../domain/texts.ts';
import { failure, must, refusal, type ServiceDeps } from './services.ts';

/** A file of the material as the page gives it (a File; `hint`: its path in a zip). */
export type MaterialFile = Blob & MaterialLike & { name: string };

export function createSourcePlan(deps: ServiceDeps) {
  const W = deps.world;
  const rt: Translate = (k, p) => textsOr(deps.texts?.()?.t, SOURCES_EN)(k, p);
  const refuse = refusal(rt);
  /* ---------- 1. what the material is ---------- */
  /** files → [{ path, name, size, type, kind, pages (a PDF's pages, else parts of ~3000 characters), paged, outline, excerpt }],
      in the order of their paths (numbers counted as numbers: “2 …” before “10 …”). */
  async function inventory(
    files: Iterable<MaterialFile>,
    { onLog = () => undefined }: { onLog?: (m: string) => void } = {},
  ): Promise<SourceItem<MaterialFile>[]> {
    const V = W.viewer(),
      out: SourceItem<MaterialFile>[] = [];
    const list = [...files].sort((a, b) => natural(relPath(a), relPath(b)));
    for (const [k, f] of list.entries()) {
      const path = relPath(f),
        kind = V ? V.kindOf(f.name, f.type || '') : 'unknown';
      const it: SourceItem<MaterialFile> = {
        path,
        name: f.name,
        size: f.size || 0,
        type: f.type || '',
        kind,
        pages: 0,
        paged: false,
        outline: [],
        excerpt: '',
        file: f,
      };
      onLog(`(${k + 1}/${list.length}) ${f.name}`);
      if (V && !MEDIA.test(kind)) {
        const r = await V.extract(f, f.name, { maxPages: 3 });
        if (r.ok) {
          const x = r.value;
          it.paged = kind === 'pdf';
          it.pages = x.pageCount || (x.pages ?? []).length || 0;
          it.outline = (x.outline ?? [])
            .slice(0, 150)
            .map(o => ({ title: (o.title ?? '').slice(0, 160), depth: o.depth || 0, page: o.page || null }));
          it.excerpt = (x.pages ?? []).join('\n').replace(/\s+/g, ' ').trim().slice(0, 900);
        } else W.warn('roadmap.sources.inventory', r.error); // an unreadable file still counts, by its size
      }
      out.push(it);
    }
    return out;
  }
  /** The AI's proposal with a key (Claude or Gemini): checked, sent back with its problems up to twice. */
  async function propose(
    acc: string,
    inv: readonly SourceItem[],
    {
      provider = 'auto',
      signal,
      onLog = () => undefined,
      ...o
    }: PromptOptions & { provider?: string; signal?: AbortSignal; onLog?: (m: string) => void } = {},
  ): Promise<SourcePlanResult> {
    if (!inv.length) throw refuse('input.invalid', 'roadmap.src.needFiles');
    const L = W.llm();
    const { data } = must(
      await L.json<CheckedDraft>({
        acc,
        provider: L.pick(acc, provider),
        signal,
        name: 'submit_source_plan',
        schema: S_SOURCE_PLAN,
        maxTokens: 16000,
        system: SOURCE_PLAN_SYSTEM,
        prompt: prompt(inv, o),
        validate: d => checkPlan(d, inv),
        onRepair: e => {
          onLog('↻ ' + rt('roadmap.fixing', { n: e.length }));
        },
      }),
    );
    return tidy(data, 'ai');
  }
  return Object.freeze({
    inventory,
    estimate: (inv: readonly SourceItem[], o: { title?: string } = {}): SourcePlanResult => {
      const r = estimate(inv, o, rt);
      if ('error' in r) throw failure('input.invalid', r.error);
      return r;
    },
    propose,
    task,
    fromAnswer: (text: unknown, inv: readonly SourceItem[]) => fromAnswer(text, inv, rt),
    fromClaude,
    extendFromClaude: (c: Roadmap | null | undefined, d: unknown, o: { independent?: boolean; prepare?: boolean; now?: number } = {}) =>
      extendFromClaude(c, d, { ...o, now: o.now ?? deps.clock.now() }),
    linkFromClaude: (c: Roadmap | null | undefined, d: unknown, o: { now?: number } = {}) =>
      linkFromClaude(c, d, { now: o.now ?? deps.clock.now(), unique: Math.random().toString(36).slice(2, 6) }),
    check: checkPlan,
    roadmapImport: (plan: SourcePlanResult, inv: readonly SourceItem<MaterialFile>[]) => {
      const r = roadmapImport(plan, inv, rt);
      if ('error' in r) throw failure('input.invalid', r.error);
      return r;
    },
    mapText,
    courseBrief,
    courseMessage,
    units,
    S_PLAN: S_SOURCE_PLAN,
    COURSE_MAX,
  });
}
export type SourcePlanService = ReturnType<typeof createSourcePlan>;

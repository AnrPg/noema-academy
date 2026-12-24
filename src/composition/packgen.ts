/**
 * The generator of browser-made packs (src/features/packgen) on the page — the module of the lazy piece build/packgen.js
 * (src/composition/packgen-piece.ts). Its seams are filled from the page as engine/packgen.js used them: the AI is
 * NoemaCore.ai.llm (src/features/ai, src/composition/ai.ts), the Roadmap side NoemaCurriculum (engine/curriculum.js) and NoemaCore.roadmaps, the files'
 * pages NoemaCore.viewer, the checks NoemaCore.content and NoemaCore.engines, the run store IndexedDB "noema-packgen", the content contract NoemaCore.authoring.
 */
import type { Clock } from '../ports/clock.ts';
import type { MessageParams } from '../ports/i18n.ts';
import { idbRecords } from '../adapters/browser/idb-records.ts';
import { createPackGenerator, type PackGenerator } from '../features/packgen/application/generate.ts';
import type { JsonRequest, PackGenAi, PackGenChecks, PackGenSteps, StepFile } from '../features/packgen/application/ports.ts';
import type { AuthoringSpec, Run } from '../features/packgen/domain/pack.ts';

type Fn = (...a: never[]) => unknown;
interface PageGlobals {
  NoemaCurriculum?: {
    LANG?: Readonly<Record<string, string>>;
    nodeBrief: (c: unknown, nodeId: string) => string;
    materialFile: (acc: string, c: unknown, nodeId: string, f: StepFile) => Promise<{ blob?: Blob } | null>;
  };
  NoemaCore?: {
    i18nRuntime?: { fmt: { langName: (code: string) => string } };
    ai?: {
      llm?: {
        research: (
          acc: string,
          o: unknown,
        ) => Promise<{ text: string; sources: { title?: string; url?: string }[]; usage?: { input?: number; output?: number } }>;
        json: (o: JsonRequest) => Promise<{ data: Record<string, unknown>; usage?: { input?: number; output?: number } }>;
        LLMError: new (message: string, status: number, kind: string) => Error;
      };
    };
    content: {
      checkPack: Fn;
      checkTranslation: Fn;
      requiredLocales: (lang: string, langs?: readonly string[]) => { translations: readonly string[] };
      enginesNamed: (pack: unknown) => readonly string[];
    };
    engines: { load: (names: readonly string[]) => Promise<unknown> };
    roadmaps?: { languagesOf?: (c: unknown) => readonly string[] | undefined };
    viewer: { extract: PackGenSteps['extract'] };
    authoring: { spec: () => Promise<AuthoringSpec> };
    errors: { report: (e: unknown, o: { where: string; severity: 'warning' }) => void };
  };
}

const page = (): PageGlobals => globalThis as PageGlobals;
const need = <T>(x: T | undefined, what: string): T => {
  if (x === undefined) throw new Error(`${what} is not on this page`); // i18n-ignore (a broken page: the script list)
  return x;
};
const core = (): NonNullable<PageGlobals['NoemaCore']> => need(page().NoemaCore, 'NoemaCore');
type Llm = NonNullable<NonNullable<NonNullable<PageGlobals['NoemaCore']>['ai']>['llm']>;
const llm = (): Llm => need(page().NoemaCore?.ai?.llm, 'NoemaCore.ai.llm');
const cur = (): NonNullable<PageGlobals['NoemaCurriculum']> => need(page().NoemaCurriculum, 'NoemaCurriculum');

const ai: PackGenAi = {
  research: (acc, o) => llm().research(acc, o),
  json: o => llm().json(o),
  stopped: () => new (llm().LLMError)('Stopped.', 0, 'aborted'), // i18n-ignore (an internal signal: kind 'aborted')
};

const checks: PackGenChecks = {
  checkPack: (pack, id, o) => core().content.checkPack(...([pack, id, o] as never[])) as ReturnType<PackGenChecks['checkPack']>,
  checkTranslation: (t, pack) =>
    core().content.checkTranslation(...([t, pack] as never[])) as ReturnType<PackGenChecks['checkTranslation']>,
  translations: (lang, langs) => core().content.requiredLocales(lang, langs).translations,
  loadEnginesOf: async pack => {
    await core().engines.load(core().content.enginesNamed(pack));
  },
};

const steps: PackGenSteps = {
  brief: (c, nodeId) => cur().nodeBrief(c, nodeId),
  languageName: code => page().NoemaCurriculum?.LANG?.[code] ?? code,
  localeName: code => page().NoemaCore?.i18nRuntime?.fmt.langName(code) ?? code,
  roadmapLanguages: c => core().roadmaps?.languagesOf?.(c),
  materialFile: async (acc, c, nodeId, f) => (await cur().materialFile(acc, c, nodeId, f))?.blob ?? null,
  extract: (blob, name, o) => core().viewer.extract(blob, name, o),
};

/** The content contract's texts: the lazy piece build/authoring.js (NoemaCore.authoring, src/composition/authoring-door.ts), once. */
let spec: Promise<AuthoringSpec> | null = null;
const authoring = (): Promise<AuthoringSpec> =>
  (spec ??= core()
    .authoring.spec()
    .catch((e: unknown) => {
      // without the contract the prompts still name the format (chapterPrompt): the generator goes on
      core().errors.report(e, { where: 'packgen.spec', severity: 'warning' });
      spec = null; // tried again next time
      return { content: '', visual: '' };
    }));

export interface PackGenPiece {
  readonly generator: PackGenerator;
}

export function packGenPiece(t: (key: string, params?: MessageParams) => string, clock: Pick<Clock, 'now'>): PackGenPiece {
  const store = idbRecords<Run>('noema-packgen', 'runs', 'id');
  return {
    generator: createPackGenerator({
      ai,
      checks,
      steps,
      runs: { get: id => store.get(id), put: r => store.put(r), remove: id => store.delete(id) },
      spec: authoring,
      now: () => clock.now(),
      t,
      report: (e, where) => {
        (globalThis as { NoemaCore?: { errors?: { report(e: unknown, o: object): unknown } } }).NoemaCore?.errors?.report(e, {
          where,
          severity: 'info',
        });
      },
    }),
  };
}

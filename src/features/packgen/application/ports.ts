/**
 * What the generator of browser-made packs needs (src/composition/packgen.ts fills each from the page): the AI, the
 * content checks, the Roadmap step's brief and files, the store that keeps a run between reloads, the content contract.
 */
import type { MessageParams } from '../../../ports/i18n.ts';
import type { AuthoringSpec, Run } from '../domain/pack.ts';
import type { JsonSchema } from '../domain/schemas.ts';

export interface Usage {
  readonly input?: number;
  readonly output?: number;
}

export interface JsonRequest {
  readonly acc: string;
  readonly provider: 'gemini';
  readonly model: string | undefined;
  readonly signal: AbortSignal | undefined;
  readonly system: string;
  readonly prompt: string;
  readonly schema: JsonSchema;
  readonly maxTokens?: number;
  readonly name?: string;
  /** The problems of an answer (they go back to the AI for repair); [] = good. */
  readonly validate?: (data: Record<string, unknown>) => string[];
  readonly onRepair?: (problems: readonly string[]) => void;
}

/** The AI (engine/llm.js, NoemaCore.ai.llm, until it moves): a failure rejects with the AI's own error (kind, code, params). */
export interface PackGenAi {
  research(
    acc: string,
    o: { readonly system: string; readonly prompt: string; readonly model: string | undefined; readonly signal: AbortSignal | undefined },
  ): Promise<{
    readonly text: string;
    readonly sources: readonly { readonly title?: string; readonly url?: string }[];
    readonly usage?: Usage;
  }>;
  json(o: JsonRequest): Promise<{ readonly data: Record<string, unknown>; readonly usage?: Usage }>;
  /** The error a stop is (the AI's own, kind 'aborted'): the Roadmap marks the step paused, not failed. */
  stopped(): unknown;
}

export interface CheckResult {
  readonly errors: readonly string[];
  readonly counts?: Readonly<Record<string, number>>;
}

/** The content checks (src/features/content, NoemaCore.content) and the engines they need. */
export interface PackGenChecks {
  checkPack(pack: unknown, id: string | null, o: { readonly strict: boolean; readonly bots?: boolean }): CheckResult;
  checkTranslation(translation: unknown, pack: unknown): CheckResult;
  /** The languages every chapter is translated into, besides the step's own. */
  translations(language: string, roadmapLanguages: readonly string[] | undefined): readonly string[];
  loadEnginesOf(pack: unknown): Promise<void>;
}

/** A file of the step's material, as the Roadmap lists it. */
export interface StepFile {
  readonly srcId: string;
  readonly name: string;
  readonly range?: readonly [number, number];
}

/** The Roadmap side (engine/curriculum.js, the viewer): the step's brief, its files and their pages. */
export interface PackGenSteps {
  brief(curriculum: unknown, nodeId: string): string;
  /** The name of the Roadmap's language in the prompts (NoemaCurriculum.LANG), else the code. */
  languageName(code: string): string;
  /** The name of a translation's language in the UI language (the progress lines). */
  localeName(code: string): string;
  roadmapLanguages(curriculum: unknown): readonly string[] | undefined;
  materialFile(acc: string, curriculum: unknown, nodeId: string, f: StepFile): Promise<Blob | null>;
  extract(
    blob: Blob,
    name: string,
    o: { readonly from?: number; readonly maxPages: number; readonly outline: false },
  ): Promise<{ readonly kind: string; readonly pages: readonly string[]; readonly first?: number; readonly pageCount?: number } | null>;
}

/** Where a run is kept between steps (the page's IndexedDB 'noema-packgen'), so a reload resumes it. */
export interface RunStore {
  get(id: string): Promise<Run | null>;
  put(run: Run): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface PackGenDeps {
  readonly ai: PackGenAi;
  readonly checks: PackGenChecks;
  readonly steps: PackGenSteps;
  readonly runs: RunStore;
  readonly spec: () => Promise<AuthoringSpec>;
  readonly now: () => number;
  /** The learner's words for a key of i18n/roadmaps (the progress lines). */
  readonly t: (key: string, params?: MessageParams) => string;
  /** A failure the learner is told of in other words (a progress line), kept in the error journal with its cause. */
  readonly report: (e: unknown, where: string) => void;
}

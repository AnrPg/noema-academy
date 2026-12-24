/**
 * What the course's screens use of the in-lesson Claude (NoemaCore.languages.claude: src/features/languages/application/
 * claude.ts over the learner's own key on this device, ADR 058): whether an AI can answer now, an open answer judged, the reader's AI text (only
 * the sentences the tokenizer accepts), the tutor's next message (its lines in the language learned checked against the
 * form index), comparison notes on request (D18). The prompts and the checks live there; the screens only draw.
 */
import type { LegacyCourse, LegacyLearner } from './runtime.ts';

/** A comparison note written by the AI (D18). */
export interface AiNote {
  readonly for: string;
  readonly rel: string;
  readonly text: string;
  readonly ai: true;
}

/** The languages and the tutor's name the AI is told. */
export interface LessonAiContext {
  readonly chatLang?: string;
  readonly native?: unknown;
  readonly tutorName?: string;
}

/** `Check` is the runtime's checkText result as the caller types it. */
export interface LessonAi<Check = unknown> {
  /** the provider the learner can use now, or null */
  provider(acc: string): string | null;
  /** an open answer judged (a translation, a rewrite, a composition): the AI's answer as the task's schema asks */
  judge(
    acc: string,
    C: LegacyCourse,
    L: LegacyLearner,
    code: string,
    task: Readonly<Record<string, unknown>>,
    o?: LessonAiContext,
  ): Promise<{ readonly data: Readonly<Record<string, unknown>>; readonly provider: string }>;
  readerText(
    acc: string,
    C: LegacyCourse,
    L: LegacyLearner,
    code: string,
    o?: LessonAiContext,
  ): Promise<{
    readonly title: string;
    /** every sentence the AI wrote */
    readonly all: number;
    readonly sentences: readonly { readonly text: string; readonly gloss: string; readonly check: Check }[];
  }>;
  tutorReply(
    acc: string,
    C: LegacyCourse,
    L: LegacyLearner,
    code: string,
    ctx: Readonly<Record<string, unknown>>,
    history: readonly { readonly role: 'user' | 'assistant' | 'error'; readonly text: string }[],
    o?: LessonAiContext,
  ): Promise<{ readonly reply: string; readonly target: readonly string[]; readonly check: readonly Check[]; readonly provider: string }>;
  notes(
    acc: string,
    C: LegacyCourse,
    L: LegacyLearner,
    code: string,
    fid: string,
    wanted: readonly { readonly code?: string; readonly name: string }[],
    o: { readonly langName: string; readonly native?: unknown },
  ): Promise<AiNote[]>;
}

/** The page's in-lesson Claude (null: this build has none: no AI button works). */
export function pageLessonAi<Check = unknown>(win: object = globalThis): LessonAi<Check> | null {
  const ai = (win as { NoemaCore?: { languages?: { claude?: unknown } } }).NoemaCore?.languages?.claude;
  return ai ? (ai as LessonAi<Check>) : null;
}

/**
 * The language runtime's progress hook in the page (ADR 053): the runtime (src/features/languages/domain lang-learner.ts
 * setProgressHook) hands every change of a learner to NoemaCore.languages.progress.hook — recorded as events of the learning
 * log, an answer's track scheduled by FSRS-6 — looked up at each call, so the runtime may load before the core or without it.
 * No core, no progress surface: the runtime schedules by SM-2 in L alone (as in Node, the connector and the parity harness).
 */
import type { ProgressHook } from '../features/languages/domain/lang-learner.ts';

interface ProgressGlobals {
  readonly NoemaCore?: { readonly languages?: { readonly progress?: { readonly hook?: ProgressHook } } };
}

export function pageProgressHook(g: ProgressGlobals = globalThis as ProgressGlobals): ProgressHook {
  const h = (): ProgressHook | null => g.NoemaCore?.languages?.progress?.hook ?? null;
  return {
    introduce: (L, ref) => h()?.introduce(L, ref),
    review: (L, ref, track, grade) => h()?.review(L, ref, track, grade) ?? null,
    check: (L, code, nid, score, day) => h()?.check(L, code, nid, score, day),
    step: (L, code, nid, step, day) => h()?.step(L, code, nid, step, day),
    practise: (L, code, fid, correct, total, day) => h()?.practise(L, code, fid, correct, total, day),
  };
}

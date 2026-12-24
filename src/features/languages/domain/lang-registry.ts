/**
 * The registries the later sections extend when their modules load: the exercise generators (GEN, used by exercises()) and the
 * session's extra steps (used by planSession()). A leaf module with no runtime imports, so it is evaluated before any section
 * whatever order the bundler visits the modules in (a section can be entered through a cycle before lang-exercises.ts runs).
 */
import type { GeneratorFn } from './lang-exercises.ts';
import type { SessionStepFn } from './lang-session.ts';

/** Generator registry: each section adds its exercise types here (GEN.paradigm = ctx => items), keeping exercises() one place. */
export const GEN: Record<string, GeneratorFn> = {};
/** Adds a section's generators to GEN (a later registration of a type replaces the earlier one, as an assignment would). */
export function registerGenerators(gens: Readonly<Record<string, GeneratorFn>>): void {
  Object.assign(GEN, gens);
}

/** The session steps added by later sections, in registration order. */
export const SESSION_STEPS: SessionStepFn[] = [];
/** Adds a section's step to every session plan (after the core's four). */
export function registerSessionStep(step: SessionStepFn): void {
  if (!SESSION_STEPS.includes(step)) SESSION_STEPS.push(step);
}

/**
 * Teacher development (context C18; plan TD0-BASE, docs/adr/062, and LX-TDX, docs/adr/063), shared by the operations'
 * schemas (src/contracts/operations/catalog/tdev.ts), the TrainingStore port and its adapters, the simulation engines
 * (src/engines/teaching, plugins of kind `simulation`) and the teacher-dev feature.
 *
 *  · A **scenario** is data: a short situation of teaching, its texts in the five languages of the app, the pedagogy
 *    catalogue's terms it practises, and what its engine needs. Two engines: `dialogue@1` (a few beats; each offers
 *    teaching moves) and `diagnosis@1` (a virtual learner with a hidden misconception from the misconception library;
 *    the teacher probes, then diagnoses).
 *  · A **simulation** is one run of a scenario: the scenario and its version, a seed and the teacher's actions. Its state
 *    is never stored: the engine folds the actions over the state the seed starts, so the same seed and the same actions
 *    give the same run, byte for byte (replay).
 *  · A **rehearsal** is a few simulations chosen for a lesson the teacher is about to teach (the terms it uses).
 *  · Everything here is the teacher's own: only they read it (row-level security), no manager or head teacher; events
 *    carry ids only.
 */
import { SETTINGS } from './settings/catalog.ts';
import { ORG_LOCALES, type OrgLocale } from './org.ts';

export const TDEV_LOCALES = ORG_LOCALES;
export type TdevLocale = OrgLocale;
/** A text in every language of the app's screens. */
export type Text = Readonly<Record<TdevLocale, string>>;

export const SCENARIO_FORMAT = 'noema.tdev-scenarios/1';
export const SCENARIO_ID_PATTERN = '^[a-z][a-z0-9-]{2,60}$';
export const SIMULATION_ID_PATTERN = '^sim_[A-Za-z0-9_-]{6,64}$';
export const REHEARSAL_ID_PATTERN = '^rh_[A-Za-z0-9_-]{6,64}$';
/** a beat, an option, an item or a misconception of a scenario */
export const PART_ID_PATTERN = '^[a-z0-9][a-z0-9-]{0,40}$';
export const ENGINE_IDS = ['dialogue@1', 'diagnosis@1'] as const;
export type EngineId = (typeof ENGINE_IDS)[number];
/** a seed: an unsigned 32-bit integer */
export const MAX_SEED = 4_294_967_295;
/** the most actions one simulation takes */
export const MAX_ACTIONS = 40;
export const MAX_REHEARSAL_TITLE = 120;
export const MAX_REHEARSAL_TERMS = 20;
/** the most scenarios one rehearsal chooses */
export const MAX_REHEARSAL_SCENARIOS = 4;
/** basis points: 10 000 is 1 */
export const BP = 10_000;

/** The four criteria of diagnostic competence (docs/adr/063). */
export const DIAGNOSTIC_CRITERIA = ['accuracy', 'probing', 'reconstruction', 'assessment'] as const;
export type DiagnosticCriterion = (typeof DIAGNOSTIC_CRITERIA)[number];
/** The hypothesis that the learner holds no misconception of the library (the right model). */
export const NO_MISCONCEPTION = 'none';

/* ── scenarios ───────────────────────────────────────────────────────────────────────────────────────────────────── */

interface ScenarioBase {
  readonly id: string;
  /** semver; a simulation keeps the version it ran */
  readonly version: string;
  readonly engine: EngineId;
  readonly title: Text;
  readonly summary: Text;
  /** the pedagogy catalogue's terms it practises (ids of library/pedagogy releases) */
  readonly terms: readonly string[];
  /** about how long one run takes */
  readonly minutes: number;
}

export interface DialogueOption {
  readonly id: string;
  readonly text: Text;
  /** the catalogue terms this move stands for */
  readonly terms: readonly string[];
  /** what the move does to each criterion of the scenario, −2 … 2 */
  readonly effects: Readonly<Record<string, number>>;
  /** what happens next in the class, and why (shown once it is chosen) */
  readonly feedback: Text;
  /** the beat it leads to (absent: the next beat in order; null: the end) */
  readonly next?: string | null;
}
export interface DialogueBeat {
  readonly id: string;
  /** the situations it may open with (the seed picks one) */
  readonly variants: readonly { readonly id: string; readonly text: Text }[];
  readonly options: readonly DialogueOption[];
}
export interface DialogueScenario extends ScenarioBase {
  readonly engine: 'dialogue@1';
  readonly criteria: readonly { readonly id: string; readonly label: Text }[];
  readonly beats: readonly DialogueBeat[];
}

/** An exercise of the diagnosis's bank, in the shape of a pack's exercise with options (CONTENT_SPEC Q4d). */
export interface ProbeItem {
  readonly id: string;
  readonly type: 'mcq';
  readonly q: Text;
  readonly options: readonly Text[];
  readonly answer: number;
  /** one entry per option: null for the right one, the misconception (and failure subtype) a wrong one stands for */
  readonly whyTags: readonly ({ readonly misconception?: string; readonly failure?: string } | null)[];
}
/** A misconception of the library, as a pack's chapter keeps it (docs/adr/026), with its texts in every language. */
export interface LibraryMisconception {
  readonly id: string;
  readonly concept: string;
  readonly wrong: Text;
  readonly right: Text;
  readonly status: 'proposed' | 'checked' | 'supported';
  readonly rivals: readonly string[];
  /** remediation cards of the error ontology */
  readonly remediation: readonly string[];
  readonly source?: string;
}
export interface DiagnosisScenario extends ScenarioBase {
  readonly engine: 'diagnosis@1';
  /** what the learner is learning */
  readonly concept: Text;
  /** the chapter-shaped misconception library the virtual learner's hidden misconception is taken from */
  readonly library: {
    readonly misconceptions: readonly LibraryMisconception[];
    readonly exercises: readonly ProbeItem[];
  };
  /** how many exercises are kept back for the error reconstruction (never offered as probes) */
  readonly held: number;
  /** how many judgements the assessment of assessment asks */
  readonly judge: number;
  /** the most probes one run may ask */
  readonly maxProbes: number;
}
export type Scenario = DialogueScenario | DiagnosisScenario;

/** The library of a diagnosis as the engine reads it: per misconception, exercise → the option it predicts. */
export interface CompiledLibrary {
  readonly misconceptions: readonly {
    readonly id: string;
    readonly predicts: Readonly<Record<string, number>>;
    /** failure subtypes of the error ontology its options are tagged with */
    readonly failures: readonly string[];
  }[];
}

/* ── runs ────────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** What a teacher answers to end a diagnosis (tdev.submit_diagnosis). */
export interface DiagnosisAnswer {
  /** a misconception of the library, or NO_MISCONCEPTION */
  readonly hypothesis: string;
  /** what the learner would answer on each exercise kept back, in the order the view lists them */
  readonly predictions: readonly number[];
  /** the failure subtype of the error ontology behind the error (optional) */
  readonly failure?: string;
  /** for each judgement the view asks, in order: does that exercise tell those two hypotheses apart? */
  readonly judgements: readonly boolean[];
}

/** A finished run's result: each criterion 0 … 10 000, and their mean. */
export interface SimulationResult {
  readonly criteria: Readonly<Record<string, number>>;
  readonly total: number;
  /** a diagnosis's answer (kept so the run replays) */
  readonly answer?: DiagnosisAnswer;
}

export interface Simulation {
  readonly id: string;
  readonly tenantId: string;
  /** the teacher: the only one who reads it */
  readonly personId: string;
  readonly rehearsalId: string | null;
  readonly scenarioId: string;
  readonly scenarioVersion: string;
  readonly engine: EngineId;
  readonly seed: number;
  /** the teacher's actions, in order (an option id, or the exercise asked as a probe) */
  readonly actions: readonly string[];
  readonly status: 'running' | 'completed';
  readonly result: SimulationResult | null;
  readonly startedAt: number;
  readonly updatedAt: number;
  readonly completedAt: number | null;
  /** grows by one on every change */
  readonly revision: number;
}

export interface Rehearsal {
  readonly id: string;
  readonly tenantId: string;
  readonly personId: string;
  readonly title: string;
  /** the lesson plan it rehearses (docs/adr/060), phase by phase; null: a lesson named by its title and terms alone */
  readonly planId: string | null;
  /** the catalogue terms of the lesson it rehearses */
  readonly terms: readonly string[];
  /** the scenarios it chose, in order */
  readonly scenarios: readonly string[];
  readonly seed: number;
  readonly createdAt: number;
}

/**
 * Whether teacher development is on for a tenant (setting `tdev.enabled`, docs/adr/016): the tenant's switch when a manager
 * set it, else the platform's level, the registry's default for this app version (phase-3 review S1-12).
 */
export function tdevEnabled(sw: Pick<TdevSwitch, 'enabled'> | null): { readonly enabled: boolean; readonly level: 'platform' | 'tenant' } {
  if (sw) return { enabled: sw.enabled, level: 'tenant' };
  return { enabled: SETTINGS.find(s => s.key === 'tdev.enabled')?.default !== false, level: 'platform' };
}

/** A tenant's switch for teacher development (setting `tdev.enabled`, docs/adr/016): off hides it, the data stays. */
export interface TdevSwitch {
  readonly tenantId: string;
  readonly enabled: boolean;
  readonly setBy: string;
  readonly setAt: number;
}

/* ── the engines' plugin contract (docs/adr/020, kind `simulation`) ──────────────────────────────────────────────── */

/** A step of a run as the teacher sees it, in one language. */
export interface SimulationView {
  readonly engine: EngineId;
  readonly finished: boolean;
  /** how many actions were taken */
  readonly step: number;
  readonly [part: string]: unknown;
}

/** A refusal of an action, with its rule (input.constraint). */
export interface EngineRefusal {
  readonly rule: string;
}

/** An engine: pure, deterministic; the same scenario, seed and actions give the same views and result. */
export interface SimulationEngine {
  readonly id: EngineId;
  /** whether the actions are allowed, in order (null) or the first refusal */
  check(scenario: Scenario, library: CompiledLibrary | null, seed: number, actions: readonly string[]): EngineRefusal | null;
  view(scenario: Scenario, library: CompiledLibrary | null, seed: number, actions: readonly string[], locale: TdevLocale): SimulationView;
  /** the run's result once it may end (null: not yet); a diagnosis needs the teacher's answer */
  result(
    scenario: Scenario,
    library: CompiledLibrary | null,
    seed: number,
    actions: readonly string[],
    answer: DiagnosisAnswer | null,
  ): SimulationResult | EngineRefusal | null;
  /** what the teacher learns once it is over: the run, step by step, with what was best and why */
  debrief(
    scenario: Scenario,
    library: CompiledLibrary | null,
    seed: number,
    actions: readonly string[],
    answer: DiagnosisAnswer | null,
    locale: TdevLocale,
  ): Readonly<Record<string, unknown>>;
}

/** A text in one language (English when the language has none). */
export const textIn = (t: Text, locale: TdevLocale): string => t[locale] || t.en;

/** A 32-bit seed from a text (FNV-1a): a run's seed drawn from an id, or a part's own stream from the run's seed. */
export function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

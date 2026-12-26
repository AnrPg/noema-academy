/**
 * Teacher development (context C18; plan TD0-BASE, docs/adr/062, and LX-TDX, docs/adr/063), shared by the operations'
 * schemas (src/contracts/operations/catalog/tdev.ts), the TrainingStore port and its adapters, the simulation engines
 * (src/engines/teaching, plugins of kind `simulation`) and the teacher-dev feature.
 *
 *  · A **scenario** is data: a situation of teaching, its texts in the five languages of the app, the pedagogy
 *    catalogue's terms it practises, who it fits (`audience`) and what its engine needs. Four engines: `dialogue@1` (a
 *    few beats; each offers teaching moves; also the difficult conversations), `diagnosis@1` (a virtual learner with a
 *    hidden misconception from the misconception library; the teacher probes, then diagnoses), `classroom@1` (a virtual
 *    class of 20–25 learners, one teaching move per segment of a lesson) and `practicum@1` (12 virtual weeks with three
 *    virtual learners, one plan a week) — docs/adr/098.
 *  · A **simulation** is one run of a scenario: the scenario and its version, a seed and the teacher's actions. Its state
 *    is never stored: the engine folds the actions over the state the seed starts, so the same seed and the same actions
 *    give the same run, byte for byte (replay).
 *  · A **rehearsal** is a few simulations chosen for a lesson the teacher is about to teach (the terms it uses).
 *  · Everything here is the teacher's own: only they read it (row-level security), no manager or head teacher; events
 *    carry ids only.
 */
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
export const ENGINE_IDS = ['dialogue@1', 'diagnosis@1', 'classroom@1', 'practicum@1'] as const;
export type EngineId = (typeof ENGINE_IDS)[number];
/** the engines of the short scenarios a rehearsal chooses from (a lesson of a virtual class or 12 virtual weeks is
 *  played on its own, not as a part of a rehearsal before a lesson; docs/adr/098) */
export const REHEARSAL_ENGINES: readonly EngineId[] = ['dialogue@1', 'diagnosis@1'];
/** whom a scenario fits: a class teacher (a school class), a tutor (one learner or a few), anyone (docs/adr/098) */
export const AUDIENCES = ['class', 'tutor', 'any'] as const;
export type Audience = (typeof AUDIENCES)[number];
/** whom a difficult conversation is with (a `dialogue@1` scenario that has `partner` is one; docs/adr/098) */
export const CONVERSATION_PARTNERS = ['parent', 'learner', 'colleague'] as const;
export type ConversationPartner = (typeof CONVERSATION_PARTNERS)[number];
/** a seed: an unsigned 32-bit integer */
export const MAX_SEED = 4_294_967_295;
/** the most actions one simulation takes (a beat's move, a probe, a segment's move of a virtual class, a week's plan of
 *  a practicum: one action each) */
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
  /** whom it fits, so that screens offer a class simulation to class teachers and the practicum to tutors */
  readonly audience: Audience;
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
  /** a difficult conversation: whom it is with (the conversations' screen lists these; the others are classroom moments) */
  readonly partner?: ConversationPartner;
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
/* ── classroom@1: a virtual class (docs/adr/098) ─────────────────────────────────────────────────────────────────── */

/** What a teaching move of a virtual class does; the engine knows each kind's effects, the scenario names and words them. */
export const CLASSROOM_MOVE_KINDS = [
  'explain',
  'think-pair-share',
  'cold-call',
  'whiteboards',
  'groups',
  'group-roles',
  'tiered',
  'individual',
  'extension',
  'reteach',
  'proximity',
  'nonverbal',
  'reprimand',
  'reset',
] as const;
export type ClassroomMoveKind = (typeof CLASSROOM_MOVE_KINDS)[number];
/** whom a move of each kind is aimed at: a learner (a seat), a table, or the whole class (no target) */
export const CLASSROOM_TARGETS: Readonly<Record<ClassroomMoveKind, 'learner' | 'table' | 'none'>> = {
  explain: 'none',
  'think-pair-share': 'none',
  'cold-call': 'learner',
  whiteboards: 'none',
  groups: 'none',
  'group-roles': 'none',
  tiered: 'none',
  individual: 'none',
  extension: 'none',
  reteach: 'none',
  proximity: 'table',
  nonverbal: 'learner',
  reprimand: 'learner',
  reset: 'none',
};
/** an action of a virtual class: the move's id, then (for a targeted move) `--` and the seat (`s07`) or table (`t3`) */
export const TARGET_SEPARATOR = '--';
export const SEAT_PATTERN = '^s[0-9]{2}$';
export const TABLE_PATTERN = '^t[0-9]$';
/** the four criteria of a lesson with a virtual class */
export const CLASSROOM_CRITERIA = ['learning', 'time_on_task', 'participation', 'climate'] as const;
export type ClassroomCriterion = (typeof CLASSROOM_CRITERIA)[number];
/** the kinds of need a virtual learner may have */
export const CLASSROOM_NEEDS = ['reading', 'focus'] as const;

export interface ClassroomMove {
  readonly id: string;
  readonly kind: ClassroomMoveKind;
  readonly text: Text;
  readonly terms: readonly string[];
  /** what the move is for and when it helps (shown in the debrief) */
  readonly why: Text;
}
export interface ClassroomSegment {
  readonly id: string;
  /** what the lesson is at now */
  readonly text: Text;
  /** how hard its task is, 1 (easy) … 3 (hard) */
  readonly demand: number;
  /** its task needs reading (a learner who needs reading support struggles without it) */
  readonly reading: boolean;
  /** noise from outside at its start (a door, a late learner), 0 … 30 */
  readonly disturbance: number;
}
export interface ClassroomScenario extends ScenarioBase {
  readonly engine: 'classroom@1';
  /** the size of the class: the seed picks one, 20 … 25 */
  readonly size: { readonly min: number; readonly max: number };
  /** how far apart the learners' prior knowledge is: `even` or `mixed` (a mixed-ability class) */
  readonly spread: 'even' | 'mixed';
  /** how many seat neighbours chat (percent of pairs who sit together and talk), 0 … 100 */
  readonly chatty: number;
  readonly segments: readonly ClassroomSegment[];
  /** what a learner with the right idea writes on a mini-whiteboard */
  readonly right: Text;
  /** the misconceptions a learner may hold (the seed gives each learner one or none) and what it makes them write */
  readonly misconceptions: readonly { readonly id: string; readonly share: number; readonly text: Text; readonly answer: Text }[];
  /** the needs a learner may have (percent of the class each) */
  readonly needs: readonly {
    readonly id: string;
    readonly kind: (typeof CLASSROOM_NEEDS)[number];
    readonly share: number;
    readonly text: Text;
  }[];
  /** the menu of moves */
  readonly moves: readonly ClassroomMove[];
}

/* ── practicum@1: 12 virtual weeks with three virtual learners (docs/adr/098) ───────────────────────────────────── */

/** a week's plan for one learner: what they work on, the kind of feedback, and the check-in question asked (0: none) */
export const PRACTICUM_CONTENT = { n: 'new', r: 'retrieval', s: 'spaced-review', x: 'rest' } as const;
export const PRACTICUM_FEEDBACK = { e: 'elaborated', c: 'corrective', v: 'verification', o: 'none' } as const;
/** the hidden kinds of information a virtual learner may hold, found only by asking */
export const PRACTICUM_HIDDEN = ['shifts', 'anxiety', 'misconception'] as const;
export type PracticumHiddenKind = (typeof PRACTICUM_HIDDEN)[number];
/** the four criteria of a practicum */
export const PRACTICUM_CRITERIA = ['retention', 'progress', 'hidden', 'workload'] as const;
export type PracticumCriterion = (typeof PRACTICUM_CRITERIA)[number];
/** one week is one action: a plan per learner, in the scenario's order, joined by `-`; a plan is three letters —
 *  content (n r s x), feedback (e c v o; `o` with `x` only) and the question (0: none, 1 … 9 the scenario's) —
 *  e.g. `ne1-rc0-xo0` */
export const PRACTICUM_PLAN_PATTERN = '^[nrsx][ecvo][0-9]$';

export interface PracticumLearner {
  readonly id: string;
  readonly name: Text;
  /** the previous lessons, as the teacher knows them */
  readonly history: Text;
  /** minutes a week the learner usually has for homework */
  readonly capacity: number;
  /** FSRS-6 difficulty of the material for them (1 … 10): the seed moves it by up to one either way */
  readonly difficulty: number;
  /** what they may keep to themselves; the seed decides, with `chance` percent, whether a run's learner holds it */
  readonly hidden: readonly { readonly kind: PracticumHiddenKind; readonly chance: number; readonly text: Text }[];
}
export interface PracticumScenario extends ScenarioBase {
  readonly engine: 'practicum@1';
  /** the course's units the 12 weeks are meant to cover */
  readonly units: number;
  readonly learners: readonly PracticumLearner[];
  /** the check-in questions (by number from 1), each finding one kind of hidden information; `reply`: the answer of a
   *  learner who has nothing of that kind to tell */
  readonly questions: readonly { readonly id: string; readonly kind: PracticumHiddenKind; readonly text: Text; readonly reply: Text }[];
}

export type Scenario = DialogueScenario | DiagnosisScenario | ClassroomScenario | PracticumScenario;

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

/** A finished run's result: each criterion 0 … 10 000, and their mean (classroom@1 and practicum@1 score each criterion
 *  between the worst and the best of the engine's reference plays of the same seed; docs/adr/098). */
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
  /** the teacher's actions, in order (an option id, an exercise asked as a probe, a move of a virtual class with its
   *  target, or a week's plan of a practicum) */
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

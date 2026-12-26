/**
 * MarkingStore (plan S1-MARK, docs/adr/089): an exam's marking setup, its scripts (the anonymous code of each learner's
 * sitting, and the result once final), the responses (under a code, never a learner), every score given (never changed),
 * appeals, the item analyses and the flags they raise on items' versions. It runs inside a tenancy unit of work
 * (src/ports/tenancy.ts), as the person named there; row-level security (TABLE_POLICIES in src/contracts/authz.ts) and
 * cloud/sql/institutions/053_marking.sql decide: the exam's staff (a teacher of its class, a role allowing
 * `learner.assess` in its unit or above, the managers) set it up and see it all; a marker reads the setup and the
 * responses they are given, and the scores they gave, never a script (the code's learner); a learner reads their own
 * script once it is released, a guardian their ward's; an appeal is read by its learner, their guardians, its reviewer and
 * the staff. A score is never changed or deleted. A write the rules refuse throws.
 * Memory: src/adapters/memory/marking.ts; Postgres: src/adapters/postgres/marking.ts. Contract:
 * src/ports/contract/marking.contract.ts.
 */
import type {
  Appeal,
  AppealStatus,
  ItemAnalysis,
  ItemFlagRecord,
  FlagStatus,
  MarkingSetup,
  Response,
  Score,
  Script,
} from '../contracts/marking.ts';

export interface AppealQuery {
  readonly examId?: string;
  readonly learnerId?: string;
  readonly status?: AppealStatus;
}

export interface FlagQuery {
  readonly itemIds?: readonly string[];
  readonly examId?: string;
  readonly status?: FlagStatus;
}

export interface MarkingStore {
  /* ── the setup ── */
  /** Keep the setup at revision `expected` (0: a new one); false: moved on or not allowed. */
  saveSetup(s: MarkingSetup, expected: number): Promise<boolean>;
  setup(tenantId: string, examId: string): Promise<MarkingSetup | null>;

  /* ── scripts ── */
  /** Keep a script at revision `expected` (0: a new one); false: moved on, the code is taken, or not allowed. */
  saveScript(s: Script, expected: number): Promise<boolean>;
  /** The exam's scripts the person may read, by code. */
  scripts(tenantId: string, examId: string): Promise<readonly Script[]>;
  script(tenantId: string, examId: string, learnerId: string): Promise<Script | null>;
  /** A learner's scripts the person may read, by exam. */
  scriptsOf(tenantId: string, learnerId: string): Promise<readonly Script[]>;

  /* ── responses ── */
  /** Keep a response at revision `expected` (0: a new one); false: moved on or not allowed. */
  saveResponse(r: Response, expected: number): Promise<boolean>;
  /** The exam's responses the person may read (of one code), by code and position. */
  responses(tenantId: string, examId: string, code?: string): Promise<readonly Response[]>;

  /* ── scores: never changed ── */
  addScore(s: Score): Promise<void>;
  /** The exam's scores the person may read (of one code, one position), oldest first. */
  scores(tenantId: string, examId: string, q?: { readonly code?: string; readonly position?: number }): Promise<readonly Score[]>;

  /* ── appeals ── */
  /** Keep an appeal at revision `expected` (0: a new one); false: moved on or not allowed. */
  saveAppeal(a: Appeal, expected: number): Promise<boolean>;
  appeal(tenantId: string, id: string): Promise<Appeal | null>;
  /** The appeals the person may read matching every part of `q`, newest first. */
  appeals(tenantId: string, q: AppealQuery): Promise<readonly Appeal[]>;

  /* ── item analysis ── */
  addAnalysis(a: ItemAnalysis): Promise<void>;
  /** The exam's latest analysis (null: none, or not the person's to read). */
  latestAnalysis(tenantId: string, examId: string): Promise<ItemAnalysis | null>;
  /** Keep a flag: a new one, or a raised one's figure and status (its review stays unless `status` changes it). */
  saveFlag(f: ItemFlagRecord): Promise<void>;
  /** The flags the person may read, by item, version, exam and flag. */
  flags(tenantId: string, q: FlagQuery): Promise<readonly ItemFlagRecord[]>;
}

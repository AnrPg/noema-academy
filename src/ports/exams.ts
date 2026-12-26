/**
 * ExamStore (plan S1-ASM, docs/adr/085): a school's item bank (items and their versions), its exams (the header every
 * member reads, the plan only its staff read), the variants drawn for an exam, its sittings and the marks of its oral and
 * practical sheets. It runs inside a tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level
 * security (TABLE_POLICIES in src/contracts/authz.ts) and cloud/sql/institutions/051_exams.sql decide: the bank is the
 * staff's (learners never read an item); an exam's header is read by the tenant's members, its plan, variants and marks by
 * its staff (a teacher of its class, a role allowing `learner.assess` in its unit or above, the managers); a learner reads
 * their own sittings and marks, a guardian their ward's. A version of an item is never changed. A write the rules refuse
 * throws.
 * Memory: src/adapters/memory/exams.ts; Postgres: src/adapters/postgres/exams.ts. Contract:
 * src/ports/contract/exams.contract.ts.
 */
import type {
  BankItem,
  CriterionMark,
  Exam,
  ExamItem,
  ExamItemVersion,
  ExamKind,
  ExamPlan,
  Sheet,
  Sitting,
  Variant,
} from '../contracts/exams.ts';

export interface BankQuery {
  /** the units whose items reach the caller's place: kept in one of them, or shared with one of them (null: the school's) */
  readonly units: readonly (string | null)[];
  /** with retired items too */
  readonly retired?: boolean;
}

export interface ExamQuery {
  readonly termId?: string;
  readonly classIds?: readonly string[];
  readonly unitIds?: readonly string[];
  readonly kind?: ExamKind;
  /** scheduled ones starting in [from, to) */
  readonly from?: number;
  readonly to?: number;
}

export interface ExamStore {
  /* ── the item bank ── */
  /** Keep a new item with its first version. */
  addItem(item: ExamItem, first: ExamItemVersion): Promise<void>;
  /**
   * Save a changed item if its current version is still `expected`; with `next`, a new version that becomes the current
   * one (next.version = expected + 1). False: it moved on, or the person may not change it.
   */
  saveItem(item: ExamItem, expected: number, next?: ExamItemVersion): Promise<boolean>;
  item(tenantId: string, id: string): Promise<ExamItem | null>;
  /** The versions named (those the person may read), in the order asked. */
  itemVersions(
    tenantId: string,
    refs: readonly { readonly itemId: string; readonly version: number }[],
  ): Promise<readonly ExamItemVersion[]>;
  /** The items reaching a place, each with its current version's content, by id. */
  bank(tenantId: string, q: BankQuery): Promise<readonly BankItem[]>;

  /* ── exams ── */
  createExam(exam: Exam, plan: ExamPlan): Promise<void>;
  exam(tenantId: string, id: string): Promise<Exam | null>;
  /** The exams matching every given part of `q` that the person may read, by start (unscheduled last), then id. */
  exams(tenantId: string, q: ExamQuery): Promise<readonly Exam[]>;
  /** Save a changed header at revision `expected`; false: moved on or not allowed. */
  saveExam(exam: Exam, expected: number): Promise<boolean>;
  /** The exam's plan (null: none the person may read). */
  plan(tenantId: string, examId: string): Promise<ExamPlan | null>;
  /** Save a changed plan at revision `expected`; false: moved on or not allowed. */
  savePlan(plan: ExamPlan, expected: number): Promise<boolean>;

  /* ── variants ── */
  /** Replace the exam's variants by these (one generation); its sittings lose the variants that went. */
  replaceVariants(tenantId: string, examId: string, variants: readonly Variant[]): Promise<void>;
  /** The exam's variants, by number. */
  variants(tenantId: string, examId: string): Promise<readonly Variant[]>;
  variant(tenantId: string, id: string): Promise<Variant | null>;

  /* ── sittings ── */
  /** Keep a sitting at revision `expected` (0: a new one); false: moved on or not allowed. */
  saveSitting(s: Sitting, expected: number): Promise<boolean>;
  sitting(tenantId: string, examId: string, learnerId: string): Promise<Sitting | null>;
  /** The exam's sittings the person may read, by learner. */
  sittings(tenantId: string, examId: string): Promise<readonly Sitting[]>;
  /** A learner's sittings the person may read, by exam. */
  sittingsOf(tenantId: string, learnerId: string): Promise<readonly Sitting[]>;

  /* ── marks of a sheet ── */
  /**
   * Keep a mark unless one given later on a device (markedAt) is kept already for that learner, sheet and criterion.
   * True: kept; false: a later one stands.
   */
  saveMark(m: CriterionMark): Promise<boolean>;
  /** The marks of an exam (of one learner, of one sheet), by learner, sheet and criterion. */
  marks(tenantId: string, examId: string, q?: { readonly learnerId?: string; readonly sheet?: Sheet }): Promise<readonly CriterionMark[]>;
}

/* noema-lite — what the Roadmaps' services (jobs, sharing, import, From your sources) use of the curriculum module
   (window.NoemaCurriculum: the store of the learner's Roadmaps, the agents' answers applied to a record, the step editor and
   the generator). The composition root hands them a getter that reads the module at call time, so the services never hold
   an old copy of it. Its pure parts (ids, briefs, plans, the graph) the services take from the domain directly. */
import type { AuditAnswer, DagAnswer, ExpandAnswer, PlanAnswer } from '../domain/agents.ts';
import type { Roadmap, Step } from '../domain/model.ts';

/** A file given to a step as its material, with its pages. */
export interface MaterialItem<F = unknown> {
  file: F;
  range: [number, number] | null;
}
/** The answer of Edit.assign. */
export interface AssignResult {
  ok?: boolean;
  replan?: boolean;
  error?: string;
  code?: string;
}
export interface BlankOptions {
  goal: string;
  language?: string;
  learner?: string;
  provider?: string;
  prefetch?: number;
  nodeBudget?: number;
  depth?: string;
}

export interface CurriculumApi {
  /** every Roadmap of the account */
  list(account: string): Roadmap[];
  get(account: string, id: string): Roadmap | null;
  /** stamps `updated`, stores it, tells the listeners */
  save(account: string, c: Roadmap): void;
  remove(account: string, id: string): void;
  onChange(f: (account: string, c: Roadmap) => void): () => void;
  /** a new empty record (its id new) */
  blank(o: BlankOptions): Roadmap;
  /** the graph agents' and the planner's answers, applied to a record (mutates it) → a log line */
  applyDag(c: Roadmap, data: DagAnswer): string;
  applyAudit(c: Roadmap, data: AuditAnswer): string;
  applyExpansion(c: Roadmap, data: ExpandAnswer): void;
  expandLine(data: ExpandAnswer): string;
  applyPlans(c: Roadmap, data: PlanAnswer): void;
  /** the title and a step as the learner reads them (their language's translation, if any) */
  shownTitle(c: Roadmap): string;
  shownNode(c: Roadmap, nid: string): { title?: string } | null;
  /** a value of the account's key-value store (parsed JSON; null when none) */
  kvGet(account: string, name: string): unknown;
  /** the knowledge domain of a Roadmap (math, …) */
  domainOf(c: Roadmap): string;
  /** the open steps in study order */
  nextUp(account: string, c: Roadmap): string[];
  Edit: {
    /** English words for Claude: why a subject cannot be attached to this step now (null: it can) */
    cannotAssign?(c: Roadmap, n: Step | undefined): string | null;
    assign(account: string, cid: string, nid: string, subjectId: string, o: { from: string }): Promise<AssignResult>;
    addMaterial(
      account: string,
      cid: string,
      nid: string,
      items: readonly MaterialItem[],
      o: { onLog: (m: string) => void },
    ): Promise<unknown>;
  };
  Gen: {
    /** a prepared step's pack → the step's subject */
    finish(c: Roadmap, nid: string, pack: unknown, o: { stored?: boolean; files?: unknown; via: string }): Promise<unknown>;
    start(account: string): void;
    kick(): void;
  };
}

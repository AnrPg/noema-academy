/**
 * PortfolioStore (plan S1-GRD, docs/adr/091): a learner's portfolio — the pieces they choose and the staff's comments on
 * them. It runs inside a tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level security
 * (TABLE_POLICIES in src/contracts/authz.ts) and cloud/sql/institutions/055_grades_reports.sql decide: the learner adds,
 * changes and removes their own pieces and reads them all; a piece shown to the school is read by whoever may see the
 * learner (a teacher of a class they are in now, a role allowing `learner.view` above their enrolments, the managers), one
 * shown to the family by their guardians too; comments are written by whoever may see the learner, read by them and the
 * learner, never changed. A write the rules refuse throws. Memory: src/adapters/memory/grades.ts; Postgres:
 * src/adapters/postgres/portfolio.ts. Contract: src/ports/contract/portfolio.contract.ts.
 */
import type { PortfolioComment, PortfolioPiece } from '../contracts/grades.ts';

export interface PortfolioStore {
  addPiece(p: PortfolioPiece): Promise<void>;
  piece(tenantId: string, id: string): Promise<PortfolioPiece | null>;
  /** A learner's pieces the person may read, the newest work first. */
  pieces(tenantId: string, learnerId: string): Promise<readonly PortfolioPiece[]>;
  /** Save a changed piece at revision `expected`; false: moved on or not allowed. */
  savePiece(p: PortfolioPiece, expected: number): Promise<boolean>;
  /** Remove a piece and its comments; false: none the person may remove. */
  removePiece(tenantId: string, id: string): Promise<boolean>;
  addComment(c: PortfolioComment): Promise<void>;
  /** The comments on a learner's pieces the person may read, oldest first. */
  comments(tenantId: string, learnerId: string): Promise<readonly PortfolioComment[]>;
}

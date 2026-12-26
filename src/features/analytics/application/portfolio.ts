/**
 * The portfolio on the operation bus (plan S1-GRD, docs/adr/091): report.get_portfolio, report.add_portfolio_piece,
 * report.update_portfolio_piece, report.comment_portfolio_piece, report.export_portfolio. Behind the tenant's switch
 * `portfolio`; people only (the learner curates their own, no agent writes in it).
 *
 *  · The learner curates: they add pieces — work of an assignment they were set, an exam they sat, a project or evidence
 *    of their own — with a title, their note, an https link, the goals (outcomes) it shows, a date; they star, change,
 *    hide and remove them. Each piece says who reads it: the learner only (the default), the school too, the family too.
 *  · The staff who may see the learner (a teacher of a class they are in now, a role allowing learner.view where they are
 *    enrolled or above, the managers) read the pieces shown to the school or the family and comment on them; guardians
 *    read those shown to the family. Comments are never changed; the learner reads them.
 *  · Read as a timeline (newest first, narrowed by kind, class, goal, span, starred) or grouped by goal with the
 *    gradebook's progress on each goal where the reader may read it (src/features/analytics/domain/portfolio.ts).
 *  · Export: the learner (or a guardian, of what the family sees) takes the portfolio as data.
 * Marks are not copied into the portfolio: a piece points at its work or exam, whose own rules say who reads the mark.
 * An exam piece shows its result (total and max) read through S1-MARK's released script, where the reader may read it
 * (row-level security: the learner, their guardians and the exam's staff; docs/adr/089).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import {
  GRADES_LIMITS as GL,
  PIECE_KINDS,
  type PieceKind,
  type PieceVisibility,
  type PortfolioComment,
  type PortfolioPiece,
} from '../../../contracts/grades.ts';
import { DEFAULT_MASTERY } from '../../../contracts/gradebook.ts';
import type { TenancyTx } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import type { OperationBus } from '../../platform/application/operation-bus.ts';
import { outcomeProgress } from '../../gradebook/domain/book.ts';
import { guardianOf, iso, kit, notFound, safeId, seesLearner, stale, type GradesDeps } from '../../gradebook/application/access.ts';
import { byGoal, safeUrl, timeline, type PieceFilter } from '../domain/portfolio.ts';

/** The released exam results of a learner the reader may read (S1-MARK's scripts), by exam: the piece's evidence. */
export type ExamResults = ReadonlyMap<string, { readonly total: number; readonly max: number }>;
const NO_RESULTS: ExamResults = new Map();

async function examResultsOf(tx: TenancyTx, tenantId: string, learnerId: string): Promise<ExamResults> {
  const out = new Map<string, { total: number; max: number }>();
  for (const s of await tx.marking.scriptsOf(tenantId, learnerId))
    if (s.status === 'released' && s.total !== null && s.max !== null) out.set(s.examId, { total: s.total, max: s.max });
  return out;
}

export const pieceView = (
  p: PortfolioPiece,
  comments: readonly PortfolioComment[],
  results: ExamResults = NO_RESULTS,
): Record<string, unknown> => ({
  id: p.id,
  learnerId: p.learnerId,
  kind: p.kind,
  ...(p.classId !== null ? { classId: p.classId } : {}),
  ...(p.refId !== null ? { refId: p.refId } : {}),
  ...(p.kind === 'exam' && p.refId !== null && results.has(p.refId) ? { result: results.get(p.refId) } : {}),
  title: p.title,
  note: p.note,
  ...(p.url !== null ? { url: p.url } : {}),
  outcomes: p.outcomes,
  takenAt: iso(p.takenAt),
  visibility: p.visibility,
  starred: p.starred,
  createdAt: iso(p.createdAt),
  updatedAt: iso(p.updatedAt),
  revision: p.revision,
  comments: comments
    .filter(c => c.pieceId === p.id)
    .map(c => ({ id: c.id, authorId: c.authorId, body: c.body, createdAt: iso(c.createdAt) })),
});

interface PieceInput {
  readonly kind?: PieceKind;
  readonly refId?: string;
  readonly classId?: string;
  readonly title?: string;
  readonly note?: string;
  readonly url?: string | null;
  readonly outcomes?: readonly string[];
  readonly takenAt?: string;
  readonly visibility?: PieceVisibility;
  readonly starred?: boolean;
}

const OUTCOME = /^[A-Za-z0-9_.:-]{1,80}$/;

export function handlePortfolioOperations(bus: OperationBus, d: GradesDeps): void {
  const k = kit(d, '/noema/report');
  const pieceRule = (message: string, rule: 'piece_ref' | 'piece_hidden' | 'url' | 'params', extra: Record<string, unknown> = {}) =>
    new NoemaError('input.constraint', message, { params: { rule, ...extra } });

  /** how the caller stands towards the learner: themselves, a guardian, staff who may see them; null: none */
  const standing = async (tx: TenancyTx, person: string, tenantId: string, learnerId: string) => {
    if (learnerId === person) return 'self' as const;
    if (await guardianOf(tx, person, tenantId, learnerId)) return 'family' as const;
    if (await seesLearner(tx, person, tenantId, learnerId)) return 'school' as const;
    return null;
  };

  /** the class and reference of a piece, checked against what the learner was set or sat; or a refusal's message */
  const placeOf = async (
    tx: TenancyTx,
    tenantId: string,
    learnerId: string,
    kind: PieceKind,
    refId: string | null,
    classId: string | null,
  ): Promise<{ classId: string | null; refId: string | null } | string> => {
    if (kind === 'work') {
      if (refId === null) return 'Work points at an assignment you were set.';
      const a = (await tx.assign.publishedFor(tenantId, learnerId)).find(x => x.id === refId);
      return a ? { classId: a.classId, refId } : 'Work points at an assignment you were set.';
    }
    if (kind === 'exam') {
      if (refId === null) return 'An exam piece points at an exam you sat.';
      const s = (await tx.exams.sittingsOf(tenantId, learnerId)).find(x => x.examId === refId);
      return s ? { classId: s.classId, refId } : 'An exam piece points at an exam you sat.';
    }
    if (refId !== null) return 'A project or evidence of your own points at nothing.';
    if (classId !== null && !(await tx.enrolment.learnerPlaces(tenantId, learnerId)).classIds.includes(classId))
      return 'Name a class you are in.';
    return { classId, refId: null };
  };

  const fieldsProblem = (i: PieceInput): string | null => {
    if (i.title !== undefined && (!i.title.trim() || i.title.length > GL.maxTitle)) return 'title';
    if (i.note !== undefined && i.note.length > GL.maxPieceNote) return 'note';
    if (i.url !== undefined && i.url !== null && (i.url.length > GL.maxUrl || safeUrl(i.url) === null)) return 'url';
    if (i.outcomes !== undefined && (i.outcomes.length > GL.maxOutcomes || i.outcomes.some(o => !OUTCOME.test(o)))) return 'outcomes';
    if (i.takenAt !== undefined && !Number.isFinite(Date.parse(i.takenAt))) return 'takenAt';
    return null;
  };

  bus.handle(
    'report.get_portfolio',
    async (
      input: {
        tenantId: string;
        learnerId?: string;
        view?: 'timeline' | 'goals';
        kind?: PieceKind;
        classId?: string;
        outcome?: string;
        from?: string;
        to?: string;
        starred?: boolean;
      },
      ctx,
    ) => {
      const op = 'report.get_portfolio';
      const person = ctx.principal.id;
      return d.transact(person, async tx => {
        const g = await k.gate(tx, ctx, op, input.tenantId, 'portfolio');
        if (!g.ok) return g;
        const learnerId = input.learnerId ?? person;
        const as = await standing(tx, person, input.tenantId, learnerId);
        if (!as) {
          await k.denied(tx, ctx, input.tenantId, op, learnerId, 'not_found');
          return err(notFound('learner', learnerId));
        }
        const f: PieceFilter = {
          ...(input.kind !== undefined ? { kind: input.kind } : {}),
          ...(input.classId !== undefined ? { classId: input.classId } : {}),
          ...(input.outcome !== undefined ? { outcome: input.outcome } : {}),
          ...(input.from !== undefined ? { from: Date.parse(input.from) } : {}),
          ...(input.to !== undefined ? { to: Date.parse(input.to) } : {}),
          ...(input.starred !== undefined ? { starred: input.starred } : {}),
        };
        // row-level security gives each reader what they may read; the guardian reads what the family sees only
        const all = (await tx.portfolio.pieces(input.tenantId, learnerId)).filter(
          p => as === 'self' || p.visibility === 'family' || (as === 'school' && p.visibility === 'school'),
        );
        const pieces = timeline(all, f);
        const comments = await tx.portfolio.comments(input.tenantId, learnerId);
        const results = pieces.some(p => p.kind === 'exam') ? await examResultsOf(tx, input.tenantId, learnerId) : NO_RESULTS;
        const view = (p: PortfolioPiece) => pieceView(p, comments, results);
        if (input.view !== 'goals') return ok({ data: { learnerId, view: 'timeline', pieces: pieces.map(view), kinds: PIECE_KINDS } });
        // the gradebook's progress on each goal, from the classes of the pieces the reader may read the gradebook of
        const classIds = [...new Set(pieces.map(p => p.classId).filter((c): c is string => c !== null))].sort();
        const progress = new Map<string, { mean: number; mastered: boolean; entries: number }>();
        for (const classId of classIds) {
          const [book, entries] = await Promise.all([tx.gradebook.book(input.tenantId, classId), tx.gradebook.entries(classId, learnerId)]);
          for (const o of outcomeProgress(entries, book?.mastery ?? DEFAULT_MASTERY)) {
            const was = progress.get(o.outcome);
            if (!was || o.entries > was.entries) progress.set(o.outcome, { mean: o.mean, mastered: o.mastered, entries: o.entries });
          }
        }
        const goals = byGoal(pieces, o => progress.get(o) ?? null).map(x => ({
          outcome: x.outcome,
          ...(x.progress ? { progress: x.progress } : {}),
          pieces: x.pieces.map(view),
        }));
        return ok({ data: { learnerId, view: 'goals', goals } });
      });
    },
  );

  bus.handle('report.add_portfolio_piece', async (input: PieceInput & { tenantId: string; kind: PieceKind; title: string }, ctx) => {
    const op = 'report.add_portfolio_piece';
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'portfolio', { write: true, person: true });
      if (!g.ok) return g;
      const bad = fieldsProblem(input);
      if (bad !== null) {
        await k.denied(tx, ctx, input.tenantId, op, null, bad === 'url' ? 'url' : 'params');
        return err(
          bad === 'url'
            ? pieceRule('Links are https, without a password in them.', 'url')
            : pieceRule(`Check ${bad}.`, 'params', { field: bad }),
        );
      }
      if ((await tx.portfolio.pieces(input.tenantId, person)).length >= GL.maxPieces)
        return k.refuse(tx, ctx, input.tenantId, op, null, 'params', `A portfolio holds at most ${String(GL.maxPieces)} pieces.`);
      const place = await placeOf(tx, input.tenantId, person, input.kind, input.refId ?? null, input.classId ?? null);
      if (typeof place === 'string') return k.refuse(tx, ctx, input.tenantId, op, input.refId ?? null, 'piece_ref', place);
      const p: PortfolioPiece = {
        id: safeId('pf_', d.newId()),
        tenantId: input.tenantId,
        learnerId: person,
        kind: input.kind,
        classId: place.classId,
        refId: place.refId,
        title: input.title.trim(),
        note: (input.note ?? '').trim(),
        url: input.url ? safeUrl(input.url) : null,
        outcomes: [...new Set(input.outcomes ?? [])].sort(),
        takenAt: input.takenAt !== undefined ? Date.parse(input.takenAt) : now,
        visibility: input.visibility ?? 'self',
        starred: input.starred ?? false,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      };
      await tx.portfolio.addPiece(p);
      await audited(tx, ctx, now, input.tenantId, op, p.id, [p.kind, p.visibility]);
      const ids = await k.emit(tx, [
        k.event(ctx, 'noema.report.PortfolioPieceAdded.v1', p.id, input.tenantId, { tenantId: input.tenantId, pieceId: p.id }),
      ]);
      return ok({ data: pieceView(p, []), events: ids });
    });
  });

  bus.handle(
    'report.update_portfolio_piece',
    async (input: PieceInput & { tenantId: string; pieceId: string; revision: number; remove?: boolean }, ctx) => {
      const op = 'report.update_portfolio_piece';
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const g = await k.gate(tx, ctx, op, input.tenantId, 'portfolio', { write: true, person: true });
        if (!g.ok) return g;
        const p = await tx.portfolio.piece(input.tenantId, input.pieceId);
        if (!p || p.learnerId !== person) {
          await k.denied(tx, ctx, input.tenantId, op, input.pieceId, 'not_found');
          return err(notFound('piece', input.pieceId));
        }
        if (p.revision !== input.revision) return err(stale(p.revision));
        const event = (type: string) =>
          k.event(ctx, type, p.id, input.tenantId, { tenantId: input.tenantId, pieceId: p.id, ...(input.remove ? { removed: true } : {}) });
        if (input.remove) {
          await tx.portfolio.removePiece(input.tenantId, p.id);
          await audited(tx, ctx, now, input.tenantId, op, p.id, ['removed']);
          return ok({ data: { pieceId: p.id, removed: true }, events: await k.emit(tx, [event('noema.report.PortfolioPieceChanged.v1')]) });
        }
        const bad = fieldsProblem(input);
        if (bad !== null) {
          await k.denied(tx, ctx, input.tenantId, op, p.id, bad === 'url' ? 'url' : 'params');
          return err(
            bad === 'url'
              ? pieceRule('Links are https, without a password in them.', 'url')
              : pieceRule(`Check ${bad}.`, 'params', { field: bad }),
          );
        }
        let place = { classId: p.classId, refId: p.refId };
        if (input.kind !== undefined || input.refId !== undefined || input.classId !== undefined) {
          const kind = input.kind ?? p.kind;
          const q = await placeOf(
            tx,
            input.tenantId,
            person,
            kind,
            input.refId ?? (kind === p.kind ? p.refId : null),
            input.classId ?? p.classId,
          );
          if (typeof q === 'string') return k.refuse(tx, ctx, input.tenantId, op, p.id, 'piece_ref', q);
          place = q;
        }
        const next: PortfolioPiece = {
          ...p,
          kind: input.kind ?? p.kind,
          classId: place.classId,
          refId: place.refId,
          title: input.title !== undefined ? input.title.trim() : p.title,
          note: input.note !== undefined ? input.note.trim() : p.note,
          url: input.url === undefined ? p.url : input.url === null ? null : safeUrl(input.url),
          outcomes: input.outcomes !== undefined ? [...new Set(input.outcomes)].sort() : p.outcomes,
          takenAt: input.takenAt !== undefined ? Date.parse(input.takenAt) : p.takenAt,
          visibility: input.visibility ?? p.visibility,
          starred: input.starred ?? p.starred,
          updatedAt: now,
        };
        const same = JSON.stringify({ ...next, updatedAt: 0 }) === JSON.stringify({ ...p, updatedAt: 0 });
        if (same) return ok({ data: pieceView(p, await tx.portfolio.comments(input.tenantId, person)), noop: true });
        if (!(await tx.portfolio.savePiece(next, p.revision))) return err(stale(p.revision));
        await audited(tx, ctx, now, input.tenantId, op, p.id, [next.visibility]);
        const ids = await k.emit(tx, [event('noema.report.PortfolioPieceChanged.v1')]);
        return ok({
          data: pieceView({ ...next, revision: p.revision + 1 }, await tx.portfolio.comments(input.tenantId, person)),
          events: ids,
        });
      });
    },
  );

  bus.handle('report.comment_portfolio_piece', async (input: { tenantId: string; pieceId: string; body: string }, ctx) => {
    const op = 'report.comment_portfolio_piece';
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'portfolio', { write: true, person: true });
      if (!g.ok) return g;
      const p = await tx.portfolio.piece(input.tenantId, input.pieceId);
      // staff comment on what the school sees; the learner's own pieces and their guardians' reading are not for comments
      if (!p || p.learnerId === person || p.visibility === 'self' || !(await seesLearner(tx, person, input.tenantId, p.learnerId))) {
        await k.denied(tx, ctx, input.tenantId, op, input.pieceId, 'not_found');
        return err(notFound('piece', input.pieceId));
      }
      const body = input.body.trim();
      if (!body || body.length > GL.maxCommentBody)
        return k.refuse(tx, ctx, input.tenantId, op, p.id, 'params', `A comment has 1 to ${String(GL.maxCommentBody)} characters.`);
      const c: PortfolioComment = {
        id: safeId('pc_', d.newId()),
        tenantId: input.tenantId,
        pieceId: p.id,
        learnerId: p.learnerId,
        authorId: person,
        body,
        createdAt: now,
      };
      await tx.portfolio.addComment(c);
      await audited(tx, ctx, now, input.tenantId, op, c.id, []);
      const ids = await k.emit(tx, [
        k.event(ctx, 'noema.report.PortfolioCommented.v1', c.id, input.tenantId, {
          tenantId: input.tenantId,
          pieceId: p.id,
          commentId: c.id,
        }),
      ]);
      return ok({ data: { id: c.id, pieceId: p.id, authorId: person, body, createdAt: iso(now) }, events: ids });
    });
  });

  bus.handle('report.export_portfolio', async (input: { tenantId: string; learnerId?: string }, ctx) => {
    const op = 'report.export_portfolio';
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'portfolio', { person: true });
      if (!g.ok) return g;
      const learnerId = input.learnerId ?? person;
      const as = await standing(tx, person, input.tenantId, learnerId);
      if (as !== 'self' && as !== 'family') {
        await k.denied(tx, ctx, input.tenantId, op, learnerId, 'not_found');
        return err(notFound('learner', learnerId));
      }
      const pieces = timeline(
        (await tx.portfolio.pieces(input.tenantId, learnerId)).filter(p => as === 'self' || p.visibility === 'family'),
      );
      const comments = await tx.portfolio.comments(input.tenantId, learnerId);
      const results = pieces.some(p => p.kind === 'exam') ? await examResultsOf(tx, input.tenantId, learnerId) : NO_RESULTS;
      await audited(tx, ctx, now, input.tenantId, op, learnerId, [as, String(pieces.length)]);
      const ids = await k.emit(tx, [
        k.event(ctx, 'noema.report.PortfolioExportRequested.v1', learnerId, input.tenantId, { tenantId: input.tenantId, learnerId }),
      ]);
      return ok({
        data: { learnerId, exportedAt: iso(now), format: 'noema.portfolio.v1', pieces: pieces.map(p => pieceView(p, comments, results)) },
        events: ids,
      });
    });
  });
}

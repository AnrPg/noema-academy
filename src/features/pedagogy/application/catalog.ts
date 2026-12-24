/**
 * The pedagogy catalogue on the operation bus (plan PD1-CAT, docs/adr/055): pedagogy.list_axes, pedagogy.get_axis, pedagogy.get_term,
 * pedagogy.search_terms, pedagogy.import_release, pedagogy.propose_correction and pedagogy.list_my_corrections.
 *
 *  · A registry of immutable releases: importing checks a release (src/features/pedagogy/domain/catalog.ts), keeps it
 *    under its version and announces it once (PedagogyCatalogReleased, in the same transaction). The same release again
 *    is idempotent: nothing kept, nothing announced. Other content under a version already kept is refused.
 *  · Reading uses the newest version unless one is named; a release is indexed once per process (its content never
 *    changes, its hash names it).
 *  · A correction is a proposal: kept and announced (CorrectionProposed, ids only), never applied. A person approves it
 *    into the next release (tools/pedagogy_import), which is imported like any other; the import carries the decisions
 *    (approved, rejected), and the author reads back where each of their proposals stands.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { UNRATED } from '../../../contracts/pedagogy.ts';
import {
  CORRECTION_FIELDS_OF,
  MAX_OPEN_CORRECTIONS,
  type Correction,
  type CorrectionDecision,
  type CorrectionField,
  type CorrectionStatus,
  type CorrectionTarget,
  type AxisFamily,
  type Evidence,
  type PedagogyLang,
  type PedagogyRelease,
  type Term,
} from '../../../contracts/pedagogy.ts';
import type { PedagogyTx, PedagogyUnitOfWork } from '../../../ports/pedagogy.ts';
import type { OperationBus } from '../../platform/application/operation-bus.ts';
import {
  compareVersions,
  firstLine,
  indexRelease,
  releaseCounts,
  releaseHash,
  releaseProblems,
  type CatalogIndex,
} from '../domain/catalog.ts';

export interface PedagogyDeps {
  readonly transact: PedagogyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
const notFound = (entity: string, message: string): NoemaError => new NoemaError('state.not_found', message, { params: { entity } });
const rule = (r: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule: r } });

/** a term as lists show it */
export const termBrief = (t: Term): Record<string, unknown> => ({
  id: t.id,
  axis: t.axis,
  ...(t.subAxis !== undefined ? { subAxis: t.subAxis } : {}),
  name: t.name,
  field: t.field,
  ...(t.evidence !== undefined ? { evidence: t.evidence } : {}),
  ...(t.activityKind !== undefined ? { activityKind: t.activityKind } : {}),
});

/** a term on its axis's page: its brief, the first sentence of its summary per language, how many item dimensions it needs */
export const axisTerm = (t: Term): Record<string, unknown> => {
  const line = Object.fromEntries(
    Object.entries(t.summary ?? {})
      .filter((e): e is [string, string] => typeof e[1] === 'string' && !!e[1].trim())
      .map(([l, text]) => [l, firstLine(text, undefined, l)]),
  );
  return { ...termBrief(t), ...(Object.keys(line).length ? { line } : {}), needs: t.itemDimensions.length };
};

/** the most proposals one list returns */
const MAX_LISTED_CORRECTIONS = 100;

/** a proposal as its author reads it back */
export const correctionView = (c: Correction): Record<string, unknown> => ({
  id: c.id,
  release: c.release,
  target: c.target,
  targetId: c.targetId,
  field: c.field,
  proposed: c.proposed,
  reason: c.reason,
  ...(c.lang !== undefined ? { lang: c.lang } : {}),
  proposedAt: iso(c.proposedAt),
  status: c.status,
  ...(c.decidedAt !== undefined ? { decidedAt: iso(c.decidedAt) } : {}),
});

/**
 * The releases kept, indexed once each (a version's content never changes, its hash names it): the release named, or
 * the newest. Shared with the features that read the catalogue (lesson plans, docs/adr/060).
 */
export interface CatalogReader {
  open(tx: PedagogyTx, version: string | undefined): Promise<CatalogIndex | NoemaError>;
}

export function catalogReader(): CatalogReader {
  // each release indexed once (version → its index)
  const indexes = new Map<string, CatalogIndex>();
  return {
    async open(tx, version) {
      const list = await tx.catalog.releases();
      const info = version === undefined ? list[list.length - 1] : list.find(r => r.version === version);
      if (!info)
        return notFound('pedagogy_release', version === undefined ? 'no pedagogy catalogue is imported yet' : `no release ${version}`);
      const had = indexes.get(info.version);
      if (had && had.hash === info.hash) return had;
      const body = await tx.catalog.release(info.version);
      if (!body) return notFound('pedagogy_release', `no release ${info.version}`);
      const index = indexRelease(body, info.hash);
      indexes.set(info.version, index);
      return index;
    },
  };
}

export function handlePedagogyOperations(bus: OperationBus, d: PedagogyDeps, reader: CatalogReader = catalogReader()): void {
  /** the release named, or the newest */
  const open = (tx: PedagogyTx, version: string | undefined): Promise<CatalogIndex | NoemaError> => reader.open(tx, version);
  const ref = (i: CatalogIndex) => ({ version: i.release.version, hash: i.hash });

  bus.handle('pedagogy.list_axes', async (input: { release?: string }) =>
    d.transact(async tx => {
      const i = await open(tx, input.release);
      if (i instanceof NoemaError) return err(i);
      const r = i.release;
      const axes = r.axes.map(a => ({
        id: a.id,
        number: a.number,
        family: a.family,
        selection: a.selection,
        name: a.name,
        question: a.question,
        subAxes: a.subAxes,
        terms: i.termsOn(a.id).length,
      }));
      return ok({ data: { release: ref(i), counts: releaseCounts(r), axes, fields: r.fields } });
    }),
  );

  bus.handle('pedagogy.get_axis', async (input: { axis: string; subAxis?: string; release?: string }) =>
    d.transact(async tx => {
      const i = await open(tx, input.release);
      if (i instanceof NoemaError) return err(i);
      const axis = i.axis(input.axis);
      if (!axis) return err(notFound('pedagogy_axis', `no axis ${input.axis}`));
      if (input.subAxis !== undefined && !axis.subAxes.some(s => s.id === input.subAxis))
        return err(notFound('pedagogy_sub_axis', `no sub-axis ${input.subAxis} on ${axis.id}`));
      const terms = i.termsOn(axis.id).filter(t => input.subAxis === undefined || t.subAxis === input.subAxis);
      return ok({ data: { release: ref(i), axis, terms: terms.map(axisTerm) } });
    }),
  );

  bus.handle('pedagogy.get_term', async (input: { term: string; release?: string }) =>
    d.transact(async tx => {
      const i = await open(tx, input.release);
      if (i instanceof NoemaError) return err(i);
      const term = i.term(input.term);
      if (!term) return err(notFound('pedagogy_term', `no term ${input.term}`));
      const used = new Set(term.itemDimensions.map(u => u.dimension));
      const binding = i.release.bindings.find(b => b.term === term.id);
      return ok({
        data: {
          release: ref(i),
          term,
          dimensions: i.release.dimensions.filter(x => used.has(x.id)),
          ...(binding ? { binding: { rules: binding.rules, coverage: binding.coverage } } : {}),
          templates: i.templatesUsing(term.id).map(u => ({ id: u.template.id, name: u.template.name, axis: u.axis, mode: u.mode })),
        },
      });
    }),
  );

  bus.handle(
    'pedagogy.search_terms',
    async (input: {
      q?: string;
      axis?: string;
      family?: AxisFamily;
      evidence?: Evidence | typeof UNRATED;
      field?: string;
      limit?: number;
      release?: string;
    }) =>
      d.transact(async tx => {
        const i = await open(tx, input.release);
        if (i instanceof NoemaError) return err(i);
        const found = i.search(input.q, {
          ...(input.axis !== undefined ? { axis: input.axis } : {}),
          ...(input.family !== undefined ? { family: input.family } : {}),
          ...(input.evidence !== undefined ? { evidence: input.evidence } : {}),
          ...(input.field !== undefined ? { field: input.field } : {}),
          ...(input.limit !== undefined ? { limit: input.limit } : {}),
        });
        return ok({
          data: { release: ref(i), hits: found.hits.map(h => ({ term: termBrief(h.term), score: h.score })), total: found.total },
        });
      }),
  );

  bus.handle('pedagogy.import_release', async (input: { release: PedagogyRelease; decisions?: readonly CorrectionDecision[] }, ctx) => {
    const release = input.release;
    const problems = releaseProblems(release);
    if (problems.length) return err(rule('release', `the release is not sound: ${problems.slice(0, 10).join('; ')}`));
    const hash = releaseHash(release);
    const counts = releaseCounts(release);
    const decisions = input.decisions ?? [];
    if (new Set(decisions.map(x => x.id)).size !== decisions.length) return err(rule('decisions', 'each proposal is decided once'));
    const now = d.now();
    return d.transact(async tx => {
      const kept = await tx.catalog.releases();
      const newest = kept[kept.length - 1];
      const outcome = await tx.catalog.put(release, {
        version: release.version,
        hash,
        importedAt: now,
        importedBy: ctx.principal.id,
        counts,
      });
      if (outcome === 'conflict')
        return err(rule('version_taken', `release ${release.version} is kept with other content; a change is a new version`));
      // the proposals this release approves (its corrections) and those the operator rejects: decided once, in the
      // same transaction (S2-26); a proposal decided before keeps its decision
      const decided = await tx.catalog.decide(decisions, now, ctx.principal.id);
      // the event of a release is named by its version and hash: the same release again answers the event it had, and the
      // outbox keeps an event id once, so nothing is announced twice
      const eventId = `ev_pedagogy_release_${release.version}_${hash.slice(0, 16)}`;
      if (outcome === 'unchanged')
        return ok({ data: { version: release.version, hash, status: 'unchanged', counts, decided }, events: [eventId] });
      const e: CloudEvent = {
        specversion: '1.0',
        id: eventId,
        source: '/noema/pedagogy',
        type: 'noema.pedagogy.PedagogyCatalogReleased.v1',
        subject: release.version,
        time: iso(now),
        datacontenttype: 'application/json',
        ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
        data: {
          version: release.version,
          hash,
          counts,
          // whether it became the newest (an older version imported late does not replace it)
          newest: newest === undefined || compareVersions(release.version, newest.version) > 0,
        },
      };
      await tx.outbox.append([e]);
      return ok({ data: { version: release.version, hash, status: 'released', counts, decided }, events: [e.id] });
    });
  });

  bus.handle('pedagogy.list_my_corrections', async (input: { status?: CorrectionStatus; limit?: number }, ctx) =>
    d.transact(async tx => {
      // a person reads back their own proposals only, with where each stands (S2-26)
      const items = await tx.catalog.corrections({
        by: ctx.principal.id,
        ...(input.status !== undefined ? { status: input.status } : {}),
        limit: Math.min(input.limit ?? MAX_LISTED_CORRECTIONS, MAX_LISTED_CORRECTIONS),
      });
      return ok({ data: { items: items.map(correctionView) } });
    }),
  );

  bus.handle(
    'pedagogy.propose_correction',
    async (
      input: {
        target: CorrectionTarget;
        id: string;
        field: CorrectionField;
        proposed: string;
        reason: string;
        lang?: PedagogyLang;
        release?: string;
      },
      ctx,
    ) => {
      const person = ctx.principal.id;
      const proposed = input.proposed.trim();
      const reason = input.reason.trim();
      if (!proposed) return err(rule('proposed', 'a correction says what it proposes'));
      if (!reason) return err(rule('reason', 'a correction says why'));
      if (!CORRECTION_FIELDS_OF[input.target].includes(input.field))
        return err(rule('field', `a ${input.target} has no field ${input.field} to correct`));
      const now = d.now();
      return d.transact(async tx => {
        const i = await open(tx, input.release);
        if (i instanceof NoemaError) return err(i);
        const r = i.release;
        const exists =
          input.target === 'axis'
            ? r.axes.some(a => a.id === input.id)
            : input.target === 'term'
              ? r.terms.some(t => t.id === input.id)
              : input.target === 'template'
                ? r.templates.some(t => t.id === input.id)
                : r.dimensions.some(x => x.id === input.id);
        if (!exists) return err(notFound(`pedagogy_${input.target}`, `no ${input.target} ${input.id} in release ${r.version}`));
        const open_ = await tx.catalog.corrections({ by: person, status: 'proposed', limit: MAX_OPEN_CORRECTIONS });
        if (open_.length >= MAX_OPEN_CORRECTIONS)
          return err(rule('max_open', `at most ${String(MAX_OPEN_CORRECTIONS)} open proposals each`));
        const c: Correction = {
          id: `pc_${d.newId().replace(/[^A-Za-z0-9_-]/g, '')}`,
          release: r.version,
          target: input.target,
          targetId: input.id,
          field: input.field,
          proposed,
          reason,
          ...(input.lang !== undefined ? { lang: input.lang } : {}),
          proposedBy: person,
          proposedAt: now,
          status: 'proposed',
        };
        await tx.catalog.propose(c);
        const e: CloudEvent = {
          specversion: '1.0',
          id: d.newId(),
          source: '/noema/pedagogy',
          type: 'noema.pedagogy.CorrectionProposed.v1',
          subject: c.id,
          time: iso(now),
          datacontenttype: 'application/json',
          ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
          // ids only: the proposal's text and author stay in the store
          data: { correctionId: c.id, release: c.release, target: c.target, targetId: c.targetId, field: c.field },
        };
        await tx.outbox.append([e]);
        return ok({
          data: { id: c.id, release: c.release, target: c.target, targetId: c.targetId, field: c.field, status: 'proposed' },
          events: [e.id],
        });
      });
    },
  );
}

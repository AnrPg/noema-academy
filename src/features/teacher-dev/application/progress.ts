/**
 * The teacher's progress on the operation bus (plan TD1-SIM, code Τ5, docs/adr/094), in the caller's unit of work:
 * tdev.get_progress and tdev.record_study; the refresh of the derived records and the issue of training badges, which
 * the runs' completion (training.ts) shares; and the gate and event every teacher-development operation uses.
 *
 *  · Progress is derived records (domain/progress.ts): the raw rows (runs, study entries, the teacher's own published
 *    plans) stay the source of truth. A read compares the head's stamp (how many source rows, the latest change of each)
 *    and engine version with the sources' own; equal, it answers the kept records; otherwise it folds again and keeps only
 *    the records that changed, the older ones staying as their history. A read writes no event and no audit entry.
 *  · A badge is issued by the command that completes its criteria (a study entry, a run's completion), with the event
 *    CredentialIssued; its body is an unsigned Open Badges 3.0 credential (C1-CRED signs and offers it).
 *  · Everything is the teacher's own: no manager reads it, not even counts; practice is not audited, refusals are.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import { textIn, type TdevLocale } from '../../../contracts/tdev.ts';
import {
  BADGE_CRITERIA,
  OVERALL,
  PROGRESS_ENGINE,
  type OverallState,
  type ProgressRecord,
  type StudyEntry,
  type StudyKind,
  type TeacherBadge,
  type UnitState,
} from '../../../contracts/tdev-community.ts';
import type { PedagogyUnitOfWork } from '../../../ports/pedagogy.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { featureOn } from '../../org/application/features.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { catalogReader, type CatalogReader } from '../../pedagogy/application/catalog.ts';
import type { CatalogIndex } from '../../pedagogy/domain/catalog.ts';
import { mayTrain, type TrainingRefusal } from '../domain/access.ts';
import { SCENARIOS } from '../domain/scenarios.ts';
import { changedRecords, dueUnits, foldProgress } from '../domain/progress.ts';
import { badgeCredential, unitNames } from '../domain/badges.ts';

/** the most runs one fold reads (as training.ts) */
export const RUNS_READ = 2000;
/** the most of the person's published plans one fold reads */
const PLANS_READ = 1000;
const HISTORY_SHOWN = 50;

export const iso = (t: number): string => new Date(t).toISOString();
export const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
export const localeOf = (l: string | undefined): TdevLocale => (l as TdevLocale | undefined) ?? 'en';
export const rule = (r: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule: r } });
export const notFound = (entity: string, id: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity} ${id}`, { params: { entity } });
export const stale = (entity: string): NoemaError => new NoemaError('state.stale_revision', 'it moved on', { params: { entity } });

const noTenant = (): NoemaError => new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } });
const refusal = (action: string, no: TrainingRefusal): NoemaError =>
  no === 'not_member' ? noTenant() : new NoemaError('auth.forbidden', `${action} refused (${no})`, { params: { action, reason: no } });

/**
 * Whether the person may train here (`write`: change something), audited when refused (docs/adr/062): an active owner,
 * admin or teacher, the feature switch `tdev` on, a write not in a suspended tenant nor while their data is being erased.
 */
export async function tdevGate(
  tx: TenancyTx,
  ctx: CallContext,
  now: number,
  action: string,
  tenantId: string,
  write: boolean,
): Promise<NoemaError | null> {
  const [tenant, m, on] = await Promise.all([
    tx.tenancy.getTenant(tenantId),
    tx.tenancy.myMembership(tenantId),
    featureOn(tx, tenantId, 'tdev'),
  ]);
  const no = mayTrain(ctx.principal.id, tenant, m, on, write);
  if (!no && write && !(await tx.classroom.writable(tenantId))) {
    await tx.audit.append(
      { tenantId, action, target: null, outcome: 'denied', reasons: ['erasing'], correlationId: ctx.correlationId ?? null },
      now,
    );
    return rule('erasing', 'your data in this tenant is being erased');
  }
  if (!no) return null;
  if (no !== 'not_member')
    await tx.audit.append(
      { tenantId, action, target: null, outcome: 'denied', reasons: [no], correlationId: ctx.correlationId ?? null },
      now,
    );
  return refusal(action, no);
}

/** A teacher-development event: ids only. */
export function tdevEvent(
  newId: () => string,
  ctx: CallContext,
  now: number,
  name: string,
  subject: string,
  tenantId: string,
  data: Record<string, unknown>,
): CloudEvent {
  return {
    specversion: '1.0',
    id: newId(),
    source: '/noema/tdev',
    type: `noema.tdev.${name}.v1`,
    subject,
    time: iso(now),
    datacontenttype: 'application/json',
    tenantid: tenantId,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  };
}

/** The newest catalogue release, read before a unit of work opens (phase-3 review S1-01); null when none is there. */
export async function newestCatalogue(catalog: PedagogyUnitOfWork | undefined, reader: CatalogReader): Promise<CatalogIndex | null> {
  if (!catalog) return null;
  const i = await catalog(tx => reader.open(tx, undefined));
  return i instanceof NoemaError ? null : i;
}

/** a unit's name in one language (English, then its id, when the catalogue has none) */
export const unitName = (index: CatalogIndex | null, unit: string, locale: TdevLocale): string =>
  textIn(unitNames(unit, index?.term(unit)?.name ?? null), locale);

export interface Refreshed {
  /** the current records, the overall one first */
  readonly records: readonly ProgressRecord[];
  readonly engine: string;
  readonly refreshedAt: number;
}

/**
 * The person's current progress records, folded again when the engine version or the sources changed (the records that
 * differ are added; the older ones stay as history). `write` false (the person's data is being erased): the kept records
 * as they are.
 */
export async function refreshProgress(
  tx: TenancyTx,
  x: { tenantId: string; personId: string; now: number; newId: () => string; engine?: string; write?: boolean },
): Promise<Refreshed> {
  const engine = x.engine ?? PROGRESS_ENGINE;
  const store = tx.tdevCommunity;
  const planOn = await featureOn(tx, x.tenantId, 'plan');
  const [stamp, head, current] = await Promise.all([
    store.progressStamp(x.tenantId, planOn),
    store.progressHead(x.tenantId),
    store.progressRecords(x.tenantId),
  ]);
  const order = (rs: readonly ProgressRecord[]) => [...rs].sort((a, b) => (a.unit < b.unit ? -1 : a.unit > b.unit ? 1 : 0));
  if ((head && head.engine === engine && JSON.stringify(head.stamp) === JSON.stringify(stamp) && current.length) || x.write === false)
    return { records: order(current), engine: head?.engine ?? engine, refreshedAt: head?.refreshedAt ?? 0 };
  const [sims, studies, plans] = await Promise.all([
    tx.tdev.simulations(x.tenantId, { limit: RUNS_READ }),
    store.studies(x.tenantId),
    planOn
      ? tx.plans.plans(x.tenantId, { status: 'published', madeBy: x.personId, archived: null, limit: PLANS_READ })
      : Promise.resolve(null),
  ]);
  const drafts = foldProgress({ tenantId: x.tenantId, personId: x.personId, sims, scenarios: SCENARIOS, studies, plans, current, engine });
  const added = changedRecords(drafts, current).map((dr): ProgressRecord => ({ ...dr, id: safeId('tpr_', x.newId()), computedAt: x.now }));
  if (added.length) await store.addProgressRecords(added);
  await store.saveProgressHead({ tenantId: x.tenantId, personId: x.personId, engine, stamp, refreshedAt: x.now });
  const byUnit = new Map(current.map(r => [r.unit, r]));
  for (const r of added) byUnit.set(r.unit, r);
  // a unit no source names any more keeps no current record: only those the fold gave
  const units = new Set(drafts.map(dr => dr.unit));
  return { records: order([...byUnit.values()].filter(r => units.has(r.unit))), engine, refreshedAt: x.now };
}

/** Issue the badges whose criteria the current records meet and that are not issued yet; their events. */
export async function issueBadges(
  tx: TenancyTx,
  x: {
    ctx: CallContext;
    tenantId: string;
    personId: string;
    now: number;
    newId: () => string;
    records: readonly ProgressRecord[];
    index: CatalogIndex | null;
  },
): Promise<{ badges: TeacherBadge[]; events: CloudEvent[] }> {
  const ready = x.records.filter(r => r.unit !== OVERALL && (r.state as UnitState).badgeReady);
  if (!ready.length) return { badges: [], events: [] };
  const have = new Set((await tx.tdevCommunity.badges(x.tenantId)).filter(b => b.criteria === BADGE_CRITERIA).map(b => b.unit));
  const todo = ready.filter(r => !have.has(r.unit));
  if (!todo.length) return { badges: [], events: [] };
  const tenant = await tx.tenancy.getTenant(x.tenantId);
  const badges: TeacherBadge[] = [];
  const events: CloudEvent[] = [];
  for (const r of todo) {
    const id = safeId('tbg_', x.newId());
    const b: TeacherBadge = {
      id,
      tenantId: x.tenantId,
      personId: x.personId,
      unit: r.unit,
      criteria: BADGE_CRITERIA,
      issuedAt: x.now,
      recordId: r.id,
      credential: badgeCredential({
        badgeId: id,
        tenantId: x.tenantId,
        tenantName: tenant?.name ?? null,
        personId: x.personId,
        unit: r.unit,
        name: x.index?.term(r.unit)?.name ?? null,
        issuedAt: x.now,
      }),
    };
    await tx.tdevCommunity.addBadge(b);
    badges.push(b);
    events.push(
      tdevEvent(x.newId, x.ctx, x.now, 'CredentialIssued', id, x.tenantId, {
        tenantId: x.tenantId,
        credentialId: id,
        kind: 'tdev.badge',
        unit: r.unit,
      }),
    );
  }
  // CredentialIssued is context C10's event: its CloudEvents type is noema.cred.*
  return { badges, events: events.map(e => ({ ...e, source: '/noema/cred', type: 'noema.cred.CredentialIssued.v1' })) };
}

/** After a command that may complete a badge's criteria: refresh, issue, and append the events. */
export async function afterTraining(
  tx: TenancyTx,
  x: { ctx: CallContext; tenantId: string; now: number; newId: () => string; index: CatalogIndex | null; engine?: string },
): Promise<{ refreshed: Refreshed; badges: TeacherBadge[]; events: CloudEvent[] }> {
  const personId = x.ctx.principal.id;
  const refreshed = await refreshProgress(tx, {
    tenantId: x.tenantId,
    personId,
    now: x.now,
    newId: x.newId,
    ...(x.engine ? { engine: x.engine } : {}),
  });
  const { badges, events } = await issueBadges(tx, { ...x, personId, records: refreshed.records });
  return { refreshed, badges, events };
}

/* ── views ───────────────────────────────────────────────────────────────────────────────────────────────────────── */

const meta = (r: ProgressRecord) => ({ recordId: r.id, engine: r.engine, computedAt: iso(r.computedAt), through: iso(r.through) });

export function unitView(
  r: ProgressRecord,
  index: CatalogIndex | null,
  badges: readonly TeacherBadge[],
  now: number,
  locale: TdevLocale,
): Record<string, unknown> {
  const s = r.state as UnitState;
  const badge = badges.find(b => b.unit === r.unit && b.criteria === BADGE_CRITERIA);
  return {
    unit: r.unit,
    name: unitName(index, r.unit, locale),
    ...(s.learnedAt !== null ? { learnedAt: iso(s.learnedAt) } : {}),
    practised: s.practised,
    applied: s.applied,
    reviewed: s.reviewed,
    steps: s.steps.map(st => ({
      step: st.step,
      day: st.day,
      ...(st.dueAt !== null ? { dueAt: iso(st.dueAt) } : {}),
      ...(st.doneAt !== null ? { doneAt: iso(st.doneAt) } : {}),
    })),
    ...(s.nextReviewAt !== null ? { nextReviewAt: iso(s.nextReviewAt) } : {}),
    due: s.nextReviewAt !== null && s.nextReviewAt <= now,
    ...(badge ? { badgeId: badge.id } : {}),
    ...meta(r),
    sources: { runs: r.sources.runs, plans: r.sources.plans, studies: r.sources.studies },
  };
}

export const badgeView = (b: TeacherBadge, index: CatalogIndex | null, locale: TdevLocale): Record<string, unknown> => ({
  id: b.id,
  unit: b.unit,
  name: unitName(index, b.unit, locale),
  criteria: b.criteria,
  issuedAt: iso(b.issuedAt),
  credential: b.credential,
});

export function overallView(r: ProgressRecord | undefined): Record<string, unknown> & { scenarios: Record<string, unknown>[] } {
  const s = (r?.state as OverallState | undefined) ?? { completed: 0, minutes: 0, terms: [], scenarios: [] };
  return {
    ...(r ? meta(r) : { recordId: '', engine: PROGRESS_ENGINE, computedAt: iso(0), through: iso(0) }),
    completed: s.completed,
    minutes: s.minutes,
    terms: s.terms,
    scenarios: s.scenarios.map(p => ({
      scenarioId: p.scenarioId,
      runs: p.runs,
      completed: p.completed,
      ...(p.best !== null ? { best: p.best } : {}),
      ...(p.last !== null ? { last: p.last } : {}),
      ...(p.lastAt !== null ? { lastAt: iso(p.lastAt) } : {}),
    })),
  };
}

/* ── operations ──────────────────────────────────────────────────────────────────────────────────────────────────── */

export interface ProgressDeps {
  readonly transact: TenancyUnitOfWork;
  /** the pedagogy catalogue's unit of work (docs/adr/055): the units' names, and which units there are */
  readonly catalog?: PedagogyUnitOfWork;
  readonly reader?: CatalogReader;
  readonly now: () => number;
  readonly newId: () => string;
  /** the progress engine's version (default PROGRESS_ENGINE; a test names another to see the records recomputed) */
  readonly progressEngine?: string;
}

export function handleProgressOperations(bus: OperationBus, d: ProgressDeps): void {
  const reader = d.reader ?? catalogReader();
  const engine = d.progressEngine ?? PROGRESS_ENGINE;

  bus.handle('tdev.get_progress', async (input: { tenantId: string; unit?: string; locale?: string }, ctx) => {
    const now = d.now();
    const locale = localeOf(input.locale);
    const index = await newestCatalogue(d.catalog, reader);
    return d.transact(ctx.principal.id, async tx => {
      const no = await tdevGate(tx, ctx, now, 'tdev.get_progress', input.tenantId, false);
      if (no) return err(no);
      const write = await tx.classroom.writable(input.tenantId);
      const r = await refreshProgress(tx, { tenantId: input.tenantId, personId: ctx.principal.id, now, newId: d.newId, engine, write });
      const badges = await tx.tdevCommunity.badges(input.tenantId);
      const units = r.records.filter(x => x.unit !== OVERALL && (input.unit === undefined || x.unit === input.unit));
      const history = input.unit !== undefined ? await tx.tdevCommunity.progressHistory(input.tenantId, input.unit, HISTORY_SHOWN) : null;
      return ok({
        data: {
          engine: r.engine,
          refreshedAt: iso(r.refreshedAt),
          overall: overallView(r.records.find(x => x.unit === OVERALL)),
          units: units.map(x => unitView(x, index, badges, now, locale)),
          due: dueUnits(r.records, now).map(x => ({ unit: x.unit, name: unitName(index, x.unit, locale), dueAt: iso(x.dueAt) })),
          badges: badges.map(b => badgeView(b, index, locale)),
          ...(history ? { history: history.map(h => ({ ...meta(h), state: h.state, sources: h.sources })) } : {}),
        },
      });
    });
  });

  bus.handle('tdev.record_study', async (input: { tenantId: string; unit: string; kind: StudyKind; locale?: string }, ctx) => {
    const now = d.now();
    const locale = localeOf(input.locale);
    const index = await newestCatalogue(d.catalog, reader);
    if (!index)
      return err(new NoemaError('state.not_found', 'no pedagogy catalogue is imported yet', { params: { entity: 'pedagogy_release' } }));
    if (!index.term(input.unit)) return err(notFound('term', input.unit));
    return d.transact(ctx.principal.id, async tx => {
      const no = await tdevGate(tx, ctx, now, 'tdev.record_study', input.tenantId, true);
      if (no) return err(no);
      const store = tx.tdevCommunity;
      if (input.kind === 'reviewed' && !(await store.studies(input.tenantId)).some(e => e.unit === input.unit && e.kind === 'learned'))
        return err(rule('not_learned', 'a unit is reviewed once it is learned'));
      const entry: StudyEntry = {
        id: safeId('tst_', d.newId()),
        tenantId: input.tenantId,
        personId: ctx.principal.id,
        unit: input.unit,
        kind: input.kind,
        at: now,
      };
      await store.addStudy(entry);
      const e = tdevEvent(d.newId, ctx, now, 'TrainingUnitStudied', entry.id, input.tenantId, {
        tenantId: input.tenantId,
        studyId: entry.id,
        unit: entry.unit,
        kind: entry.kind,
      });
      const after = await afterTraining(tx, { ctx, tenantId: input.tenantId, now, newId: d.newId, index, engine });
      const events = [e, ...after.events];
      await tx.outbox.append(events);
      const rec = after.refreshed.records.find(x => x.unit === input.unit);
      const badges = await store.badges(input.tenantId);
      const badge = after.badges.find(b => b.unit === input.unit);
      return ok({
        data: {
          studyId: entry.id,
          ...(rec ? { unit: unitView(rec, index, badges, now, locale) } : {}),
          ...(badge ? { badge: badgeView(badge, index, locale) } : {}),
        },
        events: events.map(x => x.id),
      });
    });
  });
}

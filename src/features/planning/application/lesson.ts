/**
 * Lesson plans on the operation bus (plan PD2-PLAN, docs/adr/060): learning outcomes and frameworks, their maps and
 * coverage; lesson plans, their pedagogy under a template, the dimension check and the lesson plan check, publishing;
 * and pedagogy suggested from the class picture. Every call runs as the signed-in person in one unit of work, so the
 * store's row-level security applies and a change commits with its event (ADR 013) and its audit entry.
 *
 *  · The catalogue (docs/adr/055) is read first, in its own unit of work: a plan names the release its terms are read
 *    in (the newest when it is made), and every check reads that release.
 *  · Who: a tenant's teachers and managers plan and define outcomes, its managers import frameworks; a plan is changed by
 *    its author, a teacher of its class or a manager, only while a draft. Refusals are audited; a tenant the caller does
 *    not belong to, or a plan they may not read, answers as not found. The tenant's switch (enabled) is the feature's:
 *    off, nothing is planned and only its managers read (the data stays).
 *  · Publishing is a person's decision: an agent's or a service's call is refused. What an agent writes into a plan
 *    marks it (`aiRef`, the call it came from); the person who publishes it approves it (docs/adr/061).
 *  · Suggestions read the class picture (docs/adr/047) as its readers may, and are never applied.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { OversightItem } from '../../../contracts/audit.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import { MAX_INSIGHT_EVENTS } from '../../../contracts/insight.ts';
import { holds, MANAGERS } from '../../../contracts/tenancy.ts';
import type { AxisId } from '../../../contracts/pedagogy.ts';
import { draftRefOf } from '../../../contracts/planning.ts';
import type {
  Finding,
  LearningOutcome,
  LessonPlan,
  OutcomeFramework,
  OutcomeLevel,
  PlanItem,
  PlanPedagogy,
  PlanPhase,
  PlanTemplate,
} from '../../../contracts/planning.ts';
import type { PedagogyUnitOfWork } from '../../../ports/pedagogy.ts';
import type { OutcomeKey, PlanKey } from '../../../ports/planning.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { catalogReader, type CatalogReader } from '../../pedagogy/application/catalog.ts';
import type { CatalogIndex } from '../../pedagogy/domain/catalog.ts';
import { itemSchema } from '../../pedagogy/domain/catalog.ts';
import { levelProblems } from '../../pedagogy/domain/taxonomy.ts';
import { classInsight, voidedKey } from '../../analytics/domain/insight.ts';
import { checkDimensions } from '../domain/lesson/dimensions.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import { coverageOf, duplicateCodes, frameworkHash, itemKey, type FrameworkInput } from '../domain/lesson/outcomes.ts';
import {
  archiveRefusal,
  checkLessonPlan,
  copyRefusal,
  hasErrors,
  mayDiscardPlan,
  mayEditPlan,
  mayPublishPlan,
  mayImportFramework,
  mayPlan,
  mayReadPlans,
  pedagogyProblems,
  planItems,
  planTerms,
  type PedagogyProblem,
  type PlanRefusal,
} from '../domain/lesson/plan.ts';
import { suggestFromInsight } from '../domain/lesson/suggest.ts';
import { ALIGNING_TYPES, parentsOf, readCasePackage } from '../domain/outcomes/case.ts';
import type { CaseLink } from '../../../ports/case-links.ts';
import { applyTemplate, setAxis, templateOf, templatesOf } from '../domain/lesson/templates.ts';

/** the releases of the catalogue a call on one plan reads: the plan's own and the newest (or why they are not there) */
interface PlanCatalogue {
  readonly at: CatalogIndex | NoemaError;
  readonly latest: CatalogIndex | NoemaError;
}

export interface LessonPlanDeps {
  readonly transact: TenancyUnitOfWork;
  /** the pedagogy catalogue's unit of work (docs/adr/055) */
  readonly catalog: PedagogyUnitOfWork;
  readonly reader?: CatalogReader;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
const notFound = (entity: string, id?: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity}${id ? ` ${id}` : ''}`, { params: { entity, ...(id ? { id } : {}) } });
/*
 * The cursors of the two lists (phase-3 review S1-06): where the last row of a page stands in the list's order, as
 * text. Outcomes: framework|code|madeAt|id (no framework or code: empty); plans: updatedAt|id. None of the parts holds
 * a '|' (their patterns).
 */
const outcomeCursor = (o: LearningOutcome): string => [o.frameworkId ?? '', o.code ?? '', String(o.madeAt), o.id].join('|');
const readOutcomeCursor = (c: string): OutcomeKey | null => {
  const [frameworkId, code, at, id, ...rest] = c.split('|');
  const madeAt = Number(at);
  return frameworkId === undefined || code === undefined || !id || rest.length || !Number.isSafeInteger(madeAt)
    ? null
    : { frameworkId, code, madeAt, id };
};
const planCursor = (p: LessonPlan): string => `${String(p.updatedAt)}|${p.id}`;
const readPlanCursor = (c: string): PlanKey | null => {
  const [at, id, ...rest] = c.split('|');
  const updatedAt = Number(at);
  return !id || rest.length || !Number.isSafeInteger(updatedAt) ? null : { updatedAt, id };
};

const rule = (r: string, message: string, extra: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', message, { params: { rule: r, ...extra } });
const stale = (id: string, revision: number): NoemaError =>
  new NoemaError('state.stale_revision', `the plan ${id} is at revision ${String(revision)}`, { params: { revision } });
const automated = (ctx: CallContext): boolean => ctx.principal.kind === 'agent' || ctx.principal.kind === 'service';
/** the most plans and maps a coverage counts */
const COVERAGE_ROWS = 2000;

/** a plan as its readers get it */
export const planView = (p: LessonPlan): Record<string, unknown> => ({
  id: p.id,
  tenantId: p.tenantId,
  ...(p.classId !== null ? { classId: p.classId } : {}),
  ...(p.reteachId !== null ? { reteachId: p.reteachId } : {}),
  title: p.title,
  ...(p.subject !== null ? { subject: p.subject } : {}),
  release: p.release,
  minutes: p.minutes,
  outcomes: p.outcomes,
  phases: p.phases.map(ph => ({
    title: ph.title,
    minutes: ph.minutes,
    ...(ph.text !== null ? { text: ph.text } : {}),
    outcomes: ph.outcomes,
    items: ph.items,
  })),
  pedagogy: {
    terms: p.pedagogy.terms,
    ...(p.pedagogy.template !== null ? { template: p.pedagogy.template } : {}),
    variants: p.pedagogy.variants.map(v => ({ axis: v.axis, terms: v.terms, reason: v.reason, declaredAt: iso(v.declaredAt) })),
  },
  status: p.status,
  aiDrafted: p.aiRef !== null,
  ...(p.aiRejected ? { aiRejected: true } : {}),
  madeBy: p.madeBy,
  madeAt: iso(p.madeAt),
  updatedAt: iso(p.updatedAt),
  revision: p.revision,
  ...(p.publishedBy !== null ? { publishedBy: p.publishedBy } : {}),
  ...(p.publishedAt !== null ? { publishedAt: iso(p.publishedAt) } : {}),
  ...(p.archivedAt ? { archivedAt: iso(p.archivedAt) } : {}),
});

export const outcomeView = (o: LearningOutcome): Record<string, unknown> => ({
  id: o.id,
  tenantId: o.tenantId,
  ...(o.frameworkId !== null ? { frameworkId: o.frameworkId } : {}),
  ...(o.code !== null ? { code: o.code } : {}),
  text: o.text,
  ...(o.lang !== null ? { lang: o.lang } : {}),
  ...(o.subject !== null ? { subject: o.subject } : {}),
  ...(o.taxonomy !== null ? { taxonomy: o.taxonomy } : {}),
  levels: o.levels,
  ...(o.release !== null ? { release: o.release } : {}),
  madeBy: o.madeBy,
  madeAt: iso(o.madeAt),
});

const frameworkView = (f: OutcomeFramework): Record<string, unknown> => ({
  id: f.id,
  tenantId: f.tenantId,
  name: f.name,
  version: f.version,
  ...(f.source !== null ? { source: f.source } : {}),
  hash: f.hash,
  outcomes: f.outcomes,
  importedBy: f.importedBy,
  importedAt: iso(f.importedAt),
});

const templateView = (t: PlanTemplate): Record<string, unknown> => ({
  id: t.id,
  name: t.name,
  family: t.family,
  field: t.field,
  rules: t.rules,
  origin: t.origin,
});

/** the message a pedagogy problem is refused with */
const pedagogyError = (p: PedagogyProblem): NoemaError => {
  switch (p.rule) {
    case 'unknown_term':
      return rule(p.rule, `${p.term} is not a term of the catalogue`, { term: p.term });
    case 'term_myth':
      return rule(p.rule, `${p.term} is a myth: never chosen`, { term: p.term });
    case 'term_wrong_axis':
      return rule(p.rule, `${p.term} is a term of ${p.axis}`, { term: p.term, axis: p.axis });
    case 'template_locked':
      return rule(p.rule, `the template locks ${p.axis}: declare a variant to depart from it`, { axis: p.axis });
    case 'template_restricted':
      return rule(p.rule, `the template allows other terms on ${p.axis}: declare a variant to depart from it`, {
        axis: p.axis,
        term: p.term,
      });
  }
};

interface PhaseInput {
  title: string;
  minutes: number;
  text?: string;
  outcomes?: readonly string[];
  items?: readonly PlanItem[];
}
const phasesOf = (ps: readonly PhaseInput[]): PlanPhase[] =>
  ps.map(p => ({
    title: p.title.trim(),
    minutes: p.minutes,
    text: p.text?.trim() ? p.text.trim() : null,
    outcomes: [...new Set(p.outcomes ?? [])],
    items: (p.items ?? []).map(i => ({
      subject: i.subject,
      item: i.item,
      ...(i.title?.trim() ? { title: i.title.trim() } : {}),
      dims: i.dims.map(x => ({ dimension: x.dimension, values: [...new Set(x.values)] })),
    })),
  }));
/** a dimension an item names twice */
const twiceNamed = (phases: readonly PlanPhase[]): string | null => {
  for (const ph of phases)
    for (const it of ph.items) {
      const ds = it.dims.map(x => x.dimension);
      const dup = ds.find((x, i) => ds.indexOf(x) !== i);
      if (dup !== undefined) return dup;
    }
  return null;
};

export interface PlanInput {
  readonly tenantId: string;
  readonly classId?: string;
  readonly reteachId?: string;
  readonly title: string;
  readonly subject?: string;
  readonly minutes: number;
  readonly outcomes?: readonly string[];
  readonly phases?: readonly PhaseInput[];
  readonly release?: string;
}
export interface MakeHow {
  readonly action: string;
  readonly event: string;
  /** made from an AI's texts, whoever calls: marked as such (docs/adr/061) */
  readonly ai: boolean;
  /** the plan's pedagogy in its release (none: every axis open) */
  readonly pedagogy?: (i: CatalogIndex) => PlanPedagogy | NoemaError;
  /** answer the lesson plan check of the plan made */
  readonly check?: boolean;
  /** more of the event's data (a copy names the plan it copies) */
  readonly data?: Readonly<Record<string, unknown>>;
}

/** What the AI draft's operations (docs/adr/061, application/draft.ts) build on, so that nothing is done twice. */
export interface PlanKit {
  /** make a draft plan as plan.create_lesson_plan does, under the action and event given */
  readonly make: (
    input: PlanInput,
    ctx: CallContext,
    how: MakeHow,
  ) => Promise<Result<{ plan: LessonPlan; findings: Finding[]; events: string[] }>>;
  /** a plan for its review: its author, a teacher of its class or a manager (anyone else: not found), its check, and
   *  the review items the caller sees in the oversight queue */
  readonly forReview: (
    ctx: CallContext,
    action: string,
    tenantId: string,
    planId: string,
  ) => Promise<Result<{ plan: LessonPlan; findings: Finding[]; pending: readonly OversightItem[] }>>;
  /** the refusal a pedagogy problem gives */
  readonly pedagogyError: (p: PedagogyProblem) => NoemaError;
}

export function handleLessonPlanOperations(bus: OperationBus, d: LessonPlanDeps): PlanKit {
  const reader = d.reader ?? catalogReader();
  /*
   * The catalogue is read before a call's unit of work opens, never inside it: a catalogue transaction inside a tenancy
   * one holds a second connection of the pool while the first waits, and a few such calls at a time take every
   * connection and wait for ever (phase-3 review S1-01). One catalogue transaction reads every release a call needs.
   */
  const releases = (versions: readonly (string | undefined)[]): Promise<(CatalogIndex | NoemaError)[]> =>
    d.catalog(async tx => {
      const out: (CatalogIndex | NoemaError)[] = [];
      for (const v of versions) out.push(await reader.open(tx, v));
      return out;
    });
  const release = async (version?: string): Promise<CatalogIndex | NoemaError> =>
    (await releases([version]))[0] ?? notFound('pedagogy_release');
  const newest = (): Promise<CatalogIndex | NoemaError> => release(undefined);
  /** a plan's release and the newest, read before the plan's unit of work (a plan keeps its release for good) */
  const forPlan = async (ctx: CallContext, tenantId: string, planId: string): Promise<PlanCatalogue> => {
    const version = await d.transact(ctx.principal.id, async tx => {
      const p = await tx.plans.plan(planId);
      return p?.tenantId === tenantId ? p.release : undefined;
    });
    const [at, latest] = await releases([version, undefined]);
    const none = notFound('pedagogy_release');
    return { at: version === undefined ? none : (at ?? none), latest: latest ?? none };
  };
  /** the plan's own release from what was read before: the plan names it (a plan read later that names another: stale) */
  const atRelease = (cat: PlanCatalogue, p: LessonPlan): CatalogIndex | NoemaError =>
    cat.at instanceof NoemaError || cat.at.release.version === p.release ? cat.at : stale(p.id, p.revision);

  const event = (
    ctx: CallContext,
    name: string,
    subject: string,
    tenantId: string,
    data: Record<string, unknown>,
    id?: string,
  ): CloudEvent => ({
    specversion: '1.0',
    id: id ?? d.newId(),
    source: '/noema/plan',
    type: `noema.plan.${name}.v1`,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenantId,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data: { tenantId, ...data },
  });
  const denied = (tx: TenancyTx, ctx: CallContext, now: number, tenantId: string, action: string, target: string | null, reason: string) =>
    tx.audit.append({ tenantId, action, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null }, now);
  const refusal = (action: string, no: PlanRefusal): NoemaError =>
    no === 'not_member'
      ? notFound('tenant')
      : new NoemaError('auth.forbidden', `${action} refused (${no})`, { params: { action, reason: no } });

  type Gate = (asker: string, tenant: Parameters<typeof mayPlan>[1], m: Parameters<typeof mayPlan>[2]) => PlanRefusal | null;
  /** the person's standing in the tenant, by the rule given; a refusal is audited */
  const gate = async (
    tx: TenancyTx,
    ctx: CallContext,
    now: number,
    action: string,
    tenantId: string,
    may: Gate,
    target: string | null = null,
  ) => {
    const [tenant, m, on] = await Promise.all([
      tx.tenancy.getTenant(tenantId),
      tx.tenancy.myMembership(tenantId),
      featureOn(tx, tenantId, 'plan'),
    ]);
    const no = may(ctx.principal.id, tenant, m);
    // the tenant's switch plan.enabled off hides lesson planning from every member, its data kept (S2-10, docs/adr/016)
    if (no !== 'not_member' && m && !on) {
      await denied(tx, ctx, now, tenantId, action, target, 'switched_off');
      return { error: switchedOff(action) } as const;
    }
    if (no || !m) {
      if (no !== 'not_member' && tenant) await denied(tx, ctx, now, tenantId, action, target, no ?? 'not_member');
      return { error: refusal(action, no ?? 'not_member') } as const;
    }
    return { m } as const;
  };
  /** a write in a tenant whose data is not being erased */
  const writable = async (tx: TenancyTx, ctx: CallContext, now: number, action: string, tenantId: string, target: string | null) => {
    if (await tx.classroom.writable(tenantId)) return null;
    await denied(tx, ctx, now, tenantId, action, target, 'erasing');
    return rule('erasing', 'your data in this tenant is being erased');
  };
  /** whether the person teaches the class (null: no class) */
  const teaches = async (tx: TenancyTx, tenantId: string, classId: string | null): Promise<boolean> =>
    classId !== null && (await tx.classroom.standing(tenantId, classId)).teacher;

  /** a draft plan the person may change, from the revision they read */
  const editable = async (
    tx: TenancyTx,
    ctx: CallContext,
    now: number,
    action: string,
    input: { tenantId: string; planId: string; revision: number },
  ) => {
    const g = await gate(tx, ctx, now, action, input.tenantId, mayPlan, input.planId);
    if ('error' in g) return { error: g.error } as const;
    const p = await tx.plans.plan(input.planId);
    if (p?.tenantId !== input.tenantId) return { error: notFound('lesson_plan', input.planId) } as const;
    if (!mayEditPlan(ctx.principal.id, g.m, p, await teaches(tx, p.tenantId, p.classId))) {
      await denied(tx, ctx, now, input.tenantId, action, p.id, 'not_allowed');
      return { error: refusal(action, 'not_allowed') } as const;
    }
    if (p.status === 'discarded') return { error: rule('discarded', 'a discarded plan never changes') } as const;
    if (p.status !== 'draft') return { error: rule('published', 'a published plan never changes') } as const;
    // an archived plan is put aside: unarchived first, it changes again (phase-3 review S3-05)
    if (p.archivedAt) return { error: rule('archived', 'an archived plan does not change: unarchive it first') } as const;
    if (p.revision !== input.revision) return { error: stale(p.id, p.revision) } as const;
    const busy = await writable(tx, ctx, now, action, input.tenantId, p.id);
    if (busy) return { error: busy } as const;
    return { plan: p, m: g.m } as const;
  };
  /** what an agent writes into a plan marks it, with the ref the server makes from the plan's id (docs/adr/061) */
  const marked = (ctx: CallContext, p: LessonPlan): string | null => p.aiRef ?? (automated(ctx) ? draftRefOf(p.id) : null);
  /** save a draft and announce it */
  const save = async (
    tx: TenancyTx,
    ctx: CallContext,
    before: LessonPlan,
    after: LessonPlan,
    action: string,
    name: string,
    data: Record<string, unknown>,
    reasons: readonly string[] = [],
  ) => {
    const now = d.now();
    const next: LessonPlan = { ...after, aiRef: marked(ctx, before), updatedAt: now };
    if (!(await tx.plans.savePlan(next, before.revision))) return err(stale(before.id, before.revision));
    const saved = (await tx.plans.plan(before.id)) ?? { ...next, revision: before.revision + 1 };
    await audited(tx, ctx, now, before.tenantId, action, before.id, reasons);
    const e = event(ctx, name, before.id, before.tenantId, { planId: before.id, ...data });
    await tx.outbox.append([e]);
    // an agent's change of its person's own draft waits for review in the managers' queue under the draft's own ref
    // (phase-3 review S1R2-08); another person's draft keeps its maker's item (038: only the maker's item names it)
    const review = automated(ctx) && next.aiRef !== null && ctx.principal.id === before.madeBy ? { oversightRef: next.aiRef } : {};
    return ok({ data: planView(saved), events: [e.id], ...review });
  };
  /** the plan's outcomes and phases' outcomes, as the store has them (an id not found is refused) */
  const knownOutcomes = async (tx: TenancyTx, tenantId: string, outcomes: readonly string[], phases: readonly PlanPhase[]) => {
    const ids = [...new Set([...outcomes, ...phases.flatMap(p => p.outcomes)])];
    const found = await tx.plans.outcomesById(tenantId, ids);
    const missing = ids.filter(id => !found.some(o => o.id === id));
    return missing.length ? rule('outcome_unknown', `no outcome ${missing.join(', ')}`, { outcomes: missing }) : null;
  };
  const checkOf = async (tx: TenancyTx, p: LessonPlan, cat: PlanCatalogue): Promise<Finding[] | NoemaError> => {
    const i = atRelease(cat, p);
    if (i instanceof NoemaError) return i;
    const latest = cat.latest;
    if (latest instanceof NoemaError) return latest;
    const outcomes = await tx.plans.outcomesById(p.tenantId, [...new Set([...p.outcomes, ...p.phases.flatMap(ph => ph.outcomes)])]);
    const template = p.pedagogy.template !== null ? templateOf(i.release, p.pedagogy.template) : undefined;
    return checkLessonPlan(p, { release: i.release, newest: latest.release.version, template, outcomes });
  };

  /* ---------- outcomes ---------- */

  const levelError = (i: CatalogIndex, taxonomy: string | null, levels: readonly OutcomeLevel[], at = ''): NoemaError | null => {
    const no = levelProblems(i.release, taxonomy, levels)[0];
    if (!no) return null;
    const where = at ? `${at}: ` : '';
    return rule(no.rule, `${where}${no.rule.replace(/_/g, ' ')}${'dimension' in no ? ` (${no.dimension})` : ''}`, {
      ...('dimension' in no ? { dimension: no.dimension } : {}),
      ...(at ? { code: at } : {}),
    });
  };

  bus.handle(
    'plan.define_outcome',
    async (
      input: {
        tenantId: string;
        text: string;
        code?: string;
        lang?: LearningOutcome['lang'];
        subject?: string;
        taxonomy?: string;
        levels?: OutcomeLevel[];
        release?: string;
      },
      ctx,
    ) => {
      const now = d.now();
      const text = input.text.trim();
      if (!text) return err(rule('text', 'an outcome says what a learner can do'));
      const taxonomy = input.taxonomy ?? null;
      const levels = input.levels ?? [];
      let version: string | null = null;
      if (taxonomy !== null || levels.length) {
        const i = await release(input.release);
        if (i instanceof NoemaError) return err(i);
        const no = levelError(i, taxonomy, levels);
        if (no) return err(no);
        version = i.release.version;
      }
      return d.transact(ctx.principal.id, async tx => {
        const g = await gate(tx, ctx, now, 'plan.define_outcome', input.tenantId, mayPlan);
        if ('error' in g) return err(g.error);
        const busy = await writable(tx, ctx, now, 'plan.define_outcome', input.tenantId, null);
        if (busy) return err(busy);
        const o: LearningOutcome = {
          id: safeId('lo_', d.newId()),
          tenantId: input.tenantId,
          frameworkId: null,
          code: input.code ?? null,
          text,
          lang: input.lang ?? null,
          subject: input.subject ?? null,
          taxonomy,
          levels,
          release: version,
          madeBy: ctx.principal.id,
          madeAt: now,
        };
        await tx.plans.addOutcome(o);
        await audited(tx, ctx, now, o.tenantId, 'plan.define_outcome', o.id);
        const e = event(ctx, 'OutcomeDefined', o.id, o.tenantId, { outcomeId: o.id });
        await tx.outbox.append([e]);
        return ok({ data: outcomeView(o), events: [e.id] });
      });
    },
  );

  bus.handle('plan.import_framework', async (input: FrameworkInput & { tenantId: string; release?: string }, ctx) => {
    const now = d.now();
    const twice = duplicateCodes(input);
    if (twice.length) return err(rule('code_twice', `a code once in a framework: ${twice.join(', ')}`, { codes: twice }));
    let version: string | null = null;
    if (input.outcomes.some(o => o.taxonomy !== undefined || o.levels?.length)) {
      const i = await release(input.release);
      if (i instanceof NoemaError) return err(i);
      for (const o of input.outcomes) {
        const no = levelError(i, o.taxonomy ?? null, o.levels ?? [], o.code);
        if (no) return err(no);
      }
      version = i.release.version;
    }
    const content: FrameworkInput = {
      name: input.name.trim(),
      version: input.version,
      ...(input.source !== undefined ? { source: input.source } : {}),
      outcomes: input.outcomes,
    };
    const hash = frameworkHash(content);
    return d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, now, 'plan.import_framework', input.tenantId, mayImportFramework);
      if ('error' in g) return err(g.error);
      const had = await tx.plans.framework(input.tenantId, content.name, content.version);
      // the same framework again: nothing changes, nothing is announced (the answer names the event of its import)
      if (had && had.hash === hash)
        return ok({
          data: { framework: frameworkView(had), status: 'unchanged', outcomes: had.outcomes },
          events: [`ev_framework_${had.id}`],
        });
      if (had)
        return err(rule('version_taken', `${content.name} ${content.version} is kept with other content: import it as a new version`));
      const busy = await writable(tx, ctx, now, 'plan.import_framework', input.tenantId, null);
      if (busy) return err(busy);
      const f: OutcomeFramework = {
        id: safeId('fw_', d.newId()),
        tenantId: input.tenantId,
        name: content.name,
        version: content.version,
        source: input.source ?? null,
        hash,
        outcomes: input.outcomes.length,
        importedBy: ctx.principal.id,
        importedAt: now,
      };
      const outcomes: LearningOutcome[] = input.outcomes.map(o => ({
        id: safeId('lo_', d.newId()),
        tenantId: input.tenantId,
        frameworkId: f.id,
        code: o.code,
        text: o.text.trim(),
        lang: (o.lang ?? null) as LearningOutcome['lang'],
        subject: o.subject ?? null,
        taxonomy: o.taxonomy ?? null,
        levels: o.levels ?? [],
        release: o.taxonomy !== undefined ? version : null,
        madeBy: ctx.principal.id,
        madeAt: now,
      }));
      await tx.plans.addFramework(f, outcomes);
      await audited(tx, ctx, now, f.tenantId, 'plan.import_framework', f.id, [String(outcomes.length)]);
      const e = event(ctx, 'FrameworkImported', f.id, f.tenantId, { frameworkId: f.id, outcomes: outcomes.length }, `ev_framework_${f.id}`);
      await tx.outbox.append([e]);
      return ok({
        data: { framework: frameworkView(f), status: 'created', outcomes: outcomes.length },
        events: [e.id],
      });
    });
  });

  // a CASE 1.1 package (docs/adr/094): read by the anti-corruption layer (domain/outcomes/case.ts) into a framework,
  // imported as plan.import_framework imports one, its CASE identifiers kept (CaseLinkStore) and its aligning
  // associations made outcome maps; the same package again (its identifiers and content) changes nothing
  bus.handle('plan.import_case_framework', async (input: { tenantId: string; package: unknown; dryRun?: boolean }, ctx) => {
    const now = d.now();
    const op = 'plan.import_case_framework';
    const read = readCasePackage(input.package);
    if (!read.ok) return err(rule('case_invalid', read.message, { path: read.path }));
    const c = read.value;
    const content = c.framework;
    return d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, now, op, input.tenantId, mayImportFramework);
      if ('error' in g) return err(g.error);
      // the frameworks this CASE document became before, by its identifier
      const before = new Set(
        (await tx.caseLinks.caseLinks(input.tenantId, { caseIds: [c.document.identifier] }))
          .filter(l => l.kind === 'document')
          .map(l => l.frameworkId),
      );
      const kept = (await tx.plans.frameworks(input.tenantId)).filter(f => before.has(f.id));
      const same = kept.find(f => f.hash === c.hash);
      if (input.dryRun) {
        // the newest framework this document became: its items by CASE identifier, with the outcome each became
        const prev = [...kept].sort((a, b) => b.importedAt - a.importedAt || b.id.localeCompare(a.id))[0];
        const links = prev ? (await tx.caseLinks.caseLinks(input.tenantId, { frameworkId: prev.id })).filter(l => l.kind === 'item') : [];
        const was = prev
          ? new Map((await tx.plans.outcomes(input.tenantId, { frameworkId: prev.id, limit: 5000 })).map(o => [o.id, o]))
          : new Map<string, LearningOutcome>();
        const byCase = new Map(links.map(l => [l.caseId, l.outcomeId ? was.get(l.outcomeId) : undefined]));
        const items = c.items.map((it, i) => {
          const o = content.outcomes[i];
          const code = o?.code ?? it.code;
          const text = (o?.text ?? '').trim();
          const b = byCase.get(it.identifier);
          const change = !byCase.has(it.identifier) ? 'new' : b && b.code === code && b.text === text ? 'same' : 'changed';
          return {
            caseId: it.identifier,
            code,
            text,
            change,
            ...(change === 'changed' && b ? { before: { code: b.code, text: b.text } } : {}),
          };
        });
        const now_ = new Set(c.items.map(it => it.identifier));
        const gone = links
          .filter(l => !now_.has(l.caseId))
          .map(l => ({ caseId: l.caseId, code: was.get(l.outcomeId ?? '')?.code ?? '', text: was.get(l.outcomeId ?? '')?.text ?? '' }));
        const taken =
          !same &&
          (kept.some(f => f.version === content.version) || !!(await tx.plans.framework(input.tenantId, content.name, content.version)));
        return ok({
          data: {
            ...(same ? { framework: frameworkView(same) } : {}),
            status: 'preview',
            outcomes: content.outcomes.length,
            associations: c.associations.length,
            preview: {
              name: content.name,
              version: content.version,
              outcome: same ? 'unchanged' : taken ? 'version_taken' : prev ? 'update' : 'new',
              ...(prev ? { previous: { id: prev.id, version: prev.version } } : {}),
              items,
              gone,
            },
          },
          // a dry run writes nothing and emits nothing
          noop: true,
        });
      }
      if (same)
        return ok({
          data: { framework: frameworkView(same), status: 'unchanged', outcomes: same.outcomes, associations: c.associations.length },
          events: [`ev_framework_${same.id}`],
        });
      if (kept.some(f => f.version === content.version) || (await tx.plans.framework(input.tenantId, content.name, content.version)))
        return err(
          rule('version_taken', `${content.name} ${content.version} is kept with other content: give the CASE document a new version`),
        );
      const busy = await writable(tx, ctx, now, op, input.tenantId, null);
      if (busy) return err(busy);
      const f: OutcomeFramework = {
        id: safeId('fw_', d.newId()),
        tenantId: input.tenantId,
        name: content.name,
        version: content.version,
        source: content.source ?? null,
        hash: c.hash,
        outcomes: content.outcomes.length,
        importedBy: ctx.principal.id,
        importedAt: now,
      };
      const outcomes: LearningOutcome[] = content.outcomes.map(o => ({
        id: safeId('lo_', d.newId()),
        tenantId: input.tenantId,
        frameworkId: f.id,
        code: o.code,
        text: o.text.trim(),
        lang: (o.lang ?? null) as LearningOutcome['lang'],
        subject: null,
        taxonomy: null,
        levels: [],
        release: null,
        madeBy: ctx.principal.id,
        madeAt: now,
      }));
      await tx.plans.addFramework(f, outcomes);
      // the CASE identifiers: the document, each item with its outcome and parent, each association
      const outcomeOf = new Map(c.items.map((it, i) => [it.identifier, outcomes[i]?.id ?? '']));
      const parents = parentsOf(c);
      const links: CaseLink[] = [
        {
          tenantId: f.tenantId,
          frameworkId: f.id,
          caseId: c.document.identifier,
          kind: 'document',
          outcomeId: null,
          parentCaseId: null,
          type: null,
          originCaseId: null,
          destinationCaseId: null,
          changedAt: c.document.lastChangeDateTime,
        },
        ...c.items.map(it => ({
          tenantId: f.tenantId,
          frameworkId: f.id,
          caseId: it.identifier,
          kind: 'item' as const,
          outcomeId: outcomeOf.get(it.identifier) ?? null,
          parentCaseId: parents.get(it.identifier) ?? null,
          type: it.type,
          originCaseId: null,
          destinationCaseId: null,
          changedAt: it.lastChangeDateTime,
        })),
        ...c.associations.map(a => ({
          tenantId: f.tenantId,
          frameworkId: f.id,
          caseId: a.identifier,
          kind: 'association' as const,
          outcomeId: null,
          parentCaseId: null,
          type: a.type,
          originCaseId: a.origin,
          destinationCaseId: a.destination,
          changedAt: a.lastChangeDateTime,
        })),
      ];
      await tx.caseLinks.addCaseLinks(links);
      // aligning associations become outcome maps where both ends are outcomes of the tenant: this package's, else the
      // newest framework's item with that identifier
      const aligning = c.associations.filter(a => ALIGNING_TYPES.includes(a.type));
      const outside = [...new Set(aligning.flatMap(a => [a.origin, a.destination]).filter(x => !outcomeOf.has(x)))];
      const elsewhere = new Map<string, string>();
      if (outside.length) {
        const order = new Map((await tx.plans.frameworks(input.tenantId)).map((x, i) => [x.id, i]));
        const found = (await tx.caseLinks.caseLinks(input.tenantId, { caseIds: outside }))
          .filter(l => l.kind === 'item' && l.outcomeId !== null && l.frameworkId !== f.id)
          .sort((a, b) => (order.get(a.frameworkId) ?? 1e9) - (order.get(b.frameworkId) ?? 1e9));
        for (const l of found) if (!elsewhere.has(l.caseId)) elsewhere.set(l.caseId, l.outcomeId as string);
      }
      const endOf = (id: string): string | undefined => outcomeOf.get(id) ?? elsewhere.get(id);
      let mapped = 0;
      const pairs = new Set<string>();
      for (const a of aligning) {
        const from = endOf(a.origin);
        const to = endOf(a.destination);
        if (!from || !to || from === to || pairs.has(`${from}|${to}`)) continue;
        pairs.add(`${from}|${to}`);
        await tx.plans.addMap({
          id: safeId('om_', d.newId()),
          tenantId: f.tenantId,
          outcomeId: from,
          kind: 'outcome',
          subject: null,
          item: null,
          target: to,
          madeBy: ctx.principal.id,
          madeAt: now,
        });
        mapped++;
      }
      await audited(tx, ctx, now, f.tenantId, op, f.id, [String(outcomes.length), String(mapped)]);
      const e = event(
        ctx,
        'FrameworkImported',
        f.id,
        f.tenantId,
        { frameworkId: f.id, outcomes: outcomes.length, standard: 'case-1.1' },
        `ev_framework_${f.id}`,
      );
      await tx.outbox.append([e]);
      return ok({
        data: { framework: frameworkView(f), status: 'created', outcomes: outcomes.length, associations: c.associations.length, mapped },
        events: [e.id],
      });
    });
  });

  bus.handle(
    'plan.map_outcome',
    async (input: { tenantId: string; outcomeId: string; subject?: string; item?: string; target?: string }, ctx) => {
      const now = d.now();
      const toItem = input.subject !== undefined || input.item !== undefined;
      if (toItem === (input.target !== undefined))
        return err(rule('map_target', 'a map names an item (subject and item) or another outcome'));
      if (toItem && (input.subject === undefined || input.item === undefined))
        return err(rule('map_item', 'an item is named by its subject and its id'));
      if (input.target === input.outcomeId) return err(rule('map_self', 'an outcome is not aligned to itself'));
      return d.transact(ctx.principal.id, async tx => {
        const g = await gate(tx, ctx, now, 'plan.map_outcome', input.tenantId, mayPlan);
        if ('error' in g) return err(g.error);
        const ids = [input.outcomeId, ...(input.target !== undefined ? [input.target] : [])];
        const found = await tx.plans.outcomesById(input.tenantId, ids);
        const missing = ids.find(id => !found.some(o => o.id === id));
        if (missing !== undefined) return err(notFound('outcome', missing));
        const maps = await tx.plans.maps(input.tenantId, [input.outcomeId]);
        const same = maps.find(
          m =>
            m.outcomeId === input.outcomeId &&
            (toItem
              ? m.kind === 'item' && m.subject === input.subject && m.item === input.item
              : m.kind === 'outcome' && m.target === input.target),
        );
        if (same) return err(rule('map_twice', 'this map is kept already', { mapId: same.id }));
        const busy = await writable(tx, ctx, now, 'plan.map_outcome', input.tenantId, input.outcomeId);
        if (busy) return err(busy);
        const m = {
          id: safeId('om_', d.newId()),
          tenantId: input.tenantId,
          outcomeId: input.outcomeId,
          kind: toItem ? ('item' as const) : ('outcome' as const),
          subject: input.subject ?? null,
          item: input.item ?? null,
          target: input.target ?? null,
          madeBy: ctx.principal.id,
          madeAt: now,
        };
        await tx.plans.addMap(m);
        await audited(tx, ctx, now, m.tenantId, 'plan.map_outcome', m.id, [m.kind]);
        const e = event(ctx, 'OutcomeMapped', m.id, m.tenantId, { mapId: m.id, outcomeId: m.outcomeId, kind: m.kind });
        await tx.outbox.append([e]);
        return ok({
          data: {
            id: m.id,
            tenantId: m.tenantId,
            outcomeId: m.outcomeId,
            kind: m.kind,
            ...(m.subject !== null ? { subject: m.subject, item: m.item } : {}),
            ...(m.target !== null ? { target: m.target } : {}),
            madeBy: m.madeBy,
            madeAt: iso(m.madeAt),
          },
          events: [e.id],
        });
      });
    },
  );

  bus.handle(
    'plan.list_outcomes',
    async (input: { tenantId: string; frameworkId?: string; subject?: string; cursor?: string; limit?: number }, ctx) => {
      const after = input.cursor !== undefined ? readOutcomeCursor(input.cursor) : undefined;
      if (after === null)
        return err(new NoemaError('input.invalid', 'not a cursor of plan.list_outcomes', { params: { path: '/cursor' } }));
      const limit = input.limit ?? 100;
      return d.transact(ctx.principal.id, async tx => {
        const g = await gate(tx, ctx, d.now(), 'plan.list_outcomes', input.tenantId, mayReadPlans);
        if ('error' in g) return err(g.error);
        const rows = await tx.plans.outcomes(input.tenantId, {
          ...(input.frameworkId !== undefined ? { frameworkId: input.frameworkId } : {}),
          ...(input.subject !== undefined ? { subject: input.subject } : {}),
          ...(after ? { after } : {}),
          limit: limit + 1,
        });
        const page = rows.slice(0, limit);
        const last = page.at(-1);
        return ok({ data: { outcomes: page.map(outcomeView), ...(rows.length > limit && last ? { next: outcomeCursor(last) } : {}) } });
      });
    },
  );

  bus.handle('plan.list_frameworks', async (input: { tenantId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, d.now(), 'plan.list_frameworks', input.tenantId, mayReadPlans);
      if ('error' in g) return err(g.error);
      return ok({ data: { frameworks: (await tx.plans.frameworks(input.tenantId)).map(frameworkView) } });
    }),
  );

  bus.handle(
    'plan.get_outcome_coverage',
    async (input: { tenantId: string; frameworkId?: string; subject?: string; classId?: string }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const g = await gate(tx, ctx, d.now(), 'plan.get_outcome_coverage', input.tenantId, mayReadPlans);
        if ('error' in g) return err(g.error);
        const outcomes = await tx.plans.outcomes(input.tenantId, {
          ...(input.frameworkId !== undefined ? { frameworkId: input.frameworkId } : {}),
          ...(input.subject !== undefined ? { subject: input.subject } : {}),
          limit: COVERAGE_ROWS + 1,
        });
        const kept = outcomes.slice(0, COVERAGE_ROWS);
        const ids = kept.map(o => o.id);
        // the plans are counted by the store, never read whole (phase-3 review S1-13)
        const q = input.classId !== undefined ? { classId: input.classId } : {};
        const [counted, maps] = await Promise.all([tx.plans.coverage(input.tenantId, ids, q), tx.plans.maps(input.tenantId, ids)]);
        // an item mapped to an outcome covers it only once a published plan places it (review S2-13)
        const mappedItems = maps.flatMap(m =>
          m.kind === 'item' && m.subject !== null && m.item !== null ? [{ subject: m.subject, item: m.item }] : [],
        );
        const placed = await tx.plans.placed(input.tenantId, mappedItems, q);
        const rows = coverageOf(
          kept,
          new Map(counted.map(c => [c.outcomeId, c])),
          maps,
          new Set(placed.map(i => itemKey(i.subject, i.item))),
        );
        const covered = rows.filter(r => r.covered).length;
        return ok({
          data: {
            outcomes: rows.map(({ code, ...r }) => ({ ...r, ...(code !== null ? { code } : {}) })),
            covered,
            uncovered: rows.length - covered,
            ...(outcomes.length > COVERAGE_ROWS ? { cut: true } : {}),
          },
        });
      }),
  );

  /* ---------- plans ---------- */

  /** make a draft plan (plan.create_lesson_plan, and plan.draft_with_ai with Claude's texts, docs/adr/061) */
  const makePlan = async (input: PlanInput, ctx: CallContext, how: MakeHow) => {
    const now = d.now();
    const title = input.title.trim();
    if (!title) return err(rule('title', 'a plan has a title'));
    if (input.reteachId !== undefined && input.classId === undefined) return err(rule('reteach_class', 'a reteaching lesson is a class’s'));
    const phases = phasesOf(input.phases ?? []);
    const dup = twiceNamed(phases);
    if (dup !== null) return err(rule('dimension_twice', `an item names ${dup} once`, { dimension: dup }));
    const [named, latest] = await releases([input.release, ...(how.check ? [undefined] : [])]);
    const i = named ?? notFound('pedagogy_release');
    if (i instanceof NoemaError) return err(i);
    const pedagogy = how.pedagogy ? how.pedagogy(i) : { terms: {}, template: null, variants: [] };
    if (pedagogy instanceof NoemaError) return err(pedagogy);
    const classId = input.classId ?? null;
    return d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, now, how.action, input.tenantId, mayPlan, classId);
      if ('error' in g) return err(g.error);
      if (classId !== null) {
        const space = await tx.classroom.space(classId);
        if (space?.tenantId !== input.tenantId) return err(notFound('class', classId));
        if (!(await teaches(tx, input.tenantId, classId)) && !holds(g.m, MANAGERS)) {
          await denied(tx, ctx, now, input.tenantId, how.action, classId, 'not_allowed');
          return err(refusal(how.action, 'not_allowed'));
        }
        if (
          input.reteachId !== undefined &&
          !(await tx.insight.reteaches(input.tenantId, classId, 200)).some(r => r.id === input.reteachId)
        )
          return err(notFound('reteach', input.reteachId));
      }
      const outcomes = [...new Set(input.outcomes ?? [])];
      const unknown = await knownOutcomes(tx, input.tenantId, outcomes, phases);
      if (unknown) return err(unknown);
      const busy = await writable(tx, ctx, now, how.action, input.tenantId, classId);
      if (busy) return err(busy);
      const id = safeId('lp_', d.newId());
      const p: LessonPlan = {
        id,
        tenantId: input.tenantId,
        classId,
        reteachId: input.reteachId ?? null,
        title,
        subject: input.subject ?? null,
        release: i.release.version,
        minutes: input.minutes,
        outcomes,
        phases,
        pedagogy,
        status: 'draft',
        // never the call's correlation id, which the client chooses (phase-3 review S1-02, S2-03)
        aiRef: how.ai || automated(ctx) ? draftRefOf(id) : null,
        aiRejected: false,
        madeBy: ctx.principal.id,
        madeAt: now,
        updatedAt: now,
        revision: 1,
        publishedBy: null,
        publishedAt: null,
      };
      await tx.plans.createPlan(p);
      await audited(tx, ctx, now, p.tenantId, how.action, p.id, p.aiRef !== null ? ['ai_draft'] : []);
      const e = event(ctx, how.event, p.id, p.tenantId, {
        planId: p.id,
        ...(p.classId !== null ? { classId: p.classId } : {}),
        ...how.data,
      });
      await tx.outbox.append([e]);
      const made = (await tx.plans.plan(p.id)) ?? p;
      const findings = how.check ? await checkOf(tx, made, { at: i, latest: latest ?? notFound('pedagogy_release') }) : [];
      if (findings instanceof NoemaError) return err(findings);
      return ok({ plan: made, findings, events: [e.id] });
    });
  };

  bus.handle('plan.create_lesson_plan', async (input: PlanInput, ctx) => {
    const r = await makePlan(input, ctx, { action: 'plan.create_lesson_plan', event: 'LessonPlanCreated', ai: false });
    if (!r.ok) return r;
    // an agent's plan waits for review in the managers' queue, as a drafted one does (phase-3 review S1R2-08)
    const review = automated(ctx) && r.value.plan.aiRef !== null ? { oversightRef: r.value.plan.aiRef } : {};
    return ok({ data: planView(r.value.plan), events: r.value.events, ...review });
  });

  bus.handle(
    'plan.update_lesson_plan',
    async (
      input: {
        tenantId: string;
        planId: string;
        revision: number;
        title?: string;
        subject?: string;
        minutes?: number;
        outcomes?: readonly string[];
        phases?: readonly PhaseInput[];
      },
      ctx,
    ) => {
      const now = d.now();
      if (input.title?.trim() === '') return err(rule('title', 'a plan has a title'));
      const phases = input.phases !== undefined ? phasesOf(input.phases) : undefined;
      const dup = phases ? twiceNamed(phases) : null;
      if (dup !== null) return err(rule('dimension_twice', `an item names ${dup} once`, { dimension: dup }));
      return d.transact(ctx.principal.id, async tx => {
        const run = await editable(tx, ctx, now, 'plan.update_lesson_plan', input);
        if ('error' in run) return err(run.error);
        const p = run.plan;
        const next: LessonPlan = {
          ...p,
          ...(input.title !== undefined ? { title: input.title.trim() } : {}),
          ...(input.subject !== undefined ? { subject: input.subject } : {}),
          ...(input.minutes !== undefined ? { minutes: input.minutes } : {}),
          ...(input.outcomes !== undefined ? { outcomes: [...new Set(input.outcomes)] } : {}),
          ...(phases !== undefined ? { phases } : {}),
        };
        const unknown = await knownOutcomes(tx, p.tenantId, next.outcomes, next.phases);
        if (unknown) return err(unknown);
        const fields = ['title', 'subject', 'minutes', 'outcomes', 'phases'].filter(k => k in input);
        return save(tx, ctx, p, next, 'plan.update_lesson_plan', 'LessonPlanUpdated', { fields }, fields);
      });
    },
  );

  bus.handle('plan.get_lesson_plan', async (input: { tenantId: string; planId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, d.now(), 'plan.get_lesson_plan', input.tenantId, mayReadPlans, input.planId);
      if ('error' in g) return err(g.error);
      const p = await tx.plans.plan(input.planId);
      if (p?.tenantId !== input.tenantId) return err(notFound('lesson_plan', input.planId));
      return ok({ data: planView(p) });
    }),
  );

  bus.handle(
    'plan.list_lesson_plans',
    async (
      input: {
        tenantId: string;
        classId?: string;
        status?: LessonPlan['status'];
        archived?: boolean;
        mine?: boolean;
        cursor?: string;
        limit?: number;
      },
      ctx,
    ) => {
      const after = input.cursor !== undefined ? readPlanCursor(input.cursor) : undefined;
      if (after === null)
        return err(new NoemaError('input.invalid', 'not a cursor of plan.list_lesson_plans', { params: { path: '/cursor' } }));
      const limit = input.limit ?? 50;
      return d.transact(ctx.principal.id, async tx => {
        const g = await gate(tx, ctx, d.now(), 'plan.list_lesson_plans', input.tenantId, mayReadPlans);
        if ('error' in g) return err(g.error);
        // someone who does not teach reads published plans only (row-level security): asked so, the store reads the
        // index of published plans instead of testing every row of the tenant (phase-3 review S1-13)
        const staff = holds(g.m, ['owner', 'admin', 'teacher']);
        const status = input.status ?? (staff ? undefined : 'published');
        // archiving is the staff's tidying: a learner's list keeps an archived published plan (round 3 S1R3-07)
        const archived = input.archived === true ? true : staff ? false : null;
        const rows = await tx.plans.plans(input.tenantId, {
          ...(input.classId !== undefined ? { classId: input.classId } : {}),
          ...(status !== undefined ? { status } : {}),
          archived,
          // "Mine": the plans the caller made, chosen by the store, not from a page on the device (round 3 S2-3-05)
          ...(input.mine === true ? { madeBy: ctx.principal.id } : {}),
          ...(after ? { after } : {}),
          limit: limit + 1,
        });
        const page = rows.slice(0, limit);
        const last = page.at(-1);
        return ok({ data: { plans: page.map(planView), ...(rows.length > limit && last ? { next: planCursor(last) } : {}) } });
      });
    },
  );

  bus.handle('plan.list_templates', async (input: { release?: string; field?: string }) => {
    const i = await release(input.release);
    if (i instanceof NoemaError) return err(i);
    // a field shows its own templates, those of the fields above it (general included) and below it
    const visible = (t: PlanTemplate): boolean =>
      input.field === undefined || i.lineage(input.field).includes(t.field) || i.lineage(t.field).includes(input.field);
    return ok({ data: { release: i.release.version, templates: templatesOf(i.release).filter(visible).map(templateView) } });
  });

  bus.handle(
    'plan.set_pedagogy',
    async (input: { tenantId: string; planId: string; revision: number; axis: AxisId; terms: readonly string[] }, ctx) => {
      const now = d.now();
      const terms = [...new Set(input.terms)];
      const cat = await forPlan(ctx, input.tenantId, input.planId);
      return d.transact(ctx.principal.id, async tx => {
        const run = await editable(tx, ctx, now, 'plan.set_pedagogy', input);
        if ('error' in run) return err(run.error);
        const p = run.plan;
        const i = atRelease(cat, p);
        if (i instanceof NoemaError) return err(i);
        const template = p.pedagogy.template !== null ? templateOf(i.release, p.pedagogy.template) : undefined;
        const no = pedagogyProblems(i.release, template, p.pedagogy, input.axis, terms)[0];
        if (no) return err(pedagogyError(no));
        const next = setAxis(p.pedagogy.terms, input.axis, terms);
        return save(
          tx,
          ctx,
          p,
          { ...p, pedagogy: { ...p.pedagogy, terms: next } },
          'plan.set_pedagogy',
          'PedagogySet',
          { axis: input.axis, terms },
          [input.axis],
        );
      });
    },
  );

  bus.handle('plan.apply_template', async (input: { tenantId: string; planId: string; revision: number; templateId: string }, ctx) => {
    const now = d.now();
    const cat = await forPlan(ctx, input.tenantId, input.planId);
    return d.transact(ctx.principal.id, async tx => {
      const run = await editable(tx, ctx, now, 'plan.apply_template', input);
      if ('error' in run) return err(run.error);
      const p = run.plan;
      const i = atRelease(cat, p);
      if (i instanceof NoemaError) return err(i);
      const t = templateOf(i.release, input.templateId);
      if (!t) return err(notFound('template', input.templateId));
      const applied = applyTemplate(p.pedagogy, t);
      const r = await save(
        tx,
        ctx,
        p,
        { ...p, pedagogy: applied.pedagogy },
        'plan.apply_template',
        'PedagogyTemplateApplied',
        { templateId: t.id },
        [t.id],
      );
      if (!r.ok) return r;
      return ok({
        data: { plan: r.value.data, set: applied.set, dropped: applied.dropped },
        events: r.value.events,
        ...(r.value.oversightRef !== undefined ? { oversightRef: r.value.oversightRef } : {}),
      });
    });
  });

  bus.handle(
    'plan.declare_variant',
    async (input: { tenantId: string; planId: string; revision: number; axis: AxisId; terms: readonly string[]; reason: string }, ctx) => {
      const now = d.now();
      const reason = input.reason.trim();
      if (!reason) return err(rule('reason', 'a variant says why'));
      const terms = [...new Set(input.terms)];
      const cat = await forPlan(ctx, input.tenantId, input.planId);
      return d.transact(ctx.principal.id, async tx => {
        const run = await editable(tx, ctx, now, 'plan.declare_variant', input);
        if ('error' in run) return err(run.error);
        const p = run.plan;
        if (p.pedagogy.template === null) return err(rule('no_template', 'a variant departs from a template: the plan follows none'));
        const i = atRelease(cat, p);
        if (i instanceof NoemaError) return err(i);
        const template = templateOf(i.release, p.pedagogy.template);
        if (!template?.rules.some(r => r.axis === input.axis))
          return err(rule('axis_open', `the template leaves ${input.axis} open: choose its terms`));
        const no = pedagogyProblems(i.release, template, p.pedagogy, input.axis, terms, true)[0];
        if (no) return err(pedagogyError(no));
        const next = setAxis(p.pedagogy.terms, input.axis, terms);
        const pedagogy: PlanPedagogy = {
          terms: next,
          template: p.pedagogy.template,
          variants: [...p.pedagogy.variants.filter(v => v.axis !== input.axis), { axis: input.axis, terms, reason, declaredAt: now }],
        };
        return save(tx, ctx, p, { ...p, pedagogy }, 'plan.declare_variant', 'PedagogyVariantDeclared', { axis: input.axis }, [input.axis]);
      });
    },
  );

  bus.handle(
    'plan.check_dimensions',
    async (
      input: { tenantId?: string; planId?: string; release?: string; terms?: readonly string[]; items?: readonly PlanItem[] },
      ctx,
    ) => {
      const byPlan = input.planId !== undefined;
      if (byPlan === (input.terms !== undefined || input.items !== undefined))
        return err(rule('check_target', 'check a plan (tenantId and planId), or terms and items'));
      if (byPlan && input.tenantId === undefined) return err(rule('check_target', 'a plan is named with its tenant'));
      let terms = [...new Set(input.terms ?? [])];
      let items = (input.items ?? []).map((item, j) => ({ item, path: `/items/${j}` }));
      let version = input.release;
      if (byPlan) {
        const found = await d.transact(ctx.principal.id, async tx => {
          const g = await gate(tx, ctx, d.now(), 'plan.check_dimensions', input.tenantId ?? '', mayReadPlans, input.planId ?? null);
          if ('error' in g) return { error: g.error } as const;
          const p = await tx.plans.plan(input.planId ?? '');
          if (!p || p.tenantId !== input.tenantId) return { error: notFound('lesson_plan', input.planId) } as const;
          return { plan: p } as const;
        });
        if ('error' in found) return err(found.error);
        terms = planTerms(found.plan.pedagogy);
        items = planItems(found.plan);
        version = found.plan.release;
      }
      const i = await release(version);
      if (i instanceof NoemaError) return err(i);
      const schema = itemSchema(i.release, terms);
      const findings = checkDimensions(i.release, terms, items);
      return ok({
        data: {
          release: i.release.version,
          schema: schema.dimensions.map(s => ({ dimension: s.dimension, values: s.values, required: s.required, coverage: s.coverage })),
          findings,
          covered: !findings.some(f => f.severity !== 'info'),
        },
      });
    },
  );

  bus.handle('plan.check_lesson_plan', async (input: { tenantId: string; planId: string }, ctx) => {
    const cat = await forPlan(ctx, input.tenantId, input.planId);
    return d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, d.now(), 'plan.check_lesson_plan', input.tenantId, mayReadPlans, input.planId);
      if ('error' in g) return err(g.error);
      const p = await tx.plans.plan(input.planId);
      if (p?.tenantId !== input.tenantId) return err(notFound('lesson_plan', input.planId));
      const findings = await checkOf(tx, p, cat);
      if (findings instanceof NoemaError) return err(findings);
      return ok({ data: { findings, publishable: p.status === 'draft' && !hasErrors(findings), revision: p.revision } });
    });
  });

  bus.handle('plan.publish_lesson_plan', async (input: { tenantId: string; planId: string; revision: number }, ctx) => {
    const now = d.now();
    const cat = await forPlan(ctx, input.tenantId, input.planId);
    return d.transact(ctx.principal.id, async tx => {
      // published again: the same event's id as the first time; it is written only once
      const e = event(
        ctx,
        'LessonPlanPublished',
        input.planId,
        input.tenantId,
        { planId: input.planId },
        `ev_plan_published_${input.planId}`,
      );
      const seen = await tx.plans.plan(input.planId);
      if (seen?.tenantId === input.tenantId && seen.status === 'published' && seen.revision === input.revision + 1)
        return ok({ data: { plan: planView(seen), already: true }, events: [e.id] });
      // publishing is a person's decision: nothing an agent or a service does reaches learners by itself
      if (automated(ctx)) {
        await denied(tx, ctx, now, input.tenantId, 'plan.publish_lesson_plan', input.planId, 'person_publishes');
        return err(
          new NoemaError('auth.forbidden', 'a person publishes a lesson plan', {
            params: { action: 'plan.publish_lesson_plan', reason: 'person_publishes' },
          }),
        );
      }
      const run = await editable(tx, ctx, now, 'plan.publish_lesson_plan', input);
      if ('error' in run) return err(run.error);
      const p = run.plan;
      // Claude's draft is approved for learners by its author or a teacher of its class, not by any manager (S3-08)
      if (!mayPublishPlan(ctx.principal.id, run.m, p, await teaches(tx, p.tenantId, p.classId))) {
        await denied(tx, ctx, now, input.tenantId, 'plan.publish_lesson_plan', p.id, 'ai_draft_author');
        return err(
          new NoemaError('auth.forbidden', 'only its author or a teacher of its class publishes an AI draft', {
            params: { action: 'plan.publish_lesson_plan', reason: 'ai_draft_author' },
          }),
        );
      }
      // a manager rejected this AI draft in the oversight queue: it never reaches learners (phase-3 review S1-03)
      if (p.aiRejected) {
        await denied(tx, ctx, now, input.tenantId, 'plan.publish_lesson_plan', p.id, 'ai_draft_rejected');
        return err(rule('ai_draft_rejected', 'a manager rejected this AI draft: it is never published (discard it)'));
      }
      const findings = await checkOf(tx, p, cat);
      if (findings instanceof NoemaError) return err(findings);
      if (hasErrors(findings)) {
        const codes = [...new Set(findings.filter(f => f.severity === 'error').map(f => f.code))];
        return err(rule('check_failed', `the plan does not pass its check: ${codes.join(', ')}`, { codes }));
      }
      if (!(await tx.plans.publishPlan(p.id, now, p.revision))) return err(stale(p.id, p.revision));
      const published = (await tx.plans.plan(p.id)) ?? p;
      await audited(tx, ctx, now, p.tenantId, 'plan.publish_lesson_plan', p.id, p.aiRef !== null ? ['ai_draft_approved'] : []);
      await tx.outbox.append([e]);
      return ok({ data: { plan: planView(published), already: false }, events: [e.id] });
    });
  });

  /** a plan is discarded once: its event's id comes from the plan's */
  const discardedId = (planId: string): string => `ev_plan_discarded_${planId}`;
  bus.handle('plan.discard_draft', async (input: { tenantId: string; planId: string; revision: number }, ctx) => {
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      // settling a review item is a person's decision (docs/adr/024): an agent's or a service's call is refused
      if (automated(ctx)) {
        await denied(tx, ctx, now, input.tenantId, 'plan.discard_draft', input.planId, 'person_discards');
        return err(
          new NoemaError('auth.forbidden', 'a person discards a lesson plan', {
            params: { action: 'plan.discard_draft', reason: 'person_discards' },
          }),
        );
      }
      // discarded again from the revision read (a retry after a lost answer, past the idempotency receipts): the first
      // answer and the first event's id, nothing written again (phase-3 review round 2 S1R2-11)
      const seen = await tx.plans.plan(input.planId);
      if (seen?.tenantId === input.tenantId && seen.status === 'discarded' && seen.revision === input.revision + 1) {
        const g = await gate(tx, ctx, now, 'plan.discard_draft', input.tenantId, mayPlan, input.planId);
        if ('error' in g) return err(g.error);
        if (!mayDiscardPlan(ctx.principal.id, g.m, seen, await teaches(tx, seen.tenantId, seen.classId)))
          return err(refusal('plan.discard_draft', 'not_allowed'));
        return ok({ data: { plan: planView(seen), already: true }, events: [discardedId(seen.id)] });
      }
      const run = await editable(tx, ctx, now, 'plan.discard_draft', input);
      if ('error' in run) return err(run.error);
      const p = run.plan;
      if (!mayDiscardPlan(ctx.principal.id, run.m, p, await teaches(tx, p.tenantId, p.classId))) {
        await denied(tx, ctx, now, input.tenantId, 'plan.discard_draft', p.id, 'not_allowed');
        return err(refusal('plan.discard_draft', 'not_allowed'));
      }
      // the store settles the draft's pending review item as rejected by this person (033/038; the memory adapter alike)
      if (!(await tx.plans.discardPlan(p.id, now, p.revision))) return err(stale(p.id, p.revision));
      const discarded = (await tx.plans.plan(p.id)) ?? p;
      await audited(tx, ctx, now, p.tenantId, 'plan.discard_draft', p.id, p.aiRef !== null ? ['ai_draft_rejected'] : []);
      const e = event(ctx, 'LessonPlanDiscarded', p.id, p.tenantId, { planId: p.id }, discardedId(p.id));
      await tx.outbox.append([e]);
      return ok({ data: { plan: planView(discarded), already: false }, events: [e.id] });
    });
  });

  /* ---------- archive, delete, duplicate (phase-3 review S3-05) ---------- */

  /** archive (`on`) or unarchive a draft or a published plan: nothing else about it changes, its revision neither */
  const archiving = (action: 'plan.archive_lesson_plan' | 'plan.unarchive_lesson_plan', on: boolean) => {
    bus.handle(action, async (input: { tenantId: string; planId: string }, ctx) => {
      const now = d.now();
      return d.transact(ctx.principal.id, async tx => {
        const g = await gate(tx, ctx, now, action, input.tenantId, mayPlan, input.planId);
        if ('error' in g) return err(g.error);
        const p = await tx.plans.plan(input.planId);
        if (p?.tenantId !== input.tenantId) return err(notFound('lesson_plan', input.planId));
        if (!mayEditPlan(ctx.principal.id, g.m, p, await teaches(tx, p.tenantId, p.classId))) {
          await denied(tx, ctx, now, input.tenantId, action, p.id, 'not_allowed');
          return err(refusal(action, 'not_allowed'));
        }
        // a discarded plan stays as a record; Claude's draft waits for a person's decision (publish, discard or delete),
        // each of which settles its review item, never hidden while its item waits (round 3 S2-3-14). One archived
        // before this rule is still brought back.
        const no = on ? archiveRefusal(p) : p.status === 'discarded' ? 'discarded' : null;
        if (no === 'discarded') return err(rule('discarded', 'a discarded plan is not archived'));
        if (no) {
          await denied(tx, ctx, now, input.tenantId, action, p.id, no);
          return err(rule(no, 'publish, discard or delete Claude’s draft: it is not archived while its review waits'));
        }
        // already so: nothing changes, nothing is announced
        if (!!p.archivedAt === on) return ok({ data: { plan: planView(p), already: true }, noop: true });
        const busy = await writable(tx, ctx, now, action, input.tenantId, p.id);
        if (busy) return err(busy);
        if (!(await tx.plans.setArchived(p.id, on ? now : null))) return err(stale(p.id, p.revision));
        const after = (await tx.plans.plan(p.id)) ?? { ...p, archivedAt: on ? now : null };
        await audited(tx, ctx, now, p.tenantId, action, p.id, [p.status]);
        const e = event(ctx, on ? 'LessonPlanArchived' : 'LessonPlanUnarchived', p.id, p.tenantId, { planId: p.id, status: p.status });
        await tx.outbox.append([e]);
        return ok({ data: { plan: planView(after), already: false }, events: [e.id] });
      });
    });
  };
  archiving('plan.archive_lesson_plan', true);
  archiving('plan.unarchive_lesson_plan', false);

  bus.handle('plan.delete_draft', async (input: { tenantId: string; planId: string; revision: number }, ctx) => {
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      // deleting is a person's decision, as discarding is: an agent's or a service's call is refused
      if (automated(ctx)) {
        await denied(tx, ctx, now, input.tenantId, 'plan.delete_draft', input.planId, 'person_deletes');
        return err(
          new NoemaError('auth.forbidden', 'a person deletes a lesson plan', {
            params: { action: 'plan.delete_draft', reason: 'person_deletes' },
          }),
        );
      }
      const g = await gate(tx, ctx, now, 'plan.delete_draft', input.tenantId, mayPlan, input.planId);
      if ('error' in g) return err(g.error);
      const p = await tx.plans.plan(input.planId);
      // no plan the person may read: a retry after a lost answer, past the idempotency receipts, answers what the first
      // delete did (round 3 S2-3-12), as a repeated discard does, but only when the person's own entry in the audit log
      // shows they deleted it (R4-09); nothing is written or announced. Any other id (never seen, another's draft they
      // cannot read, another tenant's) is not found: the answer is never "deleted" for a plan that may still exist.
      if (p === null) {
        if (await tx.audit.did(input.tenantId, 'plan.delete_draft', input.planId))
          return ok({ data: { planId: input.planId, deleted: true, already: true }, noop: true });
        return err(notFound('lesson_plan', input.planId));
      }
      if (p.tenantId !== input.tenantId) return err(notFound('lesson_plan', input.planId));
      if (!mayDiscardPlan(ctx.principal.id, g.m, p, await teaches(tx, p.tenantId, p.classId))) {
        await denied(tx, ctx, now, input.tenantId, 'plan.delete_draft', p.id, 'not_allowed');
        return err(refusal('plan.delete_draft', 'not_allowed'));
      }
      // a published plan never changes (docs/adr/060): it is archived, never deleted; a discarded one stays as a record
      if (p.status === 'published') return err(rule('published', 'a published plan is never deleted: archive it'));
      if (p.status === 'discarded') return err(rule('discarded', 'a discarded plan stays as a record'));
      if (p.revision !== input.revision) return err(stale(p.id, p.revision));
      const busy = await writable(tx, ctx, now, 'plan.delete_draft', input.tenantId, p.id);
      if (busy) return err(busy);
      // the store settles an AI draft's pending review item as rejected by this person (041; the memory adapter alike)
      if (!(await tx.plans.deletePlan(p.id, now, p.revision))) return err(stale(p.id, p.revision));
      await audited(tx, ctx, now, p.tenantId, 'plan.delete_draft', p.id, p.aiRef !== null ? ['ai_draft_rejected'] : []);
      const e = event(ctx, 'LessonPlanDeleted', p.id, p.tenantId, { planId: p.id }, `ev_plan_deleted_${p.id}`);
      await tx.outbox.append([e]);
      return ok({ data: { planId: p.id, deleted: true, already: false }, events: [e.id] });
    });
  });

  bus.handle('plan.duplicate_lesson_plan', async (input: { tenantId: string; planId: string; title: string; classId?: string }, ctx) => {
    const now = d.now();
    const found = await d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, now, 'plan.duplicate_lesson_plan', input.tenantId, mayPlan, input.planId);
      if ('error' in g) return { error: g.error } as const;
      const p = await tx.plans.plan(input.planId);
      if (p?.tenantId !== input.tenantId) return { error: notFound('lesson_plan', input.planId) } as const;
      // a manager's rejection of Claude's draft is not undone by copying it, and Claude's draft is copied only once a
      // person published it (docs/adr/061; round 3 S2-3-01..03, S1R3-04, S3R3-01). A published plan never changes, so
      // the check cannot go stale before the copy is made.
      const no = copyRefusal(p);
      if (no) {
        await denied(tx, ctx, now, input.tenantId, 'plan.duplicate_lesson_plan', p.id, no);
        return {
          error: rule(
            no,
            no === 'ai_draft_rejected'
              ? 'a manager rejected this AI draft: it is not copied'
              : no === 'ai_draft_discarded'
                ? 'Claude’s discarded draft is never copied'
                : 'publish Claude’s draft first: it is copied only once a person has published it',
          ),
        } as const;
      }
      return { plan: p } as const;
    });
    if ('error' in found) return err(found.error);
    const src = found.plan;
    const classId = input.classId ?? src.classId ?? undefined;
    // the copy keeps the phases, outcomes and pedagogy; never the source's review nor its reteaching lesson. Only a
    // published plan of Claude's is copied, and it was approved by publishing: a person's copy is a plain plan of theirs
    const r = await makePlan(
      {
        tenantId: input.tenantId,
        ...(classId !== undefined ? { classId } : {}),
        title: input.title,
        ...(src.subject !== null ? { subject: src.subject } : {}),
        minutes: src.minutes,
        outcomes: src.outcomes,
        phases: src.phases.map(ph => ({
          title: ph.title,
          minutes: ph.minutes,
          ...(ph.text !== null ? { text: ph.text } : {}),
          outcomes: ph.outcomes,
          items: ph.items,
        })),
        release: src.release,
      },
      ctx,
      {
        action: 'plan.duplicate_lesson_plan',
        event: 'LessonPlanDuplicated',
        ai: false,
        pedagogy: () => src.pedagogy,
        data: { from: src.id },
      },
    );
    if (!r.ok) return r;
    // an agent's copy is its writing: marked, and waits for review as a plan it makes does (docs/adr/061)
    const review = automated(ctx) && r.value.plan.aiRef !== null ? { oversightRef: r.value.plan.aiRef } : {};
    return ok({ data: planView(r.value.plan), events: r.value.events, ...review });
  });

  /* ---------- suggestions from the class picture ---------- */

  bus.handle(
    'pedagogy.suggest_from_class_data',
    async (input: { tenantId: string; classId: string; planId?: string; subject?: string; from?: string }, ctx) => {
      const now = d.now();
      const i = await newest();
      if (i instanceof NoemaError) return err(i);
      const from = input.from !== undefined ? Date.parse(input.from) : null;
      return d.transact(ctx.principal.id, async tx => {
        const g = await gate(tx, ctx, now, 'pedagogy.suggest_from_class_data', input.tenantId, mayReadPlans, input.classId);
        if ('error' in g) return err(g.error);
        const space = await tx.classroom.space(input.classId);
        if (space?.tenantId !== input.tenantId) return err(notFound('class', input.classId));
        // the picture's readers: a teacher of the class or a manager (docs/adr/047)
        if (!(await teaches(tx, input.tenantId, input.classId)) && !holds(g.m, MANAGERS)) {
          await denied(tx, ctx, now, input.tenantId, 'pedagogy.suggest_from_class_data', input.classId, 'not_allowed');
          return err(refusal('pedagogy.suggest_from_class_data', 'not_allowed'));
        }
        let chosen = new Set<string>();
        if (input.planId !== undefined) {
          const p = await tx.plans.plan(input.planId);
          if (p?.tenantId !== input.tenantId) return err(notFound('lesson_plan', input.planId));
          // the class's picture shapes a plan of that class only (phase-3 review S1-20)
          if (p.classId !== input.classId) return err(rule('other_class', `${input.planId} is not a plan of ${input.classId}`));
          chosen = new Set(planTerms(p.pedagogy));
        }
        const [members, events, voided] = await Promise.all([
          tx.classroom.members(input.classId),
          tx.insight.answers(input.tenantId, input.classId, { subject: input.subject ?? null, from, limit: MAX_INSIGHT_EVENTS }),
          tx.quality.voided(input.tenantId, input.classId, null),
        ]);
        const learners = [...new Set(members.filter(e => e.role === 'learner').map(e => e.personId))].sort();
        const picture = classInsight(events, learners, {
          subject: input.subject ?? null,
          from,
          voided: new Set(voided.map(v => voidedKey(v.subject, v.item))),
        });
        return ok({
          data: {
            release: i.release.version,
            suggestions: suggestFromInsight(i.release, picture, chosen),
            applied: false,
            basis: { learners: picture.learners, sharing: picture.sharing, hidden: picture.hidden },
          },
        });
      });
    },
  );

  return {
    make: makePlan,
    forReview: async (ctx, action, tenantId, planId) => {
      const cat = await forPlan(ctx, tenantId, planId);
      return d.transact(ctx.principal.id, async tx => {
        const g = await gate(tx, ctx, d.now(), action, tenantId, mayReadPlans, planId);
        if ('error' in g) return err(g.error);
        const p = await tx.plans.plan(planId);
        if (p?.tenantId !== tenantId || !mayEditPlan(ctx.principal.id, g.m, p, await teaches(tx, tenantId, p.classId)))
          return err(notFound('lesson_plan', planId));
        const findings = await checkOf(tx, p, cat);
        if (findings instanceof NoemaError) return err(findings);
        const pending =
          p.aiRef !== null ? (await tx.oversight.pending(tenantId)).filter(i => i.kind === 'review' && i.resultRef === p.aiRef) : [];
        return ok({ plan: p, findings, pending });
      });
    },
    pedagogyError,
  };
}

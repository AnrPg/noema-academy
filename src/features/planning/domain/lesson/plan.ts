/**
 * Lesson plans (plan PD2-PLAN, docs/adr/060): who may do what, the pedagogy a plan chooses per axis under its template,
 * and the lesson plan check (Specification): the dimension check, the template's rules, time, outcomes. Pure.
 */
import { holds, MANAGERS, type Membership, type Tenant } from '../../../../contracts/tenancy.ts';
import { AXIS_IDS, type AxisId, type PedagogyRelease } from '../../../../contracts/pedagogy.ts';
import type { Finding, LearningOutcome, LessonPlan, PlanPedagogy, PlanTemplate } from '../../../../contracts/planning.ts';
import { compareVersions } from '../../../pedagogy/domain/catalog.ts';
import { checkDimensions, finding, type PlacedItem } from './dimensions.ts';
import { ruleOn } from './templates.ts';

export type PlanRefusal = 'not_member' | 'tenant_suspended' | 'not_allowed';

const member = (asker: string, tenant: Tenant | null, m: Membership | null): m is Membership =>
  !!tenant && m?.personId === asker && m.status === 'active' && m.tenantId === tenant.id;

/** Plan lessons, define outcomes, map them: a teacher or a manager of an active tenant (switched on). */
export function mayPlan(asker: string, tenant: Tenant | null, m: Membership | null): PlanRefusal | null {
  if (!member(asker, tenant, m)) return 'not_member';
  if (tenant?.status !== 'active' || !tenant.enabled) return 'tenant_suspended';
  return holds(m, ['owner', 'admin', 'teacher']) ? null : 'not_allowed';
}

/** Import a framework of outcomes: a manager of an active tenant. */
export function mayImportFramework(asker: string, tenant: Tenant | null, m: Membership | null): PlanRefusal | null {
  if (!member(asker, tenant, m)) return 'not_member';
  if (tenant?.status !== 'active' || !tenant.enabled) return 'tenant_suspended';
  return holds(m, MANAGERS) ? null : 'not_allowed';
}

/** Read outcomes and plans: an active member; once the tenant is switched off, only a manager (the data stays). */
export function mayReadPlans(asker: string, tenant: Tenant | null, m: Membership | null): PlanRefusal | null {
  if (!member(asker, tenant, m)) return 'not_member';
  if (tenant?.status !== 'active') return 'tenant_suspended';
  return tenant.enabled || holds(m, MANAGERS) ? null : 'tenant_suspended';
}

/**
 * Change or publish a plan, only while it is a draft: a manager; a class's plan, a teacher of the class now (its author
 * too only while they teach it: phase-3 review S1-10); a plan for no class, its author.
 */
export function mayEditPlan(asker: string, m: Membership, plan: LessonPlan, teacherOfClass: boolean): boolean {
  if (holds(m, MANAGERS)) return true;
  return plan.classId !== null ? teacherOfClass : plan.madeBy === asker;
}

/**
 * Publish Claude's draft (an AI-marked plan, docs/adr/061; phase-3 review S3-08): besides mayEditPlan, only its author or
 * a teacher of its class now. A manager who neither wrote it nor teaches the class may read and change it, not approve it
 * for learners: another teacher's AI draft is not one tap away from their class.
 */
export function mayPublishPlan(asker: string, m: Membership, plan: LessonPlan, teacherOfClass: boolean): boolean {
  if (!mayEditPlan(asker, m, plan, teacherOfClass)) return false;
  return plan.aiRef === null || plan.madeBy === asker || (plan.classId !== null && teacherOfClass);
}

/** Discard a draft (phase-3 review S1-11): a manager, or its author while they may change it. */
export function mayDiscardPlan(asker: string, m: Membership, plan: LessonPlan, teacherOfClass: boolean): boolean {
  return holds(m, MANAGERS) || (plan.madeBy === asker && mayEditPlan(asker, m, plan, teacherOfClass));
}

/**
 * Why a plan is not copied (null: it is), docs/adr/060, 061: a draft of Claude's a manager rejected is never copied
 * (`ai_draft_rejected`), a draft of Claude's a person discarded is never copied either (`ai_draft_discarded`: round 4
 * R4-07, so the refusal never asks to discard it first), and Claude's draft pending review is copied only once a person
 * has published it, which approves it (`ai_draft_unpublished`; phase-3 review round 3 S2-3-01..03, S1R3-04, S3R3-01).
 * A copy of a draft would carry Claude's texts past the review: into the hands of someone who may not publish the
 * original, out of the managers' queue, or, once discarded, into a plain unmarked plan.
 */
export function copyRefusal(
  plan: Pick<LessonPlan, 'aiRef' | 'aiRejected' | 'status'>,
): 'ai_draft_rejected' | 'ai_draft_discarded' | 'ai_draft_unpublished' | null {
  if (plan.aiRejected) return 'ai_draft_rejected';
  if (plan.aiRef === null || plan.status === 'published') return null;
  return plan.status === 'discarded' ? 'ai_draft_discarded' : 'ai_draft_unpublished';
}

/**
 * Why a plan is not archived (null: it may be), docs/adr/060: a discarded plan stays as a record, and Claude's draft is
 * not archived while its review waits (round 3 S2-3-14): a person publishes, discards or deletes it, each of which
 * settles its review item, so the managers' queue never holds an item for a plan the lists hide.
 */
export function archiveRefusal(plan: Pick<LessonPlan, 'aiRef' | 'status' | 'archivedAt'>): 'discarded' | 'ai_draft_unpublished' | null {
  if (plan.status === 'discarded') return 'discarded';
  return plan.aiRef !== null && plan.status === 'draft' && !plan.archivedAt ? 'ai_draft_unpublished' : null;
}

/** The terms a plan chooses, every axis together (sorted, once each). */
export const planTerms = (p: PlanPedagogy): string[] => [...new Set(Object.values(p.terms).flat())].sort();

/** Every item of the plan, with where it sits. */
export const planItems = (plan: Pick<LessonPlan, 'phases'>): PlacedItem[] =>
  plan.phases.flatMap((ph, i) => ph.items.map((item, j) => ({ item, path: `/phases/${i}/items/${j}` })));

export type PedagogyProblem =
  | { readonly rule: 'unknown_term'; readonly term: string }
  | { readonly rule: 'term_wrong_axis'; readonly term: string; readonly axis: AxisId }
  | { readonly rule: 'term_myth'; readonly term: string }
  | { readonly rule: 'template_locked'; readonly axis: AxisId }
  | { readonly rule: 'template_restricted'; readonly axis: AxisId; readonly term: string };

/**
 * What is wrong with choosing `terms` on `axis`: each term is in the release, on that axis, and never a myth; an axis the
 * template locks is not chosen at all (a variant is declared instead), and on a restricted axis only its terms. With
 * `asVariant`, the template's rule does not apply (that is what a variant declares).
 */
export function pedagogyProblems(
  release: PedagogyRelease,
  template: PlanTemplate | undefined,
  p: PlanPedagogy,
  axis: AxisId,
  terms: readonly string[],
  asVariant = false,
): PedagogyProblem[] {
  const byId = new Map(release.terms.map(t => [t.id, t]));
  const out: PedagogyProblem[] = [];
  for (const id of terms) {
    const t = byId.get(id);
    if (!t) out.push({ rule: 'unknown_term', term: id });
    else if (t.axis === 'myth') out.push({ rule: 'term_myth', term: id });
    else if (t.axis !== axis) out.push({ rule: 'term_wrong_axis', term: id, axis: t.axis });
  }
  if (out.length || asVariant) return out;
  const r = ruleOn(template, axis, p.variants);
  if (r?.mode === 'locked') out.push({ rule: 'template_locked', axis });
  else if (r?.mode === 'restricted')
    for (const id of terms) if (!r.terms.includes(id)) out.push({ rule: 'template_restricted', axis, term: id });
  return out;
}

export interface CheckContext {
  readonly release: PedagogyRelease;
  /** the newest release kept (a plan read in an older one is told) */
  readonly newest: string;
  readonly template: PlanTemplate | undefined;
  /** the plan's outcomes as the store has them (an id not among them is unknown) */
  readonly outcomes: readonly LearningOutcome[];
}

/** The lesson plan check: every finding, errors first; publishing waits until there is no error. */
export function checkLessonPlan(plan: LessonPlan, c: CheckContext): Finding[] {
  const out: Finding[] = [];
  const byId = new Map(c.release.terms.map(t => [t.id, t]));
  const name = (id: string): string => byId.get(id)?.name.en ?? id;
  const axisName = (a: AxisId): string => c.release.axes.find(x => x.id === a)?.name.en ?? a;
  const p = plan.pedagogy;

  // the pedagogy: every term where it belongs, never a myth, the template's rules kept or a variant declared
  for (const axis of AXIS_IDS) {
    const terms = p.terms[axis] ?? [];
    for (const id of terms) {
      const t = byId.get(id);
      if (t?.axis === 'myth') out.push(finding('term_myth', 'error', { term: id, termName: name(id) }, `/pedagogy/terms/${axis}`));
      else if (t && t.axis !== axis)
        out.push(
          finding('term_wrong_axis', 'error', { term: id, termName: name(id), axis, axisName: axisName(axis) }, `/pedagogy/terms/${axis}`),
        );
    }
    const r = ruleOn(c.template, axis, p.variants);
    if (r?.mode === 'locked' && [...terms].sort().join() !== [...r.terms].sort().join())
      out.push(
        finding(
          'template_locked',
          'error',
          { axis, axisName: axisName(axis), terms: r.terms.map(name).join(', ') },
          `/pedagogy/terms/${axis}`,
        ),
      );
    if (r?.mode === 'restricted')
      for (const id of terms)
        if (!r.terms.includes(id))
          out.push(
            finding(
              'template_restricted',
              'error',
              { axis, axisName: axisName(axis), term: id, termName: name(id) },
              `/pedagogy/terms/${axis}`,
            ),
          );
  }
  for (const v of p.variants)
    out.push(
      finding('template_variant', 'info', { axis: v.axis, axisName: axisName(v.axis), reason: v.reason }, `/pedagogy/terms/${v.axis}`),
    );

  // the dimension check
  out.push(...checkDimensions(c.release, planTerms(p), planItems(plan)));

  // time
  if (plan.phases.length === 0) out.push(finding('no_phases', 'error', {}));
  const used = plan.phases.reduce((s, ph) => s + ph.minutes, 0);
  if (used > plan.minutes) out.push(finding('time_over', 'error', { used, minutes: plan.minutes }, '/phases'));
  else if (plan.phases.length && used < plan.minutes)
    out.push(finding('time_under', 'warning', { used, minutes: plan.minutes }, '/phases'));

  // outcomes: the phases serve the plan's outcomes, every outcome is served, the taxonomy an outcome names is chosen
  const known = new Set(c.outcomes.map(o => o.id));
  for (const id of plan.outcomes) if (!known.has(id)) out.push(finding('outcome_unknown', 'error', { outcome: id }, '/outcomes'));
  plan.phases.forEach((ph, i) => {
    for (const id of ph.outcomes)
      if (!plan.outcomes.includes(id)) out.push(finding('outcome_unknown', 'error', { outcome: id }, `/phases/${i}/outcomes`));
  });
  const served = new Set(plan.phases.flatMap(ph => ph.outcomes));
  const chosen = new Set(p.terms['planning-model'] ?? []);
  for (const o of c.outcomes) {
    if (!plan.outcomes.includes(o.id)) continue;
    if (!served.has(o.id))
      out.push(finding('outcome_unserved', 'warning', { outcome: o.id, code: o.code ?? '', text: o.text }, '/outcomes'));
    if (o.taxonomy !== null && !chosen.has(o.taxonomy))
      out.push(
        finding('outcome_taxonomy_not_chosen', 'info', {
          outcome: o.id,
          code: o.code ?? '',
          text: o.text,
          taxonomy: o.taxonomy,
          taxonomyName: name(o.taxonomy),
        }),
      );
  }

  // the axes a lesson names that this one leaves open (one line: a choice, never a fault)
  const open = c.release.axes.filter(a => a.selection === 'required' && !(p.terms[a.id] ?? []).length);
  if (open.length) out.push(finding('axis_open', 'info', { count: open.length, axes: open.map(a => a.name.en).join(', ') }));
  if (compareVersions(plan.release, c.newest) < 0) out.push(finding('release_old', 'info', { release: plan.release, newest: c.newest }));

  const rank = { error: 0, warning: 1, info: 2 } as const;
  return out
    .map((f, i) => ({ f, i }))
    .sort((a, b) => rank[a.f.severity] - rank[b.f.severity] || a.i - b.i)
    .map(x => x.f);
}

export const hasErrors = (fs: readonly Finding[]): boolean => fs.some(f => f.severity === 'error');

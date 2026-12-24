/**
 * Templates of a lesson's pedagogy (plan PD2-PLAN, docs/adr/060; Template method): a rule per axis — `locked` (these
 * terms, filled in), `restricted` (chosen among these) — and every other axis open. The catalogue's templates come from
 * its release (docs/adr/055); Noema Academy's own, «Αυτομελέτη noema», is the self-study policy of the run time (LX-PED0,
 * docs/adr/027) read as a template, by one rule (docs/adr/060):
 *  · a catalogue term is the policy's when its binding's rules are all rules of the policy; it is unconditional when
 *    they act on every lesson, conditional when they wait for the learner's state (a misconception, confusables, a need
 *    for support: the policy's `when`), optional when only the questionnaire's answers add them;
 *  · an axis whose policy terms are all unconditional is locked to them (metacognition, assessment for learning,
 *    self-explanation);
 *  · an axis with an unconditional term and conditional or optional ones is restricted to all of them: the teacher picks,
 *    nothing conditional is imposed (instructional strategy: retrieval, spacing, interleaving, cognitive conflict);
 *  · an axis with no unconditional term stays open (a lock or a one-term restriction there would impose a conditional
 *    strategy, or leave no choice: learning theory, technique).
 * It is built from the release and the policy every time, so it never drifts from either. Pure.
 */
import { AXIS_IDS, type AxisId, type AxisRule, type PedagogyRelease } from '../../../../contracts/pedagogy.ts';
import { SELF_STUDY_TEMPLATE, type PedagogyVariant, type PlanPedagogy, type PlanTemplate } from '../../../../contracts/planning.ts';
import { SELF_STUDY_POLICY, policyFor, type PedagogyPolicy } from '../../../agents/domain/policy.ts';

const rulesOf = (p: PedagogyPolicy): Set<string> => new Set(p.bindings.flatMap(b => b.rules));

type AxisTerms = Partial<Record<AxisId, readonly string[]>>;
/** The terms per axis with one axis set (an empty list leaves it open). */
export const setAxis = (terms: AxisTerms, axis: AxisId, list: readonly string[]): AxisTerms => ({
  ...Object.fromEntries(Object.entries(terms).filter(([a]) => a !== axis)),
  ...(list.length ? { [axis]: [...list] } : {}),
});

/** «Αυτομελέτη noema»: the self-study policy as a template over the release's bindings. */
export function selfStudyTemplate(release: PedagogyRelease, policy: PedagogyPolicy = SELF_STUDY_POLICY): PlanTemplate {
  const base = rulesOf(policy);
  // the rules that wait for the learner's state
  const conditional = new Set(policy.bindings.filter(b => b.when !== undefined).flatMap(b => b.rules));
  // the rules the questionnaire's answers may add (Socratic or direct, depth or breadth)
  const optional = new Set(
    [policyFor({ style: 'socratic', order: 'depth' }, policy), policyFor({ style: 'direct', order: 'breadth' }, policy)]
      .flatMap(p => [...rulesOf(p)])
      .filter(r => !base.has(r)),
  );
  const axisOf = new Map(release.terms.map(t => [t.id, t.axis]));
  const always = new Map<AxisId, string[]>();
  const other = new Map<AxisId, string[]>();
  for (const b of release.bindings) {
    const axis = axisOf.get(b.term);
    if (!axis || axis === 'myth' || !b.rules.length || !b.rules.every(r => base.has(r) || optional.has(r))) continue;
    const into = b.rules.every(r => base.has(r) && !conditional.has(r)) ? always : other;
    into.set(axis, [...(into.get(axis) ?? []), b.term].sort());
  }
  const rules: AxisRule[] = [];
  for (const axis of AXIS_IDS) {
    const a = always.get(axis);
    const o = other.get(axis);
    if (!a) continue; // nothing on this axis holds on every lesson: open
    if (!o) rules.push({ axis, mode: 'locked', terms: a });
    else rules.push({ axis, mode: 'restricted', terms: [...a, ...o].sort() });
  }
  return {
    id: SELF_STUDY_TEMPLATE,
    name: {
      en: 'noema self-study',
      el: 'Αυτομελέτη noema',
      ru: 'Самостоятельное обучение в noema',
      de: 'Selbststudium mit noema',
      fr: 'Auto-apprentissage avec noema',
    },
    family: 'hybrid',
    field: 'general',
    rules,
    origin: 'noema',
  };
}

/** Every template a plan may follow: Noema Academy's own first, then the release's. */
export function templatesOf(release: PedagogyRelease): readonly PlanTemplate[] {
  return [
    selfStudyTemplate(release),
    ...release.templates.map(t => ({
      id: t.id,
      name: t.name,
      family: t.family,
      field: t.field,
      rules: t.rules,
      origin: 'catalogue' as const,
    })),
  ];
}

export const templateOf = (release: PedagogyRelease, id: string): PlanTemplate | undefined =>
  id === SELF_STUDY_TEMPLATE ? selfStudyTemplate(release) : templatesOf(release).find(t => t.id === id);

export interface Applied {
  readonly pedagogy: PlanPedagogy;
  /** axes whose terms the template set (locked) */
  readonly set: readonly AxisId[];
  /** terms taken off a restricted axis because the template does not allow them */
  readonly dropped: readonly { readonly axis: AxisId; readonly term: string }[];
}

/**
 * A template applied to a plan's pedagogy: its locked axes get its terms, its restricted axes keep only the terms it
 * allows (the others are named in `dropped`, never lost silently), open axes stay as they are. The variants declared
 * for the template the plan followed before are its own: a new template starts without variants.
 */
export function applyTemplate(p: PlanPedagogy, t: PlanTemplate): Applied {
  let terms: AxisTerms = { ...p.terms };
  const set: AxisId[] = [];
  const dropped: { axis: AxisId; term: string }[] = [];
  for (const r of t.rules) {
    if (r.mode === 'locked') {
      terms = setAxis(terms, r.axis, r.terms);
      set.push(r.axis);
    } else {
      const had = terms[r.axis] ?? [];
      const kept = had.filter(x => r.terms.includes(x));
      for (const x of had) if (!kept.includes(x)) dropped.push({ axis: r.axis, term: x });
      terms = setAxis(terms, r.axis, kept);
    }
  }
  return { pedagogy: { terms, template: t.id, variants: [] }, set, dropped };
}

/** The rule a template has on an axis, unless the plan declared a variant for that axis. */
export function ruleOn(t: PlanTemplate | undefined, axis: AxisId, variants: readonly PedagogyVariant[]): AxisRule | undefined {
  if (!t || variants.some(v => v.axis === axis)) return undefined;
  return t.rules.find(r => r.axis === axis);
}

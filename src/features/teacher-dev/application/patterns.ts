/**
 * What the training rules read (docs/adr/063, 099), gathered in the caller's unit of work as they may read it, for
 * tdev.get_training_suggestions and the teacher's advisor alike (one place): the classes they teach, each pictured from
 * the answers its learners share with it (docs/adr/047, cells under 5 learners held back), the reteaching lessons
 * planned there, the distractors nobody picks (docs/adr/048), their own lesson plans, predictions and reflections, and
 * their own training. Only what was stamped before `until` and inside the window counts (the advisor reads up to its
 * week's first moment, so its week does not move).
 */
import { MAX_INSIGHT_EVENTS } from '../../../contracts/insight.ts';
import type { Simulation } from '../../../contracts/tdev.ts';
import type { SharedEvent } from '../../../contracts/share.ts';
import type { TenancyTx } from '../../../ports/tenancy.ts';
import { featureOn } from '../../org/application/features.ts';
import { classInsight, voidedKey } from '../../analytics/domain/insight.ts';
import { calibration, compare } from '../../planning/domain/policy/prediction.ts';
import { countedRuns, diagnosticProfileOf, progressOf, type DiagnosticProfile, type Progress } from '../domain/profile.ts';
import { SCENARIOS } from '../domain/scenarios.ts';
import {
  RETRIEVAL_TERMS,
  SELF_FEEDBACK_TERMS,
  TASK_FEEDBACK_TERMS,
  type ClassPattern,
  type TeacherPatterns,
} from '../domain/suggestions.ts';

/**
 * the classes' answers training suggestions look at: the last eight weeks (a teacher's recent classes, not all time;
 * review S2-09: each open of the screen read every class's whole history)
 */
export const SUGGESTION_WINDOW_MS = 8 * 7 * 24 * 3_600_000;
/** the most runs one read folds (progress, profile) */
export const RUNS_READ = 2000;
const PLANS_READ = 200;
const PREDICTIONS_READ = 200;
const RETEACHES_READ = 50;
const REFLECTIONS_READ = 500;

export interface ClassData {
  readonly classId: string;
  readonly learners: readonly string[];
  readonly events: readonly SharedEvent[];
}

export interface Patterns {
  /** the classes the person teaches, sorted */
  readonly taught: readonly string[];
  readonly classes: readonly ClassPattern[];
  readonly teacher: TeacherPatterns;
  readonly progress: Progress;
  readonly profile: DiagnosticProfile;
  /** the diagnoses counted (ids of the teacher's runs) */
  readonly diagnoses: readonly string[];
  readonly sims: readonly Simulation[];
}

const planTerms = (terms: Readonly<Partial<Record<string, readonly string[]>>>): string[] =>
  [...new Set(Object.values(terms).flatMap(x => x ?? []))].sort();

/** The classes the person teaches now, sorted. */
export async function taughtClasses(tx: TenancyTx, tenantId: string): Promise<string[]> {
  const standings = await tx.classroom.standings(tenantId);
  return [...standings]
    .filter(([, st]) => st.teacher)
    .map(([id]) => id)
    .sort();
}

/** A class's enrolled learners and the answers they share with it in [from, until). */
export async function classData(tx: TenancyTx, tenantId: string, classId: string, from: number, until: number): Promise<ClassData> {
  const [members, events] = await Promise.all([
    tx.classroom.members(classId),
    tx.insight.answers(tenantId, classId, { subject: null, from, to: until, limit: MAX_INSIGHT_EVENTS }),
  ]);
  const learners = [...new Set(members.filter(e => e.role === 'learner').map(e => e.personId))].sort();
  return { classId, learners, events };
}

export async function gatherPatterns(tx: TenancyTx, tenantId: string, me: string, until: number): Promise<Patterns> {
  const from = until - SUGGESTION_WINDOW_MS;
  const taught = await taughtClasses(tx, tenantId);
  const classes: ClassPattern[] = [];
  const data = new Map<string, ClassData>();
  const reteached: string[] = [];
  const reteachClasses = new Set<string>();
  const unusedClasses: string[] = [];
  let unused = 0;
  for (const classId of taught) {
    const [d, voided, reteaches, scopes] = await Promise.all([
      classData(tx, tenantId, classId, from, until),
      tx.quality.voided(tenantId, classId, null),
      tx.insight.reteaches(tenantId, classId, RETEACHES_READ),
      tx.quality.scopes(tenantId, classId),
    ]);
    data.set(classId, d);
    const voidedSet = new Set(voided.map(v => voidedKey(v.subject, v.item)));
    const pic = classInsight(d.events, d.learners, { voided: voidedSet });
    classes.push({
      classId,
      stuck: pic.stuck.length,
      commonWrong: pic.stuck.filter(x => x.commonWrong !== undefined).length,
      reteach: pic.reteach.length,
      needHelp: pic.needHelp.length,
    });
    // a wrong answer taught again, still given by at least 5 learners since (the class picture from the lesson on)
    for (const r of reteaches) {
      const at = r.plannedFor ?? r.madeAt;
      if (r.item === null || r.choice === null || at >= until || at < from) continue;
      const since = classInsight(d.events, d.learners, { voided: voidedSet, from: at });
      if (since.reteach.some(x => x.item === r.item && x.choice === r.choice && (r.subject === null || x.subject === r.subject))) {
        reteached.push(r.id);
        reteachClasses.add(classId);
      }
    }
    // the class's exercises: wrong options that (almost) nobody picks
    let here = 0;
    for (const sc of scopes) {
      const items = await tx.quality.items({ tenantId, classId, subject: sc.subject });
      for (const it of items) if (!it.voided) here += it.options.filter(o => !o.key && o.flags.includes('unused')).length;
    }
    if (here) {
      unused += here;
      unusedClasses.push(classId);
    }
  }

  // the person's own lesson plans in the window (while lesson planning is on)
  const plans = (await featureOn(tx, tenantId, 'plan'))
    ? (await tx.plans.plans(tenantId, { madeBy: me, archived: null, limit: PLANS_READ })).filter(
        p => p.status !== 'discarded' && p.madeAt >= from && p.madeAt < until,
      )
    : [];
  const withoutRetrieval = plans.filter(p => !planTerms(p.pedagogy.terms).some(t => RETRIEVAL_TERMS.includes(t))).map(p => p.id);
  const feedbackSelf = plans
    .filter(p => {
      const ts = planTerms(p.pedagogy.terms);
      return ts.some(t => SELF_FEEDBACK_TERMS.includes(t)) && !ts.some(t => TASK_FEEDBACK_TERMS.includes(t));
    })
    .map(p => p.id);

  // their predictions whose window has ended, compared with the class (docs/adr/064)
  const predictions = (await tx.predictions.mine(tenantId, null, PREDICTIONS_READ)).filter(
    p => p.recordedAt >= from && p.to <= until && data.has(p.classId),
  );
  const compared: string[] = [];
  const outcomes = predictions.map(p => {
    const d = data.get(p.classId);
    const o = compare(p, d?.events ?? [], d?.learners ?? []);
    if (o.status === 'compared') compared.push(p.id);
    return o;
  });
  const cal = calibration(outcomes);

  const reflections = await tx.reflect.reflections(tenantId, { from, to: until, limit: REFLECTIONS_READ });
  const sims = (await tx.tdev.simulations(tenantId, { limit: RUNS_READ })).filter(s => s.startedAt < until && (s.completedAt ?? 0) < until);
  const teacher: TeacherPatterns = {
    afterReteach: { reteaches: reteached.sort(), classes: reteachClasses.size },
    plans: { total: plans.length, withoutRetrieval: withoutRetrieval.sort() },
    unusedDistractors: { options: unused, classes: unusedClasses },
    feedbackSelf: feedbackSelf.sort(),
    predictions: { compared: compared.sort(), biasBp: cal?.biasBp ?? 0 },
    reflections: {
      total: reflections.length,
      offPlan: reflections
        .filter(r => r.went === 'not_as_planned')
        .map(r => r.id)
        .sort(),
    },
  };
  return {
    taught,
    classes,
    teacher,
    progress: progressOf(sims, SCENARIOS),
    profile: diagnosticProfileOf(sims),
    diagnoses: countedRuns(sims, 'diagnosis@1').map(s => s.id),
    sims,
  };
}

/**
 * The ten learning agents (ADR 019; design doc D §5): each a manifest (what it reads, what it may propose, its version)
 * and a pure `propose` over the blackboard. Agents never act: they post proposals with a score made of named terms and
 * the reasons (i18n codes) the learner reads under "why this". The governor decides what happens to each proposal.
 *
 * Built only from noema-academy's own model: the learning log, the chapter maps (needs, with, cats, why/trap), the
 * hypotheses of the Mistakes gym's diagnosis, FSRS and the rechecks. No knowledge graph, no loadouts.
 */
import { familyOf, subtypeOf } from '../../../contracts/errors/index.ts';
import { learnableIn } from '../../study/domain/learner/l0/content.ts';
import { openHypotheses, prerequisiteSearch, selectProbe } from '../../study/domain/learner/l3/diagnosis.ts';
import { microLessonsFor } from '../../study/domain/learner/l3/metacog.ts';
import { failedItems, remediationFor } from '../../study/domain/learner/l4/remediation.ts';
import type { ActionId } from './actions.ts';
import { why, type Blackboard, type Proposal } from './blackboard.ts';

export interface AgentManifest {
  readonly id: string;
  readonly version: string;
  /** the parts of the blackboard it reads */
  readonly reads: readonly string[];
  readonly actions: readonly ActionId[];
  propose(bb: Blackboard): Proposal[];
}

const DAY = 86_400_000;
const r3 = (x: number): number => Math.round(x * 1000) / 1000;
const split = (k: string): [string, string] => {
  const i = k.indexOf('|');
  return [k.slice(0, i), k.slice(i + 1)];
};

const memory: AgentManifest = {
  id: 'memory',
  version: '1.0.0',
  reads: ['learnables', 'hypotheses'],
  actions: ['recheck', 'retention_overview'],
  propose(bb) {
    const out: Proposal[] = [];
    for (const s of bb.layers.learnables) {
      if (!s.labels.includes('needs_check')) continue;
      const last = s.lastIndependent ? Date.parse(s.lastIndependent + 'T12:00:00Z') : bb.now - 30 * DAY;
      const days = Math.max(0, Math.round((bb.now - last) / DAY));
      const risk = r3(Math.min(1, days / 35));
      out.push({
        agent: 'memory',
        action: 'recheck',
        target: s.learnable,
        subject: s.subject,
        score: r3(0.5 + 0.5 * risk),
        terms: { forgetting_risk: risk, benefit: 0.5 },
        reasons: [why('not_practised_for', { days })],
      });
    }
    for (const h of bb.hypotheses) {
      if (h.state !== 'rechecking' || h.recheckDue === undefined || h.recheckDue > bb.day) continue;
      out.push({
        agent: 'memory',
        action: 'recheck',
        target: h.learnable,
        subject: h.subject,
        score: 0.9,
        terms: { recheck_due: 1, benefit: 0.5 },
        reasons: [why('recheck_due', {}, [h.id])],
      });
    }
    return out;
  },
};

const errors: AgentManifest = {
  id: 'errors',
  version: '1.0.0',
  reads: ['readings', 'plan'],
  actions: ['remediate', 'hyper_correct'],
  propose(bb) {
    const out: Proposal[] = [];
    for (const r of bb.layers.plan.remediate) {
      out.push({
        agent: 'errors',
        action: 'remediate',
        target: r.learnable,
        subject: r.subject,
        score: r3(Math.min(1, 0.4 + 0.15 * r.n)),
        terms: { repair_need: r3(Math.min(1, r.n / 4)), benefit: 0.4 },
        reasons: [why('same_mistake_again', { n: r.n })],
        detail: r.card,
      });
    }
    // sure and wrong, twice or more on one learnable: the strongest case for hyper-correction (if the policy has it on)
    if (bb.settings.hyperCorrection) {
      const sure = new Map<string, number>();
      for (const e of bb.layers.evidence) {
        if (e.ok || !e.counted) continue;
        const o = bb.layers.observations.find(x => x.id === e.id);
        if (o?.conf !== 'sure') continue;
        const k = `${e.subject}|${e.learnable}`;
        sure.set(k, (sure.get(k) ?? 0) + 1);
      }
      for (const [k, n] of [...sure].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
        if (n < 2) continue;
        const [subject, learnable] = split(k);
        out.push({
          agent: 'errors',
          action: 'hyper_correct',
          target: learnable,
          subject,
          score: 0.6,
          terms: { sure_and_wrong: n },
          reasons: [why('sure_but_wrong')],
        });
      }
    }
    return out;
  },
};

const diagnosis: AgentManifest = {
  id: 'diagnosis',
  version: '1.0.0',
  reads: ['hypotheses', 'learnables', 'content'],
  actions: ['probe', 'prereq_detour', 'remediate', 'reteach'],
  propose(bb) {
    const out: Proposal[] = [];
    const open = openHypotheses(bb.hypotheses);
    const byLearnable = new Map<string, typeof open>();
    for (const h of open) {
      const k = `${h.subject}|${h.learnable}`;
      byLearnable.set(k, [...(byLearnable.get(k) ?? []), h]);
    }
    const posterior = new Map(bb.layers.learnables.map(s => [`${s.subject}|${s.learnable}`, s.posterior]));
    for (const [k, hs] of [...byLearnable].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      const [subject, learnable] = split(k);
      const probe = selectProbe(hs, bb.content, { subject, learnable, used: bb.probesToday, max: bb.settings.maxProbesDaily });
      if (probe.item !== null)
        out.push({
          agent: 'diagnosis',
          action: 'probe',
          target: probe.item,
          subject,
          score: r3(Math.min(1, 0.3 + probe.utility)),
          terms: { information: r3(probe.utility) },
          reasons: [why('probe_separates', {}, probe.hypotheses)],
        });
      for (const h of hs) {
        if (h.state === 'investigating' || h.support === 'weak') continue;
        if (h.kind === 'prerequisite') {
          const search = prerequisiteSearch(subject, learnable, bb.content, bb.layers.learnables, bb.now);
          out.push({
            agent: 'diagnosis',
            action: 'prereq_detour',
            target: search.probe ?? h.target,
            subject,
            score: r3(0.5 + h.p / 2),
            terms: { repair_need: h.p, path: search.path.length },
            reasons: [why('missing_prerequisite', {}, [h.id])],
          });
        } else if (h.kind === 'misconception' || h.kind === 'interference') {
          const plan = remediationFor(h, bb.content, {
            posterior: posterior.get(k) ?? 0.5,
            failed: failedItems(bb.layers.evidence, subject),
          });
          out.push({
            agent: 'diagnosis',
            action: 'remediate',
            target: learnable,
            subject,
            score: r3(0.4 + h.p / 2),
            terms: { repair_need: h.p, material: plan.material.length },
            reasons: [
              h.kind === 'misconception'
                ? why('same_mistake_again', { n: h.evidence.length }, [h.id])
                : why('confusion_between_neighbours', {}, [h.id]),
            ],
            detail: `${plan.card}:${plan.technique}`,
          });
        } else if (h.kind === 'gap') {
          out.push({
            agent: 'diagnosis',
            action: 'reteach',
            target: learnable,
            subject,
            score: r3(0.3 + h.p / 2),
            terms: { repair_need: h.p },
            reasons: [why('not_yet_learnt', {}, [h.id])],
          });
        }
      }
    }
    return out;
  },
};

const planner: AgentManifest = {
  id: 'planner',
  version: '1.0.0',
  reads: ['plan', 'settings'],
  actions: ['plan_session'],
  propose(bb) {
    const work = bb.layers.plan.check.length + bb.layers.plan.independent.length + bb.layers.plan.remediate.length;
    return [
      {
        agent: 'planner',
        action: 'plan_session',
        target: bb.day,
        ...(bb.subject !== undefined ? { subject: bb.subject } : {}),
        score: 0.5,
        terms: { work: work, minutes: bb.settings.sessionMinutes },
        reasons: [why('daily_session')],
      },
    ];
  },
};

const metacog: AgentManifest = {
  id: 'metacog',
  version: '1.0.0',
  reads: ['metacog', 'observations', 'hypotheses'],
  actions: ['micro_lesson', 'calibration_mirror', 'ask_prediction'],
  propose(bb) {
    const out: Proposal[] = [];
    const families = bb.layers.readings.flatMap(r => {
      const top = r.candidates[0];
      const s = top ? subtypeOf(top.subtype) : undefined;
      return s?.family ? [s.family] : top && familyOf(top.subtype) ? [top.subtype] : [];
    });
    const done = new Set(bb.layers.observations.filter(o => o.kind === 'reflection').flatMap(o => o.tags ?? []));
    for (const l of microLessonsFor(bb.metacog, bb.layers.observations, bb.hypotheses, families)) {
      if (done.has(l.lesson)) continue;
      out.push({
        agent: 'metacog',
        action: 'micro_lesson',
        target: l.lesson,
        score: 0.4,
        terms: { benefit: 0.4 },
        reasons: [why(l.why)],
      });
    }
    const c = bb.metacog.calibration;
    const bias = c.bias ?? 0;
    if (bb.metacog.stage >= 1 && c.n >= 10 && Math.abs(bias) >= 0.15)
      out.push({
        agent: 'metacog',
        action: 'calibration_mirror',
        target: bias > 0 ? 'over' : 'under',
        score: r3(Math.min(1, Math.abs(bias) * 2)),
        terms: { bias: r3(bias) },
        reasons: [why(bias > 0 ? 'more_sure_than_right' : 'less_sure_than_right')],
      });
    if (bb.metacog.stage >= 2 && bb.metacog.prompts.prediction !== 'off')
      out.push({
        agent: 'metacog',
        action: 'ask_prediction',
        // a target of its own: the day is the planner's
        target: `prediction:${bb.day}`,
        score: 0.3,
        terms: { benefit: 0.3 },
        reasons: [why('stage_gate')],
      });
    return out;
  },
};

const STATE_ACTION: Readonly<Record<string, ActionId>> = {
  fatigue: 'suggest_break',
  frustration: 'easier_success',
  boredom: 'harder_item',
  overload: 'segment',
};

const wellbeing: AgentManifest = {
  id: 'wellbeing',
  version: '1.0.0',
  reads: ['state'],
  actions: ['suggest_break', 'easier_success', 'harder_item', 'segment', 'streak_freeze_offer'],
  propose(bb) {
    const action = STATE_ACTION[bb.state.state];
    if (!action) return [];
    return [
      {
        agent: 'wellbeing',
        action,
        // the state of the session (not the day, which is the planner's target)
        target: `${bb.state.state}:${bb.day}`,
        score: 0.8,
        terms: { indicators: bb.state.indicators.length },
        reasons: bb.state.indicators.map(i => why(i)),
      },
    ];
  },
};

const feedback: AgentManifest = {
  id: 'feedback',
  version: '1.0.0',
  reads: ['plan', 'metacog'],
  actions: ['independent_followup', 'self_explain'],
  propose(bb) {
    const out: Proposal[] = [];
    for (const k of bb.layers.plan.independent) {
      const [subject, learnable] = split(k);
      out.push({
        agent: 'feedback',
        action: 'independent_followup',
        target: learnable,
        subject,
        score: 0.55,
        terms: { benefit: 0.55 },
        reasons: [why('right_only_with_help')],
      });
    }
    return out;
  },
};

const quality: AgentManifest = {
  id: 'quality',
  version: '1.0.0',
  reads: ['observations'],
  actions: ['review_item'],
  propose(bb) {
    // the learner flagged an item, or disputed how one of its errors was read: a person reviews the item
    const items = new Map<string, { subject: string; n: number }>();
    for (const o of bb.layers.observations) {
      if (o.item === undefined || o.subject === undefined) continue;
      if (o.kind === 'flag' || (o.kind === 'disagreement' && o.label === 'error_tag')) {
        const k = `${o.subject}|${o.item}`;
        items.set(k, { subject: o.subject, n: (items.get(k)?.n ?? 0) + 1 });
      }
    }
    return [...items]
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([k, v]) => ({
        agent: 'quality',
        action: 'review_item',
        target: split(k)[1],
        subject: v.subject,
        score: r3(Math.min(1, 0.3 + 0.2 * v.n)),
        terms: { reports: v.n },
        reasons: [why('item_reported')],
      }));
  },
};

const pedagogy: AgentManifest = {
  id: 'pedagogy',
  version: '1.0.0',
  reads: ['hypotheses', 'content'],
  actions: ['change_representation'],
  propose(bb) {
    // a gap that came back after a repair: the same explanation again is unlikely to help; another representation may
    return bb.hypotheses
      .filter(h => h.relapses >= 1 && (h.state === 'supported' || h.state === 'remediating'))
      .map(h => {
        const info = learnableIn(bb.content, h.subject, h.learnable);
        return {
          agent: 'pedagogy',
          action: 'change_representation',
          target: h.learnable,
          subject: h.subject,
          score: r3(0.4 + 0.1 * Math.min(3, h.relapses)),
          terms: { relapses: h.relapses, neighbours: info?.with?.length ?? 0 },
          reasons: [why('came_back', {}, [h.id])],
        };
      });
  },
};

const outcomes: AgentManifest = {
  id: 'outcomes',
  version: '1.0.0',
  reads: ['records'],
  actions: [],
  // measures the outcomes of the others' decisions (outcomes.ts); it proposes nothing to the learner
  propose: () => [],
};

/** In the order of their priority when two proposals conflict (D §5.3): wellbeing first, outcomes last. */
export const AGENTS: readonly AgentManifest[] = Object.freeze([
  wellbeing,
  feedback,
  diagnosis,
  errors,
  memory,
  metacog,
  planner,
  pedagogy,
  quality,
  outcomes,
]);

export const AGENT_PRIORITY: Readonly<Record<string, number>> = Object.freeze(Object.fromEntries(AGENTS.map((a, i) => [a.id, i])));
export const agentOf = (id: string): AgentManifest | undefined => AGENTS.find(a => a.id === id);

/** Every proposal of every agent that is not switched off, in a stable order. */
export function proposalsOf(bb: Blackboard, agents: readonly AgentManifest[] = AGENTS): Proposal[] {
  return agents.filter(a => bb.settings.rollout[a.id] !== 'disabled').flatMap(a => a.propose(bb));
}

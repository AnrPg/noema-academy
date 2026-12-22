/**
 * The session blueprint (design doc D §4; Ξ10, Ξ11): the shape of one study session, composed from the decisions the
 * governor let through (or, in observe-only mode, from what the agents would do). Phases opening → warm-up → main →
 * diagnosis → transfer → closing, sized from a 15-minute base; two lanes (retention and diagnosis, planner.lanes); at
 * most the day's probes (learning.diagnosis.max_probes_daily); a prediction only from metacognition stage 2, "what do
 * you keep" only from stage 3. Every step says why (a reason code) and which pedagogy term led to it.
 */
import { actionInfo } from './actions.ts';
import type { Blackboard, Proposal } from './blackboard.ts';

export type Phase = 'opening' | 'warmup' | 'main' | 'diagnosis' | 'transfer' | 'closing';
export const PHASES: readonly Phase[] = ['opening', 'warmup', 'main', 'diagnosis', 'transfer', 'closing'];
const BASE: Readonly<Record<Phase, number>> = { opening: 1, warmup: 3, main: 7, diagnosis: 2, transfer: 1, closing: 1 };

export interface Step {
  readonly kind: string;
  readonly target?: string;
  readonly subject?: string;
  /** the reason code (ui.why.<code>) and the pedagogy term */
  readonly why: string;
  /** the reason's params (its text's placeholders) */
  readonly params?: Readonly<Record<string, string | number | boolean>>;
  readonly term: string;
  /** the decision record it comes from, when one */
  readonly record?: string;
}

export interface PhasePlan {
  readonly phase: Phase;
  readonly minutes: number;
  readonly steps: readonly Step[];
}

export interface Blueprint {
  readonly day: string;
  readonly minutes: number;
  readonly lanes: { readonly retention: number; readonly diagnosis: number };
  readonly phases: readonly PhasePlan[];
}

/** Minutes per phase for a session of `total` minutes (largest remainder; every phase at least 1 from 6 minutes on, a
    shorter session keeps its length and some phases get no minute of their own). */
export function phaseMinutes(total: number): Record<Phase, number> {
  const t = Math.max(1, Math.round(total));
  const least = t >= PHASES.length ? 1 : 0;
  const raw = PHASES.map(p => ({ p, x: (BASE[p] * t) / 15 }));
  const out = Object.fromEntries(raw.map(r => [r.p, Math.max(least, Math.floor(r.x))])) as Record<Phase, number>;
  let left = t - PHASES.reduce((s, p) => s + out[p], 0);
  const byRem = [...raw].sort((a, b) => b.x - Math.floor(b.x) - (a.x - Math.floor(a.x)) || PHASES.indexOf(a.p) - PHASES.indexOf(b.p));
  for (let i = 0; left > 0; i = (i + 1) % byRem.length, left--) {
    const r = byRem[i];
    if (r) out[r.p]++;
  }
  while (left < 0) {
    const big = [...PHASES].sort((a, b) => out[b] - out[a])[0];
    if (!big || out[big] <= least) break;
    out[big]--;
    left++;
  }
  return out;
}

const PHASE_OF: Readonly<Record<string, Phase>> = {
  recheck: 'warmup',
  remediate: 'main',
  reteach: 'main',
  hyper_correct: 'main',
  change_representation: 'main',
  prereq_detour: 'main',
  easier_success: 'main',
  harder_item: 'main',
  segment: 'main',
  probe: 'diagnosis',
  independent_followup: 'transfer',
  self_explain: 'transfer',
  micro_lesson: 'closing',
  calibration_mirror: 'closing',
  suggest_break: 'closing',
};

/** Whether an action is a step of the session (it takes a place in a phase), so the session's room limits it. */
export const sessionStep = (action: string): boolean => PHASE_OF[action] !== undefined;

/** The phase of the session an action's step goes to. */
export const phaseOfAction = (action: string): Phase | undefined => PHASE_OF[action];

export interface Chosen {
  readonly proposal: Proposal;
  readonly record?: string;
}

/** The blueprint of today's session from the chosen proposals (in the governor's order). */
export function blueprint(bb: Blackboard, chosen: readonly Chosen[], minutes = bb.settings.sessionMinutes): Blueprint {
  const m = phaseMinutes(minutes);
  const steps: Record<Phase, Step[]> = { opening: [], warmup: [], main: [], diagnosis: [], transfer: [], closing: [] };
  const stage = bb.metacog.stage;
  if (stage >= 1) steps.opening.push({ kind: 'goal', why: 'session_goal', term: 'metacognition' });
  if (stage >= 2) steps.opening.push({ kind: 'prediction', why: 'stage_gate', term: 'metacognition' });
  // lanes: of the main and warm-up slots (about one item a minute), the retention share and the diagnosis share
  const slots = m.warmup + m.main;
  const lanes = bb.settings.lanes;
  const retentionSlots = Math.max(1, Math.round(slots * lanes.retention));
  const repairSlots = Math.max(1, slots - retentionSlots);
  let retention = 0,
    repair = 0,
    probes = bb.probesToday;
  const seen = new Set<string>();
  for (const c of chosen) {
    const p = c.proposal;
    const phase = PHASE_OF[p.action];
    if (!phase) continue;
    const k = `${p.action}|${p.subject ?? ''}|${p.target ?? ''}`;
    if (seen.has(k)) continue;
    if (phase === 'warmup' && retention >= retentionSlots) continue;
    if (phase === 'main' && repair >= repairSlots) continue;
    if (phase === 'diagnosis' && probes >= bb.settings.maxProbesDaily) continue;
    if (phase === 'closing' && steps.closing.some(s => s.kind === p.action)) continue;
    seen.add(k);
    if (phase === 'warmup') retention++;
    if (phase === 'main') repair++;
    if (phase === 'diagnosis') probes++;
    steps[phase].push({
      kind: p.action,
      ...(p.target !== undefined ? { target: p.target } : {}),
      ...(p.subject !== undefined ? { subject: p.subject } : {}),
      why: p.reasons[0]?.code ?? 'daily_session',
      ...(p.reasons[0]?.params !== undefined ? { params: p.reasons[0].params } : {}),
      term: actionInfo(p.action)?.term ?? 'retrieval',
      ...(c.record !== undefined ? { record: c.record } : {}),
    });
  }
  if (steps.warmup.length === 0) steps.warmup.push({ kind: 'due_cards', why: 'due_today', term: 'spacing' });
  if (steps.main.length === 0) steps.main.push({ kind: 'next_chapter', why: 'next_in_roadmap', term: 'retrieval' });
  steps.closing.push({ kind: 'reflection', why: 'session_end', term: 'metacognition' });
  if (stage >= 3) steps.closing.push({ kind: 'what_do_you_keep', why: 'stage_gate', term: 'metacognition' });
  return {
    day: bb.day,
    minutes: PHASES.reduce((s, p) => s + m[p], 0),
    lanes,
    phases: PHASES.map(p => ({ phase: p, minutes: m[p], steps: steps[p] })),
  };
}

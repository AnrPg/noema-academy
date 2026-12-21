/**
 * The forced steps of a corpus → Roadmap run (flow 10, docs/CORPUS_ROADMAP.md §2): each step's check is computed by the
 * server from what is stored, so an agent cannot skip one — the next step is handed out only when every earlier check
 * passes, and a refusal names what is missing. Pure.
 */
import { MAX_ROUNDS, scopeSet, type Corpus, type RoadmapEntry } from './corpus.ts';

export const FLOW_STEPS = ['inventory', 'scope', 'survey', 'synthesize', 'dag', 'coverage', 'report', 'approve'] as const;
export type FlowStep = (typeof FLOW_STEPS)[number];

export interface SourceState {
  readonly id: string;
  readonly title: string;
  readonly role: 'main' | 'background';
  readonly excluded: boolean;
  readonly outlined: boolean;
  /** every chunk in scope received through a corpus reading job and given a disposition, the job closed */
  readonly read: boolean;
  /** what still stops `read` */
  readonly readMissing: string;
  readonly digested: boolean;
}
export interface RoadmapState {
  readonly id: string;
  readonly entry: RoadmapEntry;
  /** the hash of the map's citations now */
  readonly mapHash: string;
  /** the map lists every required source */
  readonly sourcesMissing: readonly string[];
  /** the learner reviewed or queued a step in the app after the audit */
  readonly approved: boolean;
  readonly reported: boolean;
}
export interface FlowState {
  readonly corpus: Corpus;
  readonly sources: readonly SourceState[];
  readonly synthesis: boolean;
  readonly roadmap: RoadmapState | null;
}
export interface StepCheck {
  readonly step: FlowStep;
  readonly ok: boolean;
  /** what is missing (ok: what was found) */
  readonly detail: string;
}

/** audited for the map as it is now */
export const auditedNow = (r: RoadmapState): boolean => !!r.entry.audited && r.entry.audited.mapHash === r.mapHash;
/** the gate asks for the owner's waiver: more than MAX_ROUNDS audits found gaps */
export const needsWaiver = (e: RoadmapEntry): boolean => e.rounds.length >= MAX_ROUNDS;

const names = (xs: readonly SourceState[], max = 6): string =>
  xs
    .slice(0, max)
    .map(s => `“${s.title}” (${s.id})`)
    .join(', ') + (xs.length > max ? `, … (${String(xs.length - max)} more)` : '');

/** Every step's check, in order. */
export function checks(st: FlowState): StepCheck[] {
  const c = st.corpus;
  const live = st.sources.filter(s => !s.excluded);
  const out: StepCheck[] = [];
  out.push({ step: 'inventory', ok: c.sources.length > 0, detail: `${String(c.sources.length)} source(s)` });
  out.push({
    step: 'scope',
    ok: scopeSet(c),
    detail: scopeSet(c)
      ? `${c.scope?.mode ?? ''}${c.scope?.mode === 'relevant' ? `: ${c.scope.statement.slice(0, 160)}` : ''}`
      : c.scope && !c.scope.confirmed
        ? 'the scope statement waits for the learner’s yes'
        : 'the learner has not answered the scope question',
  });
  const unread = live.filter(s => !s.read),
    undigested = live.filter(s => !s.digested);
  out.push({
    step: 'survey',
    ok: !unread.length && !undigested.length,
    detail: unread.length
      ? `not read yet: ${names(unread)} — ${unread[0]?.readMissing ?? ''}`
      : undigested.length
        ? `no digest yet: ${names(undigested)}`
        : `${String(live.length)} source(s) read and digested`,
  });
  out.push({
    step: 'synthesize',
    ok: st.synthesis,
    detail: st.synthesis ? 'saved' : 'no synthesis saved (noema_corpus action synthesis_save)',
  });
  const r = st.roadmap;
  out.push({
    step: 'dag',
    ok: !!r && !r.sourcesMissing.length,
    detail: !r
      ? 'no Roadmap drafted from this corpus (noema_create_roadmap with corpus_id and prepare: false)'
      : r.sourcesMissing.length
        ? `the map cites no page of: ${r.sourcesMissing.slice(0, 8).join(', ')}`
        : `Roadmap ${r.id}`,
  });
  const aud = !!r && auditedNow(r);
  out.push({
    step: 'coverage',
    ok: aud,
    detail: aud
      ? `audited${r.entry.audited?.waived ? ' (gaps waived by the owner)' : ''}`
      : !r
        ? 'no Roadmap yet'
        : needsWaiver(r.entry)
          ? `${String(r.entry.rounds.length)} audit rounds found gaps: fix them, or the owner waives them in their own words (noema_corpus action waive)`
          : `not audited on the map as it is now (round ${String(r.entry.rounds.length + 1)} of ${String(MAX_ROUNDS)}): noema_corpus action coverage, then probe; fix with noema_extend_roadmap / noema_link_roadmap_steps`,
  });
  out.push({
    step: 'report',
    ok: !!r && r.reported && aud,
    detail: r?.reported ? 'shown' : 'noema_corpus action report, shown to the learner',
  });
  out.push({
    step: 'approve',
    ok: !!r && r.approved && aud,
    detail: r?.approved
      ? 'the learner approved the map'
      : 'the learner reviews the map in the app, then approves it: in the chat in their own words (noema_corpus action approve with learner_reply) or in the app by reviewing or queuing a step',
  });
  return out;
}

/** The first step whose check fails (null: every step passes). */
export const firstOpen = (cs: readonly StepCheck[]): StepCheck | null => cs.find(x => !x.ok) ?? null;

/** Asking for `want` while an earlier step fails → the refusal that names it (null: it may go on). */
export function refuseLater(cs: readonly StepCheck[], want: FlowStep): string | null {
  const i = FLOW_STEPS.indexOf(want);
  const open = cs.slice(0, i).find(x => !x.ok);
  return open ? `Step “${want}” cannot start: step “${open.step}” is not done — ${open.detail}.` : null;
}

/* Model handoff stops (docs/PIPELINES.md §3b). Claude Desktop and claude.ai cannot pin the model, and switching it opens a new
   chat, so a run that should follow the model split (Opus decides, Sonnet writes) STOPS where the tier changes: the agent zips
   its work folder, the server keeps the run and the snapshot in the learner's private storage (<uid>/runs/<run>.json and
   <run>.zip), and the learner gets which model to pick and a prompt to paste into the new chat, which resumes the run there.

   What is enforced and what is advice: the server cannot see the model. It hands out a segment's steps only to a chat that
   SAYS it runs the model the segment needs (Claude knows its model from its system prompt), and records every stop and what
   each chat said; the checks of the pack stay the gate everywhere. In Claude Code the plugin's pinned subagents do the split
   with no stops (handoff "subagents"); "off" runs one model throughout. The same grouping is tools/pipeline.py segments(). */
import type { PipelineFlow, PipelineStep } from '../env.ts';

export type Tier = 'opus' | 'sonnet';
export type HandoffMode = 'stops' | 'subagents' | 'off';
export const MODES: readonly HandoffMode[] = ['stops', 'subagents', 'off'];

export interface Segment {
  /** 1, 2, … in the order of the flow */
  readonly n: number;
  readonly tier: Tier;
  readonly steps: readonly string[];
}

/** the model of each tier, as the learner finds it in the model menu */
export const MODEL_NAME: Readonly<Record<Tier, string>> = { opus: 'Claude Opus 5.5', sonnet: 'Claude Sonnet 5.5' };
/** the model id of each tier, as Claude Code's /model takes it */
export const MODEL_ID: Readonly<Record<Tier, string>> = { opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5' };

/** the tier a step needs: opus or sonnet; null for none / any (scripts, the connector, whatever runs) */
export const tierOf = (st: PipelineStep | undefined): Tier | null => (st?.tier === 'opus' || st?.tier === 'sonnet' ? st.tier : null);

/** The flow's steps grouped into runs of one model: a step that needs no particular model joins the segment it stands in
    (the first one when it comes before any), so it never causes a stop. A flow with no tiered step is one Opus segment. */
export function segmentsOf(flow: PipelineFlow, steps: Readonly<Record<string, PipelineStep>>): Segment[] {
  const out: { tier: Tier; steps: string[] }[] = [];
  const lead: string[] = [];
  for (const id of flow.steps) {
    const t = tierOf(steps[id]);
    const last = out[out.length - 1];
    if (t === null) {
      if (last) last.steps.push(id);
      else lead.push(id);
    } else if (last?.tier === t) last.steps.push(id);
    else out.push({ tier: t, steps: out.length ? [id] : [...lead.splice(0), id] });
  }
  if (!out.length) out.push({ tier: 'opus', steps: lead });
  return out.map((s, i) => ({ n: i + 1, tier: s.tier, steps: s.steps }));
}

/** the tier of a model as a chat names itself ("Claude Opus 5.5", "claude-sonnet-5-5", "Sonnet"): null when it names neither */
export function tierOfModel(model: string): Tier | null {
  const m = model.toLowerCase();
  if (/\bopus\b|opus-/.test(m)) return 'opus';
  if (/\bsonnet\b|sonnet-/.test(m)) return 'sonnet';
  return null;
}

/** a run id: r_ and 8 letters or digits */
export const RUN_RE = /^r_[a-z0-9]{8}$/;
export const newRunId = (rand: () => number = Math.random): string =>
  'r_' + Array.from({ length: 8 }, () => 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(rand() * 32)] ?? 'x').join('');

export interface RunStop {
  /** when the stop was made (ISO) */
  readonly at: string;
  /** the segment just finished, and the one to run next */
  readonly done: number;
  readonly next: number;
  /** what the chat that stopped said it was */
  readonly model: string;
}
export interface RunResume {
  readonly at: string;
  readonly segment: number;
  readonly model: string;
  /** the model said matches the segment's tier */
  readonly match: boolean;
}
/** <uid>/runs/<run>.json */
export interface RunRecord {
  readonly format: 'noema.handoff/v1';
  readonly run: string;
  readonly flow: string;
  readonly subject: string;
  /** flow 10: the corpus of noema_corpus whose scope the run carries */
  readonly corpus?: string;
  readonly mode: HandoffMode;
  readonly segments: readonly Segment[];
  /** the segment to run next */
  next: number;
  /** the snapshot of the work folder (<uid>/runs/<run>.zip), once a stop uploaded it */
  snapshot: string | null;
  /** how the snapshot travels: its parts (≤ 45 MiB each: the bucket takes ≤ 50 MiB an object), the archive's path in the sandbox
      as pipeline.py handoff printed it, and the folder it is unzipped in (a language run's shared workspace sits beside its course) */
  parts?: number;
  archive?: string;
  unzipIn?: string;
  /** pipeline.py's run.json at the last stop (the steps and their states) */
  state: unknown;
  stops: RunStop[];
  resumes: RunResume[];
  readonly created: string;
  updated: string;
  /** the upload step was done: the run is over (its record and snapshot are dropped 14 days later) */
  finished: string | null;
}

/** the paths of a run in the private bucket */
export const runPaths = (uid: string, run: string): { record: string; snapshot: string } => ({
  record: `${uid}/runs/${run}.json`,
  snapshot: `${uid}/runs/${run}.zip`,
});
/** the stored objects of a snapshot: <run>.zip, or <run>.zip.p01 … when it came in parts */
export const snapshotParts = (snapshot: string, parts = 1): string[] =>
  parts <= 1 ? [snapshot] : Array.from({ length: parts }, (_, i) => `${snapshot}.p${String(i + 1).padStart(2, '0')}`);
/** a path the sandbox gave (relative, no .., safe in a shell double-quoted string) */
export const SAFE_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._\/-]{1,240}$/;

/** records to drop: a finished run after 14 days, any run untouched for 30 */
export function stale(r: Pick<RunRecord, 'updated' | 'finished'>, now: number): boolean {
  const day = 86_400_000;
  if (r.finished && now - Date.parse(r.finished) > 14 * day) return true;
  return now - Date.parse(r.updated) > 30 * day;
}

/** the prompt the learner pastes into the new chat */
export const continuePrompt = (r: Pick<RunRecord, 'run' | 'subject' | 'segments'>, seg: Segment): string =>
  `Continue my noema-academy run ${r.run} (${r.subject}), segment ${String(seg.n)} of ${String(r.segments.length)}, on ${MODEL_NAME[seg.tier]}: call noema_pipeline with action "resume", run_id "${r.run}" and the model you are.`;

/** what the learner reads at a stop: the model to pick, that picking it opens a new chat, and the prompt to paste there */
export function stopText(r: Pick<RunRecord, 'run' | 'subject' | 'segments'>, seg: Segment, done: string): string {
  const name = MODEL_NAME[seg.tier];
  return [
    `⏸ MODEL HANDOFF — ${done}`,
    ``,
    `Tell the learner, in these words or close to them, and say plainly that they must change the model and which model is suggested:`,
    `“⏸ You need to change the model. Suggested model: ${name} (${MODEL_ID[seg.tier]}).`,
    `This is a planned stop. The next part (segment ${String(seg.n)} of ${String(r.segments.length)}: ${seg.steps.join(', ')}) is best done by ${name}. Pick ${name} in the model menu — that opens a new chat — and paste this there:`,
    ``,
    continuePrompt(r, seg),
    ``,
    `In Claude Code, type /model ${MODEL_ID[seg.tier]} instead: the same session goes on with that model; then paste the same line.”`,
    ``,
    `Then STOP: do not start any step of segment ${String(seg.n)} in this chat. The work and the run are saved on the server.`,
  ].join('\n');
}

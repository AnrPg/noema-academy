/* noema_pipeline — which content flow this is and its steps in order, each with its check (docs/PIPELINES.md) */
import { promised } from '../../kernel/promise.ts';
import { argStr, fail, text, type Args, type Tool, type ToolContext, type ToolResult } from '../tool.ts';
import type { PipelineFlow } from '../env.ts';
import { rec, str } from '../util.ts';
import { pickCurriculum } from '../services/curricula.ts';
import { findLevel, ladderLine, levelBrief } from '../../features/roadmaps/domain/index.ts';
import type { Roadmap } from '../../features/roadmaps/domain/model.ts';
import {
  MODEL_NAME,
  MODES,
  RUN_RE,
  newRunId,
  runPaths,
  segmentsOf,
  stale,
  stopText,
  tierOfModel,
  type HandoffMode,
  type RunRecord,
} from '../services/handoff.ts';

/** 🪜 The level part of the steps (level given): what the level means for the content of this run (docs/CURRICULUM.md §11). */
async function levelPart(ctx: ToolContext, cid: string, q: string): Promise<{ text: string } | { error: string }> {
  const pk = await pickCurriculum(ctx, cid, { any: true });
  if (pk.error !== undefined) return { error: pk.error };
  const c = pk.c as unknown as Roadmap,
    l = findLevel(c, q);
  if (!l)
    return {
      error: c.levels?.length
        ? `“${c.title || c.goal}” has no level “${q}”. Its levels: ${ladderLine(c)}.`
        : `“${c.title || c.goal}” has no levels.`,
    };
  return { text: `\n\nLevel ${l.id} of “${c.title || c.goal}” (${c.id}):\n${levelBrief(c, l.id)}` };
}

export const tool: Tool = {
  definition: {
    name: 'noema_pipeline',
    description:
      'Which content flow is this, and its steps in order (docs/PIPELINES.md). Call it FIRST for any content work: a Roadmap from sources or a goal, a new part of a Roadmap that exists, one Roadmap step, one subject, an addition, a translation, a language bridge, an import, a language-course task or a new language. action "detect" with the facts of the request gives the flow; "steps" gives each step: what to do, how it is checked (the local command python3 scripts/pipeline.py check …, a connector call, or a judgement) and its doc; "flows" lists every flow. In the sandbox the same steps run with scripts/pipeline.py (start → next → check), which records run.json; never skip a strict step. MODEL HANDOFF (docs/PIPELINES.md §3b): every step names the model it needs (Opus for plans, concept ladders, the ontology, the blind solve and review; Sonnet for the writing), grouped into segments. In Claude Desktop or claude.ai (handoff "stops", the default there) pipeline.py next prints STOP at the end of a segment: zip the work folder (pipeline.py handoff work/<id>), call action "handoff" (flow, subject_id, run = run.json, segment = the one to run next, model = the model you are), run the curl it gives, show the learner its text and STOP; the new chat calls action "resume" with run_id and model, and gets the snapshot and its steps — only when the model it says it is matches the segment. In Claude Code use the plugin’s pinned subagents instead (handoff "subagents": no stops). "runs" lists the learner’s runs.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['detect', 'steps', 'flows', 'handoff', 'resume', 'runs'],
        },
        run_id: {
          type: 'string',
          description: 'with resume (and handoff after the first stop): the run, r_ and 8 letters or digits',
        },
        subject_id: {
          type: 'string',
          description: 'with handoff: the subject (pack.subject.id) or course the run builds',
        },
        segment: {
          type: 'integer',
          description: 'with handoff: the segment to run next (pipeline.py handoff prints it)',
        },
        model: {
          type: 'string',
          description: 'with handoff and resume: the model you are, as your system prompt names it (e.g. "Claude Sonnet 5.5")',
        },
        mode: {
          type: 'string',
          enum: ['stops', 'subagents', 'off'],
          description: 'with handoff, the first time: stops (default), subagents (Claude Code), off',
        },
        run: {
          type: 'object',
          description: 'with handoff: the run.json of pipeline.py (the steps and their states)',
        },
        flow: {
          type: 'string',
          description: 'with steps and handoff: the flow id (1, 1b, 2 … 9, L1, L2)',
        },
        level: {
          type: 'string',
          description:
            'with detect or steps, for a Roadmap with levels: the level this work is for (its id or name; noema_roadmap_map lists them) — the steps then say what that level means for the content (difficulty relative to the level, the pack\'s "levels")',
        },
        curriculum_id: {
          type: 'string',
          description: 'with level: the Roadmap (may be omitted when there is only one)',
        },
        facts: {
          type: 'object',
          description: 'with detect: what the learner gave and asked',
          properties: {
            sources: {
              type: 'integer',
              description: 'how many source files',
            },
            topics: {
              type: 'integer',
              description: 'how many topics building on each other',
            },
            goal: {
              type: 'boolean',
            },
            step: {
              type: 'boolean',
              description: 'a Roadmap step handed over by noema_curriculum_task',
            },
            queue: {
              type: 'boolean',
            },
            grow: {
              type: 'boolean',
              description: 'new material for a Roadmap that exists: it grows by a new part (noema_extend_roadmap)',
            },
            extend: {
              type: 'boolean',
              description: 'material for a subject that exists',
            },
            bridge: {
              type: 'boolean',
            },
            translate: {
              type: 'boolean',
            },
            import: {
              type: 'boolean',
            },
            lang_task: {
              type: 'boolean',
            },
            new_language: {
              type: 'boolean',
            },
          },
        },
      },
      required: ['action'],
    },
  },
  async handler(args, ctx) {
    const act = argStr(args, 'action');
    if (act === 'handoff') return handoff(args, ctx);
    if (act === 'resume') return resume(args, ctx);
    if (act === 'runs') return runs(ctx);
    const base = await flowOf(args, ctx),
      q = argStr(args, 'level');
    if (base.isError || !q || argStr(args, 'action') === 'flows') return base;
    const lv = await levelPart(ctx, argStr(args, 'curriculum_id'), q);
    if ('error' in lv) return lv.error.startsWith('Which') ? text(lv.error) : fail(lv.error);
    const first = base.content[0];
    return first?.type === 'text' ? text(first.text + lv.text) : base;
  },
};

function flowOf(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  return promised(() => {
    const F = ctx.env.docs.pipelineFlows ?? {},
      S = ctx.env.docs.pipelineSteps ?? {},
      act = argStr(args, 'action');
    const show = (f: PipelineFlow): string =>
      `Flow ${f.id}: ${f.title} — ${f.when}\n\nIn the sandbox: python3 scripts/pipeline.py start ${f.id} work/<id> (then next → check after each step).\n\n` +
      `Model segments (docs/PIPELINES.md §3b): ${segmentsOf(f, S)
        .map(g => `${String(g.n)}. ${MODEL_NAME[g.tier]}: ${g.steps.join(', ')}`)
        .join(
          ' · ',
        )} — in Claude Desktop / claude.ai a run stops between them (handoff "stops"); in Claude Code the plugin's pinned subagents do each step (handoff "subagents").\n\n` +
      f.steps
        .map((id, i) => {
          const x = S[id] ?? {},
            c = x.check ?? {};
          return `${i + 1}. ${id} — ${x.title}${x.tier === 'opus' || x.tier === 'sonnet' ? ` [${x.tier === 'opus' ? 'Opus' : 'Sonnet'}${x.role ? ` · ${x.role}` : ''}]` : ''}${x.gate === 'planned' ? ' (planned, not enforced yet)' : x.gate === 'review' ? ' (recorded)' : ''}${x.per ? ' · per chapter' : ''}\n   ${x.what}\n   check: ${c.local || c.run ? `python3 scripts/pipeline.py check work/<id> ${id}` : c.mcp ? `call ${c.mcp}, then pipeline.py done work/<id> ${id} --note "…"${x.deferrable ? ` (the network blocks it? pipeline.py defer work/<id> ${id} --note "why", go on, retry at the end: pipeline.py pending work)` : ''}` : `${c.manual} → pipeline.py done work/<id> ${id} --note "…"`}${x.doc ? `\n   doc: ${x.doc}` : ''}`;
        })
        .join('\n');
    if (act === 'flows')
      return text(
        Object.values(F)
          .map(f => `${f.id} · ${f.title} — ${f.when}\n   ${f.steps.join(' → ')}`)
          .join('\n'),
      );
    if (act === 'steps') {
      const f = F[argStr(args, 'flow')];
      return f ? text(show(f)) : fail(`unknown flow "${str(args.flow)}" — flows: ${Object.keys(F).join(', ')}`);
    }
    if (act === 'detect') {
      // the same order as tools/pipeline.py detect
      const x = rec(args.facts),
        id = x.new_language
          ? 'L2'
          : x.lang_task
            ? 'L1'
            : x.import
              ? '8'
              : x.bridge
                ? '6'
                : x.translate
                  ? '7'
                  : x.grow
                    ? '9'
                    : x.extend
                      ? '5'
                      : x.step
                        ? '2'
                        : x.queue
                          ? '3'
                          : x.goal && !x.sources
                            ? '1b'
                            : (Number(x.topics) || 0) > 1
                              ? '1'
                              : x.sources || x.goal
                                ? '4'
                                : null;
      const f = id ? F[id] : undefined;
      return f
        ? text(show(f))
        : fail(
            'Say what the learner gave: facts.sources, facts.topics, goal, step, queue, grow, extend, bridge, translate, import, lang_task, new_language.',
          );
    }
    return fail('action: detect, steps or flows');
  });
}

const now = (): string => new Date().toISOString();

/** the learner's run records, dropping the stale ones (a finished run after 14 days, any run untouched for 30) */
async function runRecords(ctx: ToolContext): Promise<RunRecord[]> {
  const objs = await ctx.storage.list(`${ctx.uid}/runs/`, 200);
  const out: RunRecord[] = [],
    drop: string[] = [];
  for (const o of objs.filter(x => x.name.endsWith('.json'))) {
    const run = o.name.replace(/\.json$/, '');
    const r = await ctx.storage.json<RunRecord>(runPaths(ctx.uid, run).record);
    if (!r) continue;
    if (stale(r, Date.now())) drop.push(runPaths(ctx.uid, run).record, runPaths(ctx.uid, run).snapshot);
    else out.push(r);
  }
  if (drop.length) await ctx.storage.remove(drop).catch(() => undefined);
  return out;
}

async function saveRecord(ctx: ToolContext, r: RunRecord): Promise<void> {
  await ctx.storage.writeJson(runPaths(ctx.uid, r.run).record, JSON.stringify(r), { noCache: true });
}

/** a step of pipeline.py's run.json is done */
const doneIn = (state: unknown, step: string): boolean => {
  const st = (state as { steps?: Record<string, { status?: string }> } | null)?.steps?.[step];
  return st?.status === 'done';
};

/** action handoff: the end of a segment — keep the run and its snapshot, give the learner the model and the prompt */
async function handoff(args: Args, ctx: ToolContext): Promise<ToolResult> {
  const F = ctx.env.docs.pipelineFlows ?? {},
    S = ctx.env.docs.pipelineSteps ?? {};
  const given = argStr(args, 'run_id'),
    model = argStr(args, 'model');
  if (!model) return fail('model: the model you are, as your system prompt names it (e.g. "Claude Opus 5.5")');
  let r: RunRecord | null = null;
  if (given) {
    if (!RUN_RE.test(given)) return fail(`run_id "${given}": r_ and 8 letters or digits`);
    r = await ctx.storage.json<RunRecord>(runPaths(ctx.uid, given).record);
    if (!r) return fail(`no run ${given} in this account — leave run_id out to start one`);
  } else {
    const f = F[argStr(args, 'flow')],
      sid = argStr(args, 'subject_id');
    if (!f) return fail(`flow: one of ${Object.keys(F).join(', ')} (the flow of run.json)`);
    if (!/^[a-z0-9][a-z0-9-]{0,119}$/.test(sid))
      return fail('subject_id: the subject or course the run builds (lowercase letters, digits, hyphens)');
    const mode = (argStr(args, 'mode') || 'stops') as HandoffMode;
    if (!MODES.includes(mode)) return fail(`mode: ${MODES.join(', ')}`);
    const t = now();
    r = {
      format: 'noema.handoff/v1',
      run: newRunId(),
      flow: f.id,
      subject: sid,
      mode,
      segments: segmentsOf(f, S),
      next: 1,
      snapshot: null,
      state: null,
      stops: [],
      resumes: [],
      created: t,
      updated: t,
      finished: null,
    };
  }
  const total = r.segments.length;
  const next = Number(args.segment) || r.next + 1;
  if (!Number.isInteger(next) || next < 1 || next > total || next === r.next)
    return fail(
      `segment: the segment to run next (not the one just run), 1 … ${String(total)} (this run's segments: ${r.segments.map(g => `${String(g.n)} ${g.tier}`).join(', ')})`,
    );
  const seg = r.segments[next - 1];
  if (!seg) return fail(`segment ${String(next)} is not a segment of run ${r.run}`);
  const paths = runPaths(ctx.uid, r.run);
  const done = r.next;
  r.stops.push({ at: now(), done, next, model });
  r.next = next;
  r.snapshot = paths.snapshot;
  if (args.run && typeof args.run === 'object') r.state = args.run;
  r.updated = now();
  if (doneIn(r.state, 'upload')) r.finished = r.finished ?? now();
  await saveRecord(ctx, r);
  await runRecords(ctx); // drop the stale runs of this account
  const said = tierOfModel(model);
  const prev = r.segments[done - 1];
  const warn =
    prev && said && said !== prev.tier
      ? `\n\nNote: segment ${String(prev.n)} needed ${MODEL_NAME[prev.tier]}, and this chat says it is ${model}. It is recorded; the checks of the pack still judge the work.`
      : '';
  const url = await ctx.storage.uploadUrl(paths.snapshot);
  return text(
    `Run ${r.run} (${r.subject}, flow ${r.flow}): segment ${String(done)} of ${String(total)} done.\n\n` +
      `1. Upload the work folder — run in your sandbox (URL valid 2 h; pipeline.py handoff wrote the zip):\n` +
      `curl -sS -X PUT -H "Content-Type: application/zip" -H "x-upsert: true" -H "apikey: ${ctx.sb.key}" --data-binary @work/${r.subject}.handoff.zip "${url}"\n\n` +
      `2. Then:\n\n` +
      stopText(r, seg, `segment ${String(done)} of ${String(total)} is done`) +
      warn,
  );
}

/** action resume: the new chat picks the run up — its snapshot and its segment's steps, only on the model the segment needs */
async function resume(args: Args, ctx: ToolContext): Promise<ToolResult> {
  const F = ctx.env.docs.pipelineFlows ?? {},
    S = ctx.env.docs.pipelineSteps ?? {};
  const id = argStr(args, 'run_id'),
    model = argStr(args, 'model');
  if (!RUN_RE.test(id)) return fail('run_id: the run in the learner\'s prompt (r_ and 8 letters or digits); action "runs" lists them');
  if (!model) return fail('model: the model you are, as your system prompt names it (e.g. "Claude Sonnet 5.5")');
  const r = await ctx.storage.json<RunRecord>(runPaths(ctx.uid, id).record);
  if (!r) return fail(`no run ${id} in this account (a run is kept 30 days after its last stop) — action "runs" lists them`);
  const seg = r.segments[r.next - 1];
  if (!seg) return fail(`run ${id} has no segment ${String(r.next)}`);
  const said = tierOfModel(model),
    match = said === seg.tier;
  r.resumes.push({ at: now(), segment: seg.n, model, match });
  r.updated = now();
  await saveRecord(ctx, r);
  if (!match && r.mode === 'stops')
    return text(
      `Not on the model this part needs: segment ${String(seg.n)} of run ${id} needs ${MODEL_NAME[seg.tier]}, and this chat says it is ${model || 'unknown'}. No step is handed out here.\n\n` +
        stopText(r, seg, 'wrong model for this segment'),
    );
  const f = F[r.flow];
  const url = r.snapshot ? await ctx.storage.downloadUrl(r.snapshot, 7200) : null;
  const last = seg.n === r.segments.length;
  const stepLines = seg.steps
    .map(sid => {
      const x = S[sid] ?? {};
      return `- ${sid} — ${x.title ?? ''}${x.role ? ` (${x.role})` : ''}`;
    })
    .join('\n');
  return text(
    `Run ${id} (${r.subject}, flow ${r.flow}${f ? `: ${f.title}` : ''}) — segment ${String(seg.n)} of ${String(r.segments.length)} on ${MODEL_NAME[seg.tier]}.\n\n` +
      (url
        ? `1. Bring the work folder back — run in your sandbox (URL valid 2 h):\nmkdir -p work && curl -sS -o work/${r.subject}.handoff.zip "${url}" && python3 -c "import zipfile; zipfile.ZipFile('work/${r.subject}.handoff.zip').extractall('work')"\n` +
          `   then: python3 scripts/pipeline.py resume work/${r.subject} --segment ${String(seg.n)} --model "${model}"\n\n`
        : `1. No snapshot was uploaded at the last stop: ask the learner for the work folder, or start the flow again (pipeline.py start).\n\n`) +
      `2. The steps of this segment, in order (pipeline.py next / check as usual; the skill's rules apply in full):\n${stepLines}\n\n` +
      (last
        ? '3. This is the last segment: finish the flow (upload included). No stop follows.'
        : `3. When pipeline.py next prints STOP: python3 scripts/pipeline.py handoff work/${r.subject}, then noema_pipeline action "handoff" with run_id "${id}", segment ${String(seg.n + 1)}, model and run (run.json).`) +
      (match
        ? ''
        : `\n\n(Recorded: this chat says it is ${model}; the segment is meant for ${MODEL_NAME[seg.tier]}. Handoff mode ${r.mode}: no stop is enforced.)`),
  );
}

/** action runs: the learner's handoff runs, with where each stands */
async function runs(ctx: ToolContext): Promise<ToolResult> {
  const rs = await runRecords(ctx);
  if (!rs.length) return text('No model handoff runs in this account (a run is kept 30 days after its last stop, 14 after its upload).');
  return text(
    rs
      .sort((a, b) => b.updated.localeCompare(a.updated))
      .map(r => {
        const seg = r.segments[r.next - 1];
        const off = r.resumes.filter(x => !x.match).length;
        return `${r.run} · ${r.subject} (flow ${r.flow}, ${r.mode}) — ${r.finished ? 'finished' : `next: segment ${String(r.next)} of ${String(r.segments.length)}${seg ? ` on ${MODEL_NAME[seg.tier]}` : ''}`} · ${String(r.stops.length)} stop(s)${off ? ` · ${String(off)} resume(s) on another model` : ''} · updated ${r.updated.slice(0, 16).replace('T', ' ')}`;
      })
      .join('\n'),
  );
}

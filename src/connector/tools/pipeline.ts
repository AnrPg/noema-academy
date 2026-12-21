/* noema_pipeline — which content flow this is and its steps in order, each with its check (docs/PIPELINES.md) */
import { promised } from '../../kernel/promise.ts';
import { argStr, fail, text, type Args, type Tool, type ToolContext, type ToolResult } from '../tool.ts';
import type { PipelineFlow } from '../env.ts';
import { rec, str } from '../util.ts';
import { rulesPart } from '../services/guide.ts';
import { pickCurriculum } from '../services/curricula.ts';
import { findLevel, ladderLine, levelBrief } from '../../features/roadmaps/domain/index.ts';
import type { Roadmap } from '../../features/roadmaps/domain/model.ts';
import { FLOW_STEPS, firstOpen, refuseLater, type FlowStep } from '../../features/corpus/domain/index.ts';
import { flowChecks, loadCorpus, scopeBlock } from '../services/corpus.ts';
import {
  MODEL_NAME,
  MODES,
  RUN_RE,
  SAFE_PATH,
  newRunId,
  runPaths,
  segmentsOf,
  snapshotParts,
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
  after:
    'In Claude Desktop or claude.ai (handoff "stops", the default there) pipeline.py next prints STOP at the end of a segment: zip the work folder (pipeline.py handoff work/<id>), call action "handoff" with what it prints (flow, subject_id, segment, archive, parts, unzip_in; run = run.json, model = the model you are), run every curl it gives (a failed one: handoff again, same run_id and segment), show the learner its text and STOP; the new chat calls action "resume" with run_id and model, and gets the snapshot and its steps — only when the model it says it is matches the segment.',
  definition: {
    name: 'noema_pipeline',
    description:
      'Which content flow is this, and its steps in order (docs/PIPELINES.md). Call it FIRST for any content work: a Roadmap from sources or a goal, a new part of a Roadmap that exists, one Roadmap step, one subject, an addition, a translation, a language bridge, an import, a language-course task or a new language. action "detect" with the facts of the request gives the flow; "steps" gives each step: what to do, how it is checked (the local command python3 scripts/pipeline.py check …, a connector call, or a judgement) and its doc; "flows" lists every flow. In the sandbox the same steps run with scripts/pipeline.py (start → next → check), which records run.json; never skip a strict step. MODEL HANDOFF (docs/PIPELINES.md §3b): every step names the model it needs (Opus for plans, concept ladders, the ontology, the blind solve and review; Sonnet for the writing), grouped into segments. In Claude Code use the plugin’s pinned subagents instead (handoff "subagents": no stops). "finish" (run_id, run) closes a run once every step is done; "runs" lists the learner’s runs.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['detect', 'steps', 'flows', 'handoff', 'resume', 'finish', 'runs', 'next'],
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
        archive: {
          type: 'string',
          description:
            'with handoff: the zip pipeline.py handoff wrote, as it prints it (e.g. work/demo.handoff.zip, work/lang/<course>.handoff.zip)',
        },
        parts: {
          type: 'integer',
          description: 'with handoff: how many parts pipeline.py handoff split the zip into (1 when it fits one object)',
        },
        unzip_in: {
          type: 'string',
          description: 'with handoff: the folder the zip is unzipped in, as pipeline.py handoff prints it (e.g. work, work/lang)',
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
        corpus_id: {
          type: 'string',
          description: 'flow 10 (a corpus → one Roadmap): with next, detect and handoff, the corpus of noema_corpus',
        },
        step: {
          type: 'string',
          description: 'with next: the step you want to start (refused, naming what is missing, while an earlier step fails)',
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
            corpus: {
              type: 'boolean',
              description: 'ONE Roadmap over a corpus of indexed sources with its coverage proven page by page (flow 10)',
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
    if (act === 'finish') return finish(args, ctx);
    if (act === 'runs') return runs(ctx);
    if (act === 'next') return corpusNext(args, ctx);
    // flow 10: while the learner has not answered the scope question, it is the only answer
    const cid = argStr(args, 'corpus_id');
    if (cid && act === 'detect') {
      const k = await loadCorpus(ctx, cid);
      if (!k) return fail(`no corpus "${cid}" in this account (noema_corpus action status lists them)`);
      const q = scopeBlock(k);
      if (q) return text(q);
    }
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
          return `${i + 1}. ${id} — ${x.title}${x.tier === 'opus' || x.tier === 'sonnet' ? ` [${x.tier === 'opus' ? 'Opus' : 'Sonnet'}${x.role ? ` · ${x.role}` : ''}]` : ''}${x.gate === 'planned' ? ' (planned, not enforced yet)' : x.gate === 'review' ? ' (recorded)' : ''}${x.per ? ` · per ${typeof x.per === 'string' ? x.per : 'chapter'}` : ''}\n   ${x.what}\n   check: ${c.local || c.run ? `python3 scripts/pipeline.py check work/<id> ${id}` : c.mcp ? `call ${c.mcp}, then pipeline.py done work/<id> ${id} --note "…"${x.deferrable ? ` (the network blocks it? pipeline.py defer work/<id> ${id} --note "why", go on, retry at the end: pipeline.py pending work)` : ''}` : `${c.manual} → pipeline.py done work/<id> ${id} --note "…"`}${x.doc ? `\n   doc: ${x.doc}` : ''}`;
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
              : x.corpus
                ? '10'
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
        ? text(show(f) + rulesPart(ctx.env.docs.rules, f.id))
        : fail(
            'Say what the learner gave: facts.sources, facts.topics, goal, step, queue, grow, extend, bridge, translate, import, corpus, lang_task, new_language.',
          );
    }
    return fail('action: detect, steps or flows');
  });
}

const now = (): string => new Date().toISOString();

/** flow 10 → the pipeline's step ids (tools/pipelines/10.json) of the server's checks */
const STEP_OF: Record<FlowStep, string> = {
  inventory: 'corpus_inventory',
  scope: 'corpus_scope',
  survey: 'survey',
  synthesize: 'synthesize',
  dag: 'corpus_dag',
  coverage: 'coverage',
  report: 'corpus_report',
  approve: 'corpus_report',
};

/** action next (flow 10): the server's own checks of a corpus run, in order — the next step, or a refusal naming the step
    that fails before the one asked for. Nothing here is taken from the agent: every check reads what is stored. */
async function corpusNext(args: Args, ctx: ToolContext): Promise<ToolResult> {
  const cid = argStr(args, 'corpus_id');
  if (!cid) return fail('next: corpus_id (flow 10, noema_corpus)');
  const c = await loadCorpus(ctx, cid);
  if (!c) return fail(`no corpus "${cid}" in this account (noema_corpus action status lists them; action create makes one)`);
  const q = scopeBlock(c);
  if (q) return text(q);
  const cs = await flowChecks(ctx, c, argStr(args, 'curriculum_id'));
  const want = argStr(args, 'step');
  if (want) {
    const w = (Object.entries(STEP_OF).find(([k, v]) => v === want || k === want)?.[0] ?? '') as FlowStep;
    if (!FLOW_STEPS.includes(w)) return fail(`step: one of ${[...new Set(Object.values(STEP_OF))].join(', ')}`);
    const no = refuseLater(cs, w);
    if (no) return fail(no);
  }
  const open = firstOpen(cs);
  const S = ctx.env.docs.pipelineSteps ?? {};
  const lines = cs
    .map(x => `${x.ok ? '✓' : '○'} ${STEP_OF[x.step]}${x.step === 'approve' ? ' (the learner)' : ''}: ${x.detail}`)
    .join('\n');
  if (!open)
    return text(
      `Corpus ${c.id}: every step passes.\n${lines}\nThe learner approved the map: prepare its steps with noema_curriculum_task (flow 2 for each).`,
    );
  const st = S[STEP_OF[open.step]];
  return text(
    `Corpus ${c.id} “${c.title}” — next: ${STEP_OF[open.step]}${st?.tier === 'opus' || st?.tier === 'sonnet' ? ` [${st.tier === 'opus' ? 'Opus' : 'Sonnet'}${st.role ? ` · ${st.role}` : ''}]` : ''}${open.step === 'approve' ? ' — waits for the learner' : ''}\n${st?.what ?? ''}\nMissing: ${open.detail}\n\n${lines}`,
  );
}

/** the learner's run records, dropping the stale ones (a finished run after 14 days, any run untouched for 30) */
async function runRecords(ctx: ToolContext): Promise<RunRecord[]> {
  const objs = await ctx.storage.list(`${ctx.uid}/runs/`, 200);
  const out: RunRecord[] = [],
    drop: string[] = [];
  for (const o of objs.filter(x => x.name.endsWith('.json'))) {
    const run = o.name.replace(/\.json$/, '');
    const r = await ctx.storage.json<RunRecord>(runPaths(ctx.uid, run).record);
    if (!r) continue;
    if (stale(r, Date.now())) drop.push(runPaths(ctx.uid, run).record, ...snapshotParts(runPaths(ctx.uid, run).snapshot, r.parts ?? 1));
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

/** the objects of a run's snapshot that are in the bucket */
async function storedParts(ctx: ToolContext, r: RunRecord): Promise<{ want: string[]; have: Set<string> }> {
  const want = r.snapshot ? snapshotParts(r.snapshot, r.parts ?? 1) : [];
  const listed = await ctx.storage.list(`${ctx.uid}/runs/`, 1000, r.run).catch(() => []);
  return { want, have: new Set(listed.map(o => `${ctx.uid}/runs/${o.name}`)) };
}

/** action handoff: the end of a segment — keep the run and its snapshot, give the learner the model and the prompt.
    Called again for the same segment before the new chat resumes (a lost answer, a failed or expired upload), it hands out
    fresh upload links for the same stop: nothing is recorded twice. */
async function handoff(args: Args, ctx: ToolContext): Promise<ToolResult> {
  const F = ctx.env.docs.pipelineFlows ?? {},
    S = ctx.env.docs.pipelineSteps ?? {};
  const given = argStr(args, 'run_id'),
    model = argStr(args, 'model');
  if (!model) return fail('model: the model you are, as your system prompt names it (e.g. "Claude Opus 5.5")');
  const archive = argStr(args, 'archive'),
    unzipIn = argStr(args, 'unzip_in') || 'work',
    parts = args.parts === undefined ? 1 : Number(args.parts);
  if (archive && !SAFE_PATH.test(archive))
    return fail(`archive "${archive}": the zip's path as pipeline.py handoff printed it (relative, no ..)`);
  if (!SAFE_PATH.test(unzipIn)) return fail(`unzip_in "${unzipIn}": the folder pipeline.py handoff printed (relative, no ..)`);
  if (!Number.isInteger(parts) || parts < 1 || parts > 40) return fail('parts: how many parts pipeline.py handoff wrote (1 … 40)');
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
    // flow 10 carries its corpus: the new chat must find it, and its scope, by id
    const kid = argStr(args, 'corpus_id');
    if (f.id === '10') {
      const k = kid ? await loadCorpus(ctx, kid) : null;
      if (!k) return fail('flow 10: corpus_id — the corpus of noema_corpus this run works on (noema_corpus action status lists them)');
      const q = scopeBlock(k);
      if (q) return text(q);
    }
    const t = now();
    r = {
      format: 'noema.handoff/v1',
      run: newRunId(),
      flow: f.id,
      subject: sid,
      ...(f.id === '10' ? { corpus: kid } : {}),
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
  if (r.finished) return fail(`run ${r.run} is finished (its upload is done): start a new run for more work`);
  const total = r.segments.length;
  const next = Number(args.segment) || r.next + 1;
  const lastStop = r.stops[r.stops.length - 1];
  // the same stop again: the segment it handed out has not been resumed since
  const retry =
    !!lastStop &&
    next === r.next &&
    lastStop.next === next &&
    !r.resumes.some(x => x.at >= lastStop.at && x.segment === next && (x.match || r.mode !== 'stops'));
  if (!Number.isInteger(next) || next < 1 || next > total || (next === r.next && !retry))
    return fail(
      `segment: the segment pipeline.py handoff printed (not the one just run), 1 … ${String(total)} (this run's segments: ${r.segments.map(g => `${String(g.n)} ${g.tier}`).join(', ')})`,
    );
  const seg = r.segments[next - 1];
  if (!seg) return fail(`segment ${String(next)} is not a segment of run ${r.run}`);
  const paths = runPaths(ctx.uid, r.run);
  const done = retry ? lastStop.done : r.next;
  if (!retry) r.stops.push({ at: now(), done, next, model });
  r.next = next;
  r.snapshot = paths.snapshot;
  r.parts = parts;
  r.archive = archive || `work/${r.subject}.handoff.zip`;
  r.unzipIn = unzipIn;
  if (args.run && typeof args.run === 'object') r.state = args.run;
  r.updated = now();
  await saveRecord(ctx, r);
  await runRecords(ctx); // drop the stale runs of this account
  const said = tierOfModel(model);
  const prev = r.segments[done - 1];
  const warn =
    prev && said && said !== prev.tier
      ? `\n\nNote: segment ${String(prev.n)} needed ${MODEL_NAME[prev.tier]}, and this chat says it is ${model}. It is recorded; the checks of the pack still judge the work.`
      : '';
  const objs = snapshotParts(paths.snapshot, parts);
  const zip = r.archive;
  const files = parts <= 1 ? [zip] : objs.map((_, i) => `${zip}.p${String(i + 1).padStart(2, '0')}`);
  const curls = await Promise.all(
    objs.map(
      async (o, i) =>
        `curl -sS --fail -X PUT -H "Content-Type: application/octet-stream" -H "x-upsert: true" -H "apikey: ${ctx.sb.key}" --data-binary @"${files[i] ?? ''}" "${await ctx.storage.uploadUrl(o)}"`,
    ),
  );
  return text(
    `Run ${r.run} (${r.subject}, flow ${r.flow}): segment ${String(done)} of ${String(total)} done${retry ? ' (the same stop again: fresh upload links)' : ''}.\n\n` +
      `1. Upload the work folder — run in your sandbox (links valid 2 h${parts > 1 ? `; ${String(parts)} parts` : ''}). If a curl fails, call this action again with run_id "${r.run}" and segment ${String(next)}:\n` +
      curls.join('\n') +
      `\n\n2. Then:\n\n` +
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
  if (r.finished) return fail(`run ${id} is finished (its upload is done): nothing to resume`);
  // flow 10 carries the corpus's scope: a corpus whose scope the learner has not given is asked first, in this chat too
  const corpus = r.flow === '10' ? await loadCorpus(ctx, r.corpus ?? '') : null;
  if (r.flow === '10' && !corpus)
    return fail(
      `run ${id} names no corpus of this account (${r.corpus ?? 'none'}): scope needed — start again with noema_corpus action status and noema_pipeline action next with corpus_id`,
    );
  if (corpus) {
    const q = scopeBlock(corpus);
    if (q) return text(q);
  }
  const seg = r.segments[r.next - 1];
  if (!seg) return fail(`run ${id} has no segment ${String(r.next)}`);
  const said = tierOfModel(model),
    match = said === seg.tier;
  if (!match && r.mode === 'stops') {
    r.resumes.push({ at: now(), segment: seg.n, model, match });
    r.updated = now();
    await saveRecord(ctx, r);
    return text(
      `Not on the model this part needs: segment ${String(seg.n)} of run ${id} needs ${MODEL_NAME[seg.tier]}, and this chat says it is ${model || 'unknown'}. No step is handed out here.\n\n` +
        stopText(r, seg, 'wrong model for this segment'),
    );
  }
  // the snapshot must be whole before the new chat starts: a missing part means the old chat's upload did not finish
  const { want, have } = await storedParts(ctx, r);
  const missing = want.filter(w => !have.has(w));
  if (!want.length || missing.length)
    return fail(
      `The work folder of run ${id} is not ${want.length > 1 ? 'fully ' : ''}uploaded yet${missing.length && want.length > 1 ? ` (${String(missing.length)} of ${String(want.length)} parts missing)` : ''}. In the previous chat: python3 scripts/pipeline.py handoff <the work folder>, then noema_pipeline action "handoff" with run_id "${id}" and segment ${String(seg.n)} (fresh upload links), run every curl it gives, then come back here and call resume again.`,
    );
  r.resumes.push({ at: now(), segment: seg.n, model, match });
  r.updated = now();
  await saveRecord(ctx, r);
  const f = F[r.flow];
  const archive = r.archive ?? `work/${r.subject}.handoff.zip`,
    into = r.unzipIn ?? 'work';
  const urls = await Promise.all(want.map(w => ctx.storage.downloadUrl(w, 7200)));
  const dirOf = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '.');
  const fetch =
    want.length === 1
      ? `curl -sS --fail -o "${archive}" "${urls[0] ?? ''}"`
      : urls.map((u, i) => `curl -sS --fail -o "${archive}.p${String(i + 1).padStart(2, '0')}" "${u}"`).join('\n') +
        `\ncat "${archive}".p[0-9][0-9] > "${archive}"`;
  const folder = `${into}/${archive.slice(dirOf(archive).length + 1).replace(/\.handoff\.zip$/, '')}`;
  const last = seg.n === r.segments.length;
  const stepLines = seg.steps
    .map(sid => {
      const x = S[sid] ?? {};
      return `- ${sid} — ${x.title ?? ''}${x.role ? ` (${x.role})` : ''}`;
    })
    .join('\n');
  return text(
    `Run ${id} (${r.subject}, flow ${r.flow}${f ? `: ${f.title}` : ''}) — segment ${String(seg.n)} of ${String(r.segments.length)} on ${MODEL_NAME[seg.tier]}.\n\n` +
      `1. Bring the work folder back — run in your sandbox (links valid 2 h):\nmkdir -p "${dirOf(archive)}" "${into}"\n${fetch}\npython3 -c "import zipfile; zipfile.ZipFile('${archive}').extractall('${into}')"\n` +
      `   then: python3 scripts/pipeline.py resume ${folder} --segment ${String(seg.n)} --model "${model}" --run-id ${id}\n\n` +
      `2. The steps of this segment, in order (pipeline.py next / check as usual; the skill's rules apply in full):\n${stepLines}\n\n` +
      (last
        ? `3. This is the last segment: finish the flow (upload included). No stop follows; when every step is done, call noema_pipeline action "finish" with run_id "${id}" and run (run.json).`
        : `3. When pipeline.py next prints STOP: python3 scripts/pipeline.py handoff ${folder}, then noema_pipeline action "handoff" with run_id "${id}", the segment it prints (it may go back to an earlier one when a fix re-opened a step), model, run (run.json), archive, parts and unzip_in as it prints them.`) +
      (match
        ? ''
        : `\n\n(Recorded: this chat says it is ${model}; the segment is meant for ${MODEL_NAME[seg.tier]}. Handoff mode ${r.mode}: no stop is enforced.)`) +
      (corpus
        ? `\n\nCorpus ${corpus.id}: scope ${corpus.scope?.mode ?? ''}${corpus.scope?.mode === 'relevant' ? ` — “${corpus.scope.statement}”` : ''} (stored from the learner’s words; never decide it again). noema_pipeline action next with corpus_id "${corpus.id}" names the next step.`
        : rulesPart(ctx.env.docs.rules, r.flow)),
  );
}

/** action finish: the run's last step is done — the run is closed and its snapshot dropped (the record goes 14 days later) */
async function finish(args: Args, ctx: ToolContext): Promise<ToolResult> {
  const id = argStr(args, 'run_id');
  if (!RUN_RE.test(id)) return fail('run_id: the run (r_ and 8 letters or digits); action "runs" lists them');
  const r = await ctx.storage.json<RunRecord>(runPaths(ctx.uid, id).record);
  if (!r) return fail(`no run ${id} in this account`);
  if (args.run && typeof args.run === 'object') r.state = args.run;
  if (r.finished) return text(`Run ${id} was already finished (${r.finished.slice(0, 16).replace('T', ' ')}).`);
  const left = r.state ? (r.segments[r.segments.length - 1]?.steps ?? []).filter(x => x !== 'next' && !doneIn(r.state, x)) : [];
  if (left.length) return fail(`run ${id} is not done yet: ${left.join(', ')} still open in run.json (pipeline.py status)`);
  r.finished = now();
  r.updated = r.finished;
  await saveRecord(ctx, r);
  if (r.snapshot) await ctx.storage.remove(snapshotParts(r.snapshot, r.parts ?? 1)).catch(() => undefined);
  return text(
    `✅ Run ${id} (${r.subject}) is finished: ${String(r.stops.length)} stop(s). Its snapshot is removed; the record goes in 14 days.`,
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

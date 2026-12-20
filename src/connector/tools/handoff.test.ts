/* Model handoff stops (docs/PIPELINES.md §3b): the flow's steps grouped into model segments, the stop that keeps the run and its
   snapshot on the server and tells the learner which model to pick, and the resume that hands out a segment only to a chat on
   the model it needs. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { PipelineFlow, PipelineStep } from '../env.ts';
import { callTool } from '../router.ts';
import { continuePrompt, segmentsOf, stale, tierOfModel, type RunRecord } from '../services/handoff.ts';
import type { ToolContext } from '../tool.ts';
import { TOOLS } from './index.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const read = (f: string): unknown => JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'pipelines', f), 'utf8'));
const STEPS = (read('steps.json') as { steps: Record<string, PipelineStep> }).steps;
// the content rules (docs/CONNECTOR_RULES.md): detect and resume hand them over for a pack flow, never for a language flow
const RULES = fs.readFileSync(path.join(ROOT, 'docs', 'CONNECTOR_RULES.md'), 'utf8');
const FLOWS: Record<string, PipelineFlow> = Object.fromEntries(
  fs
    .readdirSync(path.join(ROOT, 'tools', 'pipelines'))
    .filter(f => f !== 'steps.json' && f.endsWith('.json'))
    .map(f => read(f) as PipelineFlow)
    .map(f => [f.id, f]),
);

test('segments: Opus decides, Sonnet writes — a step that needs no model never causes a stop', () => {
  const s = segmentsOf(FLOWS['4'] as PipelineFlow, STEPS);
  assert.deepEqual(
    s.map(g => [g.tier, g.steps[0], g.steps[g.steps.length - 1]]),
    [
      ['opus', 'classify', 'map'],
      ['sonnet', 'pictures', 'media'],
      ['opus', 'blind_solve', 'ontology'],
      ['sonnet', 'glossary', 'upload'],
    ],
  );
  // every flow: alternating tiers, every step in exactly one segment
  for (const f of Object.values(FLOWS)) {
    const g = segmentsOf(f, STEPS);
    assert.deepEqual(
      g.flatMap(x => x.steps),
      f.steps,
      f.id,
    );
    for (let i = 1; i < g.length; i++) assert.notEqual(g[i]?.tier, g[i - 1]?.tier, f.id);
  }
  // every step names its tier, every tiered step but the orchestrator's a role of the plugin
  for (const [id, st] of Object.entries(STEPS)) {
    assert.ok(['opus', 'sonnet', 'none', 'any'].includes(st.tier ?? ''), id);
    if (st.tier === 'opus' || st.tier === 'sonnet') assert.ok(st.role, id);
  }
});

test('a chat names its model: its tier', () => {
  assert.equal(tierOfModel('Claude Opus 5.5'), 'opus');
  assert.equal(tierOfModel('claude-sonnet-5-5'), 'sonnet');
  assert.equal(tierOfModel('Haiku'), null);
  assert.equal(tierOfModel(''), null);
});

test('runs are dropped 14 days after their upload, or 30 after their last stop', () => {
  const now = Date.parse('2026-12-31T00:00:00Z');
  assert.equal(stale({ updated: '2026-12-20T00:00:00Z', finished: null }, now), false);
  assert.equal(stale({ updated: '2026-11-20T00:00:00Z', finished: null }, now), true);
  assert.equal(stale({ updated: '2026-12-20T00:00:00Z', finished: '2026-12-10T00:00:00Z' }, now), true);
});

function world(): { files: Map<string, string>; ctx: ToolContext } {
  const files = new Map<string, string>();
  const ctx = {
    uid: 'u1',
    user: { id: 'u1' },
    env: { config: {}, docs: { pipelineSteps: STEPS, pipelineFlows: FLOWS, rules: RULES } },
    sb: { key: 'pk' },
    storage: {
      uploadUrl: (p: string) => Promise.resolve('https://sb.test/upload/' + p),
      downloadUrl: (p: string) => Promise.resolve('https://sb.test/download/' + p),
      json: (p: string) => Promise.resolve(files.has(p) ? (JSON.parse(files.get(p) ?? '') as unknown) : null),
      writeJson: (p: string, body: string) => {
        files.set(p, body);
        return Promise.resolve();
      },
      list: (prefix: string, ...rest: [number?, string?]) =>
        Promise.resolve(
          [...files.keys()]
            .filter(k => k.startsWith(prefix) && k.slice(prefix.length).includes(rest[1] ?? ''))
            .map(k => ({ name: k.slice(prefix.length) })),
        ),
      remove: (ps: string[]) => {
        for (const p of ps) files.delete(p);
        return Promise.resolve();
      },
    },
  } as unknown as ToolContext;
  return { files, ctx };
}
const tool = TOOLS.find(t => t.definition.name === 'noema_pipeline');
const call = async (ctx: ToolContext, args: Record<string, unknown>): Promise<{ text: string; error: boolean }> => {
  assert.ok(tool);
  const r = await callTool(tool, args, ctx);
  return { text: r.content.map(c => (c.type === 'text' ? c.text : '')).join('\n'), error: r.isError === true };
};

test('a stop keeps the run and its snapshot, and tells the learner the model and the prompt', async () => {
  const w = world();
  const run = { flow: '4', steps: { map: { status: 'done' } } };
  const h = await call(w.ctx, {
    action: 'handoff',
    flow: '4',
    subject_id: 'dna-p1',
    segment: 2,
    model: 'Claude Opus 5.5',
    run,
    archive: 'work/dna-p1.handoff.zip',
    parts: 1,
    unzip_in: 'work',
  });
  assert.equal(h.error, false, h.text);
  assert.match(h.text, /segment 1 of 4 done/);
  assert.match(
    h.text,
    /curl -sS --fail -X PUT .*--data-binary @"work\/dna-p1\.handoff\.zip" "https:\/\/sb\.test\/upload\/u1\/runs\/r_[a-z0-9]{8}\.zip"/,
  );
  assert.match(h.text, /Pick Claude Sonnet 5\.5 in the model menu — that opens a new chat/);
  // the learner is told plainly that the model must change, the suggested model, and the Claude Code way (/model, same session)
  assert.match(h.text, /You need to change the model\. Suggested model: Claude Sonnet 5\.5 \(claude-sonnet-5-5\)/);
  assert.match(h.text, /In Claude Code, type \/model claude-sonnet-5-5 instead/);
  const id = /run (r_[a-z0-9]{8})/.exec(h.text)?.[1] ?? '';
  assert.ok(id, h.text);
  const rec = JSON.parse(w.files.get(`u1/runs/${id}.json`) ?? '{}') as RunRecord;
  assert.equal(rec.next, 2);
  assert.equal(rec.snapshot, `u1/runs/${id}.zip`);
  assert.deepEqual(rec.state, run);
  assert.ok(h.text.includes(continuePrompt(rec, rec.segments[1] as RunRecord['segments'][number])));

  // the new chat on the wrong model: no step handed out, the stop said again
  const wrong = await call(w.ctx, { action: 'resume', run_id: id, model: 'Claude Opus 5.5' });
  assert.match(wrong.text, /Not on the model this part needs/);
  assert.doesNotMatch(wrong.text, /download/);
  // on the right one but before the upload finished: the old chat must upload first
  const early = await call(w.ctx, { action: 'resume', run_id: id, model: 'Claude Sonnet 5.5' });
  assert.ok(early.error && /not uploaded yet/.test(early.text), early.text);
  // the same stop again (the upload failed): fresh links, no second stop recorded
  const again = await call(w.ctx, { action: 'handoff', run_id: id, segment: 2, model: 'Claude Opus 5.5', run });
  assert.equal(again.error, false, again.text);
  assert.match(again.text, /the same stop again: fresh upload links/);
  assert.equal((JSON.parse(w.files.get(`u1/runs/${id}.json`) ?? '{}') as RunRecord).stops.length, 1);
  w.files.set(`u1/runs/${id}.zip`, 'zip');
  const ok = await call(w.ctx, { action: 'resume', run_id: id, model: 'Claude Sonnet 5.5' });
  assert.match(ok.text, /segment 2 of 4 on Claude Sonnet 5\.5/);
  assert.match(ok.text, /curl -sS --fail -o "work\/dna-p1\.handoff\.zip" "https:\/\/sb\.test\/download\/u1\/runs\/r_/);
  assert.match(ok.text, /extractall\('work'\)/);
  assert.match(ok.text, /pipeline\.py resume work\/dna-p1 --segment 2 --model "Claude Sonnet 5\.5" --run-id r_/);
  assert.match(ok.text, /the segment it prints \(it may go back/);
  assert.match(ok.text, /- write — /);
  assert.ok(ok.text.includes(RULES), 'a pack resume has the whole of docs/CONNECTOR_RULES.md: the new chat has no other copy');
  const after = JSON.parse(w.files.get(`u1/runs/${id}.json`) ?? '{}') as RunRecord;
  assert.deepEqual(
    after.resumes.map(x => x.match),
    [false, true],
  );
  // the list of runs, and a run that is not this account's
  assert.match((await call(w.ctx, { action: 'runs' })).text, new RegExp(`${id} · dna-p1 \\(flow 4, stops\\) — next: segment 2 of 4`));
  assert.equal((await call(w.ctx, { action: 'resume', run_id: 'r_aaaaaaaa', model: 'Claude Sonnet 5.5' })).error, true);
  // after the resume the same segment is no longer a retry; the next stop names the same run
  assert.equal((await call(w.ctx, { action: 'handoff', run_id: id, segment: 2, model: 'Claude Sonnet 5.5' })).error, true);
  assert.equal(
    (await call(w.ctx, { action: 'handoff', run_id: id, segment: 3, model: 'Claude Sonnet 5.5', archive: '../etc/x' })).error,
    true,
  );
  const h2 = await call(w.ctx, { action: 'handoff', run_id: id, segment: 3, model: 'Claude Sonnet 5.5' });
  assert.match(h2.text, /segment 2 of 4 done/);
  assert.match(h2.text, /Pick Claude Opus 5\.5/);
  // finish: refused while the last segment's steps are open, then the run closes and its snapshot goes
  assert.equal((await call(w.ctx, { action: 'finish', run_id: id, run })).error, true);
  const all = {
    flow: '4',
    steps: Object.fromEntries(['glossary', 'translate', 'bridges', 'checks', 'upload'].map(k => [k, { status: 'done' }])),
  };
  const fin = await call(w.ctx, { action: 'finish', run_id: id, run: all });
  assert.match(fin.text, /is finished/);
  assert.ok(!w.files.has(`u1/runs/${id}.zip`));
  assert.match((await call(w.ctx, { action: 'runs' })).text, /finished/);
  assert.equal((await call(w.ctx, { action: 'resume', run_id: id, model: 'Claude Opus 5.5' })).error, true);
});

test('a language run: the archive and the folder pipeline.py printed, a snapshot in parts', async () => {
  const w = world();
  const h = await call(w.ctx, {
    action: 'handoff',
    flow: 'L2',
    subject_id: 'polyglot',
    segment: 2,
    model: 'Claude Opus 5.5',
    archive: 'work/lang/polyglot.handoff.zip',
    parts: 2,
    unzip_in: 'work/lang',
  });
  assert.equal(h.error, false, h.text);
  assert.match(h.text, /@"work\/lang\/polyglot\.handoff\.zip\.p01" "https:\/\/sb\.test\/upload\/u1\/runs\/r_[a-z0-9]{8}\.zip\.p01"/);
  assert.match(h.text, /@"work\/lang\/polyglot\.handoff\.zip\.p02"/);
  const id = /run (r_[a-z0-9]{8})/.exec(h.text)?.[1] ?? '';
  w.files.set(`u1/runs/${id}.zip.p01`, 'a');
  assert.match((await call(w.ctx, { action: 'resume', run_id: id, model: 'Claude Sonnet 5.5' })).text, /1 of 2 parts missing/);
  w.files.set(`u1/runs/${id}.zip.p02`, 'b');
  const ok = await call(w.ctx, { action: 'resume', run_id: id, model: 'Claude Sonnet 5.5' });
  assert.match(ok.text, /cat "work\/lang\/polyglot\.handoff\.zip"\.p\[0-9\]\[0-9\] > "work\/lang\/polyglot\.handoff\.zip"/);
  assert.match(ok.text, /extractall\('work\/lang'\)/);
  assert.match(ok.text, /pipeline\.py resume work\/lang\/polyglot --segment 2/);
  assert.ok(!ok.text.includes(RULES), 'an L2 resume follows docs/LANGUAGE_RULES.md, not the pack rules');
});

test('stale runs are dropped when the runs are listed', async () => {
  const w = world();
  w.files.set(
    'u1/runs/r_oldoldol.json',
    JSON.stringify({
      run: 'r_oldoldol',
      subject: 'x',
      flow: '4',
      mode: 'stops',
      segments: [],
      next: 1,
      stops: [],
      resumes: [],
      updated: '2026-01-01T00:00:00Z',
      finished: null,
    }),
  );
  w.files.set('u1/runs/r_oldoldol.zip', 'zip');
  assert.match((await call(w.ctx, { action: 'runs' })).text, /No model handoff runs/);
  assert.equal(w.files.size, 0);
});

test('the content rules come with detect for a pack flow, never for a language-course flow', async () => {
  const pipeline = TOOLS.find(t => t.definition.name === 'noema_pipeline');
  if (!pipeline) throw new Error('no noema_pipeline');
  const rules = RULES;
  const ctx = { env: { config: {}, docs: { pipelineSteps: STEPS, pipelineFlows: FLOWS, rules } } } as unknown as ToolContext;
  const answer = async (facts: Record<string, unknown>): Promise<string> => {
    const r = await pipeline.handler({ action: 'detect', facts }, ctx);
    const c = r.content[0];
    return c?.type === 'text' ? c.text : '';
  };
  const pack = await answer({ sources: true });
  assert.match(pack, /^Flow 4:/);
  assert.ok(pack.includes(rules), 'flow 4 has the whole of docs/CONNECTOR_RULES.md');
  assert.ok(!(await answer({ lang_task: true })).includes(rules), 'a language-course task follows docs/LANGUAGE_RULES.md instead');
});

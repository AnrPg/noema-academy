/**
 * What the tools of the server runner's workspaces share (docs/TOOL_TASKS.md §19–22, docs/adr/072 "Phase 4b", docs/adr/074):
 * the learner works in their own workspace; observing it asks the runner to run its fixed, read-only probes inside and
 * answers the snapshot, graded by the shared engine like every tool. terminal@1 and desktop@1 (src/adapters/terminal),
 * blender@1 (src/adapters/blender) and wireshark@1 (src/adapters/wireshark) are each this tool with their descriptor and, for
 * an image with a probe of its own, the PUBLISHED task's probe targets (the session's `probe`, which learn.check_tool_task
 * sets from the published pack, never the device).
 *
 * The runner is asked only for the parts the assertions name (review P4: the image's own probe runs only when its parts
 * are among them) and hashes the files whose sha256 they read first (`hashFirst`, review P11). A program's task also answers
 * which saved file the probe read (`saved`: the main target, when it was saved, or why it could not be read; Q2 A of
 * phase 5), from the parts read whatever the assertions name.
 *
 * The session's `scope` is the workspace id and its `owner` the asker's owner key, which the server sets: the runner
 * answers workspace.closed for a workspace that is not theirs, as for one that is gone. Noema prepares nothing in a
 * workspace through this port (its starting files come with code.open_workspace) and removes nothing (code.close_workspace does).
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok } from '../../kernel/result.ts';
import { evaluate, type Json, type SavedFile, type ToolDescriptor } from '../../contracts/tool-task.ts';
import { WORKSPACE_ID_RE, snapshotData, type ProbeTargets, type WorkspaceSnapshot } from '../../contracts/workspaces.ts';
import type { Tool, ToolSession } from '../../ports/tool.ts';
import type { WorkspaceRunner } from '../../ports/workspaces.ts';
import { prepareNothing, resetNothing } from '../tool-http/prepare-nothing.ts';

export interface WorkspaceToolDeps {
  readonly runner: WorkspaceRunner | null;
  readonly now: () => number;
}

const isObj = (v: unknown): v is Readonly<Record<string, unknown>> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** the saved file a program's probe read: its main target (Blender's blender.main, a Wireshark task's first capture target)
    and when it was saved, or why it could not be read; undefined when the image's probe did not run or names no target */
export function savedOf(snap: WorkspaceSnapshot, targets: ProbeTargets | undefined): SavedFile | undefined {
  const problem = (e: unknown): NonNullable<SavedFile['problem']> =>
    e === 'missing' || e === 'not-a-file' || e === 'notFile'
      ? 'missing'
      : // the probe's own limits (a file over its cap, a capture past its time or byte budget: review P12) are not the
        // learner's file being broken
        e === 'too-big' || e === 'tooLarge' || e === 'tooManyFrames' || e === 'noTime' || e === 'noBudget'
        ? 'too-big'
        : 'unreadable';
  if (isObj(snap.blender)) {
    const main: unknown = snap.blender['main'];
    const files: unknown = snap.blender['files'];
    if (typeof main !== 'string' || !main || !Array.isArray(files)) return undefined;
    const f: unknown = (files as unknown[]).find(x => isObj(x) && x['path'] === main);
    if (!isObj(f)) return undefined;
    const at = typeof f['savedAt'] === 'string' && Number.isFinite(Date.parse(f['savedAt'])) ? f['savedAt'] : undefined;
    return { file: main, ...(at ? { at } : {}), ...(f['ok'] === true ? {} : { problem: problem(f['error']) }) };
  }
  if (Array.isArray(snap.captures)) {
    const main = targets?.targets[0];
    if (!main) return undefined;
    const c: unknown = (snap.captures as unknown[]).find(x => isObj(x) && x['path'] === main);
    if (!isObj(c)) return undefined;
    const s: unknown = c['savedAt'];
    const at = typeof s === 'number' && Number.isFinite(s) && s > 0 ? new Date(Math.round(s * 1000)).toISOString() : undefined;
    return { file: main, ...(at ? { at } : {}), ...(c['ok'] === true ? {} : { problem: problem(c['error']) }) };
  }
  return undefined;
}

/** a tool observed by the runner's probes in the learner's own workspace; `targetsOf`: what the image's probe reads, from the
    session (none: the common probe only) */
export function workspaceProbeTool(
  d: WorkspaceToolDeps,
  DESC: ToolDescriptor,
  targetsOf: (s: ToolSession) => ProbeTargets | undefined = () => undefined,
): Tool {
  return {
    describe: () => DESC,
    prepare: (spec, s) => prepareNothing(DESC, spec, s),
    async observe(s) {
      if (s.environment !== 'workspace')
        return err(new NoemaError('plugin.unknown', `${DESC.id} has no environment ${s.environment}`, { params: { tool: DESC.id } }));
      if (!s.scope || !WORKSPACE_ID_RE.test(s.scope))
        return err(new NoemaError('input.invalid', `${DESC.id} needs the workspace to look in (scope)`, { params: { path: '/scope' } }));
      if (!s.owner) return err(new NoemaError('tool.denied', `${DESC.id} looks only in the asker’s own workspace`));
      if (!d.runner)
        return err(
          new NoemaError(
            'runner.unavailable',
            'Workspaces run on our code server, which cannot be reached right now. Try again in a moment.',
            {
              params: { language: 'workspace' },
            },
          ),
        );
      if (s.signal?.aborted) return err(new NoemaError('dependency.timeout', 'the check was stopped', { retryable: true }));
      const targets = targetsOf(s);
      // only the parts the assertions name: the runner runs an image's own probe only for its parts (review P4)
      const parts = (s.parts?.length ? s.parts : DESC.observes).filter(p => DESC.observes.includes(p));
      const hashFirst = [...new Set([...(s.hashFirst ?? []), ...(targets?.targets ?? [])])];
      const r = await d.runner.probe(s.scope, s.owner, {
        ...(targets ? { targets } : {}),
        parts,
        ...(hashFirst.length ? { hashFirst } : {}),
      });
      if (!r.ok) return r;
      const all = snapshotData(r.value);
      const data: Record<string, Json> = {};
      for (const p of parts) if (Object.prototype.hasOwnProperty.call(all, p)) data[p] = all[p] ?? null;
      const saved = savedOf(r.value, targets);
      return ok({ tool: DESC.id, environment: 'workspace', at: d.now(), data, ...(saved ? { saved } : {}) });
    },
    check: (assertions, snapshot, opts = {}) => ok(evaluate(assertions, snapshot, opts)),
    reset: (receipt, s) => resetNothing(receipt, s),
  };
}

/**
 * The tools of the server runner's workspaces (docs/TOOL_TASKS.md §19–22, docs/adr/072 "Phase 4b", "Phase 5"): the learner
 * works in their own workspace; observing it asks the runner to run its fixed, read-only probes inside and answers the
 * snapshot, graded by the shared engine like every tool. workspaceProbeTool is what they share:
 *   · terminal@1: the common probe (PROBE_SCRIPT: the files under the home, the commands typed with their exit codes, each Git
 *     repository's branch, branches, commits, tree and status);
 *   · desktop@1: the same probe in a streamed desktop (its files, with their sha256);
 *   · blender@1, wireshark@1 (src/adapters/blender, src/adapters/wireshark): the image's own probe too, with the PUBLISHED
 *     task's probe targets (the session's `probe`, which learn.check_tool_task sets from the published pack, never the device).
 *
 * The session's `scope` is the workspace id and its `owner` the asker's owner key, which the server sets: the runner
 * answers workspace.closed for a workspace that is not theirs, as for one that is gone. Noema prepares nothing in a
 * workspace through this port (its starting files come with code.open_workspace) and removes nothing (code.close_workspace does).
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok } from '../../kernel/result.ts';
import { TOOL_CATALOG, evaluate, type Json, type ToolDescriptor } from '../../contracts/tool-task.ts';
import { WORKSPACE_ID_RE, snapshotData, type ProbeTargets } from '../../contracts/workspaces.ts';
import type { Tool, ToolSession } from '../../ports/tool.ts';
import type { WorkspaceRunner } from '../../ports/workspaces.ts';
import { prepareNothing, resetNothing } from '../tool-http/prepare-nothing.ts';

export interface WorkspaceToolDeps {
  readonly runner: WorkspaceRunner | null;
  readonly now: () => number;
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
      const r = await d.runner.probe(s.scope, s.owner, targets ? { targets } : {});
      if (!r.ok) return r;
      const all = snapshotData(r.value);
      // only the parts the assertions name (the probes read them all: their time is the image probe's anyway)
      const parts = s.parts?.length ? s.parts : DESC.observes;
      const data: Record<string, Json> = {};
      for (const p of parts) if (DESC.observes.includes(p) && Object.prototype.hasOwnProperty.call(all, p)) data[p] = all[p] ?? null;
      return ok({ tool: DESC.id, environment: 'workspace', at: d.now(), data });
    },
    check: (assertions, snapshot, opts = {}) => ok(evaluate(assertions, snapshot, opts)),
    reset: (receipt, s) => resetNothing(receipt, s),
  };
}

/** terminal@1 (docs/TOOL_TASKS.md §19): a terminal workspace, observed by the common probe */
export function terminalTool(d: WorkspaceToolDeps, DESC: ToolDescriptor = TOOL_CATALOG['terminal@1'] as ToolDescriptor): Tool {
  return workspaceProbeTool(d, DESC);
}

/** desktop@1 (docs/TOOL_TASKS.md §20): a streamed desktop workspace, observed by the same probe (its files only) */
export function desktopTool(d: WorkspaceToolDeps): Tool {
  return workspaceProbeTool(d, TOOL_CATALOG['desktop@1'] as ToolDescriptor);
}

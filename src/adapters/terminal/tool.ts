/**
 * terminal@1 (docs/TOOL_TASKS.md §19, docs/adr/072 "Phase 4b"): a tool task in a terminal workspace of the server runner
 * (bash, git…). The learner works in their own workspace; observing it asks the runner to run its fixed, read-only probe
 * inside (PROBE_SCRIPT: the files under the home, the commands typed with their exit codes, each Git repository's branch,
 * branches, commits, tree and status) and answers the snapshot, graded by the shared engine like every tool.
 *
 * The session's `scope` is the workspace id and its `owner` the asker's owner key, which the server sets: the runner
 * answers workspace.closed for a workspace that is not theirs, as for one that is gone. Noema prepares nothing in a
 * workspace through this port (its starting files come with code.open_workspace) and removes nothing (code.close_workspace does).
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok } from '../../kernel/result.ts';
import { TOOL_CATALOG, evaluate, type Json, type ToolDescriptor } from '../../contracts/tool-task.ts';
import { WORKSPACE_ID_RE, snapshotData } from '../../contracts/workspaces.ts';
import type { Tool } from '../../ports/tool.ts';
import type { WorkspaceRunner } from '../../ports/workspaces.ts';
import { prepareNothing, resetNothing } from '../tool-http/prepare-nothing.ts';

const TERMINAL = TOOL_CATALOG['terminal@1'] as ToolDescriptor;

/** desktop@1 (docs/TOOL_TASKS.md §20): a streamed desktop workspace, observed by the same probe (its files only) */
export function desktopTool(d: { readonly runner: WorkspaceRunner | null; readonly now: () => number }): Tool {
  return terminalTool(d, TOOL_CATALOG['desktop@1']);
}

export function terminalTool(
  d: { readonly runner: WorkspaceRunner | null; readonly now: () => number },
  DESC: ToolDescriptor = TERMINAL,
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
      const r = await d.runner.probe(s.scope, s.owner);
      if (!r.ok) return r;
      const all = snapshotData(r.value);
      // only the parts the assertions name (the probe reads all three: they are small)
      const parts = s.parts?.length ? s.parts : DESC.observes;
      const data: Record<string, Json> = {};
      for (const p of parts) if (Object.prototype.hasOwnProperty.call(all, p)) data[p] = all[p] ?? null;
      return ok({ tool: DESC.id, environment: 'workspace', at: d.now(), data });
    },
    check: (assertions, snapshot, opts = {}) => ok(evaluate(assertions, snapshot, opts)),
    reset: (receipt, s) => resetNothing(receipt, s),
  };
}

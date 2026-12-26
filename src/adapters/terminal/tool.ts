/**
 * The tools of the server runner's workspaces (docs/TOOL_TASKS.md §19–22, docs/adr/072 "Phase 4b", "Phase 5"): the learner
 * works in their own workspace; observing it asks the runner to run its fixed, read-only probes inside and answers the
 * snapshot, graded by the shared engine like every tool. workspaceProbeTool is what they share:
 *   · terminal@1: the common probe (PROBE_SCRIPT: the files under the home, the commands typed with their exit codes, each Git
 *     repository's branch, branches, commits, tree and status);
 *   · desktop@1: the same probe in a streamed desktop (its files, with their sha256);
 *   · blender@1, wireshark@1 (src/adapters/blender, src/adapters/wireshark): the image's own probe too, with the PUBLISHED
 *     task's probe targets (the session's `probe`, which learn.check_tool_task sets from the published pack, never the device).
 * workspaceProbeTool, which they share, is src/adapters/workspace-probe/tool.ts (review P19: no adapter imports another).
 *
 * The session's `scope` is the workspace id and its `owner` the asker's owner key, which the server sets: the runner
 * answers workspace.closed for a workspace that is not theirs, as for one that is gone. Noema prepares nothing in a
 * workspace through this port (its starting files come with code.open_workspace) and removes nothing (code.close_workspace does).
 */
import { TOOL_CATALOG, type ToolDescriptor } from '../../contracts/tool-task.ts';
import type { Tool } from '../../ports/tool.ts';
import { workspaceProbeTool, type WorkspaceToolDeps } from '../workspace-probe/tool.ts';

/** terminal@1 (docs/TOOL_TASKS.md §19): a terminal workspace, observed by the common probe */
export function terminalTool(d: WorkspaceToolDeps, DESC: ToolDescriptor = TOOL_CATALOG['terminal@1'] as ToolDescriptor): Tool {
  return workspaceProbeTool(d, DESC);
}

/** desktop@1 (docs/TOOL_TASKS.md §20): a streamed desktop workspace, observed by the same probe (its files only) */
export function desktopTool(d: WorkspaceToolDeps): Tool {
  return workspaceProbeTool(d, TOOL_CATALOG['desktop@1'] as ToolDescriptor);
}

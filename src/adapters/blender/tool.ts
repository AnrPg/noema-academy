/**
 * blender@1 (docs/TOOL_TASKS.md §21, docs/adr/072 "Phase 5"): the real Blender in the learner's own streamed desktop (the
 * image blender), observed by the runner's probes: the common one (the files under the home, with their sha256) and
 * Blender's own, which opens the task's saved .blend files (the published task's workspace.probe.targets, the first is
 * blender.main) without their scripts and lists the renders (src/contracts/probe-blender.ts). Only the saved file is read,
 * never the live session: the learner saves before Check.
 */
import { TOOL_CATALOG, type ToolDescriptor } from '../../contracts/tool-task.ts';
import type { Tool } from '../../ports/tool.ts';
import { workspaceProbeTool, type WorkspaceToolDeps } from '../workspace-probe/tool.ts';

export function blenderTool(d: WorkspaceToolDeps): Tool {
  // the targets without dissections (Blender's probe takes none)
  return workspaceProbeTool(d, TOOL_CATALOG['blender@1'] as ToolDescriptor, s => (s.probe ? { targets: s.probe.targets } : undefined));
}

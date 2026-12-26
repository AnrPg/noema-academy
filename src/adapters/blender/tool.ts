/**
 * blender@1 (docs/TOOL_TASKS.md §21 and §25, docs/adr/072 "Phase 5", docs/adr/078): the real Blender, in one of two places.
 *   · `workspace`: the learner's own streamed desktop (the image blender), observed by the runner's probes: the common one
 *     (the files under the home, with their sha256) and Blender's own, which opens the task's saved .blend files (the
 *     published task's workspace.probe.targets, the first is blender.main) without their scripts and lists the renders
 *     (src/contracts/probe-blender.ts);
 *   · `companion`: the learner's own Blender (4.2 LTS or later) on their computer, where the Companion runs the same probe
 *     file over the task folder they granted (src/adapters/companion-probe/tool.ts).
 * Only the saved file is read, never the live session: the learner saves before Check. One parser and one list of paths, so
 * an author writes one task for both places.
 */
import { TOOL_CATALOG, type ToolDescriptor } from '../../contracts/tool-task.ts';
import type { Tool } from '../../ports/tool.ts';
import { workspaceProbeTool, type WorkspaceToolDeps } from '../workspace-probe/tool.ts';
import { companionProbeTool, type CompanionToolDeps } from '../companion-probe/tool.ts';

export function blenderTool(d: WorkspaceToolDeps & Partial<Pick<CompanionToolDeps, 'companion' | 'nonce'>>): Tool {
  const DESC = TOOL_CATALOG['blender@1'] as ToolDescriptor;
  // the targets without dissections (Blender's probe takes none)
  const workspace = workspaceProbeTool(d, DESC, s => (s.probe ? { targets: s.probe.targets } : undefined));
  const local = companionProbeTool({ companion: d.companion ?? null, now: d.now, ...(d.nonce ? { nonce: d.nonce } : {}) }, DESC);
  return {
    describe: () => DESC,
    prepare: (spec, s) => (s.environment === 'companion' ? local : workspace).prepare(spec, s),
    observe: s => (s.environment === 'companion' ? local : workspace).observe(s),
    check: (assertions, snapshot, opts) => workspace.check(assertions, snapshot, opts),
    reset: (receipt, s) => (s.environment === 'companion' ? local : workspace).reset(receipt, s),
  };
}

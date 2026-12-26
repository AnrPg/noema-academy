/**
 * wireshark@1 (docs/TOOL_TASKS.md §22, docs/adr/072 "Phase 5"): Debian's Wireshark in the learner's own streamed desktop (the
 * image wireshark, no live capture), observed by the runner's probes: the common one (the files under the home, with their
 * sha256: an exported object) and Wireshark's own (src/contracts/probe-wireshark.ts): the profiles (columns, filter buttons,
 * display filters, colouring rules, preferences), the captures under the home with their digest, and the published task's
 * dissections (workspace.probe.queries). The filter applied in the live window is not observable: a task checks what it
 * produced (an exported capture's digest, a column, a button).
 */
import { TOOL_CATALOG, type ToolDescriptor } from '../../contracts/tool-task.ts';
import type { Tool } from '../../ports/tool.ts';
import { workspaceProbeTool, type WorkspaceToolDeps } from '../workspace-probe/tool.ts';

export function wiresharkTool(d: WorkspaceToolDeps): Tool {
  return workspaceProbeTool(d, TOOL_CATALOG['wireshark@1'] as ToolDescriptor, s => s.probe);
}

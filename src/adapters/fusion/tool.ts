/**
 * fusion@1 (docs/TOOL_TASKS.md §24, docs/adr/084): the learner's own Autodesk Fusion on Windows or macOS, signed in with their
 * own Autodesk account. The Companion asks our read-only add-in NoemaBridge (companion/fusion-addin/) for the design open in
 * Fusion, on Fusion's main thread and never inside a command the learner is in; the line it answers is read by
 * parseFusionProbe (src/contracts/probe-fusion.ts). No file is read: the check names the open document and says when the
 * design has changes that are not saved (SavedFile.live, modified). Noema prepares nothing and highlights nothing in phase 6a.
 */
import { TOOL_CATALOG, type ToolDescriptor } from '../../contracts/tool-task.ts';
import type { Tool } from '../../ports/tool.ts';
import { companionProbeTool, type CompanionToolDeps } from '../companion-probe/tool.ts';

export function fusionTool(d: CompanionToolDeps): Tool {
  return companionProbeTool(d, TOOL_CATALOG['fusion@1'] as ToolDescriptor);
}

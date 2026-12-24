/**
 * ToolPlaces (docs/TOOL_TASKS.md §16, docs/adr/057; the owner's pick 3 B): where a learner does each course's tasks of a tool
 * with a free emulator — the emulator (LocalStack) or their own account — asked once per course. The choice holds no secret, so
 * it is one of the account's settings (`toolPlaces`: subject → tool → place) and follows the learner to their other devices.
 *
 * A change is ONE step of read, change and write (`set`), so that a lesson and Settings › Accounts, or two tabs, never lose
 * each other's choice (review T30: a copy of the whole settings written back later lost the other's write).
 *
 * The contract suite every adapter passes: src/ports/contract/tool-places.contract.ts. The adapters' shared steps (reading a
 * stored value, changing one choice) are the reference adapter's: src/adapters/memory/tool-places.ts (review 2 U15).
 */
import type { ToolPlace } from './tool.ts';

/** every course's choices: subject → tool → place */
export type ToolPlaceMap = Readonly<Record<string, Readonly<Record<string, ToolPlace>>>>;

export interface ToolPlaces {
  /** the choices as they are stored now (read again on every call: another tab or device may have changed them) */
  all(): ToolPlaceMap;
  /** sets (or, with null, forgets) one course's choice for one tool, leaving every other choice as it is stored now */
  set(subject: string, tool: string, place: ToolPlace | null): void;
}

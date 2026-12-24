/** ToolTaskSource in memory (src/ports/tool.ts, docs/adr/057 "Assertions from the published pack"): the published packs as a
    map, for the tests and a deployment without storage (review 2 U15: the memory adapters live under adapters/memory). A pack is
    read as the bucket's adapter reads it (src/adapters/storage/public-tool-tasks.ts taskInPack): the same items, version and
    sha256 of its JSON text. */
import { ok } from '../../kernel/result.ts';
import { sha256Hex } from '../../kernel/bytes.ts';
import type { ToolTaskSource } from '../../ports/tool.ts';
import { taskInPack } from '../storage/public-tool-tasks.ts';

/** the published packs in memory: publisher/subject → the pack's JSON */
export function memoryToolTasks(packs: Readonly<Record<string, unknown>> = {}): ToolTaskSource {
  return {
    find(ref) {
      const key = `${ref.publisher}/${ref.subject}`;
      if (!Object.prototype.hasOwnProperty.call(packs, key)) return Promise.resolve(ok(null));
      const text = JSON.stringify(packs[key]);
      return Promise.resolve(ok(taskInPack(packs[key], ref.activityId, sha256Hex(text))));
    },
  };
}

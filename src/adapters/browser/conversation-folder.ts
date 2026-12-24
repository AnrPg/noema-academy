/**
 * The ConversationFolder port over a folder the learner chose (the File System Access API: a FileSystemDirectoryHandle,
 * Chrome and Edge): the backup folder the conversation store writes its records to.
 */
import type { ConversationFolder } from '../../ports/conversations.ts';

/** the part of FileSystemDirectoryHandle the folder uses */
export interface DirectoryHandle {
  getDirectoryHandle(name: string, o: { create: boolean }): Promise<DirectoryHandle>;
  getFileHandle(
    name: string,
    o: { create: boolean },
  ): Promise<{ createWritable(): Promise<{ write(text: string): Promise<void>; close(): Promise<void> }> }>;
  removeEntry(name: string): Promise<void>;
}

const isNotFound = (e: unknown): boolean => (e as { name?: unknown } | null)?.name === 'NotFoundError';

export function handleFolder(h: DirectoryHandle): ConversationFolder {
  return {
    dir: async name => handleFolder(await h.getDirectoryHandle(name, { create: true })),
    async write(name, text) {
      const w = await (await h.getFileHandle(name, { create: true })).createWritable();
      await w.write(text);
      await w.close();
    },
    async remove(name) {
      try {
        await h.removeEntry(name);
      } catch (e) {
        if (!isNotFound(e)) throw e; // a file that is not there is already removed
      }
    },
  };
}

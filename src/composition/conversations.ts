/**
 * NoemaCore.conversations — the conversation store (src/features/tutor/application/conversation-store.ts) over this device's
 * document store (IndexedDB "convos"), its keys and the backup folder; the root (src/composition/shell/core.ts) also
 * publishes it as window.NoemaConvos for the older scripts (src/composition/cloud.ts, the language tutor of build/lang-activities.js).
 * The older pages' way: promises that reject with the NoemaError of a failed storage, never a Result.
 *
 *   SCHEMA · KINDS · KIND_NAME · MODE_NAME · newId(at?) · msgId(at?) · normalize(r, defaults?) · mergeNodes(older, newer) ·
 *   toMarkdown(rec, { level, tutorName, tutorAvatar, appName }) · fromApp(rec) · onChange(f) → unsubscribe ·
 *   list(acc, { subject, kinds, includeDeleted }) · get(acc, id) · put(acc, rec, { silent, keepUpdatedAt }) · remove(acc, id) ·
 *   clear(acc) · migrateLegacy(acc, subjects) → n · writeToFolder(acc, directoryHandle, { all }) → n
 */
import { handleFolder, type DirectoryHandle } from '../adapters/browser/conversation-folder.ts';
import { unwrap, type AsyncResult } from '../kernel/result.ts';
import { createConversationStore, type ListOptions, type PutOptions } from '../features/tutor/application/conversation-store.ts';
import { fromApp, kindNames, mergeNodes, modeNames, RECORD_KINDS, SCHEMA, type StoredRecord } from '../features/tutor/domain/record.ts';
import type { BridgeExtension } from './bridge.ts';
import { CLOCK, ERRORS, I18N, STORAGE } from './tokens.ts';

/** n random base36 characters */
function random(n: number): string {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, x => (x % 36).toString(36)).join('');
}
const plain = async <T>(r: AsyncResult<T>): Promise<T> => unwrap(await r);

export const conversationsBridge: BridgeExtension = {
  name: 'conversations',
  build: r => {
    const storage = r.get(STORAGE),
      i18n = r.get(I18N),
      errors = r.get(ERRORS);
    const s = createConversationStore({
      docs: storage.docs,
      kv: storage.kv,
      clock: r.get(CLOCK),
      i18n,
      random,
      appName: () => (globalThis as { NOEMA_CONFIG?: { appName?: string } }).NOEMA_CONFIG?.appName ?? 'Noema Academy',
      listenerFailed: e => errors.report(e, { where: 'convos.onChange', severity: 'warning' }),
    });
    return Object.freeze({
      SCHEMA,
      KINDS: RECORD_KINDS,
      KIND_NAME: kindNames(i18n),
      MODE_NAME: modeNames(i18n),
      newId: s.newId,
      msgId: s.msgId,
      normalize: s.normalize,
      mergeNodes,
      toMarkdown: s.toMarkdown,
      fromApp,
      onChange: (f: Parameters<typeof s.onChange>[0]) => s.onChange(f),
      list: (acc: string, o?: ListOptions): Promise<StoredRecord[]> => plain(s.list(acc, o)),
      get: async (acc: string, id: string): Promise<StoredRecord | undefined> => (await plain(s.get(acc, id))) ?? undefined,
      put: (acc: string, rec: unknown, o?: PutOptions): Promise<StoredRecord> => plain(s.put(acc, rec, o)),
      remove: async (acc: string, id: string): Promise<StoredRecord | undefined> => (await plain(s.remove(acc, id))) ?? undefined,
      clear: (acc: string): Promise<void> => plain(s.clear(acc)),
      migrateLegacy: (acc: string, subjects?: readonly { id: string; title?: string }[]): Promise<number> =>
        plain(s.migrateLegacy(acc, subjects)),
      writeToFolder: (acc: string, dir: DirectoryHandle, o?: { all?: boolean }): Promise<number> =>
        plain(s.writeToFolder(acc, handleFolder(dir), o)),
    });
  },
};

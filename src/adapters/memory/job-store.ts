/** The JobStore port in memory (tests): each record is kept as a structured clone, as IndexedDB keeps it. */
import { ok, OK_VOID } from '../../kernel/result.ts';
import type { JobStore } from '../../ports/job-store.ts';

export function memoryJobStore<T extends { readonly id: string }>(): JobStore<T> {
  const m = new Map<string, T>();
  return {
    put: job => {
      m.set(job.id, structuredClone(job));
      return Promise.resolve(OK_VOID);
    },
    get: id => {
      const j = m.get(id);
      return Promise.resolve(ok(j === undefined ? undefined : structuredClone(j)));
    },
    delete: id => {
      m.delete(id);
      return Promise.resolve(OK_VOID);
    },
    all: () => Promise.resolve(ok([...m.values()].map(j => structuredClone(j)))),
  };
}

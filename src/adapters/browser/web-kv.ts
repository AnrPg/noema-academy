/**
 * The KeyValueStore port over the page's sessionStorage or localStorage as plain text (the learner's Claude key kept
 * for this tab only: `noema-device:anthropicKey:<account>`). Looked up on each call; a blocked or missing storage
 * answers storage.unavailable, a full one storage.quota.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, OK_VOID, type Result } from '../../kernel/result.ts';
import type { KeyValueStore } from '../../ports/storage.ts';

type Area = 'localStorage' | 'sessionStorage';

function area(name: Area): Result<Storage> {
  try {
    const s = (globalThis as unknown as Partial<Record<Area, Storage>>)[name];
    return s ? ok(s) : err(new NoemaError('storage.unavailable', `no ${name} here`));
  } catch (e) {
    return err(new NoemaError('storage.unavailable', `${name} is blocked`, { cause: e }));
  }
}

export function webKv(name: Area): KeyValueStore {
  return Object.freeze({
    get(key: string): Result<string | null> {
      const a = area(name);
      return a.ok ? ok(a.value.getItem(key)) : a;
    },
    set(key: string, value: string): Result<void> {
      const a = area(name);
      if (!a.ok) return a;
      try {
        a.value.setItem(key, value);
        return OK_VOID;
      } catch (e) {
        return err(new NoemaError('storage.quota', `${name} is full`, { cause: e, params: { key } }));
      }
    },
    delete(key: string): Result<void> {
      const a = area(name);
      if (a.ok) a.value.removeItem(key);
      return OK_VOID;
    },
    keys(prefix = ''): Result<string[]> {
      const a = area(name);
      if (!a.ok) return a;
      const out: string[] = [];
      for (let i = 0; i < a.value.length; i++) {
        const k = a.value.key(i);
        if (k?.startsWith(prefix)) out.push(k);
      }
      return ok(out);
    },
  });
}

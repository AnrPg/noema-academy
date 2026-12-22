/** The settings store in memory (tests, and the device's platform level of defaults). */
import { ok } from '../../kernel/result.ts';
import type { PluginSwitches, SettingsStore, StoredAssignment } from '../../ports/settings.ts';

export function createMemorySettingsStore(
  initial: readonly StoredAssignment[] = [],
): SettingsStore & { readonly events: readonly { readonly id: string; readonly name: string; readonly key: string }[] } {
  let rows = [...initial];
  const events: Array<{ id: string; name: string; key: string }> = [];
  return {
    events,
    list(key) {
      return Promise.resolve(ok(rows.filter(r => r.key === key)));
    },
    put(a, event) {
      rows = rows.filter(r => !(r.key === a.key && r.level === a.level && r.target === a.target));
      if (a.value !== null) rows.push(a);
      const id = `ev_${String(events.length + 1)}`;
      events.push({ id, name: event, key: a.key });
      return Promise.resolve(ok(id));
    },
  };
}

export function createMemoryPluginSwitches(): PluginSwitches {
  const on: Record<string, boolean> = {};
  let n = 0;
  return {
    all: () => Promise.resolve(ok({ ...on })),
    set(id, enabled) {
      on[id] = enabled;
      return Promise.resolve(ok(`pe_${String(++n)}`));
    },
  };
}

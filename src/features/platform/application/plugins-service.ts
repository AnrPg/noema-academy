/**
 * platform.list_plugins and platform.enable_plugin (docs/adr/020). The composition root hands the plugins it knows as rows
 * (their manifests read by the plugin registry) and a check that a plugin may run here (its sandbox); the switches are kept
 * by the PluginSwitches port, and every change writes a PluginEnabled event.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { PluginSwitches, StoredLevel } from '../../../ports/settings.ts';
import type { OperationBus } from './operation-bus.ts';

export interface PluginRow {
  readonly id: string;
  readonly kind: string;
  readonly version: string;
  readonly origin: 'first-party' | 'third-party';
  readonly permissions: readonly string[];
}

export function handlePluginOperations(
  bus: OperationBus,
  deps: {
    readonly plugins: () => readonly PluginRow[];
    readonly canRun: (id: string) => Result<unknown>;
    readonly switches: PluginSwitches;
  },
): void {
  bus.handle('platform.list_plugins', async (input: { kind?: string }) => {
    const on = await deps.switches.all();
    if (!on.ok) return on;
    const rows = deps
      .plugins()
      .filter(p => !input.kind || p.kind === input.kind)
      .map(p => ({ ...p, permissions: [...p.permissions], enabled: on.value[p.id] ?? true }))
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    return ok({ data: { plugins: rows } });
  });
  bus.handle('platform.enable_plugin', async (input: { id: string; enabled: boolean; level?: StoredLevel }) => {
    if (!deps.plugins().some(p => p.id === input.id))
      return err(new NoemaError('plugin.unknown', `no plugin ${input.id}`, { params: { plugin: input.id } }));
    if (input.enabled) {
      const can = deps.canRun(input.id);
      if (!can.ok) return can;
    }
    const wrote = await deps.switches.set(input.id, input.enabled, input.level ?? 'person');
    return wrote.ok ? ok({ data: { id: input.id, enabled: input.enabled }, events: [wrote.value] }) : wrote;
  });
}

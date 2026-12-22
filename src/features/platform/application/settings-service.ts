/**
 * The settings use cases (docs/adr/016): platform.get_effective_setting, platform.set_setting, platform.set_flag.
 * The registry (src/contracts/settings) says what may be set where; the resolver (domain/settings.ts) answers the effective
 * value with its provenance; the store (SettingsStore port) keeps the assignments and writes the event.
 */
import { NoemaError, type ErrorCode } from '../../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../../kernel/result.ts';
import type { Clock } from '../../../ports/clock.ts';
import type { SettingsStore } from '../../../ports/settings.ts';
import { SETTINGS } from '../../../contracts/settings/catalog.ts';
import type { SettingDescriptor, SettingLevel } from '../../../contracts/settings/descriptor.ts';
import { refusal, resolveSetting, type EffectiveSetting, type IgnoreReason, type SettingScope } from '../domain/settings.ts';
import type { CallContext, OperationBus } from './operation-bus.ts';

export interface SettingsService {
  descriptor(key: string): SettingDescriptor | null;
  effective(key: string, scope?: SettingScope): AsyncResult<EffectiveSetting>;
  set(
    input: {
      readonly key: string;
      readonly level: SettingLevel;
      readonly target?: string;
      readonly value: unknown;
      readonly lock?: boolean;
    },
    by: string,
    scope?: SettingScope,
  ): AsyncResult<{ readonly effective: EffectiveSetting; readonly event: string }>;
}

const CODE: Readonly<Record<IgnoreReason, ErrorCode>> = {
  level: 'settings.level',
  invalid: 'settings.invalid',
  locked: 'settings.locked',
  out_of_range: 'settings.out_of_range',
  not_allowed: 'settings.out_of_range',
  direction: 'settings.out_of_range',
};

export function createSettingsService(deps: {
  readonly store: SettingsStore;
  readonly clock: Pick<Clock, 'now'>;
  readonly settings?: readonly SettingDescriptor[];
}): SettingsService {
  const byKey = new Map((deps.settings ?? SETTINGS).map(s => [s.key, s]));
  const unknown = (key: string): NoemaError => new NoemaError('settings.unknown', `no setting ${key}`, { params: { key } });
  const svc: SettingsService = {
    descriptor: key => byKey.get(key) ?? null,
    async effective(key, scope = {}) {
      const d = byKey.get(key);
      if (!d) return err(unknown(key));
      const rows = await deps.store.list(key);
      if (!rows.ok) return rows;
      return ok(resolveSetting(d, rows.value, scope));
    },
    async set(input, by, scope = {}) {
      const d = byKey.get(input.key);
      if (!d) return err(unknown(input.key));
      const target =
        input.level === 'platform' ? undefined : (input.target ?? (input.level === 'unit' ? scope.unit?.at(-1) : scope[input.level]));
      const rows = await deps.store.list(input.key);
      if (!rows.ok) return rows;
      const assignment = {
        key: input.key,
        level: input.level,
        ...(target !== undefined ? { target } : {}),
        value: input.value,
        ...(input.lock ? { lock: true } : {}),
        setBy: by,
        setAt: new Date(deps.clock.now()).toISOString(),
      };
      if (input.value !== null) {
        const why = refusal(d, assignment, rows.value, {
          ...scope,
          ...(target !== undefined && input.level !== 'unit' && input.level !== 'platform' ? { [input.level]: target } : {}),
        });
        if (why)
          return err(
            new NoemaError(CODE[why], `${input.key}: ${why} at ${input.level}`, {
              params: { key: input.key, level: input.level, reason: why },
            }),
          );
      }
      const wrote = await deps.store.put(assignment, d.flag ? 'FlagChanged' : 'SettingChanged');
      if (!wrote.ok) return wrote;
      const now = await svc.effective(input.key, scope);
      if (!now.ok) return now;
      return ok({ effective: now.value, event: wrote.value });
    },
  };
  return svc;
}

const view = (e: EffectiveSetting): Record<string, unknown> => ({
  key: e.key,
  value: e.value,
  level: e.level,
  ...(e.setBy ? { setBy: e.setBy } : {}),
  ...(e.setAt ? { setAt: e.setAt } : {}),
  locked: e.locked,
  ignored: e.ignored.map(i => ({ level: i.level, reason: i.reason })),
});

/** The three operations of the settings registry on a bus. `scopeOf` gives the caller's scope (on the device: the person). */
export function handleSettingsOperations(bus: OperationBus, svc: SettingsService, scopeOf: (principalId: string) => SettingScope): void {
  bus.handle('platform.get_effective_setting', async (input: { key: string }, ctx: CallContext) => {
    const r = await svc.effective(input.key, scopeOf(ctx.principal.id));
    return r.ok ? ok({ data: view(r.value) }) : r;
  });
  const setter = (flag: boolean) =>
    (async (
      input: { key: string; level: SettingLevel; target?: string; value?: unknown; mode?: string; lock?: boolean },
      ctx: CallContext,
    ) => {
      const d = svc.descriptor(input.key);
      if (d && Boolean(d.flag) !== flag)
        return err(
          new NoemaError('input.constraint', `${input.key} is ${d.flag ? 'a flag' : 'not a flag'}`, {
            params: { rule: flag ? 'flag' : 'setting' },
          }),
        );
      const r = await svc.set(
        {
          key: input.key,
          level: input.level,
          ...(input.target ? { target: input.target } : {}),
          value: flag ? input.mode : input.value,
          ...(input.lock ? { lock: true } : {}),
        },
        ctx.principal.id,
        scopeOf(ctx.principal.id),
      );
      return r.ok ? ok({ data: view(r.value.effective), events: [r.value.event] }) : r;
    }) as never;
  bus.handle('platform.set_setting', setter(false));
  bus.handle('platform.set_flag', setter(true));
}

/**
 * The settings store port (docs/adr/016): where the assignments of the settings registry are kept. On the device (phase 1)
 * the person level lives in the learning log as `setting.changed` (the registry key as its key) and the platform level is
 * the app's defaults; the server (phase 2) keeps every level per tenant. Each write returns the id of the event it wrote.
 */
import type { AsyncResult } from '../kernel/result.ts';

export type StoredLevel = 'platform' | 'tenant' | 'unit' | 'programme' | 'section' | 'group' | 'person';

export interface StoredAssignment {
  readonly key: string;
  readonly level: StoredLevel;
  readonly target?: string;
  /** null clears the assignment */
  readonly value: unknown;
  readonly lock?: boolean;
  readonly range?: { readonly min: number; readonly max: number };
  readonly allowed?: readonly unknown[];
  readonly setBy?: string;
  readonly setAt?: string;
}

export interface SettingsStore {
  /** Every assignment of a key, at every level this store holds. */
  list(key: string): AsyncResult<readonly StoredAssignment[]>;
  /** Writes (or, with value null, clears) one assignment and its event, in one transaction; → the event's id. */
  put(assignment: StoredAssignment, event: 'SettingChanged' | 'FlagChanged'): AsyncResult<string>;
}

/** Which plugins are switched on or off for a scope (docs/adr/020); a plugin with no entry keeps its default (on). */
export interface PluginSwitches {
  all(): AsyncResult<Readonly<Record<string, boolean>>>;
  /** → the id of the PluginEnabled event it wrote */
  set(id: string, enabled: boolean, level: StoredLevel): AsyncResult<string>;
}

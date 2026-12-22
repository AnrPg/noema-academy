/**
 * The plugin context (docs/adr/020): the ONLY way a plugin reaches data. The host builds it from the plugin's manifest
 * and the readers of each context; a read of a context the manifest was not granted ("read:<context>") is refused with
 * plugin.permission, and so is a proposal to a context without "propose:<context>". A plugin never gets the readers
 * themselves, so it cannot reach around the check. Third-party code also needs a sandbox (a Worker or an iframe, no
 * network): checkManifest refuses one without, and `canRun` refuses a sandbox the host cannot give.
 */
import { NoemaError } from '../kernel/errors.ts';
import { err, ok, type Result } from '../kernel/result.ts';
import type { PluginManifest, PluginSandbox } from './manifest.ts';

export interface PluginContext {
  readonly id: string;
  /** a context's data, when the manifest grants "read:<context>" */
  read<T = unknown>(context: string): Result<T>;
  /** hands a proposal to a context, when the manifest grants "propose:<context>" */
  propose(context: string, proposal: unknown): Result<void>;
  /** what the manifest grants */
  readonly permissions: readonly string[];
}

export interface PluginHost {
  /** context → the read-only view the host gives plugins of it */
  readonly readers: { readonly [context: string]: () => unknown };
  /** context → where proposals go */
  readonly sinks?: { readonly [context: string]: (from: string, proposal: unknown) => void };
  /** the sandboxes this host can give */
  readonly sandboxes: readonly PluginSandbox[];
}

const deny = (id: string, what: string): NoemaError =>
  new NoemaError('plugin.permission', `${id} may not ${what}`, { params: { plugin: id, permission: what } });

export function createPluginContext(m: PluginManifest, host: PluginHost): PluginContext {
  const granted = new Set(m.permissions ?? []);
  return Object.freeze({
    id: m.id,
    permissions: Object.freeze([...granted]),
    read<T>(context: string): Result<T> {
      if (!granted.has('read:' + context)) return err(deny(m.id, 'read:' + context));
      const reader = host.readers[context];
      if (!reader) return err(deny(m.id, 'read:' + context));
      return ok(reader() as T);
    },
    propose(context: string, proposal: unknown): Result<void> {
      if (!granted.has('propose:' + context)) return err(deny(m.id, 'propose:' + context));
      const sink = host.sinks?.[context];
      if (!sink) return err(deny(m.id, 'propose:' + context));
      sink(m.id, proposal);
      return ok(undefined);
    },
  });
}

/** Can this host run the plugin: first-party code runs in place; third-party code only in a sandbox the host gives. */
export function canRun(m: PluginManifest, host: Pick<PluginHost, 'sandboxes'>): Result<PluginSandbox> {
  const origin = m.origin ?? 'first-party';
  const sandbox = m.sandbox ?? 'none';
  if (origin === 'third-party' && sandbox === 'none')
    return err(new NoemaError('plugin.sandbox', `${m.id}: third-party code needs a sandbox`, { params: { plugin: m.id } }));
  if (sandbox !== 'none' && !host.sandboxes.includes(sandbox))
    return err(
      new NoemaError('plugin.sandbox', `${m.id}: this host cannot give a ${sandbox} sandbox`, { params: { plugin: m.id, sandbox } }),
    );
  return ok(sandbox);
}

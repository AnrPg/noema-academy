/**
 * The Companion port over loopback HTTP (src/ports/companion.ts, docs/adr/083 "How the page talks to it"): the page fetches
 * http://127.0.0.1:<port>/v1/… with `targetAddressSpace: 'loopback'` (Chrome's Local Network Access from 142, Edge's from
 * 143: a public HTTPS page reaching loopback needs the learner's "local network" permission, and with it the http:// loopback
 * address is exempt from mixed-content blocking). Before any call it reads that permission
 * (`navigator.permissions.query({name: 'loopback-network'})`; an unknown name counts as `prompt`, and the legacy
 * `local-network-access` name is never queried): while the browser would still ask, status() answers `unasked` without a
 * call unless the call comes from the learner's click (`ask`).
 *
 * The port is found by trying COMPANION_PORTS in order (/v1/hello must answer app noema-companion). The pairing token is
 * kept in DeviceSecrets under "<account>|companion:<origin>" (encrypted, never synced) and goes in `Authorization: Bearer`.
 * A 401 from the Companion forgets it (the learner unpaired in the Companion). The Companion's refusals become the codes of
 * src/contracts/companion.ts companionWireError; a fetch that fails is companion.absent; a call that takes longer than its
 * time is dependency.timeout. This adapter imports only the kernel, the ports and the contracts.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import {
  COMPANION_API,
  COMPANION_LIM,
  COMPANION_PORTS,
  companionAccountTag,
  companionProbeMs,
  companionSecretName,
  companionWireError,
  readEvents,
  readGrants,
  readHello,
  readPrograms,
  readWireError,
} from '../../contracts/companion.ts';
import type { Companion, CompanionLink, CompanionStatus } from '../../ports/companion.ts';
import type { DeviceSecrets } from '../../ports/device-secrets.ts';

/** what the adapter needs of fetch (a test hands a fake Companion: src/adapters/testing/companion-server.ts) */
export type CompanionFetch = (
  url: string,
  init: {
    readonly method: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly body?: string;
    readonly signal?: AbortSignal;
    readonly targetAddressSpace?: 'loopback';
  },
) => Promise<{ readonly status: number; json(): Promise<unknown> }>;

export type LoopbackPermission = 'granted' | 'prompt' | 'denied';

export interface CompanionHttpOptions {
  readonly fetch: CompanionFetch;
  readonly secrets: DeviceSecrets;
  /** the open account, or null */
  readonly account: () => string | null;
  /** this page's origin (location.origin): the Companion reads the browser's Origin header, the tag is made with it */
  readonly origin: string;
  readonly now: () => number;
  /** the browser's loopback permission (default: navigator.permissions, looked up on first use; none: granted) */
  readonly permission?: () => Promise<LoopbackPermission>;
  /** a signal that stops a call after `ms` (default AbortSignal.timeout) */
  readonly timeout?: (ms: number) => AbortSignal;
  /** the ports to try (default COMPANION_PORTS) */
  readonly ports?: readonly number[];
}

interface Stored {
  readonly token: string;
  readonly pairedAt: number;
}

const isObj = (v: unknown): v is Readonly<Record<string, unknown>> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** the browser's answer for the loopback permission (an unknown name, or no Permissions API, as Chrome before 142: prompt
    where a permissions object exists, granted where none does, as in Node) */
export async function browserLoopbackPermission(): Promise<LoopbackPermission> {
  const nav = (globalThis as { navigator?: { permissions?: { query(d: { name: string }): Promise<{ state: string }> } } }).navigator;
  if (!nav?.permissions) return 'granted';
  try {
    const st = (await nav.permissions.query({ name: 'loopback-network' })).state;
    return st === 'granted' || st === 'denied' ? st : 'prompt';
  } catch {
    // an unknown permission name throws: the browser has no such gate yet, or will ask; never query the legacy name
    return 'prompt';
  }
}

export function companionHttp(o: CompanionHttpOptions): Companion {
  const ports = o.ports ?? COMPANION_PORTS;
  const timeout = o.timeout ?? ((ms: number) => AbortSignal.timeout(ms));
  const permission = o.permission ?? browserLoopbackPermission;
  let port: number | null = null;
  let asked = false;
  const secretName = (): string | null => {
    const a = o.account();
    return a ? companionSecretName(a, o.origin) : null;
  };
  const stored = async (): Promise<Stored | null> => {
    const name = secretName();
    if (!name) return null;
    const raw = await o.secrets.get(name);
    if (!raw) return null;
    try {
      const v = JSON.parse(raw) as unknown;
      return isObj(v) && typeof v['token'] === 'string' && typeof v['pairedAt'] === 'number'
        ? { token: v['token'], pairedAt: v['pairedAt'] }
        : null;
    } catch {
      // a value that is not ours: as if there were none (it is replaced at the next pairing)
      return null;
    }
  };
  const forget = async (): Promise<void> => {
    const name = secretName();
    if (name) await o.secrets.remove(name);
  };

  /** one call on one port: the status and the JSON body, or null when nothing answers there */
  async function raw(
    p: number,
    method: string,
    path: string,
    body: unknown,
    token: string | null,
    ms: number,
  ): Promise<{ status: number; body: unknown } | 'timeout' | null> {
    const signal = timeout(ms);
    try {
      const r = await o.fetch(`http://127.0.0.1:${String(p)}${path}`, {
        method,
        targetAddressSpace: 'loopback',
        headers: {
          accept: 'application/json',
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal,
      });
      let json: unknown = null;
      try {
        json = await r.json();
      } catch {
        // a body that is not JSON: not the Companion's answer
        json = null;
      }
      return { status: r.status, body: json };
    } catch {
      // the fetch failed: nothing listens there, the browser refused the address, or the time ran out
      return signal.aborted ? 'timeout' : null;
    }
  }

  /** the port the Companion answers on: the known one, else the first of `ports` whose /v1/hello is the Companion's */
  async function hello(tag: string | null): Promise<{ port: number; body: unknown; status: number } | null> {
    const q = tag ? `?accountTag=${tag}` : '';
    const order = port !== null ? [port, ...ports.filter(x => x !== port)] : [...ports];
    for (const p of order) {
      const r = await raw(p, 'GET', `/v1/hello${q}`, undefined, null, COMPANION_LIM.helloMs);
      if (r === null || r === 'timeout') continue;
      // a 403 of the Companion (this origin is not one of its own) still says it is there; another app's answer is skipped
      if (r.status === 200 ? readHello(r.body) : readWireError(r.body)) {
        port = p;
        return { port: p, ...r };
      }
    }
    port = null;
    return null;
  }

  /** a call that needs the token: the Companion's port, the token, the answer read by `read` (undefined: not an answer) */
  async function call<T>(
    method: string,
    path: string,
    body: unknown,
    read: (v: unknown) => T | undefined,
    ms: number = COMPANION_LIM.callMs,
  ): AsyncResult<T> {
    if (!o.account()) return err(new NoemaError('companion.unpaired', 'no account is open'));
    const s = await stored();
    if (!s) return err(new NoemaError('companion.unpaired', 'this site is not paired with the Companion'));
    let p = port;
    if (p === null) {
      const h = await hello(null);
      if (!h) return err(new NoemaError('companion.absent', 'no Companion answers on this computer'));
      p = h.port;
    }
    let r = await raw(p, method, path, body, s.token, ms);
    if (r === null) {
      // the Companion may have moved to another port (restarted while ours was taken)
      const h = await hello(null);
      if (!h) return err(new NoemaError('companion.absent', 'no Companion answers on this computer'));
      r = await raw(h.port, method, path, body, s.token, ms);
    }
    if (r === null) return err(new NoemaError('companion.absent', 'no Companion answers on this computer'));
    if (r === 'timeout') return err(new NoemaError('dependency.timeout', 'the Companion did not answer in time', { retryable: true }));
    if (r.status >= 200 && r.status < 300) {
      const v = read(r.body);
      return v === undefined ? err(new NoemaError('dependency.unavailable', 'the Companion’s answer is not one')) : ok(v);
    }
    const w = readWireError(r.body);
    if (w?.code === 'unpaired') await forget();
    return err(
      w ? companionWireError(w.code, w.left) : new NoemaError('dependency.unavailable', `the Companion answered ${String(r.status)}`),
    );
  }

  return {
    async status(opts) {
      const perm = await permission();
      if (perm === 'denied') return ok({ state: 'blocked' } satisfies CompanionStatus);
      if (perm === 'prompt' && !opts?.ask && !asked) return ok({ state: 'unasked' } satisfies CompanionStatus);
      asked = true;
      const acc = o.account();
      const h = await hello(acc ? companionAccountTag(acc, o.origin) : null);
      if (!h) return ok({ state: 'absent' } satisfies CompanionStatus);
      // the Companion answers, but not this site (a build without this origin): the learner cannot pair from here
      if (h.status === 403) return ok({ state: 'blocked' } satisfies CompanionStatus);
      const about = readHello(h.body);
      if (!about) return ok({ state: 'absent' } satisfies CompanionStatus);
      const info = { version: about.version, api: about.api, ...(about.os ? { os: about.os } : {}) };
      if (about.api !== COMPANION_API) return ok({ state: 'outdated', ...info });
      const mine = await stored();
      // the pairing ended in the Companion (its Devices list): forget the token here too
      if (mine && !about.paired) await forget();
      return ok({ state: mine && about.paired ? 'paired' : 'unpaired', ...info });
    },
    async pair(start) {
      const h = await hello(null);
      if (!h) return err(new NoemaError('companion.absent', 'no Companion answers on this computer'));
      const r = await raw(
        h.port,
        'POST',
        '/v1/pair/start',
        start.deviceLabel ? { deviceLabel: start.deviceLabel.slice(0, COMPANION_LIM.deviceLabel) } : {},
        null,
        COMPANION_LIM.callMs,
      );
      if (r === null) return err(new NoemaError('companion.absent', 'no Companion answers on this computer'));
      if (r === 'timeout') return err(new NoemaError('dependency.timeout', 'the Companion did not answer in time', { retryable: true }));
      if (r.status === 200 && isObj(r.body) && typeof r.body['pairingId'] === 'string') {
        const expiresAt = r.body['expiresAt'];
        return ok({ pairingId: r.body['pairingId'], ...(typeof expiresAt === 'number' ? { expiresAt } : {}) });
      }
      const w = readWireError(r.body);
      return err(
        w ? companionWireError(w.code, w.left) : new NoemaError('dependency.unavailable', `the Companion answered ${String(r.status)}`),
      );
    },
    async confirm(pairingId, code) {
      const acc = o.account();
      const name = secretName();
      if (!acc || !name) return err(new NoemaError('companion.unpaired', 'no account is open'));
      const h = await hello(null);
      if (!h) return err(new NoemaError('companion.absent', 'no Companion answers on this computer'));
      const tag = companionAccountTag(acc, o.origin);
      const r = await raw(h.port, 'POST', '/v1/pair/finish', { pairingId, code, accountTag: tag }, null, COMPANION_LIM.callMs);
      if (r === null) return err(new NoemaError('companion.absent', 'no Companion answers on this computer'));
      if (r === 'timeout') return err(new NoemaError('dependency.timeout', 'the Companion did not answer in time', { retryable: true }));
      if (!(r.status === 200 && isObj(r.body) && typeof r.body['token'] === 'string')) {
        const w = readWireError(r.body);
        return err(
          w ? companionWireError(w.code, w.left) : new NoemaError('dependency.unavailable', `the Companion answered ${String(r.status)}`),
        );
      }
      const pairedAt = o.now();
      await o.secrets.put(name, JSON.stringify({ token: r.body['token'], pairedAt } satisfies Stored));
      const about = readHello(h.body);
      return ok({ pairedAt, ...(about ? { version: about.version } : {}), ...(about?.os ? { os: about.os } : {}) } satisfies CompanionLink);
    },
    async unpair() {
      const s = await stored();
      if (s) {
        // forgotten here whatever the Companion answers: it may be closed; its own list can unpair it too
        await call('DELETE', '/v1/pair', undefined, () => true);
      }
      await forget();
      return ok(undefined);
    },
    programs: () => call('GET', '/v1/programs', undefined, v => readPrograms(v) ?? undefined),
    installBridge: () =>
      call('POST', '/v1/programs/fusion/addin', {}, v => {
        const st = isObj(v) ? v['state'] : undefined;
        return st === 'pending' || st === 'installed' ? st : undefined;
      }),
    grants: () => call('GET', '/v1/grants', undefined, v => readGrants(v) ?? undefined),
    requestGrant: (purpose, suggest) => call('POST', '/v1/grants', { purpose, ...(suggest ? { suggest } : {}) }, () => 'pending' as const),
    // the probe's time box as the Companion clamps it, the Companion's own wait beyond it (Fusion's bridge), and a second for
    // the loopback and the process
    observe: req =>
      call(
        'POST',
        '/v1/observe',
        req,
        v => (isObj(v) && typeof v['line'] === 'string' ? v['line'] : undefined),
        companionProbeMs(req.program, req.ms) + COMPANION_LIM.bridgeSlackMs + 1_000,
      ),
    // a download of up to 32 MB from the packs host
    fetchFile: req => call('POST', '/v1/files', req, () => true, 120_000).then(r => (r.ok ? ok(undefined) : r)),
    open: req => call('POST', '/v1/open', req, () => true).then(r => (r.ok ? ok(undefined) : r)),
    events: after => call('GET', `/v1/events?after=${String(Math.max(0, Math.floor(after)))}`, undefined, v => readEvents(v) ?? undefined),
  };
}

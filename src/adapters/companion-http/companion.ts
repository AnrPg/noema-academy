/**
 * The Companion port over loopback HTTP (src/ports/companion.ts, docs/adr/083 "How the page talks to it"): the page fetches
 * http://127.0.0.1:<port>/v1/… with `targetAddressSpace: 'loopback'` (Chrome's Local Network Access from 142, Edge's from
 * 143: a public HTTPS page reaching loopback needs the learner's "local network" permission, and with it the http:// loopback
 * address is exempt from mixed-content blocking). Before any call it reads that permission
 * (`navigator.permissions.query({name: 'loopback-network'})`; an unknown name counts as `prompt`, and the legacy
 * `local-network-access` name is never queried): while the browser would still ask, status() answers `unasked` without a
 * call unless the call comes from the learner's click (`ask`).
 *
 * The port is found by trying COMPANION_PORTS in order: /v1/hello, asked with a fresh nonce, must answer app noema-companion
 * SIGNED by the Companion's Ed25519 key over this origin, that port and the nonce (review C4: companionHelloMessage). Before
 * pairing any key that signs is taken, and pair() gives its fingerprint for the page to show beside the code field (the
 * Helper's dialog shows the same); confirm() pins that key with the token. Once paired, a hello that is unsigned, wrongly
 * signed or signed by another key is not the Companion: the port is skipped, and the token goes only to a port whose hello
 * this page verified within HELLO_FRESH_MS. A program squatting a Companion port thus gets no token, and cannot relay the
 * real Companion's answer from another port (the port is signed). The pairing token is
 * kept in DeviceSecrets under "<account>|companion:<origin>" (encrypted, never synced) and goes in `Authorization: Bearer`.
 * A 401 from the Companion forgets it (the learner unpaired in the Companion).
 * A port whose hello is validly signed for this origin, but by ANOTHER key than the pinned one, while no port signs with the
 * pinned key, is the Helper with a new key (its key was lost and made again: phase 6 review 2, D1): status() says
 * `rekeyed` with the new key's fingerprint and forgets the token and the pin, and calls that need the token answer
 * companion.unpaired, so the learner pairs again (comparing the fingerprint) instead of being told to start a Helper that
 * runs. A program squatting a port with a key of its own then also leads to pairing again, which the fingerprint guards.
 * status() asks hello about THIS browser's pairing (review 1 C18): `tokenCheck` = companionTokenCheck(token), a hash of the
 * hash the Helper keeps, which lets no one call the API, so it may go to a port before its signature is checked; a Helper
 * that does not know the field (400) is asked again with the account's tag. The Companion's refusals become the codes of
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
  companionHelloMessage,
  companionKeyFingerprint,
  fromBase64Url,
  type CompanionHello,
  companionProbeMs,
  companionSecretName,
  companionTokenCheck,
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
  /** checks an Ed25519 signature (default WebCrypto; false on any failure) */
  readonly verify?: (key: Uint8Array, sig: Uint8Array, msg: Uint8Array) => Promise<boolean>;
  /** a fresh nonce, 32 hex (default crypto.getRandomValues) */
  readonly nonce?: () => string;
}

interface Stored {
  readonly token: string;
  readonly pairedAt: number;
  /** the Companion's public key, pinned at pairing (a stored pairing without one is from before the signed hello: forgotten) */
  readonly key: string;
}

/** how long a verified hello lets the page send its token to that port without asking again */
export const HELLO_FRESH_MS = 5_000;

/** an Ed25519 signature checked with WebCrypto (Chrome 137+, Edge, Firefox 129+, Safari 17+, Node 22) */
export async function webCryptoVerify(key: Uint8Array, sig: Uint8Array, msg: Uint8Array): Promise<boolean> {
  try {
    const k = await crypto.subtle.importKey('raw', key as BufferSource, { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, k, sig as BufferSource, msg as BufferSource);
  } catch {
    return false;
  }
}

function randomNonce(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
}

/** what a port's hello was: the Companion's (signed, with this key), the Companion with another key than the pinned one,
    the Companion's refusal of this site, or nothing */
type Found =
  | { readonly kind: 'hello'; readonly port: number; readonly hello: CompanionHello; readonly key: string }
  | { readonly kind: 'rekeyed'; readonly port: number; readonly hello: CompanionHello; readonly key: string }
  | { readonly kind: 'refused'; readonly port: number };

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
  const verify = o.verify ?? webCryptoVerify;
  const nonce = o.nonce ?? randomNonce;
  /** the port whose signed hello was verified last, with the key it signed with and when */
  let port: { readonly port: number; readonly key: string; readonly at: number } | null = null;
  /** the key of the pairing in progress (pair() → confirm()): the one whose fingerprint the page showed */
  let pairing: { readonly pairingId: string; readonly key: string } | null = null;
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
      return isObj(v) && typeof v['token'] === 'string' && typeof v['pairedAt'] === 'number' && typeof v['key'] === 'string'
        ? { token: v['token'], pairedAt: v['pairedAt'], key: v['key'] }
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

  /** is this hello signed, by `key` when given, over this origin, `p` and `n` */
  async function signedBy(h: CompanionHello, p: number, n: string, key: string | null): Promise<boolean> {
    if (!h.key || !h.sig || (key !== null && h.key !== key)) return false;
    const k = fromBase64Url(h.key);
    const sig = fromBase64Url(h.sig);
    if (!k || k.length !== 32 || !sig || sig.length !== 64) return false;
    return verify(k, sig, new TextEncoder().encode(companionHelloMessage(h, o.origin, p, n)));
  }

  /** the Companion's port: the first of `ports` (the last one found first) whose /v1/hello, asked with a fresh nonce, is
      signed — by `key` when the page has pinned one. A Companion that refuses this site (403) is remembered, and the search
      goes on (a program squatting the first port cannot make the page stop there). With a pinned key, a hello validly signed
      by another key is remembered too: when no port signs with the pinned key, that is the Helper with a new key (D1).
      `check`: this browser's tokenCheck (C18), else `tag`: the account's. */
  async function hello(tag: string | null, key: string | null, check: string | null = null): Promise<Found | null> {
    const order = port !== null ? [port.port, ...ports.filter(x => x !== port?.port)] : [...ports];
    let refused: Found | null = null;
    let rekeyed: Found | null = null;
    for (const p of order) {
      let n = nonce();
      const q = (withCheck: boolean) => `?nonce=${n}${tag ? `&accountTag=${tag}` : ''}${withCheck && check ? `&tokenCheck=${check}` : ''}`;
      let r = await raw(p, 'GET', `/v1/hello${q(true)}`, undefined, null, COMPANION_LIM.helloMs);
      if (check && r !== null && r !== 'timeout' && r.status === 400 && readWireError(r.body)?.code === 'bad_request') {
        // a Helper from before tokenCheck: asked about the account instead
        n = nonce();
        r = await raw(p, 'GET', `/v1/hello${q(false)}`, undefined, null, COMPANION_LIM.helloMs);
      }
      if (r === null || r === 'timeout') continue;
      if (r.status === 200) {
        const h = readHello(r.body);
        if (h && h.key && (await signedBy(h, p, n, key))) {
          port = { port: p, key: h.key, at: o.now() };
          return { kind: 'hello', port: p, hello: h, key: h.key };
        }
        if (key !== null && h && h.key && h.key !== key && !rekeyed && (await signedBy(h, p, n, null)))
          rekeyed = { kind: 'rekeyed', port: p, hello: h, key: h.key };
        // unsigned, wrongly signed or another key: not this page's Companion (another app, or one squatting the port)
        continue;
      }
      if (r.status === 403 && readWireError(r.body)?.code === 'origin') refused ??= { kind: 'refused', port: p };
    }
    // the Helper with its new key is looked at first next time (no token goes there: trusted() wants the pinned key)
    port = rekeyed ? { port: rekeyed.port, key: rekeyed.key, at: o.now() } : null;
    return rekeyed ?? refused;
  }

  /** the port to send the token to: verified with `key` within HELLO_FRESH_MS, else found again; 'rekeyed': the Helper
      answers with another key (the token and the pin are forgotten) */
  async function trusted(key: string): Promise<number | 'rekeyed' | null> {
    if (port !== null && port.key === key && o.now() - port.at < HELLO_FRESH_MS) return port.port;
    const h = await hello(null, key);
    if (h?.kind === 'rekeyed') {
      await forget();
      return 'rekeyed';
    }
    return h?.kind === 'hello' ? h.port : null;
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
    const absent = () => err(new NoemaError('companion.absent', 'no Companion answers on this computer'));
    const rekeyed = () => err(new NoemaError('companion.unpaired', 'the Companion has a new key: pair again'));
    let p = await trusted(s.key);
    if (p === 'rekeyed') return rekeyed();
    if (p === null) return absent();
    let r = await raw(p, method, path, body, s.token, ms);
    if (r === null) {
      // the Companion may have moved to another port (restarted while ours was taken): found again, signed with its key
      port = null;
      p = await trusted(s.key);
      if (p === 'rekeyed') return rekeyed();
      if (p === null) return absent();
      r = await raw(p, method, path, body, s.token, ms);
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
      const mine = await stored();
      // paired: only the Companion that signs with the pinned key is ours (an impostor's port is skipped: absent); hello
      // is asked about this browser's own pairing (C18)
      const check = mine ? companionTokenCheck(mine.token) : null;
      const h = await hello(acc ? companionAccountTag(acc, o.origin) : null, mine?.key ?? null, check);
      if (!h) return ok({ state: 'absent' } satisfies CompanionStatus);
      // a Companion answers, but not this site (a build without this origin): the browser's permission cannot help (C9)
      if (h.kind === 'refused') return ok({ state: 'refused' } satisfies CompanionStatus);
      const about = h.hello;
      const info = { version: about.version, api: about.api, ...(about.os ? { os: about.os } : {}) };
      if (h.kind === 'rekeyed') {
        // the Helper's key changed (D1): this pairing is void; the learner pairs again and compares the new fingerprint
        await forget();
        const fingerprint = companionKeyFingerprint(h.key);
        return ok({ state: 'rekeyed', ...info, ...(fingerprint ? { fingerprint } : {}) } satisfies CompanionStatus);
      }
      if (about.api !== COMPANION_API) return ok({ state: 'outdated', ...info });
      // the pairing ended in the Companion (its Devices list): forget the token here too
      if (mine && !about.paired) await forget();
      return ok({ state: mine && about.paired ? 'paired' : 'unpaired', ...info });
    },
    async pair(start) {
      const h = await hello(null, null);
      if (h?.kind !== 'hello') return err(new NoemaError('companion.absent', 'no Companion answers on this computer'));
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
        const fingerprint = companionKeyFingerprint(h.key);
        pairing = { pairingId: r.body['pairingId'], key: h.key };
        return ok({
          pairingId: r.body['pairingId'],
          ...(typeof expiresAt === 'number' ? { expiresAt } : {}),
          ...(fingerprint ? { fingerprint } : {}),
        });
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
      // the code goes only to the Companion whose key the page showed when the pairing started
      const key = pairing?.pairingId === pairingId ? pairing.key : null;
      if (!key) return err(new NoemaError('companion.pair_expired', 'this pairing did not start on this page'));
      const h = await hello(null, key);
      if (h?.kind !== 'hello') return err(new NoemaError('companion.absent', 'no Companion answers on this computer'));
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
      pairing = null;
      await o.secrets.put(name, JSON.stringify({ token: r.body['token'], pairedAt, key } satisfies Stored));
      const about = h.hello;
      return ok({ pairedAt, version: about.version, ...(about.os ? { os: about.os } : {}) } satisfies CompanionLink);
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

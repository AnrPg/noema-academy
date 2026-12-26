/**
 * The Companion in memory (src/ports/companion.ts, docs/adr/083): the reference adapter and the tests' stand-in.
 *
 * `memoryCompanionApp` is the Companion app itself, as its local API v1 behaves (src/contracts/companion.ts): pairing with a
 * 6-digit code (5 tries, 2 minutes), tokens kept as their SHA-256 only, grants per account, the programs it found, one probe
 * at a time per program, outputs over their cap refused, downloads whose sha256 differs leave nothing behind, and the events.
 * `handle` takes a request as the HTTP listener would hand it over (origin, Host, bearer token, JSON body) and answers a
 * status and a JSON body, so the same app stands behind the memory adapter (`memoryCompanion`, which calls it directly) and
 * behind the browser adapter's tests (src/adapters/testing/companion-server.ts, which serves it as fetch). Its `control`
 * is what the learner does in the Companion's own windows (read the code, answer a consent, unpair) and what a test changes
 * (programs, the probe's output, the clock, stopping it).
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import { sha256Hex } from '../../kernel/bytes.ts';
import {
  COMPANION_API,
  COMPANION_APP,
  COMPANION_LIM,
  COMPANION_PORTS,
  COMPANION_WIRE_ERRORS,
  LOCAL_PROBES,
  companionAccountTag,
  companionHostPort,
  companionOriginAllowed,
  companionWireError,
  localFileRequestProblem,
  localOpenRequestProblem,
  localProbeRequestProblem,
  pairFinishProblem,
  readEvents,
  readGrants,
  readHello,
  readPrograms,
  readWireError,
  type CompanionEvent,
  type CompanionGrant,
  type CompanionWireCode,
  type LocalOs,
  type LocalProbeRequest,
  type LocalProgram,
  type LocalProgramId,
} from '../../contracts/companion.ts';
import type { Companion, CompanionLink, CompanionStatus } from '../../ports/companion.ts';
import type { CompanionControl } from '../../ports/contract/companion.contract.ts';

export type { CompanionControl } from '../../ports/contract/companion.contract.ts';

/** one request as the Companion's HTTP listener sees it */
export interface CompanionRequest {
  readonly method: 'GET' | 'POST' | 'DELETE' | 'OPTIONS';
  readonly path: string;
  readonly query?: Readonly<Record<string, string>>;
  readonly origin: string | null;
  readonly host: string;
  readonly token?: string;
  readonly body?: unknown;
}
export interface CompanionResponse {
  readonly status: number;
  readonly body: unknown;
  readonly headers?: Readonly<Record<string, string>>;
}

export interface CompanionAppOptions {
  readonly now: () => number;
  /** the app's version (default 0.1.0) and API (default COMPANION_API) */
  readonly version?: string;
  readonly api?: number;
  readonly os?: LocalOs;
  /** the programs found (default: none) */
  readonly programs?: readonly LocalProgram[];
  /** the probe's output for a request (default: one line of {} with the request's nonce) */
  readonly probe?: (req: LocalProbeRequest) => string;
  /** the packs host's published blobs, by sha256 key: their content (what /v1/files downloads; a test may lie about it) */
  readonly blobs?: Readonly<Record<string, string>>;
  /** a debug build: a local test page's origin is taken too */
  readonly debug?: boolean;
  /** random bytes as hex (tokens, codes, pairing ids); default a counter (tests) */
  readonly random?: (bytes: number) => string;
}

export interface CompanionApp {
  handle(req: CompanionRequest): CompanionResponse;
  readonly control: CompanionControl;
}

interface Pairing {
  readonly origin: string;
  readonly code: string;
  readonly expires: number;
  tries: number;
}
interface PairedSite {
  readonly origin: string;
  readonly accountTag: string;
  readonly at: number;
}

const isObj = (v: unknown): v is Readonly<Record<string, unknown>> => v !== null && typeof v === 'object' && !Array.isArray(v);

export function memoryCompanionApp(o: CompanionAppOptions): CompanionApp {
  let n = 0;
  const random = o.random ?? ((bytes: number) => sha256Hex(`companion-${String(++n)}`).slice(0, bytes * 2));
  let running = true;
  let programs: LocalProgram[] = [...(o.programs ?? [])];
  let probe = o.probe ?? ((r: LocalProbeRequest) => `NOEMA-PROBE ${r.nonce} {}\n`);
  const pairings = new Map<string, Pairing>();
  /** token hash → the site and account */
  const sites = new Map<string, PairedSite>();
  /** account tag → its grants */
  const grants = new Map<string, CompanionGrant[]>();
  const files: Record<string, string> = {};
  const opened: string[] = [];
  const events: CompanionEvent[] = [];
  const busy = new Set<LocalProgramId>();
  /** the consents asked and not answered yet, oldest first: the asker's account, and what */
  const asked: { readonly tag: string; readonly about: 'addin' | 'grant'; readonly purpose?: string }[] = [];
  const pairsAt: number[] = [];

  type Without<T> = T extends unknown ? Omit<T, 'seq' | 'at'> : never;
  const push = (e: Without<CompanionEvent>): void => {
    events.push({ ...e, seq: events.length + 1, at: o.now() });
  };
  const fail = (code: CompanionWireCode, message: string, extra: Record<string, unknown> = {}): CompanionResponse => ({
    status: statusOf(code),
    body: { error: { code, message, ...extra } },
  });
  const okJ = (body: unknown): CompanionResponse => ({ status: 200, body });

  const handle = (req: CompanionRequest): CompanionResponse => {
    // a missing or foreign origin: 403 without CORS headers; a Host that is not loopback with our port: 421 (DNS rebinding)
    if (companionHostPort(req.host) === null) return fail('host', 'the Host is not this Companion');
    if (!req.origin || !companionOriginAllowed(req.origin, o.debug)) return fail('origin', 'this site is not one of the Companion’s');
    const origin = req.origin;
    if (req.method === 'OPTIONS') return { status: 204, body: null };
    const bodyText = req.body === undefined ? '' : JSON.stringify(req.body);
    if (bodyText.length > COMPANION_LIM.bodyBytes) return fail('too_large', 'the request is too large');
    const body = req.body;
    if (req.method === 'GET' && req.path === '/v1/hello') {
      const tag = req.query?.['accountTag'];
      const paired = !!tag && [...sites.values()].some(x => x.origin === origin && x.accountTag === tag);
      return okJ({ app: COMPANION_APP, api: o.api ?? COMPANION_API, version: o.version ?? '0.1.0', ...(o.os ? { os: o.os } : {}), paired });
    }
    if (req.method === 'POST' && req.path === '/v1/pair/start') {
      const now = o.now();
      while (pairsAt.length && (pairsAt[0] ?? 0) <= now - 3_600_000) pairsAt.shift();
      if (pairsAt.length >= COMPANION_LIM.pairsPerHour) return fail('rate', 'too many pairings this hour');
      pairsAt.push(now);
      const pairingId = random(16);
      const code = String(Number.parseInt(random(4), 16) % 1_000_000).padStart(6, '0');
      const expires = now + COMPANION_LIM.pairMs;
      pairings.set(pairingId, { origin, code, expires, tries: 0 });
      return okJ({ pairingId, expiresAt: expires });
    }
    if (req.method === 'POST' && req.path === '/v1/pair/finish') {
      const why = pairFinishProblem(body);
      if (why || !isObj(body)) return fail('bad_request', why ?? 'body');
      const p = pairings.get(String(body['pairingId']));
      if (!p || p.origin !== origin || p.expires <= o.now() || p.tries >= COMPANION_LIM.pairTries)
        return fail('pair_expired', 'this pairing is over: start again');
      if (body['code'] !== p.code) {
        p.tries++;
        const left = COMPANION_LIM.pairTries - p.tries;
        if (left <= 0) pairings.delete(String(body['pairingId']));
        return fail(left > 0 ? 'pair_code' : 'pair_expired', left > 0 ? 'a wrong code' : 'too many wrong codes: start again', { left });
      }
      pairings.delete(String(body['pairingId']));
      const token = toB64Url(random(COMPANION_LIM.tokenBytes));
      // one token per site and account: a new pairing replaces the old one
      for (const [h, x] of sites) if (x.origin === origin && x.accountTag === body['accountTag']) sites.delete(h);
      sites.set(sha256Hex(token), { origin, accountTag: String(body['accountTag']), at: o.now() });
      return okJ({ token });
    }
    // everything else needs this site's token
    const site = req.token ? sites.get(sha256Hex(req.token)) : undefined;
    if (!site || site.origin !== origin) return fail('unpaired', 'this site is not paired with the Companion');
    const tag = site.accountTag;
    if (req.method === 'DELETE' && req.path === '/v1/pair') {
      sites.delete(sha256Hex(req.token ?? ''));
      return okJ({});
    }
    if (req.method === 'GET' && req.path === '/v1/programs') return okJ(programs);
    if (req.method === 'POST' && req.path === '/v1/programs/fusion/addin') {
      const f = programs.find(p => p.id === 'fusion');
      if (!f?.found) return fail('program_missing', 'Fusion is not on this computer');
      if (f.bridge === 'installed' || f.bridge === 'connected') return okJ({ state: 'installed' });
      asked.push({ tag, about: 'addin' });
      return okJ({ state: 'pending' });
    }
    if (req.method === 'GET' && req.path === '/v1/grants') return okJ(grants.get(tag) ?? []);
    if (req.method === 'POST' && req.path === '/v1/grants') {
      const purpose = isObj(body) && typeof body['purpose'] === 'string' ? body['purpose'] : '';
      if (!purpose || purpose.length > COMPANION_LIM.purpose) return fail('bad_request', 'purpose');
      asked.push({ tag, about: 'grant', purpose });
      return okJ({ state: 'pending' });
    }
    if (req.method === 'POST' && req.path === '/v1/observe') {
      const why = localProbeRequestProblem(body);
      if (why) return fail('bad_request', why);
      const r = body as LocalProbeRequest;
      const prog = programs.find(p => p.id === r.program);
      if (!prog?.found) return fail('program_missing', `${r.program} is not on this computer`);
      if (r.program === 'fusion' && prog.bridge !== 'connected') return fail('bridge_missing', 'Fusion’s add-in is not connected');
      if (r.grant !== undefined && !(grants.get(tag) ?? []).some(g => g.id === r.grant))
        return fail('outside_grant', 'not a folder of yours');
      if (busy.has(r.program)) return fail('busy', 'a check of this program is running');
      busy.add(r.program);
      try {
        const line = probe(r);
        const cap = Object.values(LOCAL_PROBES).find(x => x.program === r.program)?.bytes ?? COMPANION_LIM.lineBytes;
        if (line.length > cap) return fail('too_large', 'the probe’s output is over its cap');
        return okJ({ line });
      } finally {
        busy.delete(r.program);
      }
    }
    if (req.method === 'POST' && req.path === '/v1/files') {
      const why = localFileRequestProblem(body);
      if (why || !isObj(body)) return fail('bad_request', why ?? 'body');
      if (!(grants.get(tag) ?? []).some(g => g.id === body['grant'])) return fail('outside_grant', 'not a folder of yours');
      const key = `${String(body['grant'])}/${String(body['folder'])}/${String(body['path'])}`;
      if (Object.prototype.hasOwnProperty.call(files, key) && body['replace'] !== true) return fail('exists', 'the file is there already');
      const content = o.blobs?.[String(body['sha256'])];
      // the download is checked before it is moved into place: a wrong sha256 or size leaves nothing behind
      if (content === undefined || sha256Hex(content) !== body['sha256'] || content.length !== body['bytes'])
        return fail('sha256', 'the download is not the published file');
      files[key] = body['sha256'];
      return okJ({});
    }
    if (req.method === 'POST' && req.path === '/v1/open') {
      const why = localOpenRequestProblem(body);
      if (why || !isObj(body)) return fail('bad_request', why ?? 'body');
      if (!(grants.get(tag) ?? []).some(g => g.id === body['grant'])) return fail('outside_grant', 'not a folder of yours');
      const key = `${String(body['grant'])}/${String(body['folder'])}/${String(body['path'])}`;
      if (!Object.prototype.hasOwnProperty.call(files, key)) return fail('bad_request', 'no such file in the task folder');
      opened.push(`${String(body['program'])}:${key}`);
      return okJ({});
    }
    if (req.method === 'GET' && req.path === '/v1/events') {
      const after = Number(req.query?.['after'] ?? '0');
      return okJ(events.filter(e => e.seq > after).slice(0, COMPANION_LIM.events));
    }
    return fail('bad_request', `no ${req.method} ${req.path}`);
  };

  const control: CompanionControl = {
    codeOf: id => pairings.get(id)?.code ?? null,
    answer(outcome, grant) {
      const a = asked.shift();
      if (!a) return;
      if (a.about === 'addin') {
        if (outcome === 'allowed') programs = programs.map(p => (p.id === 'fusion' ? { ...p, bridge: 'installed' as const } : p));
        push({ kind: 'consent', about: 'addin', outcome });
        return;
      }
      if (outcome === 'allowed' && grant) {
        const g: CompanionGrant = { id: `g${random(4)}`, purpose: grant.purpose ?? a.purpose ?? 'tasks', label: grant.label };
        grants.set(a.tag, [...(grants.get(a.tag) ?? []), g]);
        push({ kind: 'consent', about: 'grant', outcome, grant: g });
      } else push({ kind: 'consent', about: 'grant', outcome: 'denied' });
    },
    unpairAll() {
      sites.clear();
      push({ kind: 'unpaired' });
    },
    stop() {
      running = false;
    },
    start() {
      running = true;
    },
    setPrograms(p) {
      programs = [...p];
    },
    setBridge(state) {
      programs = programs.map(p => (p.id === 'fusion' ? { ...p, bridge: state } : p));
      push({ kind: 'bridge', program: 'fusion', state });
    },
    setProbe(p) {
      probe = p;
    },
    paired: () => sites.size,
    files: () => ({ ...files }),
    opened: () => [...opened],
    get running() {
      return running;
    },
  };
  return { handle, control };
}

const statusOf = (code: CompanionWireCode): number => COMPANION_WIRE_ERRORS[code];

/** hex → base64url (a token of 32 bytes is 43 characters) */
function toB64Url(hex: string): string {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let bits = 0,
    acc = 0,
    out = '';
  for (let i = 0; i < hex.length; i += 2) {
    acc = (acc << 8) | Number.parseInt(hex.slice(i, i + 2), 16);
    bits += 8;
    while (bits >= 6) {
      bits -= 6;
      out += A[(acc >> bits) & 63] ?? '';
    }
    acc &= (1 << bits) - 1;
  }
  if (bits > 0) out += A[(acc << (6 - bits)) & 63] ?? '';
  return out;
}

export interface MemoryCompanionOptions {
  readonly app: CompanionApp;
  /** the page's origin and its open account (the account tag is made from both) */
  readonly origin: string;
  readonly account: () => string | null;
  readonly now: () => number;
  /** the browser's loopback permission (default granted) */
  readonly permission?: () => 'granted' | 'prompt' | 'denied';
}

/** the page's side in memory: calls the app directly, as the browser adapter calls it over loopback HTTP, and keeps the
    token in memory (the browser keeps it in DeviceSecrets) */
export function memoryCompanion(o: MemoryCompanionOptions): Companion {
  const tokens = new Map<string, { token: string; at: number }>();
  const host = `127.0.0.1:${String(COMPANION_PORTS[0])}`;
  const tagOf = (account: string): string => companionAccountTag(account, o.origin);
  let asked = false;
  const call = (method: CompanionRequest['method'], path: string, body?: unknown, query?: Record<string, string>) => {
    if (!o.app.control.running) return { status: 0, body: null };
    const acc = o.account();
    const t = acc ? tokens.get(acc)?.token : undefined;
    // the app's answer goes through JSON, as it would over HTTP
    const r = o.app.handle({
      method,
      path,
      origin: o.origin,
      host,
      ...(t ? { token: t } : {}),
      ...(body !== undefined ? { body } : {}),
      ...(query ? { query } : {}),
    });
    return { status: r.status, body: JSON.parse(JSON.stringify(r.body ?? null)) as unknown };
  };
  const refusal = (r: { status: number; body: unknown }): NoemaError => {
    if (r.status === 0) return new NoemaError('companion.absent', 'no Companion answers on this computer');
    const w = readWireError(r.body);
    if (w?.code === 'unpaired') {
      const acc = o.account();
      if (acc) tokens.delete(acc);
    }
    return w ? companionWireError(w.code, w.left) : new NoemaError('dependency.unavailable', `the Companion answered ${String(r.status)}`);
  };
  async function paired<T>(f: () => T | NoemaError): AsyncResult<T> {
    await Promise.resolve();
    const acc = o.account();
    if (!acc) return err(new NoemaError('companion.unpaired', 'no account is open'));
    if (!tokens.has(acc)) return err(new NoemaError('companion.unpaired', 'this site is not paired with the Companion'));
    const v = f();
    return v instanceof NoemaError ? err(v) : ok(v);
  }
  return {
    async status(opts) {
      await Promise.resolve();
      const perm = o.permission?.() ?? 'granted';
      if (perm === 'denied') return ok({ state: 'blocked' } satisfies CompanionStatus);
      if (perm === 'prompt' && !opts?.ask && !asked) return ok({ state: 'unasked' } satisfies CompanionStatus);
      asked = true;
      const acc = o.account();
      const r = call('GET', '/v1/hello', undefined, acc ? { accountTag: tagOf(acc) } : {});
      const h = r.status === 200 ? readHello(r.body) : null;
      // 403: it answers but does not serve this site (C9): not the browser's permission
      if (!h) return ok({ state: r.status === 403 ? 'refused' : 'absent' } satisfies CompanionStatus);
      const about = { version: h.version, api: h.api, ...(h.os ? { os: h.os } : {}) };
      if (h.api !== COMPANION_API) return ok({ state: 'outdated', ...about });
      const mine = !!acc && tokens.has(acc);
      if (mine && !h.paired && acc) tokens.delete(acc);
      return ok({ state: mine && h.paired ? 'paired' : 'unpaired', ...about });
    },
    async pair(start) {
      await Promise.resolve();
      const r = call('POST', '/v1/pair/start', start.deviceLabel ? { deviceLabel: start.deviceLabel } : {});
      if (r.status !== 200 || !isObj(r.body) || typeof r.body['pairingId'] !== 'string') return err(refusal(r));
      const expiresAt = r.body['expiresAt'];
      return ok({ pairingId: r.body['pairingId'], ...(typeof expiresAt === 'number' ? { expiresAt } : {}) });
    },
    async confirm(pairingId, code) {
      await Promise.resolve();
      const acc = o.account();
      if (!acc) return err(new NoemaError('companion.unpaired', 'no account is open'));
      const r = call('POST', '/v1/pair/finish', { pairingId, code, accountTag: tagOf(acc) });
      if (r.status !== 200 || !isObj(r.body) || typeof r.body['token'] !== 'string') return err(refusal(r));
      const at = o.now();
      tokens.set(acc, { token: r.body['token'], at });
      const h = readHello(call('GET', '/v1/hello', undefined, { accountTag: tagOf(acc) }).body);
      return ok({ pairedAt: at, ...(h ? { version: h.version } : {}), ...(h?.os ? { os: h.os } : {}) } satisfies CompanionLink);
    },
    async unpair() {
      await Promise.resolve();
      const acc = o.account();
      if (acc && tokens.has(acc)) call('DELETE', '/v1/pair');
      if (acc) tokens.delete(acc);
      return ok(undefined);
    },
    programs: () =>
      paired(() => {
        const r = call('GET', '/v1/programs');
        return (r.status === 200 ? readPrograms(r.body) : null) ?? refusal(r);
      }),
    installBridge: () =>
      paired(() => {
        const r = call('POST', '/v1/programs/fusion/addin', {});
        const st = isObj(r.body) ? r.body['state'] : null;
        return r.status === 200 && (st === 'pending' || st === 'installed') ? st : refusal(r);
      }),
    grants: () =>
      paired(() => {
        const r = call('GET', '/v1/grants');
        return (r.status === 200 ? readGrants(r.body) : null) ?? refusal(r);
      }),
    requestGrant: (purpose, suggest) =>
      paired(() => {
        const r = call('POST', '/v1/grants', { purpose, ...(suggest ? { suggest } : {}) });
        return r.status === 200 ? ('pending' as const) : refusal(r);
      }),
    observe: req =>
      paired(() => {
        const r = call('POST', '/v1/observe', req);
        return r.status === 200 && isObj(r.body) && typeof r.body['line'] === 'string' ? r.body['line'] : refusal(r);
      }),
    fetchFile: req =>
      paired(() => {
        const r = call('POST', '/v1/files', req);
        return r.status === 200 ? undefined : refusal(r);
      }),
    open: req =>
      paired(() => {
        const r = call('POST', '/v1/open', req);
        return r.status === 200 ? undefined : refusal(r);
      }),
    events: after =>
      paired(() => {
        const r = call('GET', '/v1/events', undefined, { after: String(after) });
        return (r.status === 200 ? readEvents(r.body) : null) ?? refusal(r);
      }),
  };
}

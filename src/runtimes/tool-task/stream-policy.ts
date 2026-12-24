/* The stream's policy (docs/TOOL_TASKS.md §20, the owner's picks 4 B and 5 A of the server runner's mockups): which kind of
   stream a desktop task uses, and Test my connection.
     · auto (the default): Selkies (WebRTC) first; when it has not connected AND shown its first picture within
       STREAM_LIM.autoMs, or it fails before, KasmVNC (the screen then says "Switched to a compatible stream");
     · selkies or kasmvnc (Settings › Advanced): that kind only, given STREAM_LIM.connectMs.
   One attempt: a one-time ticket for the kind (code.stream_ticket), the ICE servers for Selkies (code.stream_ice), the client (loaded
   the first time), connect, then wait for the first picture under a timer. Timers come from the caller (a fake clock in the
   tests). Nothing here touches the page beyond the box the client draws in. */
import { STREAM_LIM, streamOrder, withTicket, type StreamKind, type StreamMode } from '../../contracts/streams.ts';
import { DESKTOP_LIM } from '../../contracts/desktops.ts';
import type { StreamClient, StreamGateway, StreamIce, StreamSession, StreamStats, StreamTicket } from '../../ports/stream.ts';
import type { AsyncResult } from '../../kernel/result.ts';

/** the timers the policy needs (a subset of the Clock port; the tests' manual clock) */
export interface PolicyTimers {
  setTimeout(f: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** why an attempt failed */
export type AttemptFail = 'ticket' | 'client' | 'failed' | 'timeout' | 'cancelled';

export type Attempt =
  | { readonly ok: true; readonly session: StreamSession; readonly ms: number; readonly ice?: StreamIce }
  | { readonly ok: false; readonly why: AttemptFail; readonly code?: string; readonly rule?: string };

export interface AttemptDeps {
  readonly gateway: StreamGateway;
  readonly client: (kind: StreamKind) => Promise<StreamClient>;
  readonly timers: PolicyTimers;
  readonly now: () => number;
  readonly box: HTMLElement;
  readonly viewOnly: boolean;
  readonly label: string;
  /** Selkies' ICE servers when the caller has them already (a renewal); else the attempt asks code.stream_ice */
  readonly ice?: StreamIce;
}

/** the soonest a renewal of the TURN credentials comes after they were given */
export const ICE_RENEW_MIN_MS = 3_000;
/** a renewal comes this long before the credentials expire (half their life when that is shorter). A fixed lead, not a
    fifth of the life (review 2 S7): credentials that outlive the desktop are then not renewed while it is open */
export const ICE_RENEW_LEAD_MS = 2 * 60_000;

/** how long from now to renew TURN credentials that expire at expiresAt (the server's epoch ms), review R4. The server mints
    them to outlive the desktop (its closesAt and DESKTOP_LIM.iceMarginMs), so this is the safety net of a stream that outlives
    them (a deployment that mints shorter ones, an API that is older). The browser's clock may not be the server's: the life is
    counted at most DESKTOP_LIM.iceMaxMs (the longest the server mints; the bundle and the API share the constant), and a life
    that looks negative is taken as that. */
export function iceRenewInMs(expiresAt: number, now: number, maxMs: number = DESKTOP_LIM.iceMaxMs): number {
  const seen = expiresAt - now;
  const life = seen > 0 ? Math.min(seen, maxMs) : maxMs;
  return Math.max(ICE_RENEW_MIN_MS, life - Math.min(ICE_RENEW_LEAD_MS, life / 2));
}

/** a cancellable run */
export interface Run<T> {
  readonly done: Promise<T>;
  cancel(): void;
}

/** one kind, once: ticket → (ICE) → client → connected and first picture within ms */
export function attempt(
  d: AttemptDeps,
  kind: StreamKind,
  ticket: () => AsyncResult<StreamTicket>,
  ms: number,
  isCancelled: () => boolean,
  onConnected?: () => void,
): Promise<Attempt> {
  const t0 = d.now();
  return new Promise<Attempt>(resolve => {
    let settled = false;
    // read through a function: the flag changes in callbacks while the steps below wait
    const over = (): boolean => settled;
    let session: StreamSession | null = null;
    let timer: unknown = null;
    const finish = (a: Attempt): void => {
      if (settled) return;
      settled = true;
      if (timer !== null) d.timers.clearTimeout(timer);
      if (!a.ok) session?.close();
      resolve(a);
    };
    // the whole attempt (ticket, ICE, loading the client, connecting, the first picture) is under one timer
    timer = d.timers.setTimeout(() => {
      finish({ ok: false, why: 'timeout' });
    }, ms);
    void (async () => {
      const tk = await ticket();
      if (over()) return;
      if (isCancelled()) {
        finish({ ok: false, why: 'cancelled' });
        return;
      }
      if (!tk.ok) {
        const rule = tk.error.params['rule'];
        finish({ ok: false, why: 'ticket', code: tk.error.code, ...(typeof rule === 'string' ? { rule } : {}) });
        return;
      }
      let ice: StreamIce = { iceServers: [] };
      if (kind === 'selkies') {
        if (d.ice) ice = d.ice;
        else {
          const r = await d.gateway.ice();
          if (over()) return;
          // no ICE servers: host candidates only (a network without NAT, the tests)
          if (r.ok) ice = r.value;
        }
      }
      let client: StreamClient;
      try {
        client = await d.client(kind);
      } catch {
        finish({ ok: false, why: 'client' });
        return;
      }
      if (over()) return;
      if (isCancelled()) {
        finish({ ok: false, why: 'cancelled' });
        return;
      }
      const s = client.connect(d.box, {
        url: withTicket(tk.value.url, tk.value.ticket),
        iceServers: ice.iceServers,
        ...(ice.iceTransportPolicy ? { iceTransportPolicy: ice.iceTransportPolicy } : {}),
        viewOnly: d.viewOnly,
        label: d.label,
      });
      session = s;
      s.onConnected(() => onConnected?.());
      s.onFirstFrame(() => {
        finish({ ok: true, session: s, ms: d.now() - t0, ...(kind === 'selkies' ? { ice } : {}) });
      });
      s.onEnd(() => {
        finish({ ok: false, why: 'failed' });
      });
    })().catch(() => {
      finish({ ok: false, why: 'failed' });
    });
  });
}

export type PolicyEvent =
  /** trying a kind; fallback: an earlier kind failed */
  { readonly k: 'trying'; readonly kind: StreamKind; readonly fallback: boolean } | { readonly k: 'connected'; readonly kind: StreamKind };

export type Outcome =
  | {
      readonly ok: true;
      readonly session: StreamSession;
      readonly kind: StreamKind;
      readonly fellBack: boolean;
      /** Selkies: the ICE servers it connected with (their expiresAt says when to renew them) */
      readonly ice?: StreamIce;
    }
  | {
      readonly ok: false;
      /** none: the setting's kind is not offered; else the last attempt's */
      readonly why: AttemptFail | 'none';
      readonly code?: string;
      readonly tried: readonly StreamKind[];
    };

export interface ConnectDeps extends AttemptDeps {
  readonly mode: StreamMode;
  readonly workspaceId: string;
  /** the kinds the workspace offers */
  readonly offered: readonly StreamKind[];
  readonly autoMs?: number;
  readonly connectMs?: number;
  readonly on?: (e: PolicyEvent) => void;
}

/** connects the workspace's stream by the learner's setting */
export function connectStream(d: ConnectDeps): Run<Outcome> {
  let cancelled = false;
  // read through a function: cancel() sets it while the attempts wait
  const isCancelled = (): boolean => cancelled;
  const order = streamOrder(d.mode, d.offered);
  const done = (async (): Promise<Outcome> => {
    if (!order.length) return { ok: false, why: 'none', tried: [] };
    const tried: StreamKind[] = [];
    let fail: { readonly why: AttemptFail; readonly code?: string } = { why: 'failed' };
    for (const [i, kind] of order.entries()) {
      if (isCancelled()) return { ok: false, why: 'cancelled', tried };
      tried.push(kind);
      d.on?.({ k: 'trying', kind, fallback: i > 0 });
      // auto with another kind still to try: Selkies gets autoMs; the last (or a forced) kind gets connectMs
      const ms = d.mode === 'auto' && i < order.length - 1 ? (d.autoMs ?? STREAM_LIM.autoMs) : (d.connectMs ?? STREAM_LIM.connectMs);
      const a = await attempt(
        d,
        kind,
        () => d.gateway.ticket(d.workspaceId, kind),
        ms,
        isCancelled,
        () => {
          d.on?.({ k: 'connected', kind });
        },
      );
      if (a.ok) {
        if (isCancelled()) {
          a.session.close();
          return { ok: false, why: 'cancelled', tried };
        }
        return { ok: true, session: a.session, kind, fellBack: i > 0, ...(a.ice ? { ice: a.ice } : {}) };
      }
      fail = a.code ? { why: a.why, code: a.code } : { why: a.why };
      if (a.why === 'cancelled') break;
    }
    return { ok: false, ...fail, tried };
  })();
  return {
    done,
    cancel: () => {
      cancelled = true;
    },
  };
}

/** what Test my connection found for one kind */
export type TestResult =
  | { readonly ok: true; readonly delayMs: number | null; readonly ms: number }
  /** rule: the API's reason for a refusal (workspace.desktops: this server opens no desktops; review 2 S11) */
  | { readonly ok: false; readonly why: AttemptFail; readonly rule?: string };

export interface ConnectionTest {
  readonly selkies: TestResult;
  readonly kasmvnc: TestResult;
  /** what Auto will use on this network (null: neither works) */
  readonly auto: StreamKind | null;
}

/** Test my connection: a short test stream of each kind (the gateway's test(), else nothing works), one after the other, in
    a box out of sight; each is closed after its delay is read */
export function testConnection(d: AttemptDeps & { readonly testMs?: number }): Run<ConnectionTest> {
  let cancelled = false;
  const isCancelled = (): boolean => cancelled;
  const one = async (kind: StreamKind): Promise<TestResult> => {
    const test = d.gateway.test?.bind(d.gateway);
    if (!test) return { ok: false, why: 'ticket' };
    const a = await attempt(d, kind, () => test(kind), d.testMs ?? STREAM_LIM.testMs, isCancelled);
    if (!a.ok) return a.rule ? { ok: false, why: a.why, rule: a.rule } : { ok: false, why: a.why };
    // the delay unread: the stream still worked
    const unread: StreamStats = { delayMs: null, fps: null };
    const st = await Promise.resolve()
      .then(() => a.session.stats())
      .catch(() => unread);
    a.session.close();
    return { ok: true, delayMs: st.delayMs, ms: a.ms };
  };
  const done = (async (): Promise<ConnectionTest> => {
    const selkies = await one('selkies');
    const kasmvnc = isCancelled() ? ({ ok: false, why: 'cancelled' } as const) : await one('kasmvnc');
    return { selkies, kasmvnc, auto: selkies.ok ? 'selkies' : kasmvnc.ok ? 'kasmvnc' : null };
  })();
  return {
    done,
    cancel: () => {
      cancelled = true;
    },
  };
}

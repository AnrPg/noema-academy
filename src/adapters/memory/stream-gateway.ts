/**
 * The tests' StreamGateway and StreamClients (src/ports/stream.ts): a desktop workspace in memory that offers the kinds it is
 * given, hands out tickets, and fake clients whose behaviour each test picks (connect and draw after some ms, fail, never
 * answer). Timers come from the caller, so a manual clock drives them.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, OK_VOID } from '../../kernel/result.ts';
import type { StreamKind } from '../../contracts/streams.ts';
import type { OpenDesktop, StreamClient, StreamEnd, StreamGateway, StreamSession, StreamStats } from '../../ports/stream.ts';

export interface MemoryStreamGateway extends StreamGateway {
  readonly calls: { readonly op: string; readonly input: unknown }[];
  /** the workspaces closed */
  readonly closed: Set<string>;
}

export function memoryStreamGateway(
  o: {
    readonly streams?: readonly StreamKind[];
    readonly ice?: readonly RTCIceServer[];
    /** the ICE servers' credentials expire then (epoch ms) */
    readonly iceExpiresAt?: number;
    /** the kinds whose ticket is refused (the code of the error) */
    readonly refuse?: Partial<Record<StreamKind, string>>;
    /** offer test() (Test my connection) */
    readonly test?: boolean;
  } = {},
): MemoryStreamGateway {
  const calls: { op: string; input: unknown }[] = [];
  const closed = new Set<string>();
  let n = 0;
  const g: MemoryStreamGateway = {
    calls,
    closed,
    open(input: OpenDesktop) {
      calls.push({ op: 'open', input });
      if (input.workspaceId && closed.has(input.workspaceId))
        return Promise.resolve(err(new NoemaError('workspace.closed', 'This workspace has closed.')));
      const id = input.workspaceId ?? `dk${String(++n).padStart(18, '0')}`;
      return Promise.resolve(ok({ workspaceId: id, streams: o.streams ?? ['selkies', 'kasmvnc'], reused: !!input.workspaceId }));
    },
    ticket(workspaceId, purpose) {
      calls.push({ op: 'ticket', input: { workspaceId, purpose } });
      const code = o.refuse?.[purpose];
      if (code) return Promise.resolve(err(new NoemaError(code as 'runner.unavailable', 'refused')));
      return Promise.resolve(ok({ url: `wss://stream.test/${purpose}/${workspaceId}`, ticket: `t-${String(calls.length)}` }));
    },
    ice(workspaceId?: string) {
      calls.push({ op: 'ice', input: workspaceId ? { workspaceId } : {} });
      return Promise.resolve(ok({ iceServers: o.ice ?? [], ...(o.iceExpiresAt !== undefined ? { expiresAt: o.iceExpiresAt } : {}) }));
    },
    close(workspaceId) {
      calls.push({ op: 'close', input: { workspaceId } });
      closed.add(workspaceId);
      return Promise.resolve(OK_VOID);
    },
    ...(o.test === false
      ? {}
      : {
          test(purpose: StreamKind) {
            calls.push({ op: 'test', input: { purpose } });
            const code = o.refuse?.[purpose];
            if (code) return Promise.resolve(err(new NoemaError(code as 'runner.unavailable', 'refused')));
            return Promise.resolve(ok({ url: `wss://stream.test/${purpose}/test`, ticket: 'test' }));
          },
        }),
  };
  return g;
}

/** what a fake client does once connect is called */
export type FakeBehaviour =
  | { readonly k: 'works'; readonly connectMs: number; readonly frameMs: number; readonly stats?: StreamStats }
  | { readonly k: 'fails'; readonly afterMs: number }
  | { readonly k: 'silent' };

export interface FakeStreamClient extends StreamClient {
  readonly urls: string[];
  readonly sessions: (StreamSession & { readonly closed: boolean; readonly viewOnly: boolean; end(why: StreamEnd): void })[];
}

export function fakeStreamClient(
  kind: StreamKind,
  behaviour: FakeBehaviour,
  timers: { setTimeout(f: () => void, ms: number): unknown },
): FakeStreamClient {
  const urls: string[] = [];
  const sessions: FakeStreamClient['sessions'] = [];
  return {
    kind,
    urls,
    sessions,
    connect(box, o) {
      urls.push(o.url);
      const conn: (() => void)[] = [];
      const frame: (() => void)[] = [];
      const ends: ((w: StreamEnd) => void)[] = [];
      let closed = false;
      let viewOnly = o.viewOnly;
      let ended = false;
      const end = (w: StreamEnd): void => {
        if (ended || closed) return;
        ended = true;
        for (const l of ends) l(w);
      };
      const el = box.ownerDocument.createElement('div');
      el.className = `fake-stream ${kind}`;
      box.append(el);
      if (behaviour.k === 'works') {
        timers.setTimeout(() => {
          if (!closed) for (const l of conn) l();
        }, behaviour.connectMs);
        timers.setTimeout(() => {
          if (!closed) for (const l of frame) l();
        }, behaviour.frameMs);
      } else if (behaviour.k === 'fails')
        timers.setTimeout(() => {
          end('failed');
        }, behaviour.afterMs);
      const s = {
        kind,
        get closed() {
          return closed;
        },
        get viewOnly() {
          return viewOnly;
        },
        end,
        onConnected: (l: () => void) => {
          conn.push(l);
        },
        onFirstFrame: (l: () => void) => {
          frame.push(l);
        },
        onEnd: (l: (w: StreamEnd) => void) => {
          ends.push(l);
        },
        stats: () =>
          Promise.resolve(behaviour.k === 'works' ? (behaviour.stats ?? { delayMs: 30, fps: 60 }) : { delayMs: null, fps: null }),
        setViewOnly: (on: boolean) => {
          viewOnly = on;
        },
        focus: () => undefined,
        close: () => {
          closed = true;
          el.remove();
        },
      };
      sessions.push(s);
      return s;
    },
  };
}

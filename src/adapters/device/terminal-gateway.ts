/**
 * The device's TerminalGateway (src/ports/terminal.ts; docs/adr/072 "Phase 4b"): code.open_workspace and
 * code.close_workspace through our API's operations transport, and the terminal's WebSocket at the API's address (http → ws,
 * https → wss) with the one-time ticket the open answered. Binary frames are the shell's bytes both ways; text frames are the
 * small JSON messages (resize, stay; state, closed). Used by build/tools.js (src/composition/tools-piece.ts).
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, OK_VOID } from '../../kernel/result.ts';
import type { TerminalServerMessage } from '../../contracts/workspaces.ts';
import type { OpenedWorkspace, TerminalGateway, TerminalSocket } from '../../ports/terminal.ts';

/** what of the operations' transport this needs */
export interface OpsCall {
  call<T>(operation: string, input: unknown): Promise<T>;
}

/** the WebSocket of the page (or the tests' fake) */
export type MakeSocket = (url: string) => WebSocket;

const asError = (e: unknown): NoemaError =>
  e instanceof NoemaError
    ? e
    : new NoemaError('dependency.unavailable', e instanceof Error ? e.message : 'no connection', { retryable: true });

/** the WebSocket's address: the API's origin and base, its scheme ws(s), the answer's path and the first size */
export function terminalUrl(apiUrl: string, path: string, size: { readonly cols: number; readonly rows: number }): string {
  const base = new URL(apiUrl);
  const u = new URL(base.pathname.replace(/\/+$/, '') + path, base);
  u.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
  u.searchParams.set('cols', String(size.cols));
  u.searchParams.set('rows', String(size.rows));
  return u.toString();
}

const isServerMessage = (v: unknown): v is TerminalServerMessage =>
  !!v && typeof v === 'object' && ((v as { t?: unknown }).t === 'state' || (v as { t?: unknown }).t === 'closed');

/** the published pack of the open course, or null (a local pack): code.open_workspace names it, so the server opens the task
    as its published pack says (review R7) */
export type PublishedPack = () => { readonly publisher: string; readonly subject: string } | null;
const PUBLISHER_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SUBJECT_RE = /^[a-z0-9][a-z0-9-]{1,60}$/;
/** the pack's fields of code.open_workspace's input, when the open course is a well-formed published one */
export const packOf = (published: PublishedPack | undefined): { publisher?: string; subject?: string } => {
  const p = published?.() ?? null;
  return p && PUBLISHER_RE.test(p.publisher) && SUBJECT_RE.test(p.subject) ? { publisher: p.publisher, subject: p.subject } : {};
};

export function deviceTerminals(o: {
  readonly api: () => OpsCall | null;
  readonly apiUrl: () => string | null;
  readonly socket?: MakeSocket;
  readonly published?: PublishedPack;
}): TerminalGateway {
  const make: MakeSocket = o.socket ?? (url => new WebSocket(url));
  const noApi = (): NoemaError =>
    // a workspace's words (err.runner.unavailable with language 'workspace'), not a language's (review R20)
    new NoemaError('runner.unavailable', 'Workspaces run on our code server, which cannot be reached right now. Try again in a moment.', {
      params: { language: 'workspace' },
    });
  return {
    async open(input) {
      const api = o.api();
      if (!api) return err(noApi());
      try {
        return ok(
          await api.call<OpenedWorkspace>('code.open_workspace', {
            activityId: input.activityId,
            ...packOf(o.published),
            image: input.image,
            files: Object.entries(input.files).map(([path, text]) => ({ path, text })),
            ...(input.cwd ? { cwd: input.cwd } : {}),
            ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
          }),
        );
      } catch (e) {
        return err(asError(e));
      }
    },
    async close(workspaceId) {
      const api = o.api();
      if (!api) return err(noApi());
      try {
        await api.call('code.close_workspace', { workspaceId });
        return OK_VOID;
      } catch (e) {
        return err(asError(e));
      }
    },
    connect(path, size): TerminalSocket {
      const apiUrl = o.apiUrl();
      const opens: (() => void)[] = [];
      const outs: ((b: Uint8Array) => void)[] = [];
      const msgs: ((m: TerminalServerMessage) => void)[] = [];
      const closes: ((code: number) => void)[] = [];
      let ended = false;
      const end = (code: number): void => {
        if (ended) return;
        ended = true;
        for (const l of closes) l(code);
      };
      let ws: WebSocket | null = null;
      try {
        if (!apiUrl) throw new Error('no API');
        ws = make(terminalUrl(apiUrl, path, size));
        ws.binaryType = 'arraybuffer';
      } catch {
        queueMicrotask(() => {
          end(1006);
        });
      }
      const enc = new TextEncoder();
      ws?.addEventListener('open', () => {
        for (const l of opens) l();
      });
      ws?.addEventListener('message', (e: MessageEvent<unknown>) => {
        if (typeof e.data === 'string') {
          let m: unknown = null;
          try {
            m = JSON.parse(e.data);
          } catch {
            return;
          }
          if (isServerMessage(m)) for (const l of msgs) l(m);
        } else if (e.data instanceof ArrayBuffer) {
          const b = new Uint8Array(e.data);
          for (const l of outs) l(b);
        }
      });
      ws?.addEventListener('close', (e: CloseEvent) => {
        end(e.code);
      });
      ws?.addEventListener('error', () => {
        end(1006);
      });
      const open = (): boolean => !!ws && ws.readyState === 1;
      return {
        input: text => {
          if (open()) ws?.send(enc.encode(text));
        },
        send: m => {
          if (open()) ws?.send(JSON.stringify(m));
        },
        onOpen: l => {
          opens.push(l);
        },
        onOutput: l => {
          outs.push(l);
        },
        onMessage: l => {
          msgs.push(l);
        },
        onClose: l => {
          closes.push(l);
        },
        close: () => {
          ended = true;
          ws?.close(1000);
        },
      };
    },
  };
}

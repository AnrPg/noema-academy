/**
 * The device's StreamGateway (src/ports/stream.ts; docs/TOOL_TASKS.md §20): a desktop workspace's operations through our
 * API's operations transport (src/contracts/operations/catalog/workspace.ts; the names in STREAM_OPS):
 *   · code.open_workspace {kind: 'desktop', activityId, image, files, cwd?, workspaceId?} → {workspaceId, streams}
 *   · code.stream_ticket {workspaceId, purpose: 'selkies' | 'kasmvnc'} → {path, ticket} (path on the API, with the ticket)
 *   · code.stream_ice {} → {iceServers, iceTransportPolicy}
 *   · code.close_workspace {workspaceId}
 *   · code.stream_test {purpose} → {path, ticket} (Test my connection: a small test desktop, no task)
 * Used by build/tools.js (src/composition/tools-piece.ts).
 */
import { NoemaError } from '../kernel/errors.ts';
import { err, ok, OK_VOID } from '../kernel/result.ts';
import { STREAM_KINDS, type StreamKind } from '../contracts/streams.ts';
import type { StreamGateway, StreamTicket } from '../ports/stream.ts';
import type { OpsCall } from './terminal-gateway.ts';

export const STREAM_OPS = Object.freeze({
  open: 'code.open_workspace',
  ticket: 'code.stream_ticket',
  ice: 'code.stream_ice',
  close: 'code.close_workspace',
  test: 'code.stream_test',
});

const asError = (e: unknown): NoemaError =>
  e instanceof NoemaError
    ? e
    : new NoemaError('dependency.unavailable', e instanceof Error ? e.message : 'no connection', { retryable: true });

/** a ticket's address: as given when it is ws(s)://…, else a path on the API (its scheme made ws or wss) */
export function streamUrl(apiUrl: string | null, url: string): string {
  if (/^wss?:\/\//.test(url)) return url;
  if (!apiUrl) throw new Error('no API');
  const base = new URL(apiUrl);
  const u = new URL(url.startsWith('/') ? base.pathname.replace(/\/+$/, '') + url : url, base);
  u.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
  return u.toString();
}

const ticketOf = (apiUrl: string | null, v: unknown): StreamTicket => {
  const o = (v ?? {}) as { url?: unknown; path?: unknown; ticket?: unknown };
  const url = typeof o.url === 'string' ? o.url : typeof o.path === 'string' ? o.path : '';
  if (!url) throw new NoemaError('dependency.unavailable', 'the ticket came without an address');
  return { url: streamUrl(apiUrl, url), ticket: typeof o.ticket === 'string' ? o.ticket : '' };
};

export function deviceStreams(o: { readonly api: () => OpsCall | null; readonly apiUrl: () => string | null }): StreamGateway {
  const noApi = (): NoemaError =>
    new NoemaError('runner.unavailable', 'Programs run on our server, which cannot be reached from here.', {
      params: { language: 'desktop' },
    });
  const call = async <T>(op: string, input: unknown): Promise<T> => {
    const api = o.api();
    if (!api) throw noApi();
    return api.call<T>(op, input);
  };
  return {
    async open(input) {
      try {
        const v = await call<{ workspaceId?: string; workspace?: { id?: string }; streams?: unknown; reused?: boolean }>(STREAM_OPS.open, {
          kind: 'desktop',
          activityId: input.activityId,
          image: input.image,
          files: Object.entries(input.files).map(([path, text]) => ({ path, text })),
          ...(input.cwd ? { cwd: input.cwd } : {}),
          ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
        });
        const id = v.workspaceId ?? v.workspace?.id;
        if (!id) return err(new NoemaError('dependency.unavailable', 'the workspace came without an id'));
        const streams = Array.isArray(v.streams) ? STREAM_KINDS.filter(k => (v.streams as unknown[]).includes(k)) : [...STREAM_KINDS];
        return ok({ workspaceId: id, streams, ...(v.reused !== undefined ? { reused: v.reused } : {}) });
      } catch (e) {
        return err(asError(e));
      }
    },
    async ticket(workspaceId, purpose: StreamKind) {
      try {
        return ok(ticketOf(o.apiUrl(), await call(STREAM_OPS.ticket, { workspaceId, purpose })));
      } catch (e) {
        return err(asError(e));
      }
    },
    async ice() {
      try {
        const v = await call<{ iceServers?: unknown; iceTransportPolicy?: unknown }>(STREAM_OPS.ice, {});
        const servers = Array.isArray(v.iceServers) ? (v.iceServers as RTCIceServer[]) : [];
        const policy = v.iceTransportPolicy === 'relay' || v.iceTransportPolicy === 'all' ? v.iceTransportPolicy : null;
        return ok({ iceServers: servers, ...(policy ? { iceTransportPolicy: policy } : {}) });
      } catch (e) {
        return err(asError(e));
      }
    },
    async close(workspaceId) {
      try {
        await call(STREAM_OPS.close, { workspaceId });
        return OK_VOID;
      } catch (e) {
        return err(asError(e));
      }
    },
    async test(purpose) {
      try {
        return ok(ticketOf(o.apiUrl(), await call(STREAM_OPS.test, { purpose })));
      } catch (e) {
        return err(asError(e));
      }
    },
  };
}

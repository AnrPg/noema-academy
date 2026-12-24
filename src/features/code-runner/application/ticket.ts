/**
 * The terminal's one-time ticket (docs/adr/072 "Phase 4b"): a browser cannot put a token on a WebSocket, so the operation
 * code.open_workspace gives a ticket the WebSocket carries in its address instead. It is
 *
 *   v1.<base64url {o: owner, w: workspace, e: expiry ms, n: nonce, p: purpose}>.<hex HMAC-SHA256>
 *
 * The purpose (phase 4c) is what it opens: the terminal (also a ticket without p, as phase 4b made them) or one stream of a
 * desktop (selkies, kasmvnc); a ticket is taken only for its own purpose, so a terminal's ticket opens no stream and the
 * reverse.
 *
 * signed with a key derived from NOEMA_RUNNER_SECRET ("noema-terminal-ticket"), good 30 s, bound to the person (their owner
 * key, a sha256 of their id: the address never holds the id) and to one workspace, and taken once: each API keeps the
 * tickets it has taken until they expire. Several API replicas share the key, not that memory, so on two replicas a ticket
 * could be taken twice within its 30 s, by its own person for their own workspace.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { fromBase64, hmacSha256Hex, toBase64, utf8Bytes, utf8Text } from '../../../kernel/bytes.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import { OWNER_RE, WORKSPACE_ID_RE, WORKSPACE_LIM } from '../../../contracts/workspaces.ts';
import { TICKET_PURPOSES, type TicketPurpose } from '../../../contracts/desktops.ts';

export interface TicketClaims {
  readonly owner: string;
  readonly workspace: string;
  /** default terminal */
  readonly purpose?: TicketPurpose;
}
export interface Tickets {
  issue(claims: TicketClaims): { readonly ticket: string; readonly expiresAt: number };
  /** the ticket's claims, once, when it is for `purpose` (default terminal); a second time, another purpose, a stale,
      forged or malformed ticket: workspace.ticket */
  take(ticket: string, purpose?: TicketPurpose): Result<TicketClaims & { readonly purpose: TicketPurpose }>;
}

const b64url = (b: Uint8Array): string => toBase64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s: string): Uint8Array | null =>
  fromBase64(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
const same = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};
export const TICKET_RE = /^v1\.[A-Za-z0-9_-]{20,400}\.[0-9a-f]{64}$/;

export function createTickets(o: {
  readonly secret: string;
  readonly now: () => number;
  readonly nonce: () => string;
  readonly ttlMs?: number;
}): Tickets {
  const key = hmacSha256Hex(o.secret, 'noema-terminal-ticket');
  const ttl = o.ttlMs ?? WORKSPACE_LIM.ticketMs;
  const taken = new Map<string, number>();
  const refused = (why: string): NoemaError =>
    new NoemaError('workspace.ticket', `terminal ticket: ${why}`, { params: { why }, status: 401 });
  return {
    issue(c) {
      const expiresAt = o.now() + ttl;
      const p = c.purpose && c.purpose !== 'terminal' ? { p: c.purpose } : {};
      const body = b64url(utf8Bytes(JSON.stringify({ o: c.owner, w: c.workspace, e: expiresAt, n: o.nonce(), ...p })));
      return { ticket: `v1.${body}.${hmacSha256Hex(key, body)}`, expiresAt };
    },
    take(ticket, purpose = 'terminal') {
      if (!TICKET_RE.test(ticket)) return err(refused('malformed'));
      const [, body = '', mac = ''] = ticket.split('.');
      if (!same(hmacSha256Hex(key, body), mac)) return err(refused('bad signature'));
      const raw = unb64url(body);
      let c: { o?: unknown; w?: unknown; e?: unknown; p?: unknown } = {};
      try {
        c = raw ? (JSON.parse(utf8Text(raw)) as typeof c) : {};
      } catch {
        return err(refused('malformed'));
      }
      const now = o.now();
      if (typeof c.e !== 'number' || c.e <= now) return err(refused('expired'));
      if (typeof c.o !== 'string' || !OWNER_RE.test(c.o) || typeof c.w !== 'string' || !WORKSPACE_ID_RE.test(c.w))
        return err(refused('malformed'));
      const p = c.p === undefined ? 'terminal' : c.p;
      if (!(TICKET_PURPOSES as readonly unknown[]).includes(p)) return err(refused('malformed'));
      // checked before it is taken: a ticket shown for another purpose stays good for its own
      if (p !== purpose) return err(refused('purpose'));
      for (const [k, at] of taken) if (at <= now) taken.delete(k);
      if (taken.has(mac)) return err(refused('used'));
      if (taken.size > 100_000) taken.delete(taken.keys().next().value ?? '');
      taken.set(mac, c.e);
      return ok({ owner: c.o, workspace: c.w, purpose: p as TicketPurpose });
    },
  };
}

export { ownerKey } from '../../../contracts/workspaces.ts';

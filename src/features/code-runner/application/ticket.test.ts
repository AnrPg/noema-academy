/// <reference types="node" />
/** The terminal's one-time ticket (docs/adr/072 "Phase 4b"): its claims back once, then refused; refused when stale,
    forged, made with another key or malformed. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTickets, TICKET_RE } from './ticket.ts';
import { ownerKey } from '../../../contracts/workspaces.ts';

const KEY = 'test-only-ticket-key-'.padEnd(40, 'k');
const claims = { owner: ownerKey('maria'), workspace: 'k3j9x0q2m8w1v7c5b4n6' };

test('a ticket: its claims, once; a second take is refused (used)', () => {
  let n = 0;
  const t = createTickets({ secret: KEY, now: () => 1_000_000, nonce: () => `nonce-${String(++n)}` });
  const a = t.issue(claims);
  assert.match(a.ticket, TICKET_RE);
  assert.equal(a.expiresAt, 1_030_000);
  const first = t.take(a.ticket);
  assert.ok(first.ok);
  assert.deepEqual(first.value, { ...claims, purpose: 'terminal' });
  const second = t.take(a.ticket);
  assert.ok(!second.ok && second.error.code === 'workspace.ticket' && second.error.params['why'] === 'used');
  assert.notEqual(t.issue(claims).ticket, a.ticket, 'every ticket is new');
});

test('refused: past its 30 s, another key, a changed claim, nonsense', () => {
  let now = 1_000_000;
  const t = createTickets({ secret: KEY, now: () => now, nonce: () => 'n1' });
  const a = t.issue(claims);
  now += 30_001;
  const late = t.take(a.ticket);
  assert.ok(!late.ok && late.error.params['why'] === 'expired');
  now = 1_000_000;
  const other = createTickets({ secret: KEY.replace('t', 'x'), now: () => now, nonce: () => 'n2' }).issue(claims);
  const forged = t.take(other.ticket);
  assert.ok(!forged.ok && forged.error.params['why'] === 'bad signature');
  const [v, body, sig] = t.issue(claims).ticket.split('.');
  const changed = Buffer.from(
    JSON.stringify({ ...JSON.parse(Buffer.from(body ?? '', 'base64url').toString()), w: 'zzzzzzzzzzzzzzzzzzzz' }),
  ).toString('base64url');
  const swapped = t.take(`${v ?? ''}.${changed}.${sig ?? ''}`);
  assert.ok(!swapped.ok && swapped.error.params['why'] === 'bad signature');
  for (const junk of ['', 'v1', 'v1..', 'v2.abc.def', 'x'.repeat(5000)]) {
    const r = t.take(junk);
    assert.ok(!r.ok && r.error.code === 'workspace.ticket', junk.slice(0, 20));
  }
});

test('a purpose (phase 4c): a stream’s ticket opens that stream only; a terminal’s opens no stream; a 4b ticket is a terminal’s', () => {
  let n = 0;
  const t = createTickets({ secret: KEY, now: () => 1_000_000, nonce: () => `nonce-${String(++n)}` });
  const vnc = t.issue({ ...claims, purpose: 'kasmvnc' });
  const wrong = t.take(vnc.ticket, 'selkies');
  assert.ok(!wrong.ok && wrong.error.code === 'workspace.ticket' && wrong.error.params['why'] === 'purpose');
  const asTerminal = t.take(vnc.ticket);
  assert.ok(!asTerminal.ok && asTerminal.error.params['why'] === 'purpose', 'not a terminal’s');
  const right = t.take(vnc.ticket, 'kasmvnc');
  assert.ok(right.ok, 'refused for another purpose, it is still good for its own');
  assert.deepEqual(right.value, { ...claims, purpose: 'kasmvnc' });
  assert.ok(!t.take(vnc.ticket, 'kasmvnc').ok, 'once');
  const term = t.issue(claims);
  assert.ok(!t.take(term.ticket, 'selkies').ok, 'a terminal’s ticket opens no stream');
  assert.ok(t.take(term.ticket, 'terminal').ok);
  const sel = t.issue({ ...claims, purpose: 'selkies' });
  assert.ok(t.take(sel.ticket, 'selkies').ok);
});

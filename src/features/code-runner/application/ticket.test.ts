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
  assert.deepEqual(first.value, claims);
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

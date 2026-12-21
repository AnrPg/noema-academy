import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bulletList, foldIssues, issueReport, refusal, warningReport } from './issues.ts';

test('every issue is listed: no cap, however many', () => {
  const ws = Array.from(
    { length: 250 },
    (_, i) => `ch${String(1 + (i % 5)).padStart(2, '0')}: [rule.${String(i)}] distinct warning ${String(i)}`,
  );
  const r = warningReport(ws);
  for (const w of ws) assert.ok(r.includes(w.slice(6)), w);
  assert.ok(r.startsWith('\n⚠️ 250 warning(s):'));
  assert.ok(!/more|not shown/.test(r));
  const es = Array.from({ length: 300 }, (_, i) => `ch01: [x.${String(i)}] e${String(i)}`);
  const f = refusal(es);
  for (const e of es) assert.ok(f.includes(e.slice(6)), e);
  assert.equal(warningReport([]), '');
});

test('the same issue on many exercises is one line with every id; nothing is lost', () => {
  const out = foldIssues([
    'ch03-e004: [leak.length] the key is the longest option',
    'ch03-e009: [leak.length] the key is the longest option',
    'ch03: [fit.declared] mcq is used but not in fits.types',
    'ch03: [fit.declared] mcq is used but not in fits.types',
    'ch03-e011: [why] no explanation',
  ]);
  assert.deepEqual(out, [
    '◇: [leak.length] the key is the longest option — ◇ = ch03-e004, ch03-e009',
    'ch03: [fit.declared] mcq is used but not in fits.types (×2)',
    'ch03-e011: [why] no explanation',
  ]);
  assert.equal(bulletList(['a', 'b']), '\n- a\n- b');
});

test('a limit is only what the caller asks for', () => {
  const es = ['ch01: a', 'ch01: b', 'ch01: c'];
  assert.ok(issueReport(es, [], { warnings: false, limit: 2 }).includes('not shown (limit 2)'));
  assert.ok(issueReport(es, [], { warnings: false }).includes('- c'));
});

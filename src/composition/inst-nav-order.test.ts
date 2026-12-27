/**
 * Phase-4 review S3-27: every nav entry of the institutions area has its own order, so a section's sub-tabs never depend on
 * the order the modules happen to load in (Work: Assignments, Exams, then the homework load).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INST_MODULES } from './inst-screens.ts';

test('no two nav entries share an order', () => {
  const seen = new Map<number, string>();
  for (const s of INST_MODULES.flat()) {
    if (!s.nav) continue;
    const other = seen.get(s.nav.order);
    assert.equal(other, undefined, `${s.id} and ${other ?? ''} share the order ${String(s.nav.order)}`);
    seen.set(s.nav.order, s.id);
  }
  const at = (id: string): number => INST_MODULES.flat().find(s => s.id === id)?.nav?.order ?? NaN;
  assert.ok(at('assign.classes') < at('exam.list') && at('exam.list') < at('load.week'), 'Work: assignments, exams, then the load');
});

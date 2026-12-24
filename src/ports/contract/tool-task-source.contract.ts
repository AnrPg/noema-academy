/// <reference types="node" />
/**
 * The ToolTaskSource contract (src/ports/tool.ts, docs/adr/057 "Assertions from the published pack"): what every source of
 * published tool tasks must do. `make(packs)` gives a source holding these public packs (publisher/subject → the pack's JSON).
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ToolTaskSource } from '../tool.ts';

const PUBLISHER = '0f8fad5b-d9cb-469f-a165-70867728950e';
const PACK = {
  id: 'data-eng',
  activities: [
    { id: 'quiz-1', runtime: 'quiz@1' },
    {
      id: 'orders-table',
      runtime: 'tool-task@1',
      tool: 'databricks@1',
      checks: [{ id: 'table', path: 'unity.catalogs[name=main]', op: 'exists' }],
      pass: 1,
      queries: [{ id: 'n', sql: 'SELECT count(*) AS n FROM main.default.orders' }],
    },
  ],
};

export function toolTaskSourceContract(name: string, make: (packs: Readonly<Record<string, unknown>>) => ToolTaskSource): void {
  describe(`ToolTaskSource contract: ${name}`, () => {
    test('a published tool task: its tool, checks, pass and queries, and the hash of the pack', async () => {
      const s = make({ [`${PUBLISHER}/data-eng`]: PACK });
      const r = await s.find({ publisher: PUBLISHER, subject: 'data-eng', activityId: 'orders-table' });
      assert.ok(r.ok && r.value);
      assert.equal(r.value.tool, 'databricks@1');
      assert.deepEqual(r.value.assertions, PACK.activities[1]?.checks);
      assert.equal(r.value.pass, 1);
      assert.deepEqual(r.value.queries, [{ id: 'n', sql: 'SELECT count(*) AS n FROM main.default.orders' }]);
      assert.match(r.value.packSha256, /^[0-9a-f]{64}$/);
    });
    test('no pack, no such activity, an activity that is not a tool task, a bad reference: null', async () => {
      const s = make({ [`${PUBLISHER}/data-eng`]: PACK });
      for (const ref of [
        { publisher: PUBLISHER, subject: 'other', activityId: 'orders-table' },
        { publisher: PUBLISHER, subject: 'data-eng', activityId: 'nope' },
        { publisher: PUBLISHER, subject: 'data-eng', activityId: 'quiz-1' },
        { publisher: '../../etc', subject: 'data-eng', activityId: 'orders-table' },
      ]) {
        const r = await s.find(ref);
        assert.ok(r.ok && r.value === null, JSON.stringify(ref));
      }
    });
  });
}

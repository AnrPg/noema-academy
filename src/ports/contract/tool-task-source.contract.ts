/// <reference types="node" />
/**
 * The ToolTaskSource contract (src/ports/tool.ts, docs/adr/057 "Assertions from the published pack"): what every source of
 * published tool tasks must do. `make(packs)` gives a source holding these public packs (publisher/subject → the pack's JSON).
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ToolTaskSource } from '../tool.ts';

const PUBLISHER = '0f8fad5b-d9cb-469f-a165-70867728950e';
/** a pack as tools/noema_lib.py builds it: `activities` is the registry {format, items, parts?} (review T2), each tool task its
    activities.json entry with task.json merged in */
const PACK = {
  id: 'data-eng',
  v: 3,
  version: '1.4.0',
  activities: {
    format: 'noema.activities/v1',
    items: [
      { id: 'quiz-1', runtime: 'quiz@1', strings: {} },
      {
        id: 'orders-table',
        runtime: 'tool-task@1',
        entry: 'activities/orders-table/task.json',
        tool: 'databricks@1',
        environments: ['free-account'],
        goal: 'goal',
        steps: [
          { id: 'make', text: 's1', hints: ['h1', 'h2'], checks: ['table'] },
          { id: 'fill', text: 's2', hints: ['h3'], checks: ['table'] },
        ],
        checks: [{ id: 'table', path: 'unity.catalogs[name=main]', op: 'exists' }],
        pass: 1,
        queries: [{ id: 'n', sql: 'SELECT count(*) AS n FROM main.default.orders' }],
        strings: {},
        sha256: '0'.repeat(64),
      },
      {
        id: 'git-first-commit',
        runtime: 'tool-task@1',
        tool: 'terminal@1',
        environments: ['workspace'],
        goal: 'goal',
        steps: [{ id: 'commit', text: 's1', hints: [], checks: ['clean'] }],
        checks: [{ id: 'clean', path: 'git.repos[path=notes].clean', op: 'equals', value: true }],
        workspace: { image: 'workspace', files: { 'notes/a.md': '# a\n' }, cwd: 'notes' },
        strings: {},
      },
      {
        id: 'blender-first-mug',
        runtime: 'tool-task@1',
        tool: 'blender@1',
        environments: ['workspace'],
        goal: 'goal',
        steps: [{ id: 'save', text: 's1', hints: [], checks: ['mug'] }],
        checks: [{ id: 'mug', path: 'blender.files[path=mug.blend].objects[name=Mug]', op: 'exists' }],
        workspace: {
          image: 'blender',
          blobs: { 'start.blend': { sha256: 'a'.repeat(64), bytes: 1234 }, 'bad.blend': { sha256: 'nope', bytes: 1 } },
          open: 'start.blend',
          probe: { targets: ['mug.blend', 7], queries: [{ id: 'x' }] },
        },
        strings: {},
      },
    ],
  },
};
const CHECKS = PACK.activities.items[1]?.checks;

export function toolTaskSourceContract(name: string, make: (packs: Readonly<Record<string, unknown>>) => ToolTaskSource): void {
  describe(`ToolTaskSource contract: ${name}`, () => {
    test('a published tool task: its tool, checks, pass and queries, and the hash of the pack', async () => {
      const s = make({ [`${PUBLISHER}/data-eng`]: PACK });
      const r = await s.find({ publisher: PUBLISHER, subject: 'data-eng', activityId: 'orders-table' });
      assert.ok(r.ok && r.value);
      assert.equal(r.value.tool, 'databricks@1');
      assert.deepEqual(r.value.assertions, CHECKS);
      assert.equal(r.value.pass, 1);
      assert.equal(r.value.hints, 3, 'the hints of every step, the most a learner can have used');
      assert.deepEqual(r.value.queries, [{ id: 'n', sql: 'SELECT count(*) AS n FROM main.default.orders' }]);
      assert.match(r.value.packSha256, /^[0-9a-f]{64}$/);
      assert.equal(r.value.packVersion, '1.4.0', 'the pack’s own version, which the device compares with its copy’s (U6)');
    });
    test('a workspace task: the image, files and folder its pack names (review R7: the server opens these)', async () => {
      const s = make({ [`${PUBLISHER}/data-eng`]: PACK });
      const r = await s.find({ publisher: PUBLISHER, subject: 'data-eng', activityId: 'git-first-commit' });
      assert.ok(r.ok && r.value);
      assert.equal(r.value.tool, 'terminal@1');
      assert.deepEqual(r.value.workspace, { image: 'workspace', files: { 'notes/a.md': '# a\n' }, cwd: 'notes' });
      const other = await s.find({ publisher: PUBLISHER, subject: 'data-eng', activityId: 'orders-table' });
      assert.ok(other.ok && other.value);
      assert.equal(other.value.workspace, undefined, 'a task of another tool names no workspace');
    });
    test('a desktop task of phase 5: its blobs (well formed ones), the file it opens, its probe targets', async () => {
      const s = make({ [`${PUBLISHER}/data-eng`]: PACK });
      const r = await s.find({ publisher: PUBLISHER, subject: 'data-eng', activityId: 'blender-first-mug' });
      assert.ok(r.ok && r.value);
      assert.deepEqual(r.value.workspace, {
        image: 'blender',
        blobs: { 'start.blend': { sha256: 'a'.repeat(64), bytes: 1234 } },
        open: 'start.blend',
        probe: { targets: ['mug.blend'] },
      });
    });
    test('an older pack whose activities are a plain list is read too', async () => {
      const s = make({ [`${PUBLISHER}/old`]: { id: 'old', activities: PACK.activities.items } });
      const r = await s.find({ publisher: PUBLISHER, subject: 'old', activityId: 'orders-table' });
      assert.ok(r.ok && r.value);
      assert.deepEqual(r.value.assertions, CHECKS);
      assert.equal(r.value.packVersion, undefined, 'a pack without a version has none');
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

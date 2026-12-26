/** toolBlobs: a pack's tool tasks' starting files, from workspace.blobs and from local.blobs of a task on the learner's own
    computer (environment companion, docs/adr/084), each sha256 once. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toolBlobs, type PackLike } from './files.ts';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);

test('toolBlobs: workspace.blobs and local.blobs, each sha256 once', () => {
  const pack = {
    subject: { id: 's' },
    activities: {
      items: [
        {
          id: 'mug',
          runtime: 'tool-task@1',
          workspace: { blobs: { 'mug.blend': { sha256: A, bytes: 3 } } },
          local: { blobs: { 'mug.blend': { sha256: A, bytes: 3 } } },
        },
        { id: 'only-local', runtime: 'tool-task@1', local: { blobs: { 'cup.blend': { sha256: B, bytes: 5 } } } },
      ],
    },
  } as unknown as PackLike;
  assert.deepEqual(
    toolBlobs(pack).map(b => [b.activityId, b.entry, b.sha256]),
    [
      ['mug', 'activities/mug/files/mug.blend', A],
      ['only-local', 'activities/only-local/files/cup.blend', B],
    ],
  );
});

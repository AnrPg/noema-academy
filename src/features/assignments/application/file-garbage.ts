/**
 * The worker's sweep of the file store (plan A1-ASG, part 2, docs/adr/036): files whose parts are gone (an erasure, the
 * retention sweep, a submission removed) are removed from the store, a batch at a time, and only then struck off. A
 * failed removal leaves them listed for the next pass.
 */
import { SUBMISSIONS_BUCKET } from '../../../contracts/submissions.ts';
import type { FileStore } from '../../../ports/files.ts';
import type { FileGarbage } from '../../../ports/submissions.ts';

export async function collectFiles(d: { garbage: FileGarbage; files: FileStore }, limit = 100): Promise<number> {
  const batch = await d.garbage.take(limit);
  if (!batch.length) return 0;
  await d.files.remove(
    SUBMISSIONS_BUCKET,
    batch.map(g => g.path),
  );
  await d.garbage.done(batch.map(g => g.id));
  return batch.length;
}

/**
 * A refusal of the Kubernetes API because the namespace's ResourceQuota is used up (review R13): 403 Forbidden with the
 * message `pods "…" is forbidden: exceeded quota: noema, requested: …, used: …, limited: …`. The runner then is busy (the
 * cluster has no room for one more sandbox now), not broken: runner.busy, retryable, as when its own slots are full, and
 * never the API's text (it names the namespace, the quota and its numbers).
 */
import { NoemaError } from '../../kernel/errors.ts';

/** does this answer of the Kubernetes API say the namespace's quota is used up? */
export const quotaExceeded = (status: number, message: string): boolean => status === 403 && /\bexceeded quota\b/i.test(message);

/** the error of a step the quota refused */
export const quotaBusy = (step: string): NoemaError =>
  new NoemaError('runner.busy', 'the cluster has no room for another sandbox right now: try again in a moment', {
    retryable: true,
    params: { step, reason: 'quota' },
  });

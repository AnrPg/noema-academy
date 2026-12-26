/**
 * The app's learning events as xAPI statements (plan S1-LRS, docs/adr/097): one mapping, used by the worker's send queue
 * and open to the xAPI export of S1-REP (integ.export_xapi), so both say the same thing the same way. Pure.
 *
 *  · The actor is an account of the school's homePage: a pseudonym (an HMAC of the learner's id under the school's key, made
 *    by the caller) or the learner's id in the school's roster; never a name or an e-mail address.
 *  · The verb comes from the kind (LRS_VERBS), the object is the assignment, lesson or grade entry as an activity of the
 *    school's homePage, grouped under the class; a score as `scaled` (0..1); the time is when it happened.
 */
import { endpointProblem } from '../../../../contracts/webhooks.ts';
import {
  LRS_ACTIVITY_TYPES,
  LRS_LIMITS,
  LRS_MAX_ATTEMPTS,
  LRS_RETRY_MS,
  LRS_VERBS,
  type LrsStatement,
  type XapiStatement,
} from '../../../../contracts/lrs.ts';

/** The activity id of an object of the school (its homePage, the kind, the id). */
export const activityId = (homePage: string, kind: string, id: string): string =>
  `${homePage.replace(/\/+$/, '')}/activities/${kind}/${encodeURIComponent(id)}`;

/** One statement of the queue as xAPI, with its actor's account name. */
export function statementOf(
  s: Pick<LrsStatement, 'id' | 'kind' | 'object' | 'objectId' | 'classId' | 'score' | 'occurredAt'>,
  homePage: string,
  actorName: string,
): XapiStatement {
  const verb = LRS_VERBS[s.kind];
  return {
    id: s.id,
    actor: { objectType: 'Agent', account: { homePage, name: actorName } },
    verb: { id: verb.id, display: { 'en-US': verb.display } },
    object: {
      objectType: 'Activity',
      id: activityId(homePage, s.object, s.objectId),
      definition: { type: LRS_ACTIVITY_TYPES[s.object] },
    },
    ...(s.score !== null ? { result: { score: { scaled: Math.max(0, Math.min(1, s.score / 10_000)) } } } : {}),
    context: {
      platform: 'Noema Academy',
      ...(s.classId !== null
        ? {
            contextActivities: {
              grouping: [
                {
                  objectType: 'Activity' as const,
                  id: activityId(homePage, 'class', s.classId),
                  definition: { type: LRS_ACTIVITY_TYPES.class },
                },
              ],
            },
          }
        : {}),
    },
    timestamp: new Date(s.occurredAt).toISOString(),
  };
}

/** Why an LRS's address is refused (null: it may be used): https, a public name, no credentials in it. */
export function lrsEndpointProblem(raw: string): 'endpoint' | null {
  if (raw.length > LRS_LIMITS.maxEndpoint) return 'endpoint';
  return endpointProblem(raw) ? 'endpoint' : null;
}

/** A homePage: an https address without credentials (it names the school, it is never fetched). */
export function homePageProblem(raw: string): 'home_page' | null {
  if (raw.length > LRS_LIMITS.maxHomePage) return 'home_page';
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.') ? null : 'home_page';
  } catch {
    return 'home_page';
  }
}

/**
 * What becomes of a try, from the LRS's answer: sent (2xx), again later (408, 429, 5xx, no answer) while tries are left,
 * else failed for good (any other answer: the statements or the credentials are wrong, trying again changes nothing).
 */
export function outcomeOf(
  answer: { readonly status: number } | { readonly error: string },
  attempts: number,
  at: number,
): {
  readonly status: 'sent' | 'pending' | 'failed';
  readonly retry: number | null;
  readonly http: number | null;
  readonly error: string | null;
} {
  const http = 'status' in answer ? answer.status : null;
  if (http !== null && http >= 200 && http < 300) return { status: 'sent', retry: null, http, error: null };
  const error = 'error' in answer ? answer.error : `http_${String(http)}`;
  const again = 'error' in answer ? answer.error !== 'private_address' : http === 408 || http === 429 || (http ?? 0) >= 500;
  if (again && attempts < LRS_MAX_ATTEMPTS) {
    const wait = LRS_RETRY_MS[attempts - 1] ?? LRS_RETRY_MS[LRS_RETRY_MS.length - 1] ?? 60_000;
    return { status: 'pending', retry: at + wait, http, error };
  }
  return { status: 'failed', retry: null, http, error };
}

/** The first characters of a key, to recognise it on the screen (never the secret). */
export const keyHint = (key: string): string => (key.length <= 4 ? '…' : `${key.slice(0, 4)}…`);

/* Tutor mode's rows in the learner's noema_kv (docs/TUTOR_MODE.md §4), remote-only (NoemaCloud, src/composition/cloud.ts never mirrors a:tutor:*):
     a:tutor:profile          the answers of the opening questionnaire (reused as the defaults of the next session)
     a:tutor:last             the id of the newest session (resume without an id)
     a:tutor:s:<session>      the session: plan, mastery, misconceptions, open exercises, counters
     a:tutor:x:<session>:<n>  the exercises of turn n WITH their hidden model solutions and rubrics
   The session row is changed only by compare-and-swap (kv.swap), so two calls never lose each other's turn; a turn sent twice
   (a retry after a timeout) is recognised by its hash and answered again without being applied twice. */
import type { KvStore } from './kv.ts';
import { isProfile, isSession, type Exercise, type TutorProfile, type TutorSession } from './tutor.ts';
import { jitter, parseJson, sha256Hex } from '../util.ts';

export const PROFILE_KEY = 'a:tutor:profile';
export const LAST_KEY = 'a:tutor:last';
export const sessionKey = (id: string): string => `a:tutor:s:${id}`;
export const exercisesKey = (id: string, turn: number): string => `a:tutor:x:${id}:${String(turn)}`;
export const SESSION_ID_RE = /^t[a-z0-9]{6,24}$/;

export type StoredSession = TutorSession & { lastTurn?: { hash: string; reply: string } };

export const newSessionId = (now = Date.now()): string => 't' + now.toString(36) + Math.random().toString(36).slice(2, 7);

export async function getProfile(kv: KvStore): Promise<TutorProfile | null> {
  const p = await kv.get<unknown>(PROFILE_KEY, null);
  return isProfile(p) ? p : null;
}
export const putProfile = (kv: KvStore, p: TutorProfile): Promise<void> => kv.put(PROFILE_KEY, p);

export async function getSession(kv: KvStore, id: string): Promise<StoredSession | null> {
  const s = await kv.get<unknown>(sessionKey(id), null);
  return isSession(s) ? s : null;
}
/** The session by id, or the newest one when id is empty. */
export async function findSession(kv: KvStore, id: string): Promise<StoredSession | null> {
  const sid = id || (await kv.get<string>(LAST_KEY, ''));
  return sid && SESSION_ID_RE.test(sid) ? getSession(kv, sid) : null;
}
export async function listSessions(kv: KvStore): Promise<StoredSession[]> {
  const rows = await kv.rows('a:tutor:s:');
  return rows
    .map(r => parseJson(r.value))
    .filter(isSession)
    .map(s => s as StoredSession)
    .sort((a, b) => b.updated.localeCompare(a.updated));
}
export async function createSession(kv: KvStore, s: TutorSession): Promise<void> {
  await kv.put(sessionKey(s.id), s);
  await kv.put(LAST_KEY, s.id);
}

/** Change a session with a compare-and-swap, retried on a clash. fn → the new session, or a string: the refusal (nothing written).
    → the written session, or the refusal. */
export async function changeSession(
  kv: KvStore,
  id: string,
  fn: (s: StoredSession) => StoredSession | string,
): Promise<{ session: StoredSession } | { refused: string }> {
  for (let i = 0; i < 5; i++) {
    const row = await kv.row(sessionKey(id));
    const cur = row ? parseJson(row.value) : null;
    if (!row || !isSession(cur)) return { refused: `no tutor session "${id}" in this account (noema_tutor_session action list)` };
    const next = fn(cur);
    if (typeof next === 'string') return { refused: next };
    if (await kv.swap(sessionKey(id), row.updated_at, JSON.stringify(next))) return { session: next };
    await jitter(120, 300);
  }
  return { refused: 'the session is being changed by another call right now — call again' };
}

export const putExercises = (kv: KvStore, id: string, turn: number, ex: Exercise[]): Promise<void> => kv.put(exercisesKey(id, turn), ex);
export async function getExercises(kv: KvStore, id: string, turns: number[]): Promise<Exercise[]> {
  const out: Exercise[] = [];
  for (const t of [...new Set(turns)]) {
    const v = await kv.get<unknown>(exercisesKey(id, t), []);
    if (Array.isArray(v)) out.push(...(v as Exercise[]));
  }
  return out;
}

export const turnHash = (args: unknown): Promise<string> => sha256Hex(JSON.stringify(args));

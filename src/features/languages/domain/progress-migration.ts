/**
 * The one-time migration of a language course's progress from its KV records (noema1:<account>:s:lang:<course>:<record>,
 * written by the course runtime's save() (formerly engine/lang/00_base.js, now src/adapters/lang-legacy/base-learner.ts) through langcore toKV) into the learning log. Pure: the application reads the
 * records and records what this returns.
 *
 * Every record becomes one event that carries it as it was (lang.imported; settings and prefs a setting.changed of the
 * course), so the fold (progress.ts) gives back exactly the records it was given: nothing is lost. Ids are hashes of what
 * the event says, so a second run — or the same record seen again — adds nothing, and a record that changed (another
 * device still on an older app) adds one import that the fold merges as the old sync did. The old keys are left in place
 * as a backup (the application never deletes them).
 */
import { contentId, makeEvent, type EventDraft } from '../../study/domain/events/index.ts';
import { courseSubject, isObj, settingChanges } from './progress.ts';

/** A record's key after `s:lang:<course>:` → what it is. */
export type RecordKind =
  | { readonly kind: 'setting'; readonly key: 'settings' | 'prefs' }
  | { readonly kind: 'node' | 'fn'; readonly lang: string; readonly key: string }
  | { readonly kind: 'script'; readonly lang: string };

export function recordKind(k: string): RecordKind | null {
  if (k === 'settings' || k === 'prefs') return { kind: 'setting', key: k };
  let m = /^lang:([^:]+):(node|fn):(.+)$/.exec(k);
  if (m?.[1] !== undefined && m[3] !== undefined) return { kind: m[2] === 'fn' ? 'fn' : 'node', lang: m[1], key: m[3] };
  m = /^lang:([^:]+):script$/.exec(k);
  if (m?.[1] !== undefined) return { kind: 'script', lang: m[1] };
  return null;
}

/** The course and record of a full KV key (noema1:<account>:s:lang:<course>:<record>) after the account's prefix. */
export function splitKey(rest: string): { course: string; record: string } | null {
  const m = /^s:lang:(.+?):(settings|prefs|lang:.+)$/.exec(rest);
  return m?.[1] !== undefined && m[2] !== undefined ? { course: m[1], record: m[2] } : null;
}

export interface MigrationPlan {
  /** The events to record, each with its content id (origin migration). */
  readonly drafts: EventDraft[];
  /** What each draft carries (same index): the record's item (setting:<key> for settings and prefs), its value, and whether it
      is recorded as the learner's own (newer than their last change on the log). */
  readonly carries: Array<{ readonly item: string; readonly value: unknown; readonly own: boolean }>;
  /** Records that are not progress of the course (kept only in the KV). */
  readonly unknown: string[];
  /** Records that could not be made into an event (their text stays in the KV). */
  readonly skipped: string[];
}

const PROBE = { id: 'probe-00000000', hlc: '000000000000000-00000-probe', day: '2000-01-01', device: 'probe', account: 'probe' };

/** A course's stored records ([key after `s:lang:<course>:`, parsed value]) → the events that carry them. A settings or
    prefs record is an import (origin migration), which the fold keeps under what the log holds (P1-R1-06). When
    `newer(key)` — it was written after the learner last set them on the log (the caller knows the rows' times) — it is
    also the learner's own: the fields in which it differs from `current(key)` (what the log holds now) are recorded as
    the learner's changes (origin app, one per field as the app records them, P1-R2-02), so they win, and the import
    beside them lets a later run know the record (P1-R2-03). */
export function languageMigration(
  account: string,
  course: string,
  records: ReadonlyArray<readonly [string, unknown]>,
  o: { readonly newer?: (key: 'settings' | 'prefs') => boolean; readonly current?: (key: 'settings' | 'prefs') => unknown } = {},
): MigrationPlan {
  const plan: MigrationPlan = { drafts: [], carries: [], unknown: [], skipped: [] };
  const subject = courseSubject(course);
  const add = (d: EventDraft, where: string, item: string, value: unknown): void => {
    // checked here, one by one: a record the contract refuses stays in the KV, the others still move
    if (makeEvent(d, PROBE).ok) {
      plan.drafts.push(d);
      plan.carries.push({ item, value, own: d.origin !== 'migration' });
    } else plan.skipped.push(where);
  };
  for (const [k, value] of records) {
    const r = recordKind(k);
    if (!r) {
      plan.unknown.push(k);
      continue;
    }
    if (r.kind === 'setting') {
      if (value === undefined || value === null) continue;
      const id = contentId('lmig', [account, course, 'setting', r.key, value]);
      add({ type: 'setting.changed', subject, data: { key: r.key, value }, id, origin: 'migration' }, k, 'setting:' + r.key, value);
      if (o.newer?.(r.key))
        for (const data of settingChanges(r.key, o.current?.(r.key), value)) {
          const own = contentId('lmig', [account, course, 'setting', r.key, value, 'own', data.key]);
          add({ type: 'setting.changed', subject, data, id: own, origin: 'app' }, k, 'setting:' + r.key, value);
        }
      continue;
    }
    if (!isObj(value)) {
      plan.skipped.push(k);
      continue;
    }
    const key = r.kind === 'script' ? 'script' : r.key;
    const data = { lang: r.lang, record: r.kind, key, value };
    const id = contentId('lmig', [account, course, r.lang, r.kind, key, value]);
    const item = `${r.lang}:${r.kind}:${key}`;
    add({ type: 'lang.imported', subject, item, data, id, origin: 'migration' }, k, item, value);
  }
  return plan;
}

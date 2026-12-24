/**
 * The results inbox: study results that other apps append (e.g. Meletee). Other apps never write a learner's progress:
 * they append rows to noema_kv, key a:inbox:<app>:<id>, value (schema noema.results/v1)
 *   { schema, app, subject, at, items: [{ kind: 'section'|'chapter'|'exercise'|'card', id, event?, ok?, grade?, rating?, date?, at }] }
 * The open subject records its own rows as events of the learning log (origin "inbox"), pushes, then deletes them — the same
 * pattern as the Claude app's a:curin: answers (engine/curjobs.js). Rows of other subjects wait until that subject is
 * opened. Applying is idempotent: each item's event id is made from the row's key and the item's place, so a row read
 * twice (a failed delete, two open tabs, two devices) counts once. Malformed items are skipped. Pure.
 */
import type { LocalDay } from '../../../kernel/day.ts';

/* storage keys and a format name, not words */
export const INBOX_PREFIX = 'a:inbox:';
export const RESULTS_SCHEMA = 'noema.results/v1';

/** an event to record (the learning log's draft) */
export interface InboxDraft {
  readonly subject: string;
  readonly item: string;
  readonly origin: 'inbox';
  readonly id: string;
  readonly day: LocalDay;
  readonly type: 'section.read' | 'answer.given' | 'card.reviewed' | 'external.studied';
  readonly data: Readonly<Record<string, unknown>>;
}

/** what the open subject knows, and the log's rules the drafts need */
export interface InboxContext {
  readonly subject: string;
  readonly account: string;
  readonly hasSection: (id: string) => boolean;
  readonly hasChapter: (id: string) => boolean;
  readonly hasExercise: (id: string) => boolean;
  /** a card key as the decks use it */
  readonly hasCard: (key: string) => boolean;
  /** an event id made from its parts (the log's contentId) */
  readonly idFor: (prefix: string, parts: readonly string[]) => string;
  /** the learner's local day of a moment (epoch ms) */
  readonly dayOf: (ms: number) => LocalDay;
  /** a card's grade 0/1/2 → the FSRS rating */
  readonly cardRating: (grade: number) => unknown;
  /** now (epoch ms): an item without a time */
  readonly now: number;
}

type Rec = Readonly<Record<string, unknown>>;
const rec = (x: unknown): Rec | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Rec) : null);
const time = (x: unknown): number => (typeof x === 'string' ? Date.parse(x) || 0 : 0);

/** One parsed row (its key: `key`) → the events it stands for (drafts with their own ids; nothing recorded yet). */
export function inboxDrafts(key: string, row: Rec, ctx: InboxContext): InboxDraft[] {
  const out: InboxDraft[] = [];
  const app = typeof row.app === 'string' && /^[a-z0-9_-]{1,32}$/i.test(row.app) ? row.app : 'app';
  (Array.isArray(row.items) ? (row.items as unknown[]) : []).forEach((x, i) => {
    const it = rec(x);
    if (!it || typeof it.id !== 'string') return;
    const id = it.id;
    const at = time(it.at) || time(row.at) || ctx.now;
    const base = {
      subject: ctx.subject,
      item: id,
      origin: 'inbox' as const,
      id: ctx.idFor('inbox', [ctx.account, key, String(i)]),
      day: ctx.dayOf(at),
    };
    if (it.kind === 'section' && it.event === 'studied' && ctx.hasSection(id)) out.push({ ...base, type: 'section.read', data: {} });
    else if (it.kind === 'exercise' && typeof it.ok === 'boolean' && ctx.hasExercise(id))
      out.push({ ...base, type: 'answer.given', data: { ok: it.ok } });
    else if (it.kind === 'card' && (it.grade === 0 || it.grade === 1 || it.grade === 2) && ctx.hasCard(id))
      out.push({ ...base, type: 'card.reviewed', data: { rating: ctx.cardRating(it.grade) } }); // due counted from the item's day
    else if ((it.event === 'review' || it.event === 'studied') && (it.kind === 'chapter' ? ctx.hasChapter(id) : ctx.hasSection(id))) {
      // what noema-academy has no field for (a chapter studied elsewhere, a spaced review and its rating): kept for display
      const data: Record<string, unknown> = { app, kind: it.kind === 'chapter' ? 'chapter' : 'section', event: it.event };
      if (typeof it.rating === 'string') data.rating = it.rating.slice(0, 20);
      if (typeof it.date === 'string') data.date = it.date.slice(0, 10);
      out.push({ ...base, type: 'external.studied', data });
    }
  });
  return out;
}

/** The inbox's rows → this subject's drafts and the keys to delete once they are stored. An unreadable row is deleted (it
    can never be applied); a row of another format (a newer app?) or of another subject stays. */
export function readInbox(
  rows: readonly { readonly key: string; readonly value: string }[],
  ctx: InboxContext,
): { drafts: InboxDraft[]; done: string[] } {
  const done: string[] = [],
    drafts: InboxDraft[] = [];
  for (const r of [...rows].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))) {
    let v: unknown;
    try {
      v = JSON.parse(r.value);
    } catch {
      // unreadable: it can never be applied, so it leaves the inbox
      done.push(r.key);
      continue;
    }
    const row = rec(v);
    if (!row || row.schema !== RESULTS_SCHEMA) continue;
    if (row.subject !== ctx.subject) continue;
    drafts.push(...inboxDrafts(r.key, row, ctx));
    done.push(r.key);
  }
  return { drafts, done };
}

/** a:caps with the results-inbox flag (sibling apps read it: results can be appended here) → the new text, or null when it
    is there already. Each feature merges only its own flag. */
export function capsWithInbox(caps: Rec): Record<string, unknown> | null {
  return caps.resultsInbox ? null : { ...caps, resultsInbox: 1 };
}

/**
 * 🔖 Bookmarks (docs/BOOKMARKS.md): what the learner keeps to come back to — a whole thing of a subject (a theory block, a
 * section, a chapter, an exercise, a flashcard, a trap, a drill, a video or animation, the subject itself) or a piece of text
 * they selected in a block. Pure: the record's shape, reading it safely, the account's list (synced as a:bookmarks: an
 * object keyed by id, every entry stamped, a removal kept as a stamped tombstone so that it travels like a change), the merge
 * of two copies, and finding a quoted text again in a block whose words may have moved a little.
 */

/** What a bookmark keeps. */
export type BookmarkKind =
  | 'subject'
  | 'chapter'
  | 'section'
  | 'block'
  | 'exercise'
  | 'card'
  | 'trap'
  | 'drill'
  | 'media'
  | 'text'
  /** a reply of the tutor (the character's chat) */
  | 'reply';
export const BOOKMARK_KINDS: readonly BookmarkKind[] = [
  'text',
  'block',
  'section',
  'chapter',
  'exercise',
  'reply',
  'card',
  'trap',
  'drill',
  'media',
  'subject',
];
/** The colour of a highlight (text bookmarks): a few soft marker colours. */
export const COLORS = ['yellow', 'green', 'blue', 'pink'] as const;
export type BookmarkColor = (typeof COLORS)[number];

export interface Bookmark {
  readonly id: string;
  readonly kind: BookmarkKind;
  /** the subject it belongs to (its id), and its title when it was kept */
  readonly sj: string;
  readonly sjTitle?: string;
  /** the address that opens it (#/s/<section>/<block>, #/ex/<id>, …) */
  readonly h: string;
  /** what it is called: a title, or the first words of the block */
  readonly title: string;
  /** where it is: chapter › section */
  readonly path?: readonly string[];
  /** the key of the thing it keeps (block id, exercise id, …): one bookmark per thing */
  readonly key: string;
  /** text bookmarks: the words selected, a little before and after them (to find them again), the block they are in */
  readonly quote?: string;
  readonly pre?: string;
  readonly post?: string;
  readonly bid?: string;
  /** the section (text and block bookmarks: their highlights are drawn when it is open) */
  readonly sec?: string;
  readonly note?: string;
  readonly color?: BookmarkColor;
  /** ISO times: kept, last changed */
  readonly at: string;
  readonly upd: string;
}
/** An entry of the stored object: a bookmark, or the tombstone of one taken away. */
type Entry = Bookmark | { readonly id: string; readonly del: true; readonly upd: string };
export type BookmarkStore = Readonly<Record<string, Entry>>;

/** At most this many characters of a quote, and of its context on either side. */
export const QUOTE_MAX = 1200;
export const CONTEXT = 32;
export const NOTE_MAX = 2000;
/** Tombstones older than this many days are dropped (every device has seen them by then). */
export const TOMB_DAYS = 120;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const isObj = (v: unknown): v is Readonly<Record<string, unknown>> => v !== null && typeof v === 'object' && !Array.isArray(v);
const clip = (t: string, n: number): string => (t.length > n ? t.slice(0, n) : t);

/** a value as a bookmark (null: not one) — every field narrowed, so a hand-edited or older value never breaks a page */
export function asBookmark(v: unknown): Bookmark | null {
  if (!isObj(v) || 'del' in v) return null;
  const kind = str(v.kind) as BookmarkKind;
  const id = str(v.id),
    sj = str(v.sj),
    h = str(v.h),
    key = str(v.key);
  if (!id || !sj || !h.startsWith('#/') || !key || !BOOKMARK_KINDS.includes(kind)) return null;
  const opt = <K extends keyof Bookmark>(k: K, x: Bookmark[K] | undefined): Partial<Bookmark> =>
    x === undefined || x === '' ? {} : { [k]: x };
  const path = Array.isArray(v.path) ? v.path.map(str).filter(Boolean).slice(0, 4) : undefined;
  const color = COLORS.includes(str(v.color) as BookmarkColor) ? (str(v.color) as BookmarkColor) : undefined;
  const b: Bookmark = {
    id,
    kind,
    sj,
    h,
    key,
    title: clip(str(v.title), 300),
    at: str(v.at) || str(v.upd),
    upd: str(v.upd) || str(v.at),
    ...opt('sjTitle', str(v.sjTitle)),
    ...(path?.length ? { path } : {}),
    ...opt('quote', clip(str(v.quote), QUOTE_MAX)),
    ...opt('pre', clip(str(v.pre), CONTEXT)),
    ...opt('post', clip(str(v.post), CONTEXT)),
    ...opt('bid', str(v.bid)),
    ...opt('sec', str(v.sec)),
    ...opt('note', clip(str(v.note), NOTE_MAX)),
    ...opt('color', color),
  };
  return b;
}

/** the stored text → the store (anything else: an empty one) */
export function parseStore(raw: string | null): BookmarkStore {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    if (!isObj(v)) return {};
    const out: Record<string, Entry> = {};
    for (const [k, e] of Object.entries(v)) {
      if (isObj(e) && e.del === true && str(e.upd)) out[k] = { id: k, del: true, upd: str(e.upd) };
      else {
        const b = asBookmark(e);
        if (b && b.id === k) out[k] = b;
      }
    }
    return out;
  } catch {
    return {}; // not JSON: as if there were none
  }
}

/** the bookmarks of a store, newest first */
export function bookmarks(st: BookmarkStore): Bookmark[] {
  return Object.values(st)
    .filter((e): e is Bookmark => !('del' in e))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}
/** the bookmark of a thing (its subject and key), if it is kept */
export function find(st: BookmarkStore, sj: string, key: string): Bookmark | null {
  return bookmarks(st).find(b => b.sj === sj && b.key === key) ?? null;
}

/** keeps (or changes) a bookmark → the new store; a second bookmark of the same thing replaces the first */
export function put(st: BookmarkStore, b: Bookmark, now: string): BookmarkStore {
  const out: Record<string, Entry> = { ...st };
  const same = b.kind === 'text' ? null : find(st, b.sj, b.key);
  if (same && same.id !== b.id) out[same.id] = { id: same.id, del: true, upd: now };
  out[b.id] = { ...b, upd: now };
  return out;
}
/** changes some fields of a kept bookmark (its note, its colour) */
export function edit(
  st: BookmarkStore,
  id: string,
  patch: { readonly note?: string; readonly color?: BookmarkColor },
  now: string,
): BookmarkStore {
  const b = st[id];
  if (!b || 'del' in b) return st;
  const note = patch.note === undefined ? b.note : clip(patch.note.trim(), NOTE_MAX);
  const rest: Record<string, unknown> = { ...b };
  delete rest['note'];
  delete rest['color'];
  const color = patch.color ?? b.color;
  return { ...st, [id]: { ...(rest as unknown as Bookmark), ...(note ? { note } : {}), ...(color ? { color } : {}), upd: now } };
}
/** takes a bookmark away (a tombstone, so that the other devices take it away too) */
export function remove(st: BookmarkStore, id: string, now: string): BookmarkStore {
  if (!st[id]) return st;
  return { ...st, [id]: { id, del: true, upd: now } };
}
/** the tombstones older than TOMB_DAYS dropped */
export function compact(st: BookmarkStore, nowMs: number): BookmarkStore {
  const cut = nowMs - TOMB_DAYS * 86400e3;
  return Object.fromEntries(Object.entries(st).filter(([, e]) => !('del' in e) || Date.parse(e.upd) >= cut));
}
/** two copies of the store (this device's, the cloud's) → one: per entry the later change wins, removals included */
export function merge(a: BookmarkStore, b: BookmarkStore): BookmarkStore {
  const out: Record<string, Entry> = { ...a };
  for (const [k, e] of Object.entries(b)) {
    const x = out[k];
    if (!x || e.upd > x.upd) out[k] = e;
  }
  return out;
}

/** a new bookmark's id */
export const newId = (rand: () => number, nowMs: number): string =>
  'k' +
  nowMs.toString(36) +
  Math.floor(rand() * 36 ** 5)
    .toString(36)
    .padStart(5, '0');

/* ---------- a quote in a block's text ---------- */
/** white space folded, so a quote is found again after a reflow of its text */
const fold = (t: string): string => t.replace(/\s+/g, ' ');

/** the context of a selection in a text: the words before and after it (≤ CONTEXT characters each) */
export function contextOf(text: string, start: number, end: number): { pre: string; post: string } {
  return { pre: fold(text.slice(Math.max(0, start - CONTEXT), start)), post: fold(text.slice(end, end + CONTEXT)) };
}

/**
 * Where a quote is in a text: [start, end) in the text as it is, or null. The quote and its context are compared with white
 * space folded; of several places, the one whose context matches best wins (the same words twice in a paragraph).
 */
export function locate(text: string, quote: string, pre = '', post = ''): [number, number] | null {
  return locateScored(text, quote, pre, post)?.at ?? null;
}
/** locate(), with how many characters of the saved context matched there (to compare places in several blocks) */
export function locateScored(
  text: string,
  quote: string,
  pre = '',
  post = '',
): { readonly at: [number, number]; readonly score: number } | null {
  const q = fold(quote).trim();
  if (!q) return null;
  // the folded text, and where each of its characters was in the text
  let ft = '';
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? '';
    const ws = /\s/.test(ch);
    if (ws && ft.endsWith(' ')) continue;
    ft += ws ? ' ' : ch;
    at.push(i);
  }
  const hits: number[] = [];
  for (let k = ft.indexOf(q); k >= 0; k = ft.indexOf(q, k + 1)) hits.push(k);
  if (!hits.length) return null;
  const score = (k: number): number => {
    const before = ft.slice(Math.max(0, k - pre.length), k),
      after = ft.slice(k + q.length, k + q.length + post.length);
    let n = 0;
    for (let i = 1; i <= Math.min(before.length, pre.length) && before[before.length - i] === pre[pre.length - i]; i++) n++;
    for (let i = 0; i < Math.min(after.length, post.length) && after[i] === post[i]; i++) n++;
    return n;
  };
  const best = hits.reduce((x, y) => (score(y) > score(x) ? y : x));
  const s = at[best] ?? 0,
    e = (at[best + q.length - 1] ?? s) + 1;
  return { at: [s, e], score: score(best) };
}

/** the first words of a text, as a title (at most n characters, cut at a word) */
export function firstWords(t: string, n = 90): string {
  const x = fold(t).trim();
  if (x.length <= n) return x;
  const cut = x.slice(0, n);
  const sp = cut.lastIndexOf(' ');
  return (sp > n * 0.6 ? cut.slice(0, sp) : cut) + '…';
}

/** Filters of the bookmarks page. */
export interface BookmarkFilter {
  readonly q?: string;
  readonly kinds?: readonly BookmarkKind[];
  readonly sj?: string;
}
/** the bookmarks a filter keeps (the words in the title, the quote, the note or the path; accents and case ignored) */
export function filter(list: readonly Bookmark[], f: BookmarkFilter): Bookmark[] {
  const norm = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const words = norm(f.q ?? '')
    .split(/\s+/)
    .filter(Boolean);
  return list.filter(b => {
    if (f.kinds?.length && !f.kinds.includes(b.kind)) return false;
    if (f.sj && b.sj !== f.sj) return false;
    if (!words.length) return true;
    const hay = norm([b.title, b.quote ?? '', b.note ?? '', ...(b.path ?? []), b.sjTitle ?? ''].join(' '));
    return words.every(w => hay.includes(w));
  });
}
/** the bookmarks grouped by subject (in the order of their newest bookmark) */
export function bySubject(list: readonly Bookmark[]): { sj: string; title: string; items: Bookmark[] }[] {
  const g = new Map<string, { sj: string; title: string; items: Bookmark[] }>();
  for (const b of list) {
    const x = g.get(b.sj) ?? { sj: b.sj, title: b.sjTitle ?? b.sj, items: [] };
    x.items.push(b);
    g.set(b.sj, x);
  }
  return [...g.values()];
}

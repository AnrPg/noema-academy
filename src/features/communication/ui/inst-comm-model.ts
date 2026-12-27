/**
 * What the screens of the area "comm" (docs/adr/082, 088) compute without a server: the view a screen shows (the owner's
 * chosen option first, the others a toggle away, docs/handoff phase-4 CHOICES), the announcements' filter, the
 * conversations grouped by the kind of person on the other side, the week of the office hours' grid, the weekly windows
 * a member of the staff edits, and the levels of a public profile that a switch per part turns on and off. Pure, so the
 * unit tests read it (inst-comm-model.test.ts).
 */

/** a screen's views, the default first; `?view=` chooses another */
export function viewOf<V extends string>(views: readonly V[], asked: string | undefined): V {
  const first = views[0] as V;
  return asked && (views as readonly string[]).includes(asked) ? (asked as V) : first;
}

// ── announcements ─────────────────────────────────────────────────────────────────────────────────────────────────────
export const ANN_FILTERS = ['all', 'published', 'scheduled', 'cancelled'] as const;
export type AnnFilter = (typeof ANN_FILTERS)[number];

/** the announcements a filter keeps (failed ones count as sent: they were due) */
export function filterAnnouncements<A extends { readonly status: string }>(list: readonly A[], f: AnnFilter): readonly A[] {
  if (f === 'all') return list;
  if (f === 'published') return list.filter(a => a.status === 'published' || a.status === 'failed');
  return list.filter(a => a.status === f);
}

/** "class:<id>", "unit:<id>" or "school" → the target of comm.announce */
export function targetOf(value: string): { scope: 'school' | 'unit' | 'class'; classId?: string; unitId?: string } | null {
  if (value === 'school') return { scope: 'school' };
  const [kind, id] = value.split(':');
  if (!id) return null;
  if (kind === 'class') return { scope: 'class', classId: id };
  if (kind === 'unit') return { scope: 'unit', unitId: id };
  return null;
}
export const targetValue = (a: { readonly scope: string; readonly classId?: string; readonly unitId?: string }): string =>
  a.scope === 'class' && a.classId ? 'class:' + a.classId : a.scope === 'unit' && a.unitId ? 'unit:' + a.unitId : 'school';

/** a time for a scheduled announcement must be at least a minute ahead (the server's rule; asked again there) */
export const MIN_AHEAD_MS = 60_000;
export const laterOk = (iso: string, now: number): boolean => {
  const t = Date.parse(iso);
  return Number.isFinite(t) && t >= now + MIN_AHEAD_MS;
};

// ── conversations ─────────────────────────────────────────────────────────────────────────────────────────────────────
export const CONV_GROUPS = ['learners', 'guardians', 'staff', 'other'] as const;
export type ConvGroup = (typeof CONV_GROUPS)[number];

/** who is on the other side, by the rule in force (RuleInForce.code): a learner, a guardian, staff */
export function groupOf(code: string, watching: boolean): ConvGroup {
  if (watching) return 'staff'; // a guardian reads their ward's conversation with a member of staff
  if (code === 'minor' || code === 'adult' || code === 'peers') return 'learners';
  if (code === 'guardian') return 'guardians';
  if (code === 'staff') return 'staff';
  return 'other';
}

/** conversations by group, in the groups' order, empty groups left out (each group keeps the newest first) */
export function groupConversations<C extends { readonly rule: { readonly code: string }; readonly watching: boolean }>(
  list: readonly C[],
  mine: (c: C) => ConvGroup = c => groupOf(c.rule.code, c.watching),
): readonly { readonly group: ConvGroup; readonly items: readonly C[] }[] {
  return CONV_GROUPS.map(group => ({ group, items: list.filter(c => mine(c) === group) })).filter(g => g.items.length);
}

/** messages oldest first, for reading top to bottom (the server answers newest first) */
export const oldestFirst = <M extends { readonly createdAt: string }>(list: readonly M[]): readonly M[] =>
  [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

// ── office hours ──────────────────────────────────────────────────────────────────────────────────────────────────────
const DAY_MS = 86_400_000;
/** a date (yyyy-mm-dd) moved by whole days */
export function addDays(date: string, days: number): string {
  const t = Date.parse(date + 'T00:00:00Z');
  return new Date(t + days * DAY_MS).toISOString().slice(0, 10);
}
/** the date (yyyy-mm-dd) of a moment on the device's own calendar */
export function localDate(t: number): string {
  const d = new Date(t);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${String(d.getFullYear())}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
/** a datetime-local value (the device's own time zone) of a moment */
export function localIn(t: number): string {
  const d = new Date(t);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${localDate(t)}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
/** the Monday of the week of a date (ISO weeks) */
export function mondayOf(date: string): string {
  const wd = new Date(date + 'T00:00:00Z').getUTCDay(); // 0 Sunday
  return addDays(date, -((wd + 6) % 7));
}

export interface WindowDraft {
  day: number;
  start: string;
  end: string;
  slotMinutes: number;
  capacity: number;
  place: 'room' | 'video';
  resourceId: string;
  url: string;
}
export const NEW_WINDOW: Readonly<WindowDraft> = Object.freeze({
  day: 2,
  start: '14:00',
  end: '15:00',
  slotMinutes: 15,
  capacity: 1,
  place: 'video',
  resourceId: '',
  url: '',
});

const minutesOf = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
/** how many slots a window holds (0: it is empty or the end is before the start) */
export const slotsIn = (w: Pick<WindowDraft, 'start' | 'end' | 'slotMinutes'>): number =>
  w.slotMinutes > 0 ? Math.max(0, Math.floor((minutesOf(w.end) - minutesOf(w.start)) / w.slotMinutes)) : 0;

/** what is wrong with a window before it is sent ('' nothing): no slot fits, a video without its link, a room unnamed */
export function windowProblem(w: WindowDraft): '' | 'empty' | 'url' | 'room' {
  if (slotsIn(w) < 1) return 'empty';
  if (w.place === 'video' && !/^https:\/\/\S{3,}/.test(w.url.trim())) return 'url';
  if (w.place === 'room' && !w.resourceId) return 'room';
  return '';
}

/** a window as comm.publish_office_hours takes it */
export const windowInput = (
  w: WindowDraft,
): {
  day: number;
  start: string;
  end: string;
  slotMinutes: number;
  capacity: number;
  place: { kind: 'room'; resourceId: string } | { kind: 'video'; url: string };
} => ({
  day: w.day,
  start: w.start,
  end: w.end,
  slotMinutes: w.slotMinutes,
  capacity: w.capacity,
  place: w.place === 'room' ? { kind: 'room', resourceId: w.resourceId } : { kind: 'video', url: w.url.trim() },
});

/** a published window back into the form */
export const windowDraft = (w: {
  readonly day: number;
  readonly start: string;
  readonly end: string;
  readonly slotMinutes: number;
  readonly capacity: number;
  readonly place: { readonly kind: string; readonly resourceId?: string; readonly url?: string };
}): WindowDraft => ({
  day: w.day,
  start: w.start,
  end: w.end,
  slotMinutes: w.slotMinutes,
  capacity: w.capacity,
  place: w.place.kind === 'room' ? 'room' : 'video',
  resourceId: w.place.resourceId ?? '',
  url: w.place.url ?? '',
});

// ── the public profile ────────────────────────────────────────────────────────────────────────────────────────────────
export const LEVELS = ['off', 'school', 'families', 'public'] as const;
export type Level = (typeof LEVELS)[number];
export const AUDIENCES = ['school', 'families', 'public'] as const;
export type Audience = (typeof AUDIENCES)[number];

const rank = (l: string): number => Math.max(0, (LEVELS as readonly string[]).indexOf(l));
/** does a part at this level reach this audience (the levels are nested: whoever the link reaches, families and school see too) */
export const reaches = (level: string, audience: Audience): boolean => rank(level) >= rank(audience);

/**
 * a part's level after its switch for an audience is flipped: on — at least that audience; off — the audience just
 * below it (hidden from the school is hidden from everyone)
 */
export function flipLevel(level: string, audience: Audience, on: boolean): Level {
  const r = rank(level);
  const a = rank(audience);
  if (on) return LEVELS[Math.max(r, a)] as Level;
  return LEVELS[Math.min(r, a - 1)] as Level;
}

/** the levels of every part from what each audience sees (the three previews of tutor.get_public_profile) */
export function levelsFromViews(
  parts: readonly string[],
  views: Readonly<Record<Audience, Readonly<Record<string, unknown>> | null>>,
): Record<string, Level> {
  const has = (a: Audience, p: string): boolean => {
    const v = views[a]?.[p];
    return v !== undefined && v !== null && v !== false && !(Array.isArray(v) && !v.length);
  };
  return Object.fromEntries(
    parts.map(p => [p, has('public', p) ? 'public' : has('families', p) ? 'families' : has('school', p) ? 'school' : 'off']),
  );
}

/** a list typed in one field, one item per comma or line */
export const splitList = (s: string): string[] =>
  s
    .split(/[,\n]/)
    .map(x => x.trim())
    .filter(Boolean);

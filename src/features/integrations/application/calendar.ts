/**
 * A person's calendar feed (plan L4-ICS, docs/adr/085): integ.connect_calendar, get_feed_url and disconnect_calendar on
 * the operation bus, and the feed itself (`calendarFeedEndpoint`), served at `/calendar/v1/<token>.ics` to the calendar
 * app that holds the address — a transport of its own beside HTTP and MCP, like SCIM: a calendar app speaks iCalendar
 * over GET, not the registry's envelope.
 *
 *  · The address: the token is HMAC-SHA-256 of the feed's tenant, person, id and version under the server's calendar key
 *    (`sign`), base64url. The server keeps only its SHA-256, finds the feed by it (inst.calendar_feed_use, as nobody),
 *    and checks the token is the one the stored version signs. A reset adds one to the version (the old address stops at
 *    once); a disconnect revokes it; a new key makes every address stop (state key_changed: a connect makes a new one).
 *  · What a feed holds is worked out on every fetch, in one unit of work as the feed's person, so row-level security and
 *    each feature's own rules decide, and nothing is kept: their lessons (D1-SYL's meetingsOfPerson), the days of their
 *    classes' syllabus steps and the moments content opens (D1-SYL), the due times of the assignments they hand in (their
 *    own due time: variant and extension) or set (the published ones of the classes they teach), and the periods of
 *    their classes' school calendar (S1-HIER) — from 35 days back to 400 ahead. A guardian's holds their wards' lessons,
 *    due times and school calendar too, as far as a guardian may already read them (the classes a ward is enrolled in
 *    and the titles and due times of their work: inst.ward_classes, inst.pending_ward_work, docs/adr/046), each with the
 *    ward's name. Nobody else's data: no teacher, no classmate, no grade, no work.
 *  · Each kind follows its own feature's switch (`schedule` for lessons, syllabus and openings, `school` for the school
 *    calendar, `exams` for exams, `office` for office-hour bookings); the tenant's switch `calendar` governs the operations
 *    and the feed (off: 404, the feeds stay).
 *  · Words: the person's language (their notification preferences), from the reviewed catalogues of i18n/inst-calendar
 *    (`words`); a calendar's names and titles are the tenant's own.
 *  · Exams (S1-ASM: a learner's own sittings, the exams of the classes a teacher teaches, a ward's) and office-hour
 *    bookings (S1-OFF) come in through the use cases those features give (examsOfLearner, examsTaughtBy,
 *    officeBookingsOf). More kinds plug in as a CalendarSource: `sources`.
 *  · A person's own: an agent or a service is refused (not_a_person); the address is never shown over MCP.
 */
import { sha256Hex } from '../../../kernel/bytes.ts';
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import {
  CALENDAR_FEED_PREFIX,
  CALENDAR_KINDS,
  CALENDAR_LIMITS as L,
  CALENDAR_TOKEN_PATTERN,
  feedTokenMessage,
  type CalendarFeed,
  type CalendarKind,
  type CalendarRule,
  type FeedState,
} from '../../../contracts/calendar.ts';
import type { ClassSpace } from '../../../contracts/classroom.ts';
import type { RateLimiter } from '../../../ports/rate-limit.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited, check } from '../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import { effectiveCalendar } from '../../org/application/school.ts';
import { meetingsOfPerson, tenantTimeZone } from '../../planning/application/schedule.ts';
import { addDays, dayAt, instantOf } from '../../planning/domain/schedule/time.ts';
import { message, type Catalogs } from '../../communication/application/deliver.ts';
import { officeBookingsOf } from '../../communication/application/office.ts';
import { examsOfLearner, examsTaughtBy } from '../../assessment/application/exams.ts';
import { dayAfter, icsCalendar, type IcsEvent, type IcsWhen } from '../domain/calendar/ics.ts';

export interface CalendarDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  /**
   * HMAC-SHA-256 of a message under the server's calendar key (NOEMA_CALENDAR_KEY), base64url; null when production has
   * no key (phase-4 review S1-12): no address is made or answered, since one made by a key of this process alone would
   * break on another replica and at the next start
   */
  readonly sign: ((message: string) => Promise<string>) | null;
  /** where the feeds are served: `<the API's public address>/calendar/v1` */
  readonly feedBase: string;
  /** the feed's words: locale → key → message (the reviewed catalogues of i18n/inst-calendar) */
  readonly words: Catalogs;
  /** kinds other features add beyond the built-in ones (BUILT_IN_SOURCES) */
  readonly sources?: readonly CalendarSource[];
  /** fetches per feed, counted once the address is a feed's (default: none) */
  readonly limiter?: RateLimiter;
  /** fetches per client address, counted before any address is looked up (S1-11; default: none) */
  readonly clientLimiter?: RateLimiter;
  /** addresses that are no feed, per client: a client past it is refused before any look-up (S1-R2-02; default: none) */
  readonly missLimiter?: RateLimiter;
  /** addresses that are no feed, from everyone (key `all`): once spent, a client that missed in this window is refused before
   *  any look-up, while a client that never missed (a calendar app with good addresses) still gets its feeds — the fallback
   *  cannot lock everyone out (S1-R2-02; default: none) */
  readonly allMisses?: RateLimiter;
  /** the client's address of a request (the API's view of it: src/interfaces/client-address.ts) */
  readonly clientOf?: (req: Request) => string;
}

/** the server keeps no calendar key (production without NOEMA_CALENDAR_KEY: S1-12) */
const noCalendarKey = (): NoemaError =>
  new NoemaError('dependency.unavailable', 'the server keeps no calendar key: ask the operator', {
    params: { reason: 'calendar_key_unset' },
  });

/** One thing in a person's calendar. */
export interface FeedItem extends IcsEvent {
  readonly kind: string;
}

/** Whose feed is being written, and how far it reaches. */
export interface FeedReader {
  readonly tenantId: string;
  readonly personId: string;
  readonly timeZone: string;
  /** [from, to): epoch ms; and the same as days of the tenant (both included) */
  readonly from: number;
  readonly to: number;
  readonly fromDay: string;
  readonly toDay: string;
  /** the learners the person is a guardian of, with their names (as the person may read them) */
  readonly wards: readonly { readonly personId: string; readonly name: string }[];
  /** a word of the feed in the person's language */
  readonly word: (key: string, params?: Readonly<Record<string, string>>) => string;
}

/**
 * A kind of item a feed holds: what the reader may read of it in their span, run in their unit of work. A feature adds
 * its own with its kind in CALENDAR_KINDS (as S1-ASM's exams and S1-OFF's office-hour bookings do).
 */
export interface CalendarSource {
  readonly kind: string;
  items(tx: TenancyTx, r: FeedReader): Promise<readonly FeedItem[]>;
}

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
const HOST = 'noema-academy';
const uid = (...parts: string[]): string => `${parts.join('.')}@${HOST}`;
/** a ward's mark in a UID: not their id, the same for the same ward */
const wardMark = (tenantId: string, personId: string): string => `w${sha256Hex(`${tenantId}|${personId}`).slice(0, 12)}`;
export const calendarRule = (r: CalendarRule): NoemaError => new NoemaError('input.constraint', `refused: ${r}`, { params: { rule: r } });
const notAPerson = (action: string): NoemaError =>
  new NoemaError('auth.forbidden', `${action} refused (not_a_person)`, { params: { action, reason: 'not_a_person' } });

/** Two texts equal, in time that does not depend on where they differ. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* ── the sources ─────────────────────────────────────────────────────────────────────────────────────────────────── */

/** the classes the reader learns or teaches in (their spaces), and those of each ward (id and title only) */
interface Classes {
  readonly own: readonly ClassSpace[];
  readonly teaching: ReadonlySet<string>;
  readonly wards: readonly {
    readonly personId: string;
    readonly name: string;
    readonly classes: readonly { classId: string; title: string }[];
  }[];
}
async function classesOf(tx: TenancyTx, r: FeedReader): Promise<Classes> {
  const standing = await tx.classroom.standings(r.tenantId);
  const ids = [...standing.entries()].filter(([, s]) => s.member || s.teacher).map(([id]) => id);
  const own = (await Promise.all(ids.map(id => tx.classroom.space(id)))).filter(
    (s): s is ClassSpace => s !== null && s.tenantId === r.tenantId,
  );
  const teaching = new Set([...standing.entries()].filter(([, s]) => s.teacher).map(([id]) => id));
  const wards = await Promise.all(
    r.wards.map(async w => ({
      ...w,
      classes: (await tx.pending.wardClasses(r.tenantId, w.personId)).map(c => ({ classId: c.classId, title: c.title })),
    })),
  );
  return { own, teaching, wards };
}
const memo = new WeakMap<TenancyTx, Promise<Classes>>();
const classes = (tx: TenancyTx, r: FeedReader): Promise<Classes> => {
  let p = memo.get(tx);
  if (!p) {
    p = classesOf(tx, r);
    memo.set(tx, p);
  }
  return p;
};
const forWard = (r: FeedReader, name: string, summary: string): string => r.word('inst.calendar.item.ward', { name, summary });

const lessons: CalendarSource = {
  kind: 'lessons',
  async items(tx, r) {
    if (!(await featureOn(tx, r.tenantId, 'schedule'))) return [];
    const c = await classes(tx, r);
    const titles = new Map(c.own.map(s => [s.id, s.title]));
    for (const w of c.wards) for (const k of w.classes) if (!titles.has(k.classId)) titles.set(k.classId, k.title);
    const rooms = new Map((await tx.school.resources(r.tenantId, {})).map(x => [x.id, x.name]));
    const category = r.word('inst.calendar.kind.lessons');
    const event = (
      m: { id: string; classId: string; startsAt: number; endsAt: number; resourceId: string | null },
      id: string,
      summary: string,
    ): FeedItem => {
      const room = m.resourceId !== null ? rooms.get(m.resourceId) : undefined;
      return {
        kind: 'lessons',
        uid: id,
        start: { at: m.startsAt },
        end: { at: m.endsAt },
        summary,
        ...(room !== undefined ? { location: room } : {}),
        categories: [category],
      };
    };
    const out: FeedItem[] = (await meetingsOfPerson(tx, r.tenantId, r.personId, r.from, r.to)).map(m =>
      event(m, uid('lesson', m.id), titles.get(m.classId) ?? ''),
    );
    for (const w of c.wards) {
      if (!w.classes.length) continue;
      const ms = await tx.schedule.meetings(r.tenantId, { classIds: w.classes.map(k => k.classId) }, r.from, r.to);
      for (const m of ms)
        out.push(event(m, uid('lesson', m.id, wardMark(r.tenantId, w.personId)), forWard(r, w.name, titles.get(m.classId) ?? '')));
    }
    return out;
  },
};

const syllabus: CalendarSource = {
  kind: 'syllabus',
  async items(tx, r) {
    if (!(await featureOn(tx, r.tenantId, 'schedule'))) return [];
    const out: FeedItem[] = [];
    const category = r.word('inst.calendar.kind.syllabus');
    for (const s of (await classes(tx, r)).own)
      for (const y of await tx.schedule.syllabi(r.tenantId, s.id))
        for (const step of y.steps)
          if (step.on !== null && step.on >= r.fromDay && step.on <= r.toDay)
            out.push({
              kind: 'syllabus',
              uid: uid('step', s.id, y.roadmapId, step.stepId),
              start: { day: step.on },
              summary: r.word('inst.calendar.item.step', { step: step.title, class: s.title }),
              categories: [category],
              free: true,
            });
    return out;
  },
};

const releases: CalendarSource = {
  kind: 'releases',
  async items(tx, r) {
    if (!(await featureOn(tx, r.tenantId, 'schedule'))) return [];
    const out: FeedItem[] = [];
    const category = r.word('inst.calendar.kind.releases');
    for (const s of (await classes(tx, r)).own) {
      const list = (await tx.schedule.releases(r.tenantId, s.id)).filter(x => x.opensAt >= r.from && x.opensAt < r.to);
      if (!list.length) continue;
      const [syllabi, roadmaps] = await Promise.all([tx.schedule.syllabi(r.tenantId, s.id), tx.classroom.roadmaps(s.id)]);
      for (const x of list) {
        const what =
          x.stepId === null
            ? (roadmaps.find(m => m.roadmapId === x.roadmapId)?.title ?? x.roadmapId)
            : (syllabi.find(y => y.roadmapId === x.roadmapId)?.steps.find(t => t.stepId === x.stepId)?.title ?? x.stepId);
        out.push({
          kind: 'releases',
          uid: uid('opens', s.id, x.roadmapId, x.stepId ?? 'all'),
          start: { at: x.opensAt },
          summary: r.word('inst.calendar.item.opens', { what, class: s.title }),
          categories: [category],
          free: true,
        });
      }
    }
    return out;
  },
};

const assignments: CalendarSource = {
  kind: 'assignments',
  async items(tx, r) {
    const c = await classes(tx, r);
    const titles = new Map(c.own.map(s => [s.id, s.title]));
    const category = r.word('inst.calendar.kind.assignments');
    const due = (id: string, at: number, title: string, classTitle: string, ward?: { personId: string; name: string }): FeedItem => {
      const summary = r.word('inst.calendar.item.due', { title, class: classTitle });
      return {
        kind: 'assignments',
        uid: ward ? uid('due', id, wardMark(r.tenantId, ward.personId)) : uid('due', id),
        start: { at },
        summary: ward ? forWard(r, ward.name, summary) : summary,
        categories: [category],
        free: true,
      };
    };
    const out = new Map<string, FeedItem>();
    const inSpan = (t: number | null): t is number => t !== null && t >= r.from && t < r.to;
    // the work the person hands in: their own due time (variant, extension); not what they were excused from
    for (const w of await tx.pending.work({ tenantId: r.tenantId, classIds: null, learnerId: r.personId, since: r.from }))
      if (w.learnerId === r.personId && !w.excused && inSpan(w.dueAt)) {
        const e = due(w.assignmentId, w.dueAt, w.title, titles.get(w.classId) ?? '');
        out.set(e.uid, e);
      }
    // the work they set: the published assignments of the classes they teach
    for (const classId of c.teaching)
      for (const a of await tx.assign.forClass(classId))
        if (a.status === 'published' && inSpan(a.dueAt) && !out.has(uid('due', a.id))) {
          const e = due(a.id, a.dueAt, a.title, titles.get(classId) ?? '');
          out.set(e.uid, e);
        }
    // a ward's: the titles and due times a guardian reads on the board (docs/adr/046)
    for (const w of c.wards) {
      const wardTitles = new Map(w.classes.map(k => [k.classId, k.title]));
      for (const f of await tx.pending.wardWork(r.tenantId, w.personId, r.from))
        if (!f.excused && inSpan(f.dueAt)) {
          const e = due(f.assignmentId, f.dueAt, f.title, wardTitles.get(f.classId) ?? '', w);
          out.set(e.uid, e);
        }
    }
    return [...out.values()];
  },
};

const schoolCalendar: CalendarSource = {
  kind: 'school_calendar',
  async items(tx, r) {
    if (!(await featureOn(tx, r.tenantId, 'school'))) return [];
    const c = await classes(tx, r);
    const units = new Set<string>();
    const unitOf = async (classId: string, fallback: string | null): Promise<string | null> =>
      (await tx.school.unitOfClass(r.tenantId, classId))?.id ?? fallback;
    for (const s of c.own) {
      const u = await unitOf(s.id, s.unitId);
      if (u !== null) units.add(u);
    }
    for (const w of c.wards)
      for (const k of w.classes) {
        const u = await unitOf(k.classId, null);
        if (u !== null) units.add(u);
      }
    // the school's own calendar, for everyone: its root unit
    const root = (await tx.school.units(r.tenantId, { archived: false })).find(u => u.parentId === null);
    if (root) units.add(root.id);
    const out = new Map<string, FeedItem>();
    for (const u of units)
      for (const p of (await effectiveCalendar(tx, r.tenantId, u)).periods)
        if (p.endsOn >= r.fromDay && p.startsOn <= r.toDay && !out.has(uid('period', p.id)))
          out.set(uid('period', p.id), {
            kind: 'school_calendar',
            uid: uid('period', p.id),
            start: { day: p.startsOn },
            end: { day: dayAfter(p.endsOn) },
            summary: p.name,
            categories: [r.word(`inst.calendar.period.${p.kind}`)],
            free: true,
          });
    return [...out.values()];
  },
};

/** the names of a tenant's rooms (resources), once per feed */
const roomNames = new WeakMap<TenancyTx, Promise<Map<string, string>>>();
const roomsOf = (tx: TenancyTx, r: FeedReader): Promise<Map<string, string>> => {
  let p = roomNames.get(tx);
  if (!p) {
    p = tx.school.resources(r.tenantId, {}).then(list => new Map(list.map(x => [x.id, x.name])));
    roomNames.set(tx, p);
  }
  return p;
};
const roomsText = (rooms: Map<string, string>, ids: readonly string[]): string | undefined => {
  const names = ids.map(id => rooms.get(id)).filter((x): x is string => x !== undefined);
  return names.length ? names.join(', ') : undefined;
};

// a school's exams (S1-ASM, docs/adr/087), behind the switch `exams`: a learner's own (their sitting's minutes and room
// when they have one), those of the classes a teacher teaches, and a guardian's ward's as a guardian reads them
const exams: CalendarSource = {
  kind: 'exams',
  async items(tx, r) {
    if (!(await featureOn(tx, r.tenantId, 'exams'))) return [];
    const rooms = await roomsOf(tx, r);
    const category = r.word('inst.calendar.kind.exams');
    const MIN = 60_000;
    const out = new Map<string, FeedItem>();
    const add = (
      e: { id: string; title: string; startsAt: number | null; minutes: number; rooms: readonly string[] },
      sitting: { minutes: number; roomId: string | null } | null,
      ward?: { personId: string; name: string },
    ): void => {
      if (e.startsAt === null) return;
      const id = ward ? uid('exam', e.id, wardMark(r.tenantId, ward.personId)) : uid('exam', e.id);
      if (out.has(id)) return;
      const summary = r.word('inst.calendar.item.exam', { title: e.title });
      const location = roomsText(rooms, sitting?.roomId ? [sitting.roomId] : e.rooms);
      out.set(id, {
        kind: 'exams',
        uid: id,
        start: { at: e.startsAt },
        end: { at: e.startsAt + (sitting?.minutes ?? e.minutes) * MIN },
        summary: ward ? forWard(r, ward.name, summary) : summary,
        ...(location !== undefined ? { location } : {}),
        categories: [category],
      });
    };
    for (const x of await examsOfLearner(tx, r.tenantId, r.personId, r.from, r.to)) add(x.exam, x.sitting);
    for (const e of await examsTaughtBy(tx, r.tenantId, r.from, r.to)) add(e, null);
    for (const w of r.wards) for (const x of await examsOfLearner(tx, r.tenantId, w.personId, r.from, r.to)) add(x.exam, x.sitting, w);
    return [...out.values()];
  },
};

// office-hour bookings (S1-OFF, docs/adr/088), behind the switch `office`: those the person is in — as the member of the
// staff, the one who comes or the one who booked — and a guardian's ward's as a guardian reads them; a room's name, never
// the call's address (it stays in the app)
const officeHours: CalendarSource = {
  kind: 'office_hours',
  async items(tx, r) {
    if (!(await featureOn(tx, r.tenantId, 'office'))) return [];
    const rooms = await roomsOf(tx, r);
    const category = r.word('inst.calendar.kind.office_hours');
    const wards = new Map(r.wards.map(w => [w.personId, w]));
    const out = new Map<string, FeedItem>();
    const lists = [
      await officeBookingsOf(tx, r.tenantId, r.personId, r.from, r.to),
      ...(await Promise.all(r.wards.map(w => officeBookingsOf(tx, r.tenantId, w.personId, r.from, r.to)))),
    ];
    for (const b of lists.flat()) {
      if (b.status !== 'confirmed' || out.has(b.id)) continue;
      // a booking for a ward the person did not take part in themselves carries the ward's name
      const ward = b.attendeeId !== r.personId && b.staffId !== r.personId ? wards.get(b.attendeeId) : undefined;
      const summary = r.word('inst.calendar.item.office');
      const location = b.place.resourceId !== null ? rooms.get(b.place.resourceId) : undefined;
      out.set(b.id, {
        kind: 'office_hours',
        uid: ward ? uid('office', b.id, wardMark(r.tenantId, ward.personId)) : uid('office', b.id),
        start: { at: b.startsAt },
        end: { at: b.endsAt },
        summary: ward ? forWard(r, ward.name, summary) : summary,
        ...(location !== undefined ? { location } : {}),
        categories: [category],
      });
    }
    return [...out.values()];
  },
};

/** the kinds every feed may hold, in CALENDAR_KINDS order */
export const BUILT_IN_SOURCES: readonly CalendarSource[] = [lessons, syllabus, releases, assignments, schoolCalendar, exams, officeHours];

/** A whole feed as its person may read it now: the iCalendar text and how many events it holds. */
export async function feedOf(
  tx: TenancyTx,
  f: CalendarFeed,
  now: number,
  words: Catalogs,
  sources: readonly CalendarSource[] = BUILT_IN_SOURCES,
): Promise<{ ics: string; count: number }> {
  const [timeZone, prefs, tenant, relations] = await Promise.all([
    tenantTimeZone(tx, f.tenantId),
    tx.notify.prefs(),
    tx.tenancy.getTenant(f.tenantId),
    tx.access.relations(f.tenantId),
  ]);
  const locale = prefs.locale;
  const word = (key: string, params: Readonly<Record<string, string>> = {}): string => message(words, locale, key, params);
  const wardIds = [...new Set(relations.filter(x => x.subjectId === f.personId && x.relation === 'guardian_of').map(x => x.objectId))];
  const names = new Map((wardIds.length ? await tx.tenancy.people(f.tenantId, wardIds) : []).map(p => [p.personId, p.displayName]));
  const today = dayAt(now, timeZone);
  const fromDay = addDays(today, -L.pastDays);
  const toDay = addDays(today, L.aheadDays);
  const r: FeedReader = {
    tenantId: f.tenantId,
    personId: f.personId,
    timeZone,
    from: instantOf(fromDay, '00:00', timeZone),
    to: instantOf(addDays(toDay, 1), '00:00', timeZone),
    fromDay,
    toDay,
    // a ward with no name the person may read is named by the word for a ward
    wards: wardIds.map(id => ({ personId: id, name: names.get(id) ?? word('inst.calendar.item.ward_unnamed') })),
    word,
  };
  const kinds = new Set<string>(f.kinds);
  const all = new Map<string, FeedItem>();
  for (const s of sources)
    if (kinds.has(s.kind) || !(CALENDAR_KINDS as readonly string[]).includes(s.kind))
      for (const item of await s.items(tx, r)) if (!all.has(item.uid)) all.set(item.uid, item);
  const startOf = (w: IcsWhen): number => ('at' in w ? w.at : instantOf(w.day, '00:00', timeZone));
  const events = [...all.values()].sort((a, b) => startOf(a.start) - startOf(b.start) || a.uid.localeCompare(b.uid)).slice(0, L.maxEvents);
  const ics = icsCalendar({
    prodId: '-//Noema Academy//Calendar feed//EN',
    name: word('inst.calendar.feed.name', { tenant: tenant?.name ?? '' }),
    description: word('inst.calendar.feed.description'),
    refreshMinutes: L.refreshMinutes,
    stamp: now,
    events,
  });
  return { ics, count: events.length };
}

/* ── the operations ──────────────────────────────────────────────────────────────────────────────────────────────── */

export function handleCalendarOperations(bus: OperationBus, d: CalendarDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/integ',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const denied = (tx: TenancyTx, ctx: CallContext, tenantId: string, op: string, reason: string) =>
    tx.audit.append(
      { tenantId, action: op, target: null, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null },
      d.now(),
    );

  /** a person (never an agent or a service), a member of the tenant, the switch on; a writer is not being erased */
  const gate = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, write: boolean): Promise<Result<true>> => {
    const member = await check(tx, ctx.principal.id, 'tenant.read', { tenantId }, { now: d.now() }, 'tenant', ctx.correlationId);
    if (!member.ok) return member;
    if (ctx.principal.kind === 'agent' || ctx.principal.kind === 'service') {
      await denied(tx, ctx, tenantId, op, 'not_a_person');
      return err(notAPerson(op));
    }
    if (!(await featureOn(tx, tenantId, 'calendar'))) {
      await denied(tx, ctx, tenantId, op, 'switched_off');
      return err(switchedOff(op));
    }
    if (write && !(await tx.classroom.writable(tenantId))) {
      await denied(tx, ctx, tenantId, op, 'erasing');
      return err(calendarRule('erasing'));
    }
    return ok(true);
  };

  const tokenOf = (f: CalendarFeed): Promise<string> => {
    if (!d.sign) throw noCalendarKey();
    return d.sign(feedTokenMessage(f));
  };
  const urlOf = (token: string): string => `${d.feedBase.replace(/\/+$/, '')}/${token}.ics`;
  /** where the feed stands, and its address while it works */
  const view = async (tenantId: string, f: CalendarFeed | null) => {
    if (!f) return { tenantId, state: 'none' as FeedState };
    const base = {
      tenantId,
      feedId: f.id,
      kinds: [...f.kinds],
      version: f.version,
      createdAt: iso(f.createdAt),
      ...(f.lastReadAt !== null ? { lastReadAt: iso(f.lastReadAt) } : {}),
    };
    if (f.revokedAt !== null) return { ...base, state: 'disconnected' as FeedState, disconnectedAt: iso(f.revokedAt) };
    const token = await tokenOf(f);
    if (!sameText(sha256Hex(token), f.tokenHash)) return { ...base, state: 'key_changed' as FeedState };
    const url = urlOf(token);
    return { ...base, state: 'connected' as FeedState, url, webcalUrl: url.replace(/^https?:\/\//, 'webcal://') };
  };
  const sameKinds = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every(k => b.includes(k));

  bus.handle('integ.connect_calendar', async (input: { tenantId: string; kinds?: CalendarKind[]; reset?: boolean }, ctx) => {
    const person = ctx.principal.id;
    const op = 'integ.connect_calendar';
    return d.transact(person, async tx => {
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const now = d.now();
      const was = await tx.calendar.feed(input.tenantId, person);
      const kinds = CALENDAR_KINDS.filter(k => (input.kinds ?? was?.kinds ?? CALENDAR_KINDS).includes(k));
      if (!kinds.length) return err(calendarRule('no_kinds'));
      const live = was !== null && was.revokedAt === null && sameText(sha256Hex(await tokenOf(was)), was.tokenHash);
      const renew = !live || input.reset === true;
      if (!renew && sameKinds(kinds, was.kinds)) return ok({ data: await view(input.tenantId, was), noop: true });
      const base: CalendarFeed = was ?? {
        id: safeId('cf_', d.newId()),
        tenantId: input.tenantId,
        personId: person,
        version: 0,
        tokenHash: '',
        kinds,
        createdAt: now,
        updatedAt: now,
        lastReadAt: null,
        revokedAt: null,
      };
      let next: CalendarFeed = { ...base, kinds, updatedAt: now };
      if (renew) {
        const v = { ...next, version: base.version + 1 };
        next = { ...v, tokenHash: sha256Hex(await tokenOf(v)), lastReadAt: null, revokedAt: null };
      }
      if (!(await tx.calendar.saveFeed(next, was?.version ?? 0)))
        return err(new NoemaError('state.stale_revision', 'the feed changed meanwhile', { params: { revision: was?.version ?? 0 } }));
      await audited(tx, ctx, now, input.tenantId, op, next.id, [renew ? (was ? 'new_address' : 'made') : 'kinds']);
      const ev = event(ctx, 'noema.integ.CalendarConnected.v1', next.id, input.tenantId, {
        tenantId: input.tenantId,
        feedId: next.id,
        version: next.version,
        kinds: [...kinds],
        reset: renew && was !== null,
      });
      await tx.outbox.append([ev]);
      return ok({ data: await view(input.tenantId, next), events: [ev.id] });
    });
  });

  bus.handle('integ.get_feed_url', async (input: { tenantId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'integ.get_feed_url', input.tenantId, false);
      if (!g.ok) return g;
      return ok({ data: await view(input.tenantId, await tx.calendar.feed(input.tenantId, ctx.principal.id)) });
    }),
  );

  bus.handle('integ.disconnect_calendar', async (input: { tenantId: string }, ctx) => {
    const person = ctx.principal.id;
    const op = 'integ.disconnect_calendar';
    return d.transact(person, async tx => {
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const now = d.now();
      const was = await tx.calendar.feed(input.tenantId, person);
      if (!was || was.revokedAt !== null) return ok({ data: await view(input.tenantId, was), noop: true });
      const next: CalendarFeed = { ...was, revokedAt: now, updatedAt: now };
      if (!(await tx.calendar.saveFeed(next, was.version)))
        return err(new NoemaError('state.stale_revision', 'the feed changed meanwhile', { params: { revision: was.version } }));
      await audited(tx, ctx, now, input.tenantId, op, was.id);
      const ev = event(ctx, 'noema.integ.CalendarDisconnected.v1', was.id, input.tenantId, { tenantId: input.tenantId, feedId: was.id });
      await tx.outbox.append([ev]);
      return ok({ data: await view(input.tenantId, next), events: [ev.id] });
    });
  });
}

/* ── the feed ────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** who asks for a feed before anyone is known */
const NOBODY = 'anonymous';
const plain = (status: number, extra: Record<string, string> = {}): Response =>
  new Response(status === 404 ? 'Not found\n' : null, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });

/**
 * The feeds, for calendar apps: GET or HEAD `/calendar/v1/<token>.ics`. An address that is unknown, reset, disconnected,
 * of a person no longer an active member, of a tenant whose switch is off, or signed with another key answers 404 —
 * the same for every case, so an address tells nothing about who it was. The answer is the person's calendar now, with
 * an ETag (If-None-Match: 304), never kept by a shared cache, never sent to a referrer, never indexed.
 */
export function calendarFeedEndpoint(d: CalendarDeps): (req: Request) => Promise<Response> {
  const sources = [...BUILT_IN_SOURCES, ...(d.sources ?? [])];
  return async req => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return plain(405, { allow: 'GET, HEAD' });
    const path = new URL(req.url).pathname;
    const m = new RegExp(`^${CALENDAR_FEED_PREFIX}/([^/]+)\\.ics$`).exec(path);
    const token = m?.[1] ?? '';
    if (!new RegExp(CALENDAR_TOKEN_PATTERN).test(token)) return plain(404);
    if (!d.sign) return plain(503, { 'retry-after': '3600' });
    // the client first, before any address is looked up: one client trying addresses reaches the database only so often
    const client = d.clientOf ? d.clientOf(req) : 'unknown';
    if (d.clientLimiter) {
      const r = await d.clientLimiter.take(client);
      if (!r.allowed) return plain(429, { 'retry-after': String(Math.max(1, r.resetSec)) });
    }
    // a client that tried addresses that are none: refused on its own budget, or once everyone's misses are spent (S1-R2-02)
    if (d.missLimiter) {
      const mine = await d.missLimiter.take(client, 0);
      const missed = mine.remaining < d.missLimiter.policy.limit;
      const all = missed && d.allMisses ? await d.allMisses.take('all', 0) : null;
      if (mine.remaining <= 0 || (all && all.remaining <= 0))
        return plain(429, { 'retry-after': String(Math.max(1, Math.min(mine.resetSec, all?.resetSec ?? mine.resetSec))) });
    }
    const hash = sha256Hex(token);
    const now = d.now();
    const f = await d.transact(NOBODY, tx => tx.calendar.use(hash, now, L.readMarkEveryMs));
    if (!f || !sameText(await d.sign(feedTokenMessage(f)), token)) {
      await d.missLimiter?.take(client);
      await d.allMisses?.take('all');
      return plain(404);
    }
    // then the feed, once the address is one (an address that is none takes no counter)
    if (d.limiter) {
      const r = await d.limiter.take(hash);
      if (!r.allowed) return plain(429, { 'retry-after': String(Math.max(1, r.resetSec)) });
    }
    const { ics } = await d.transact(f.personId, tx => feedOf(tx, f, now, d.words, sources));
    // the ETag leaves DTSTAMP out (the time of writing): the same calendar is the same tag
    const etag = `"${sha256Hex(ics.replace(/\r\nDTSTAMP:[0-9TZ]+/g, '')).slice(0, 32)}"`;
    const headers = {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': 'inline; filename="noema-academy.ics"',
      'cache-control': 'private, no-cache',
      etag,
      'referrer-policy': 'no-referrer',
      'x-robots-tag': 'noindex, nofollow',
      'x-content-type-options': 'nosniff',
    };
    const asked = req.headers.get('if-none-match');
    if (asked !== null && asked.split(',').some(t => t.trim() === etag)) return new Response(null, { status: 304, headers });
    return new Response(req.method === 'HEAD' ? null : ics, { status: 200, headers });
  };
}

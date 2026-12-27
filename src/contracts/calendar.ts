/**
 * A person's calendar feed (plan L4-ICS, docs/adr/085), shared by the operations' schemas (catalog/calendar.ts), the
 * CalendarFeedStore port and its adapters, and the integrations feature.
 *
 *  · One feed per person and tenant: a secret address a calendar app subscribes to (Google, Apple, Outlook poll it),
 *    `<api>/calendar/v1/<token>.ics`. The token is HMAC-SHA-256 of the feed's id and version under the server's calendar
 *    key (NOEMA_CALENDAR_KEY), base64url: the server can show the address again without keeping it, and keeps only its
 *    SHA-256 (`tokenHash`) to find the feed. A reset gives a new version (a new address; the old one stops at once); a
 *    disconnect revokes it.
 *  · What it holds is what the person may read now, worked out on every fetch as that person (row-level security):
 *    their lessons (D1-SYL), the days of their classes' syllabus steps and when content opens, the due times of the
 *    assignments they hand in or set, the periods of their school's calendar (S1-HIER) — and a guardian's, those of
 *    their wards that a guardian may already read (the lessons and calendar of the classes the ward is in, the
 *    assignments' titles and due times: docs/adr/046). Each kind can be left out (`kinds`).
 *  · New kinds come with the tasks that bring their data: exam sittings (S1-ASM, `exams`) and office-hour bookings
 *    (S1-OFF, `office_hours`) add their kind here and a source to the feed (src/features/integrations/application/
 *    calendar.ts, CalendarSource).
 */

export const CALENDAR_FEED_ID_PATTERN = '^cf_[A-Za-z0-9_-]{6,64}$';
/** a feed's token: base64url of HMAC-SHA-256 (32 bytes, 43 characters) */
export const CALENDAR_TOKEN_PATTERN = '^[A-Za-z0-9_-]{43}$';
/** the path the feeds are served under: `<prefix>/<token>.ics` */
export const CALENDAR_FEED_PREFIX = '/calendar/v1';

/** What a feed can hold; each one the person may leave out. */
export const CALENDAR_KINDS = ['lessons', 'syllabus', 'releases', 'assignments', 'school_calendar', 'exams', 'office_hours'] as const;
export type CalendarKind = (typeof CALENDAR_KINDS)[number];

/** Why a calendar operation is refused (params.rule of input.constraint; words inst.calendar.problem.<rule>). */
export const CALENDAR_RULES = ['erasing', 'not_a_person', 'no_kinds'] as const;
export type CalendarRule = (typeof CALENDAR_RULES)[number];

/** Where a feed stands for its person (integ.get_feed_url). */
export const FEED_STATES = ['none', 'connected', 'disconnected', 'key_changed'] as const;
export type FeedState = (typeof FEED_STATES)[number];

export const CALENDAR_LIMITS = Object.freeze({
  /** how far back a feed reaches, in days (a calendar keeps what it saw) */
  pastDays: 35,
  /** how far ahead, in days (a timetable runs at most 400 days) */
  aheadDays: 400,
  /** the most events one feed holds (the earliest first are kept) */
  maxEvents: 5000,
  /** how often a calendar app should look again (REFRESH-INTERVAL, X-PUBLISHED-TTL), in minutes */
  refreshMinutes: 60,
  /** a fetch is noted on the feed at most this often (lastReadAt: the person sees the subscription works) */
  readMarkEveryMs: 3_600_000,
  /** fetches of one feed in an hour; past it 429 */
  fetchesPerHour: 120,
  /**
   * fetches from one client address in an hour, before any address is looked up (phase-4 review S1-11); generous, since a
   * calendar service (Google's, Microsoft's) fetches everyone's feeds from few addresses
   */
  fetchesPerClientHour: 3600,
  /** addresses that are no feed, from one client in an hour: past it the client is refused before any look-up (a calendar
   *  app with good addresses never misses; phase-4 review S1-R2-02) */
  missesPerClientHour: 60,
  /** addresses that are no feed, from everyone in an hour: past it only the clients that missed are refused (S1-R2-02) */
  missesPerHour: 2000,
  /** the most counters a limiter of the feeds keeps (the least recently used go first: S1-11) */
  limiterKeys: 50_000,
});

/** A person's feed in a tenant. */
export interface CalendarFeed {
  readonly id: string;
  readonly tenantId: string;
  readonly personId: string;
  /** from 1; a reset adds one (a new address) */
  readonly version: number;
  /** SHA-256 (hex) of the current token */
  readonly tokenHash: string;
  /** what it holds */
  readonly kinds: readonly CalendarKind[];
  readonly createdAt: number;
  readonly updatedAt: number;
  /** when a calendar app last fetched it (noted at most once an hour; null: never since the last reset) */
  readonly lastReadAt: number | null;
  /** when it was disconnected (null: live) */
  readonly revokedAt: number | null;
}

/** The message a feed's token signs: its tenant, person, id and version. */
export const feedTokenMessage = (f: Pick<CalendarFeed, 'tenantId' | 'personId' | 'id' | 'version'>): string =>
  `noema.calendar|${f.tenantId}|${f.personId}|${f.id}|${String(f.version)}`;

/**
 * iCalendar (RFC 5545) for every calendar the server writes: the feed of a person (L4-ICS, docs/adr/083), the timetable
 * export (class.export_ics, D1-SYL) and a tutor's lessons (tutor.get_calendar, docs/adr/044). One writer, so every file
 * keeps the same rules:
 *
 *  · Times are UTC (`…Z`): each event's instant is exact, so no VTIMEZONE is needed; a day is a DATE (`VALUE=DATE`), its
 *    end the day after (DTEND is exclusive). An instant with no end (a due time, the moment content opens) has no DTEND:
 *    it lasts no time (RFC 5545 3.6.1).
 *  · UID: given by the caller, stable for the same thing (the calendar app updates the event instead of adding one);
 *    DTSTAMP: when the file was written.
 *  · TEXT values escape backslash, semicolon, comma and line breaks (3.3.11); other control characters are dropped.
 *  · Lines end with CRLF and are folded at 75 octets, never inside a UTF-8 character (3.1).
 *
 * `icsProblems` checks a file against these rules and the structure RFC 5545 asks for (the gate's validator).
 */

/** A DATE-TIME (epoch ms, written in UTC) or a DATE (YYYY-MM-DD). */
export type IcsWhen = { readonly at: number } | { readonly day: string };

export interface IcsEvent {
  /** stable for the same thing; unique in the file */
  readonly uid: string;
  readonly start: IcsWhen;
  /** a DATE-TIME after `start`, or a DATE after it; none: a day lasts that day, an instant no time */
  readonly end?: IcsWhen;
  readonly summary: string;
  readonly location?: string;
  readonly description?: string;
  readonly categories?: readonly string[];
  readonly status?: 'CONFIRMED' | 'TENTATIVE' | 'CANCELLED';
  /** takes no time in the person's day (a due time, a holiday): TRANSP:TRANSPARENT */
  readonly free?: boolean;
}

export interface IcsCalendar {
  /** PRODID, e.g. -//Noema Academy//Feed//EN */
  readonly prodId: string;
  /** the calendar's name (NAME of RFC 7986, and X-WR-CALNAME) */
  readonly name?: string;
  readonly description?: string;
  /** how often a subscriber should look again (REFRESH-INTERVAL of RFC 7986, X-PUBLISHED-TTL) */
  readonly refreshMinutes?: number;
  /** when it was written (every DTSTAMP) */
  readonly stamp: number;
  readonly events: readonly IcsEvent[];
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const utc = (t: number): string =>
  new Date(t)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
const date = (day: string): string => day.replace(/-/g, '');
/** the day after a YYYY-MM-DD (no time zone: days only) */
export const dayAfter = (day: string): string => {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
};
const isDayWhen = (w: IcsWhen): w is { readonly day: string } => 'day' in w;
// eslint-disable-next-line no-control-regex -- RFC 5545 TEXT allows no control characters but HTAB (line breaks escaped)
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** RFC 5545 TEXT: backslash, semicolon, comma and line breaks escaped; other control characters dropped */
export const icsText = (s: string): string =>
  s
    .replace(CONTROL, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');

/** A UID's characters: what is safe in any calendar app (the rest becomes `-`). */
export const icsUid = (s: string): string => s.replace(/[^A-Za-z0-9@._:-]/g, '-');

const utf8 = new TextEncoder();
/** A content line folded at 75 octets (RFC 5545 3.1), never inside a UTF-8 character. */
function fold(line: string): string {
  const out: string[] = [];
  let cur = '';
  let size = 0;
  for (const ch of line) {
    const n = utf8.encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = '';
      size = 0;
    }
    cur += ch;
    size += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const when = (name: 'DTSTART' | 'DTEND', w: IcsWhen): string =>
  isDayWhen(w) ? `${name};VALUE=DATE:${date(w.day)}` : `${name}:${utc(w.at)}`;

/** An iCalendar file of the events, in their order. */
export function icsCalendar(c: IcsCalendar): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:${c.prodId}`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  if (c.name !== undefined) lines.push(`NAME:${icsText(c.name)}`, `X-WR-CALNAME:${icsText(c.name)}`);
  if (c.description !== undefined) lines.push(`DESCRIPTION:${icsText(c.description)}`, `X-WR-CALDESC:${icsText(c.description)}`);
  if (c.refreshMinutes !== undefined) {
    const d = `PT${String(Math.max(1, Math.round(c.refreshMinutes)))}M`;
    lines.push(`REFRESH-INTERVAL;VALUE=DURATION:${d}`, `X-PUBLISHED-TTL:${d}`);
  }
  const stamp = utc(c.stamp);
  for (const e of c.events) {
    const end = e.end ?? (isDayWhen(e.start) ? { day: dayAfter(e.start.day) } : undefined);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${icsUid(e.uid)}`,
      `DTSTAMP:${stamp}`,
      when('DTSTART', e.start),
      ...(end ? [when('DTEND', end)] : []),
      `SUMMARY:${icsText(e.summary)}`,
      ...(e.location ? [`LOCATION:${icsText(e.location)}`] : []),
      ...(e.description ? [`DESCRIPTION:${icsText(e.description)}`] : []),
      ...(e.categories?.length ? [`CATEGORIES:${e.categories.map(icsText).join(',')}`] : []),
      `STATUS:${e.status ?? 'CONFIRMED'}`,
      ...(e.free ? ['TRANSP:TRANSPARENT'] : []),
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/* ── the validator ──────────────────────────────────────────────────────────────────────────────────────────────────── */

const NAME = '[A-Za-z0-9-]+';
const PARAM_VALUE = '(?:"[^"\\u0000-\\u001f]*"|[^";:,\\u0000-\\u001f]*)';
const CONTENT_LINE = new RegExp(`^(${NAME})((?:;${NAME}=${PARAM_VALUE}(?:,${PARAM_VALUE})*)*):(.*)$`);
const DATE_TIME_UTC = /^\d{8}T\d{6}Z$/;
const DATE_ONLY = /^\d{8}$/;
const TEXT_PROPS = new Set(['SUMMARY', 'LOCATION', 'DESCRIPTION', 'NAME', 'X-WR-CALNAME', 'X-WR-CALDESC']);
const ONCE_IN_EVENT = ['UID', 'DTSTAMP', 'DTSTART', 'DTEND', 'DURATION', 'SUMMARY', 'LOCATION', 'DESCRIPTION', 'STATUS', 'TRANSP'];

const valueOf = (s: string): number | null => {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z)?$/.exec(s);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0));
  return utc(t).startsWith(s.slice(0, 8)) ? t : null;
};

/**
 * What is wrong with an iCalendar text, by RFC 5545 (empty: nothing): CRLF line breaks and a final CRLF, physical lines
 * of at most 75 octets, content lines `name *(;param=value) : value` with no control characters, BEGIN/END nested and
 * one VCALENDAR with VERSION:2.0 and PRODID, each VEVENT with one UID (unique in the file), DTSTAMP (UTC) and DTSTART,
 * DTEND of the same value type and after DTSTART (never with DURATION), TEXT values escaped.
 */
export function icsProblems(text: string): string[] {
  const out: string[] = [];
  if (!text.endsWith('\r\n')) out.push('the text does not end with CRLF');
  if (/\r(?!\n)|(?<!\r)\n/.test(text)) out.push('a line break that is not CRLF');
  const physical = text.split('\r\n').slice(0, -1);
  physical.forEach((l, i) => {
    if (utf8.encode(l).length > 75) out.push(`line ${String(i + 1)} is longer than 75 octets`);
  });
  const lines: string[] = [];
  for (const l of physical) {
    if (l.startsWith(' ') || l.startsWith('\t')) {
      if (!lines.length) out.push('a continuation line first');
      else lines.push(`${lines.pop() ?? ''}${l.slice(1)}`);
    } else lines.push(l);
  }
  const stack: string[] = [];
  let calendars = 0;
  let props: Map<string, string[]> = new Map();
  const calendarProps = new Map<string, number>();
  const uids = new Set<string>();
  for (const [i, line] of lines.entries()) {
    const m = CONTENT_LINE.exec(line);
    if (!m) {
      out.push(`content line ${String(i + 1)} is not name[;params]:value: ${line.slice(0, 60)}`);
      continue;
    }
    const name = (m[1] ?? '').toUpperCase();
    const params = m[2] ?? '';
    const value = m[3] ?? '';
    // eslint-disable-next-line no-control-regex -- the check itself
    if (/[\u0000-\u0008\u000a-\u001f\u007f]/.test(value)) out.push(`${name}: a control character in the value`);
    if (name === 'BEGIN') {
      if (!stack.length && value !== 'VCALENDAR') out.push(`BEGIN:${value} outside VCALENDAR`);
      if (value === 'VCALENDAR') calendars++;
      if (value === 'VEVENT') props = new Map();
      stack.push(value);
      continue;
    }
    if (name === 'END') {
      const open = stack.pop();
      if (open !== value) out.push(`END:${value} closes ${open ?? 'nothing'}`);
      if (value === 'VEVENT') out.push(...eventProblems(props, uids));
      continue;
    }
    if (!stack.length) {
      out.push(`${name} outside VCALENDAR`);
      continue;
    }
    if (TEXT_PROPS.has(name) && !escapedText(value)) out.push(`${name}: TEXT not escaped: ${value.slice(0, 60)}`);
    if (stack[stack.length - 1] === 'VCALENDAR') calendarProps.set(name, (calendarProps.get(name) ?? 0) + 1);
    if (stack[stack.length - 1] === 'VEVENT') props.set(name, [...(props.get(name) ?? []), `${params}:${value}`]);
  }
  if (stack.length) out.push(`${stack.join(' > ')} not closed`);
  if (calendars !== 1) out.push(`${String(calendars)} VCALENDARs (one expected)`);
  if (calendarProps.get('VERSION') !== 1) out.push('VCALENDAR needs VERSION once');
  if (calendarProps.get('PRODID') !== 1) out.push('VCALENDAR needs PRODID once');
  if (!lines.includes('VERSION:2.0')) out.push('VERSION is not 2.0');
  return out;
}

/** a TEXT value: every `;` and `,` escaped, and a backslash only before `\\ ; , n N` */
function escapedText(v: string): boolean {
  for (let i = 0; i < v.length; i++) {
    const c = v[i];
    if (c === ';' || c === ',') return false;
    if (c === '\\') {
      if (!'\\;,nN'.includes(v[i + 1] ?? 'x')) return false;
      i++;
    }
  }
  return true;
}

function eventProblems(props: Map<string, string[]>, uids: Set<string>): string[] {
  const out: string[] = [];
  const one = (n: string): string | null => props.get(n)?.[0] ?? null;
  for (const n of ONCE_IN_EVENT) if ((props.get(n)?.length ?? 0) > 1) out.push(`VEVENT: ${n} more than once`);
  const uid = one('UID')?.slice(1) ?? null;
  if (!uid) out.push('VEVENT without UID');
  else if (uids.has(uid)) out.push(`VEVENT: UID ${uid} twice`);
  else uids.add(uid);
  const stamp = one('DTSTAMP');
  if (!stamp || !stamp.startsWith(':') || !DATE_TIME_UTC.test(stamp.slice(1))) out.push(`VEVENT ${uid ?? ''}: DTSTAMP missing or not UTC`);
  const start = one('DTSTART');
  const end = one('DTEND');
  if (end && props.has('DURATION')) out.push(`VEVENT ${uid ?? ''}: both DTEND and DURATION`);
  const parse = (p: string | null): { date: boolean; t: number | null } | null => {
    if (p === null) return null;
    const params = p.slice(0, p.indexOf(':'));
    const v = p.slice(p.indexOf(':') + 1);
    const isDate = /;VALUE=DATE(?![-A-Z])/i.test(params);
    const okShape = isDate ? DATE_ONLY.test(v) : DATE_TIME_UTC.test(v);
    return { date: isDate, t: okShape ? valueOf(v) : null };
  };
  const s = parse(start);
  const e = parse(end);
  if (!s) out.push(`VEVENT ${uid ?? ''}: no DTSTART`);
  else if (s.t === null) out.push(`VEVENT ${uid ?? ''}: DTSTART is not a valid DATE or UTC DATE-TIME`);
  if (e) {
    if (e.t === null) out.push(`VEVENT ${uid ?? ''}: DTEND is not a valid DATE or UTC DATE-TIME`);
    else if (s && s.t !== null) {
      if (e.date !== s.date) out.push(`VEVENT ${uid ?? ''}: DTEND and DTSTART of different value types`);
      else if (e.t <= s.t) out.push(`VEVENT ${uid ?? ''}: DTEND not after DTSTART`);
    }
  }
  return out;
}

export const isIcsDay = (s: string): boolean => DAY_RE.test(s);

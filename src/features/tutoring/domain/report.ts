/**
 * A progress report's figures and a calendar file (plan T1-TUT, docs/adr/044). Pure.
 *
 *  · Figures of a period [from, to): lessons held (confirmed, ended by `now` and inside the period), their minutes,
 *    cancellings (late ones among them), lessons still to come in the period, and what is owed per currency.
 *  · A calendar (RFC 5545) of bookings: one VEVENT per confirmed booking, times in UTC, the booking's id as its UID, so
 *    a calendar that imports it again updates the same events; a cancelled booking is sent as STATUS:CANCELLED.
 */
import type { Balance } from '../../../contracts/payments.ts';
import type { Booking, ReportFigures } from '../../../contracts/tutoring.ts';

export function reportFigures(
  bookings: readonly Booking[],
  balances: readonly Balance[],
  from: number,
  to: number,
  now: number,
): ReportFigures {
  const inside = bookings.filter(b => b.startsAt >= from && b.startsAt < to);
  const held = inside.filter(b => b.status === 'confirmed' && b.endsAt <= now);
  const cancelled = inside.filter(b => b.status === 'cancelled');
  return {
    lessons: held.length,
    minutes: held.reduce((s, b) => s + Math.round((b.endsAt - b.startsAt) / 60_000), 0),
    cancelled: cancelled.length,
    lateCancelled: cancelled.filter(b => b.late).length,
    upcoming: inside.filter(b => b.status === 'confirmed' && b.endsAt > now).length,
    balances: balances.map(b => ({ currency: b.currency, owed: b.owed })),
  };
}

/** Two figures are the same (a report is sent only as it was previewed). */
export const sameFigures = (a: ReportFigures, b: ReportFigures): boolean => JSON.stringify(a) === JSON.stringify(b);

const stamp = (t: number): string =>
  new Date(t)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
/** RFC 5545 text: backslash, semicolon, comma and newlines escaped */
const text = (s: string): string => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
/** lines are folded at 75 octets */
function fold(line: string): string {
  const bytes = new TextEncoder();
  const out: string[] = [];
  let cur = '';
  for (const ch of line) {
    if (bytes.encode(cur + ch).length > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = ch;
    } else cur += ch;
  }
  out.push(cur);
  return out.join('\r\n ');
}

/** An iCalendar file of the bookings; `title` names each event (the caller's own words, in their language). */
export function calendar(bookings: readonly Booking[], title: (b: Booking) => string, now: number, host = 'noema'): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${host}//tutoring//EN`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const b of [...bookings].sort((x, y) => x.startsAt - y.startsAt)) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${b.id}@${host}`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART:${stamp(b.startsAt)}`,
      `DTEND:${stamp(b.endsAt)}`,
      `SUMMARY:${text(title(b))}`,
      `STATUS:${b.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayAfter, icsCalendar, icsProblems, icsText, icsUid } from './ics.ts';

const T = Date.UTC(2027, 2, 28, 6, 0); // 28 March 2027, 06:00 UTC (08:00 → 09:00 Athens: the night DST began)

test('RFC 5545: CRLF, folding at 75 octets in whole UTF-8 characters, escaped TEXT, UTC times, DATE days', () => {
  const long = 'Μαθηματικά, «κλάσματα»; δεκαδικοί\\ και ποσοστά — '.repeat(4);
  const ics = icsCalendar({
    prodId: '-//Noema Academy//Feed//EN',
    name: 'Σχολείο; Β΄, τάξη',
    refreshMinutes: 60,
    stamp: T,
    events: [
      {
        uid: 'lesson.mt_abc123@noema-academy',
        start: { at: T },
        end: { at: T + 45 * 60_000 },
        summary: long,
        location: 'Room 12, 1st floor',
      },
      {
        uid: 'period.cp_x/1@noema-academy',
        start: { day: '2027-04-30' },
        summary: 'Easter\nholiday',
        free: true,
        categories: ['Holiday', 'a,b'],
      },
      { uid: 'due.as_1@noema-academy', start: { at: T + 86_400_000 }, summary: 'Due: essay', free: true },
    ],
  });
  assert.deepEqual(icsProblems(ics), []);
  assert.ok(ics.endsWith('\r\n') && !/(?<!\r)\n/.test(ics));
  for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, line);
  // unfolded, the summary is the text escaped
  const unfolded = ics.replace(/\r\n[ \t]/g, '');
  assert.ok(unfolded.includes(`SUMMARY:${icsText(long)}`));
  assert.ok(unfolded.includes('NAME:Σχολείο\\; Β΄\\, τάξη') && unfolded.includes('X-WR-CALNAME:'));
  assert.ok(unfolded.includes('REFRESH-INTERVAL;VALUE=DURATION:PT60M'));
  assert.ok(unfolded.includes('DTSTART:20270328T060000Z') && unfolded.includes('DTEND:20270328T064500Z'));
  // a day: DATE, ending the day after (exclusive); a due time: no DTEND
  assert.ok(unfolded.includes('DTSTART;VALUE=DATE:20270430\r\nDTEND;VALUE=DATE:20270501'));
  assert.ok(
    unfolded.includes('SUMMARY:Easter\\nholiday') &&
      unfolded.includes('CATEGORIES:Holiday,a\\,b') &&
      unfolded.includes('TRANSP:TRANSPARENT'),
  );
  assert.ok(/UID:due\.as_1@noema-academy\r\nDTSTAMP:20270328T060000Z\r\nDTSTART:20270329T060000Z\r\nSUMMARY/.test(unfolded));
  assert.ok(unfolded.includes('UID:period.cp_x-1@noema-academy'), 'a UID keeps safe characters only');
});

test('TEXT: control characters dropped, line breaks escaped; UIDs and days', () => {
  assert.equal(icsText('a\u0007b\r\nc\rd;e,f\\g'), 'ab\\nc\\nd\\;e\\,f\\\\g');
  assert.equal(icsUid('lesson mt/1@x'), 'lesson-mt-1@x');
  assert.equal(dayAfter('2027-02-28'), '2027-03-01');
  assert.equal(dayAfter('2028-02-28'), '2028-02-29');
  assert.equal(dayAfter('2027-12-31'), '2028-01-01');
});

test('the validator finds what RFC 5545 forbids', () => {
  const ok = icsCalendar({ prodId: '-//x//y//EN', stamp: T, events: [{ uid: 'a@x', start: { at: T }, summary: 's' }] });
  assert.deepEqual(icsProblems(ok), []);
  const bad = (from: string, to: string): string[] => icsProblems(ok.replace(from, to));
  assert.ok(bad('UID:a@x\r\n', '').some(p => p.includes('without UID')));
  assert.ok(bad('DTSTAMP:20270328T060000Z', 'DTSTAMP:20270328T060000').some(p => p.includes('DTSTAMP')));
  assert.ok(bad('SUMMARY:s', 'SUMMARY:a,b').some(p => p.includes('not escaped')));
  assert.ok(bad('SUMMARY:s', 'SUMMARY:a\\qb').some(p => p.includes('not escaped')));
  assert.ok(bad('SUMMARY:s', `SUMMARY:${'x'.repeat(80)}`).some(p => p.includes('longer than 75')));
  assert.ok(bad('DTSTART:20270328T060000Z', 'DTSTART:20270328T060000Z\r\nDTEND:20270328T050000Z').some(p => p.includes('not after')));
  assert.ok(bad('DTSTART:20270328T060000Z', 'DTSTART:20270332T060000Z').some(p => p.includes('not a valid')));
  assert.ok(
    bad('DTSTART:20270328T060000Z', 'DTSTART;VALUE=DATE:20270328\r\nDTEND:20270329T000000Z').some(p => p.includes('different value types')),
  );
  assert.ok(bad('END:VEVENT\r\n', '').some(p => p.includes('closes')));
  assert.ok(bad('VERSION:2.0\r\n', '').some(p => p.includes('VERSION')));
  assert.ok(icsProblems(ok.replace(/\r\n/g, '\n')).some(p => p.includes('CRLF')));
  const twice = icsCalendar({
    prodId: '-//x//y//EN',
    stamp: T,
    events: [
      { uid: 'a@x', start: { at: T }, summary: 's' },
      { uid: 'a@x', start: { at: T }, summary: 's' },
    ],
  });
  assert.ok(icsProblems(twice).some(p => p.includes('twice')));
});

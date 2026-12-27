// An independent, strict iCalendar (RFC 5545) checker for the gates (review S2-16): written from the RFC's grammar, not
// from the feed's writer (src/features/integrations/domain/calendar/ics.ts), so a misunderstanding they shared would not
// pass unseen. It reads the octets as a calendar app does and returns every problem it finds (none: valid).
//
//  · §3.1  content lines end in CRLF; a physical line holds at most 75 octets; a fold is CRLF and one space or tab, and
//          never cuts a UTF-8 sequence; the stream is UTF-8 with no control character but HTAB in a value.
//  · §3.1  contentline = name *(";" param) ":" value; a name is an IANA token or an X-name; a parameter is a name, "=",
//          and values that are paramtext (no CTL, DQUOTE, ";", ":", ",") or a quoted string.
//  · §3.4, §3.6  one VCALENDAR; BEGIN and END pair up; PRODID and VERSION (2.0) once each; CALSCALE, if any, GREGORIAN.
//  · §3.6.1 a VEVENT: UID and DTSTAMP once each, DTSTART once (no METHOD), DTEND or DURATION (not both), at most once each
//          of the properties the RFC says so; DTEND after DTSTART, of the same value type; a DATE start has VALUE=DATE.
//  · §3.3  DATE, DATE-TIME (UTC "Z", or local with a TZID that a VTIMEZONE defines), real days of real months;
//          §3.3.11 TEXT escapes only \\ \; \, \n \N, and a single-valued text has no bare "," or ";".
//  · §3.8  STATUS of an event TENTATIVE, CONFIRMED or CANCELLED; TRANSP OPAQUE or TRANSPARENT; CLASS a token; SEQUENCE an
//          integer; URL a URI; UIDs unique (with RECURRENCE-ID).
'use strict';

const NAME = /^(?:[A-Za-z0-9-]+)$/;
const PARAMTEXT = /^[^\x00-\x08\x0A-\x1F\x7F";:,]*$/;
const QUOTED = /^"[^\x00-\x08\x0A-\x1F\x7F"]*"$/;
const DATE = /^(\d{4})(\d{2})(\d{2})$/;
const DATE_TIME = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/;
const DURATION = /^[+-]?P(?:\d+W|(?:\d+D)?(?:T(?:\d+H)?(?:\d+M)?(?:\d+S)?)?)$/;

const ONCE_IN_EVENT = [
  'UID', 'DTSTAMP', 'DTSTART', 'CLASS', 'CREATED', 'DESCRIPTION', 'GEO', 'LAST-MODIFIED', 'LOCATION', 'ORGANIZER',
  'PRIORITY', 'SEQUENCE', 'STATUS', 'SUMMARY', 'TRANSP', 'URL', 'RECURRENCE-ID', 'DTEND', 'DURATION',
];
const SINGLE_TEXT = ['SUMMARY', 'DESCRIPTION', 'LOCATION', 'COMMENT', 'X-WR-CALNAME', 'X-WR-CALDESC', 'UID'];
const LIST_TEXT = ['CATEGORIES', 'RESOURCES'];

function validDate(y, m, d) {
  if (m < 1 || m > 12 || d < 1) return false;
  const days = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return d <= days[m - 1];
}

/** a parameter list ";A=b;C="d",e" → [[name, [values]]] or null when it does not parse */
function paramsOf(text) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] !== ';') return null;
    i++;
    const eq = text.indexOf('=', i);
    if (eq < 0) return null;
    const name = text.slice(i, eq);
    if (!NAME.test(name)) return null;
    i = eq + 1;
    const values = [];
    for (;;) {
      let v;
      if (text[i] === '"') {
        const end = text.indexOf('"', i + 1);
        if (end < 0) return null;
        v = text.slice(i, end + 1);
        if (!QUOTED.test(v)) return null;
        i = end + 1;
      } else {
        let j = i;
        while (j < text.length && text[j] !== ',' && text[j] !== ';') j++;
        v = text.slice(i, j);
        if (!PARAMTEXT.test(v)) return null;
        i = j;
      }
      values.push(v.startsWith('"') ? v.slice(1, -1) : v);
      if (text[i] === ',') {
        i++;
        continue;
      }
      break;
    }
    out.push([name.toUpperCase(), values]);
  }
  return out;
}

/** split a content line at the colon that ends its name and parameters (a colon inside a quoted value does not count) */
function splitLine(line) {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (c === ':' && !quoted) return [line.slice(0, i), line.slice(i + 1)];
  }
  return null;
}

/** a TEXT value's problems: only the RFC's escapes; in a single value no bare "," or ";" */
function textProblems(value, single) {
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c === '\\') {
      const n = value[i + 1];
      if (!['\\', ';', ',', 'n', 'N'].includes(n)) return `a backslash before ${JSON.stringify(n ?? 'the end')}`;
      i++;
    } else if (single && (c === ',' || c === ';')) return `an unescaped ${JSON.stringify(c)}`;
    else if (!single && c === ';') return 'an unescaped ";"';
  }
  return null;
}

/**
 * The problems of an iCalendar stream (a string or octets): [] when it is valid by the rules above.
 * @param {string | Uint8Array} input
 * @returns {string[]}
 */
function rfc5545Problems(input) {
  const problems = [];
  const bytes = typeof input === 'string' ? Buffer.from(input, 'utf8') : Buffer.from(input);
  const say = (where, what) => problems.push(`${where}: ${what}`);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return ['the stream is not UTF-8'];
  }
  if (!text.endsWith('\r\n')) say('end', 'the last line does not end in CRLF');
  if (/\r(?!\n)|(?<!\r)\n/.test(text)) say('stream', 'a line break that is not CRLF');
  const physical = text.split('\r\n');
  if (physical.at(-1) === '') physical.pop();
  // physical lines: at most 75 octets, each one valid UTF-8 on its own (a fold never cuts a character)
  physical.forEach((l, i) => {
    const b = Buffer.from(l, 'utf8');
    if (b.length > 75) say(`line ${i + 1}`, `${b.length} octets (more than 75)`);
  });
  for (let off = 0, i = 0; i < physical.length; i++) {
    const len = Buffer.byteLength(physical[i], 'utf8');
    const piece = bytes.subarray(off, off + len);
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(piece);
    } catch {
      say(`line ${i + 1}`, 'a fold cuts a UTF-8 character');
    }
    off += len + 2;
  }
  // unfold
  const lines = [];
  physical.forEach((l, i) => {
    if (l.startsWith(' ') || l.startsWith('\t')) {
      if (!lines.length) say(`line ${i + 1}`, 'a continuation with nothing before it');
      else lines[lines.length - 1].text += l.slice(1);
    } else lines.push({ text: l, at: i + 1 });
  });
  // parse and nest
  const root = { name: 'ROOT', props: [], children: [] };
  const stack = [root];
  for (const { text: line, at } of lines) {
    const where = `line ${at}`;
    if (line === '') {
      say(where, 'an empty content line');
      continue;
    }
    const parts = splitLine(line);
    if (!parts) {
      say(where, 'no ":" after the name');
      continue;
    }
    const [head, value] = parts;
    const semi = head.indexOf(';');
    const name = (semi < 0 ? head : head.slice(0, semi)).toUpperCase();
    if (!NAME.test(name)) say(where, `a name that is not a token: ${JSON.stringify(name)}`);
    const params = paramsOf(semi < 0 ? '' : head.slice(semi));
    if (params === null) say(where, `parameters that do not parse: ${JSON.stringify(head.slice(semi))}`);
    if (/[\x00-\x08\x0A-\x1F\x7F]/.test(value)) say(where, 'a control character in a value');
    const top = stack[stack.length - 1];
    if (name === 'BEGIN') {
      const c = { name: value.toUpperCase(), props: [], children: [], at };
      top.children.push(c);
      stack.push(c);
    } else if (name === 'END') {
      if (stack.length < 2 || top.name !== value.toUpperCase()) say(where, `END:${value} does not close BEGIN:${top.name}`);
      else stack.pop();
    } else top.props.push({ name, params: new Map(params ?? []), value, at });
  }
  if (stack.length > 1) say('end', `BEGIN:${stack[stack.length - 1].name} is never closed`);
  if (root.props.length) say('stream', 'properties outside VCALENDAR');
  if (root.children.length !== 1 || root.children[0].name !== 'VCALENDAR') {
    say('stream', 'not exactly one VCALENDAR');
    return problems;
  }
  const cal = root.children[0];
  const count = (c, n) => c.props.filter(p => p.name === n).length;
  for (const n of ['PRODID', 'VERSION']) if (count(cal, n) !== 1) say('VCALENDAR', `${n} ${count(cal, n) ? 'more than once' : 'missing'}`);
  const version = cal.props.find(p => p.name === 'VERSION');
  if (version && version.value !== '2.0') say('VCALENDAR', `VERSION ${version.value}, not 2.0`);
  const scale = cal.props.find(p => p.name === 'CALSCALE');
  if (scale && scale.value.toUpperCase() !== 'GREGORIAN') say('VCALENDAR', `CALSCALE ${scale.value}`);
  const method = cal.props.some(p => p.name === 'METHOD');
  const zones = new Set(
    cal.children.filter(c => c.name === 'VTIMEZONE').map(z => z.props.find(p => p.name === 'TZID')?.value).filter(Boolean),
  );
  for (const p of cal.props) {
    if (SINGLE_TEXT.includes(p.name)) {
      const t = textProblems(p.value, true);
      if (t) say(`line ${p.at}`, `${p.name}: ${t}`);
    }
  }
  /** a DATE or DATE-TIME property: its kind and instant (ms; a local time without a zone counts as UTC for ordering) */
  const when = (p, where) => {
    const type = (p.params.get('VALUE') ?? ['DATE-TIME'])[0].toUpperCase();
    if (type === 'DATE') {
      const m = DATE.exec(p.value);
      if (!m || !validDate(+m[1], +m[2], +m[3])) return say(where, `${p.name}: not a DATE: ${p.value}`), null;
      return { type, at: Date.UTC(+m[1], +m[2] - 1, +m[3]) };
    }
    if (type !== 'DATE-TIME') return say(where, `${p.name}: VALUE=${type}`), null;
    const m = DATE_TIME.exec(p.value);
    if (!m || !validDate(+m[1], +m[2], +m[3]) || +m[4] > 23 || +m[5] > 59 || +m[6] > 60)
      return say(where, `${p.name}: not a DATE-TIME: ${p.value}`), null;
    const tz = p.params.get('TZID')?.[0];
    if (m[7] === 'Z' && tz) say(where, `${p.name}: a UTC time with a TZID`);
    if (tz && !zones.has(tz)) say(where, `${p.name}: TZID ${tz} has no VTIMEZONE`);
    return { type, at: Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]), utc: m[7] === 'Z' };
  };
  const uids = new Set();
  for (const ev of cal.children.filter(c => c.name === 'VEVENT')) {
    const where = `VEVENT at line ${ev.at}`;
    for (const n of ONCE_IN_EVENT) if (count(ev, n) > 1) say(where, `${n} more than once`);
    for (const n of ['UID', 'DTSTAMP']) if (count(ev, n) !== 1) say(where, `${n} missing`);
    if (!method && count(ev, 'DTSTART') !== 1) say(where, 'DTSTART missing');
    if (count(ev, 'DTEND') && count(ev, 'DURATION')) say(where, 'both DTEND and DURATION');
    const stamp = ev.props.find(p => p.name === 'DTSTAMP');
    if (stamp) {
      const w = when(stamp, where);
      if (w && (w.type !== 'DATE-TIME' || !w.utc)) say(where, 'DTSTAMP is not a UTC date-time');
    }
    const start = ev.props.find(p => p.name === 'DTSTART');
    const end = ev.props.find(p => p.name === 'DTEND');
    const s = start ? when(start, where) : null;
    const e = end ? when(end, where) : null;
    if (s && e) {
      if (s.type !== e.type) say(where, 'DTSTART and DTEND of different value types');
      else if (!(e.at > s.at)) say(where, 'DTEND is not after DTSTART');
    }
    const dur = ev.props.find(p => p.name === 'DURATION');
    if (dur && !DURATION.test(dur.value)) say(where, `DURATION ${dur.value}`);
    for (const p of ev.props) {
      if (SINGLE_TEXT.includes(p.name)) {
        const t = textProblems(p.value, true);
        if (t) say(`line ${p.at}`, `${p.name}: ${t}`);
      }
      if (LIST_TEXT.includes(p.name)) {
        const t = textProblems(p.value, false);
        if (t) say(`line ${p.at}`, `${p.name}: ${t}`);
      }
      if (p.name === 'STATUS' && !['TENTATIVE', 'CONFIRMED', 'CANCELLED'].includes(p.value)) say(`line ${p.at}`, `STATUS ${p.value}`);
      if (p.name === 'TRANSP' && !['OPAQUE', 'TRANSPARENT'].includes(p.value)) say(`line ${p.at}`, `TRANSP ${p.value}`);
      if (p.name === 'SEQUENCE' && !/^\d+$/.test(p.value)) say(`line ${p.at}`, `SEQUENCE ${p.value}`);
      if (p.name === 'CLASS' && !NAME.test(p.value)) say(`line ${p.at}`, `CLASS ${p.value}`);
      if (p.name === 'URL' && !/^[A-Za-z][A-Za-z0-9+.-]*:\S+$/.test(p.value)) say(`line ${p.at}`, `URL ${p.value}`);
    }
    const uid = ev.props.find(p => p.name === 'UID')?.value;
    const rid = ev.props.find(p => p.name === 'RECURRENCE-ID')?.value ?? '';
    if (uid !== undefined) {
      if (uids.has(`${uid}|${rid}`)) say(where, `UID ${uid} twice`);
      uids.add(`${uid}|${rid}`);
    }
  }
  return problems;
}

module.exports = { rfc5545Problems };

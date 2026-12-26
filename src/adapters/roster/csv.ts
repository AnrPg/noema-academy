/**
 * Roster connectors for CSV (plan S1-SSO, docs/adr/084, ADR 021: an anti-corruption layer each): a school's own CSV and
 * OneRoster 1.2 CSV files, read into the canonical Roster of src/contracts/roster.ts. Nothing of either format leaves
 * this file.
 *
 * A school CSV (docs/api/integ.md "A school's CSV"): one row per person and class, a header naming the columns in any
 * order and case — id (or external_id), role (learner, student, pupil, teacher, staff, guardian, parent), given_name (or
 * first_name), family_name (or last_name, surname), email, grade (or year), class_id, class (or class_name), guardian_of
 * (the ids of a guardian's learners, separated by ";"). A person in several classes has a row for each; their own fields
 * come from the first. Comma, semicolon or tab separated, UTF-8 with or without a BOM.
 *
 * OneRoster 1.2 CSV (1EdTech): users.csv (sourcedId, status, givenName, familyName, email, grades, agentSourcedIds, and
 * role as in 1.1 or roles.csv with the primary role), classes.csv (sourcedId, title), enrollments.csv (classSourcedId,
 * userSourcedId, role). Records with status tobedeleted are left out (the plan removes them).
 */
import type { Roster, RosterClass, RosterEnrolment, RosterGuardian, RosterPerson, RosterProblem, RosterRole } from '../../contracts/roster.ts';
import { EXTERNAL_ID_PATTERN } from '../../contracts/roster.ts';

const ID = new RegExp(EXTERNAL_ID_PATTERN);

/** RFC 4180 rows (quotes, doubled quotes, line breaks in quotes), the separator guessed from the first line. */
export function csvRows(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '');
  const first = t.split(/\r?\n/)[0] ?? '';
  const sep = [',', ';', '\t'].map(c => [c, first.split(c).length] as const).sort((a, b) => b[1] - a[1])[0]?.[0] ?? ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let f = '';
  let q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i] ?? '';
    if (q) {
      if (ch === '"') {
        if (t[i + 1] === '"') {
          f += '"';
          i++;
        } else q = false;
      } else f += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) {
      row.push(f);
      f = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      row.push(f);
      if (row.some(c => c.trim() !== '')) rows.push(row);
      row = [];
      f = '';
    } else f += ch;
  }
  row.push(f);
  if (row.some(c => c.trim() !== '')) rows.push(row);
  return rows;
}

/** Rows as records keyed by the header's names (lower case, without spaces, dashes and underscores). */
export function csvRecords(text: string): { readonly line: number; readonly get: (...names: string[]) => string }[] {
  const rows = csvRows(text);
  const head = (rows[0] ?? []).map(h => h.trim().toLowerCase().replace(/[\s_-]/g, ''));
  return rows.slice(1).map((r, i) => ({
    line: i + 2,
    get: (...names: string[]) => {
      for (const n of names) {
        const at = head.indexOf(n.toLowerCase().replace(/[\s_-]/g, ''));
        if (at >= 0) return (r[at] ?? '').trim();
      }
      return '';
    },
  }));
}

/** A role as OneRoster or a school names it (null: none we keep). */
export function roleOf(raw: string): RosterRole | null {
  const r = raw.trim().toLowerCase();
  if (['learner', 'student', 'pupil'].includes(r)) return 'learner';
  if (['teacher', 'aide', 'proctor', 'teachingassistant'].includes(r)) return 'teacher';
  if (['staff', 'administrator', 'sitesadministrator', 'systemadministrator'].includes(r)) return 'staff';
  if (['guardian', 'parent', 'relative'].includes(r)) return 'guardian';
  return null;
}

const list = (s: string): string[] =>
  s
    .split(/[;,]/)
    .map(x => x.trim())
    .filter(Boolean);

/** A school's own CSV. */
export function readSchoolCsv(text: string): Roster {
  const people = new Map<string, RosterPerson>();
  const classes = new Map<string, RosterClass>();
  const enrolments: RosterEnrolment[] = [];
  const guardians: RosterGuardian[] = [];
  const problems: RosterProblem[] = [];
  for (const r of csvRecords(text)) {
    const at = `row ${String(r.line)}`;
    const id = r.get('id', 'externalid', 'sourcedid');
    if (!ID.test(id)) {
      problems.push({ at, code: 'missing_field', field: 'id' });
      continue;
    }
    const role = roleOf(r.get('role'));
    if (!role) {
      problems.push({ at, code: 'bad_role', field: 'role' });
      continue;
    }
    if (!people.has(id))
      people.set(id, {
        externalId: id,
        role,
        givenName: r.get('givenname', 'firstname'),
        familyName: r.get('familyname', 'lastname', 'surname'),
        email: r.get('email', 'mail') || null,
        grade: r.get('grade', 'year') || null,
      });
    const classId = r.get('classid');
    const className = r.get('class', 'classname', 'classtitle');
    if (classId || className) {
      const cid = classId || className;
      if (!ID.test(cid)) problems.push({ at, code: 'missing_field', field: 'class_id' });
      else {
        if (!classes.has(cid)) classes.set(cid, { externalId: cid, title: className || cid });
        if (role !== 'guardian') enrolments.push({ classExternalId: cid, personExternalId: id, role: role === 'learner' ? 'learner' : 'teacher' });
      }
    }
    if (role === 'guardian') for (const l of list(r.get('guardianof', 'wards'))) guardians.push({ guardianExternalId: id, learnerExternalId: l });
  }
  return { people: [...people.values()], classes: [...classes.values()], enrolments, guardians, problems };
}

/** OneRoster 1.2 (or 1.1) CSV files, by file name. */
export function readOneRosterCsv(files: Readonly<Record<string, string>>): Roster {
  const problems: RosterProblem[] = [];
  const file = (name: string): ReturnType<typeof csvRecords> => {
    const key = Object.keys(files).find(k => k.toLowerCase().replace(/^.*\//, '') === name);
    return key !== undefined ? csvRecords(files[key] ?? '') : [];
  };
  const live = (r: { get: (...n: string[]) => string }): boolean => r.get('status').toLowerCase() !== 'tobedeleted';
  // 1.2: the primary role of roles.csv; 1.1: users.csv's role
  const primary = new Map<string, string>();
  for (const r of file('roles.csv'))
    if (live(r) && (r.get('roletype').toLowerCase() === 'primary' || !primary.has(r.get('usersourcedid'))))
      primary.set(r.get('usersourcedid'), r.get('role'));
  const people: RosterPerson[] = [];
  const guardians: RosterGuardian[] = [];
  for (const r of file('users.csv')) {
    if (!live(r)) continue;
    const id = r.get('sourcedid');
    const at = `users.csv:${String(r.line)}`;
    if (!ID.test(id)) {
      problems.push({ at, code: 'missing_field', field: 'sourcedId' });
      continue;
    }
    if (r.get('enableduser').toLowerCase() === 'false') continue;
    const role = roleOf(primary.get(id) ?? r.get('role'));
    if (!role) {
      problems.push({ at, code: 'bad_role', field: 'role' });
      continue;
    }
    people.push({
      externalId: id,
      role,
      givenName: r.get('preferredgivenname') || r.get('givenname'),
      familyName: r.get('preferredfamilyname') || r.get('familyname'),
      email: r.get('email') || null,
      grade: list(r.get('grades'))[0] ?? null,
    });
    if (role === 'guardian') for (const l of list(r.get('agentsourcedids'))) guardians.push({ guardianExternalId: id, learnerExternalId: l });
  }
  const classes: RosterClass[] = [];
  for (const r of file('classes.csv')) {
    if (!live(r)) continue;
    const id = r.get('sourcedid');
    if (!ID.test(id)) problems.push({ at: `classes.csv:${String(r.line)}`, code: 'missing_field', field: 'sourcedId' });
    else classes.push({ externalId: id, title: r.get('title') });
  }
  const enrolments: RosterEnrolment[] = [];
  for (const r of file('enrollments.csv')) {
    if (!live(r)) continue;
    const role = roleOf(r.get('role'));
    if (role === 'learner' || role === 'teacher')
      enrolments.push({ classExternalId: r.get('classsourcedid'), personExternalId: r.get('usersourcedid'), role });
  }
  if (!file('users.csv').length && !file('classes.csv').length) problems.push({ at: 'users.csv', code: 'missing_file' });
  return { people, classes, enrolments, guardians, problems };
}

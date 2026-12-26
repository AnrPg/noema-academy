/// <reference types="node" />
/** The pure rules of a school's structure (plan S1-HIER, docs/adr/075, 076): the tree, the calendar, the branding. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PERIOD_PALETTE, type OrgUnit, type UnitKind } from '../../../contracts/school.ts';
import { archiveProblem, cleanName, moveProblem, placementProblem, treeOrder } from './tree.ts';
import { addDays, cleanSchoolDays, dayStatus, daysBetween, isDay, localDay, periodProblem, suggestColour, weekday } from './calendar.ts';
import { accentContrast, accentPasses, cleanDomain, contrast, darkerAccent, domainToken, logoOk } from './branding.ts';

const u = (id: string, parentId: string | null, kind: UnitKind, over: Partial<OrgUnit> = {}): OrgUnit => ({
  id,
  tenantId: 'tn_x',
  parentId,
  kind,
  name: id,
  code: null,
  classId: kind === 'class' ? `cl_${id}` : null,
  status: 'active',
  createdBy: 'o',
  createdAt: 0,
  archivedAt: null,
  updatedAt: 0,
  revision: 1,
  ...over,
});
const root = u('root', null, 'school');
const dept = u('maths', 'root', 'department');
const cls = u('c2b', 'maths', 'class');

test('a unit goes where the tree allows: one school at the root, nothing under a class, a class with its class', () => {
  const n = { parent: dept, hasRoot: true, parentDepth: 1, classId: null, units: 3 };
  assert.equal(placementProblem({ ...n, kind: 'school', parent: null, hasRoot: false }), null);
  assert.equal(placementProblem({ ...n, kind: 'school', parent: null }), 'root_exists');
  assert.equal(placementProblem({ ...n, kind: 'school' }), 'root_kind');
  assert.equal(placementProblem({ ...n, kind: 'section', parent: null, hasRoot: false }), 'no_root');
  assert.equal(placementProblem({ ...n, kind: 'other', parent: cls }), 'parent_class');
  assert.equal(placementProblem({ ...n, kind: 'other', parent: { ...dept, status: 'archived' } }), 'parent_archived');
  assert.equal(placementProblem({ ...n, kind: 'class' }), 'class_needs_class');
  assert.equal(placementProblem({ ...n, kind: 'department', classId: 'cl_1' }), 'class_needs_class');
  assert.equal(placementProblem({ ...n, kind: 'class', classId: 'cl_1' }), null);
  assert.equal(placementProblem({ ...n, kind: 'other', parentDepth: 12 }), 'too_deep');
  assert.equal(placementProblem({ ...n, kind: 'other', units: 5000 }), 'too_many_units');
});

test('a move never takes the root, never goes below itself or under a class; archiving waits for the units below', () => {
  const lang = u('lang', 'root', 'department');
  assert.equal(moveProblem(root, dept, ['maths', 'root'], 1, 2), 'move_root');
  assert.equal(moveProblem(dept, cls, ['c2b', 'maths', 'root'], 2, 1), 'parent_class');
  const algebra = u('algebra', 'maths', 'other');
  assert.equal(moveProblem(dept, algebra, ['algebra', 'maths', 'root'], 2, 1), 'cycle');
  assert.equal(moveProblem(dept, lang, ['lang', 'root'], 1, 1), null);
  assert.equal(moveProblem(dept, lang, ['lang', 'root'], 11, 1), 'too_deep');
  assert.equal(archiveProblem(root, 0), 'archive_root');
  assert.equal(archiveProblem(dept, 1), 'has_active_children');
  assert.equal(archiveProblem(dept, 0), null);
  assert.equal(archiveProblem({ ...dept, status: 'archived' }, 0), 'unit_archived');
});

test('the tree is listed parents first, siblings by name, with depth', () => {
  const units = [cls, u('lang', 'root', 'department'), dept, root, u('orphan', 'gone', 'other')];
  assert.deepEqual(
    treeOrder(units).map(x => `${x.unit.id}:${String(x.depth)}`),
    ['orphan:0', 'root:0', 'lang:1', 'maths:1', 'c2b:2'],
  );
  assert.equal(cleanName('  Upper \n section '), 'Upper section');
});

test('days: real dates only, weekdays 1–7 from Monday, a tenant’s own local day', () => {
  assert.equal(isDay('2027-02-28'), true);
  assert.equal(isDay('2027-02-29'), false);
  assert.equal(isDay('2027-13-01'), false);
  assert.equal(daysBetween('2027-01-01', '2027-01-31'), 30);
  assert.equal(addDays('2027-12-31', 1), '2028-01-01');
  assert.equal(weekday('2027-03-01'), 1, 'a Monday');
  assert.equal(weekday('2027-03-07'), 7, 'a Sunday');
  // 23:30 UTC on 1 March is already 2 March in Athens, still 1 March in New York
  const at = Date.UTC(2027, 2, 1, 23, 30);
  assert.equal(localDay(at, 'Europe/Athens'), '2027-03-02');
  assert.equal(localDay(at, 'America/New_York'), '2027-03-01');
});

test('a period: its dates in order, at most a year or so long, a colour when given; school days kept in order', () => {
  const p = { kind: 'term' as const, name: 'Autumn', startsOn: '2027-09-01', endsOn: '2027-12-20' };
  assert.equal(periodProblem(p), null);
  assert.equal(periodProblem({ ...p, endsOn: '2027-08-01' }), 'period_dates');
  assert.equal(periodProblem({ ...p, endsOn: '2029-01-01' }), 'period_too_long');
  assert.equal(periodProblem({ ...p, colour: 'red' }), 'period_colour');
  assert.deepEqual(cleanSchoolDays([5, 1, 3, 1]), [1, 3, 5]);
  assert.equal(cleanSchoolDays([]), null);
  assert.equal(cleanSchoolDays([0, 1]), null);
});

test('a colour is suggested at random among those the calendar does not use yet', () => {
  const used = PERIOD_PALETTE.slice(0, PERIOD_PALETTE.length - 1);
  assert.equal(
    suggestColour(used, () => 0.99),
    PERIOD_PALETTE[PERIOD_PALETTE.length - 1],
  );
  assert.equal(
    suggestColour([], () => 0),
    PERIOD_PALETTE[0],
  );
  assert.ok(PERIOD_PALETTE.includes(suggestColour(PERIOD_PALETTE, () => 0.5)), 'all used: any of them');
});

test('a day: a school day in a term on a school weekday, not on a holiday; periods may overlap', () => {
  const periods = [
    { id: 'term', kind: 'term' as const, startsOn: '2027-01-10', endsOn: '2027-06-15' },
    { id: 'easter', kind: 'holiday' as const, startsOn: '2027-04-26', endsOn: '2027-05-07' },
    { id: 'exams', kind: 'exam_period' as const, startsOn: '2027-06-01', endsOn: '2027-06-20' },
  ];
  const mon = dayStatus('2027-03-01', periods);
  assert.deepEqual([mon.schoolDay, mon.inTerm, mon.holiday, mon.examPeriod], [true, true, false, false]);
  assert.equal(dayStatus('2027-03-06', periods).schoolDay, false, 'a Saturday');
  assert.equal(dayStatus('2027-03-06', periods, [1, 2, 3, 4, 5, 6]).schoolDay, true, 'Saturday school');
  assert.equal(dayStatus('2027-04-27', periods).schoolDay, false, 'a holiday in the term');
  const exam = dayStatus('2027-06-02', periods);
  assert.deepEqual([exam.schoolDay, exam.examPeriod, exam.periods], [true, true, ['term', 'exams']], 'overlapping: both hold');
  const after = dayStatus('2027-06-17', periods);
  assert.deepEqual([after.schoolDay, after.examPeriod], [false, true], 'an exam period after the term ends');
  assert.equal(dayStatus('2027-03-01', []).schoolDay, true, 'no terms defined: every school weekday');
});

test('an accent must carry white text at WCAG AA (4.5:1); a refusal suggests the same hue darker', () => {
  assert.equal(Math.round(contrast('#000000', '#ffffff') * 10) / 10, 21);
  assert.equal(contrast('#777777', '#777777'), 1);
  assert.equal(accentPasses('#1a4f8b'), true);
  assert.equal(accentPasses('#ffcc00'), false);
  const s = darkerAccent('#ffcc00');
  assert.equal(accentPasses(s), true);
  assert.ok(accentContrast(s).withWhiteText >= 4.5);
  assert.notEqual(s, '#000000', 'a hue, not black');
});

test('a domain is a host name the tenant could own, never the app’s; a logo is a vault file or https', () => {
  assert.equal(cleanDomain(' Learn.School.EXAMPLE.org. '), 'learn.school.example.org');
  assert.equal(cleanDomain('localhost'), null);
  assert.equal(cleanDomain('a.noema-academy.com'), null);
  assert.equal(cleanDomain('intranet.local'), null);
  assert.equal(cleanDomain('http://x.org'), null);
  assert.equal(logoOk('vault:branding/logo.svg'), true);
  assert.equal(logoOk('https://cdn.example.org/logo.png'), true);
  assert.equal(logoOk('http://cdn.example.org/logo.png'), false);
  assert.match(domainToken(new Uint8Array(24).fill(7)), /^[A-Za-z0-9_-]{24}$/);
});

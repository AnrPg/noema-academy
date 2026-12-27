import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, addMonths, holding, isDay, monthWeeks, PALE, suggestColour, weekDays, weekStartOf, weekday } from './school-dates.ts';
import { periodsToSave, type Row } from './school-calendar.ts';
import { contrast } from './school-brand.ts';
import { childrenOf, countBelow } from './school-tree.ts';
import { byPlace } from './school-rooms.ts';
import { ssoInput } from './school-signin.ts';
import { attentionOf, changeCount, changesOf } from './school-roster.ts';

test('days: weekdays, weeks from any first day, months of rows, a month later', () => {
  assert.equal(weekday('2027-02-01'), 1);
  assert.equal(weekday('2027-02-07'), 7);
  assert.equal(addDays('2027-02-28', 1), '2027-03-01');
  assert.equal(weekStartOf('2027-02-03'), '2027-02-01');
  assert.equal(weekStartOf('2027-02-03', 7), '2027-01-31');
  assert.deepEqual(weekDays('2027-02-03').slice(0, 2), ['2027-02-01', '2027-02-02']);
  const feb = monthWeeks(2027, 2);
  assert.equal(feb.length, 4);
  assert.ok(feb.every(r => r.length === 7));
  assert.equal(monthWeeks(2027, 3)[0]?.[0], '2027-03-01');
  assert.equal(monthWeeks(2027, 3, 7)[0]?.[0], null);
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(addMonths('2027-01-15', -1), '2026-12-15');
  assert.ok(isDay('2027-02-28'));
  assert.ok(!isDay('2027-02-30'));
  assert.ok(!isDay('2027-2-1'));
});

test('periods that hold a day may overlap; a new period gets a colour not in use', () => {
  const ps = [
    { name: 'Spring', startsOn: '2027-01-08', endsOn: '2027-06-15' },
    { name: 'Mid-terms', startsOn: '2027-02-08', endsOn: '2027-02-19' },
    { name: 'Draft', startsOn: '', endsOn: '' },
  ];
  assert.deepEqual(
    holding(ps, '2027-02-08').map(p => p.name),
    ['Spring', 'Mid-terms'],
  );
  assert.deepEqual(holding(ps, '2027-07-01'), []);
  const used = PALE.slice(0, PALE.length - 1);
  assert.equal(
    suggestColour(used, () => 0.99),
    PALE[PALE.length - 1],
  );
  assert.ok(PALE.includes(suggestColour(PALE, () => 0.5)));
});

test('the calendar saves only rows that are ready, in the shape the server wants', () => {
  const row = (r: Partial<Row>): Row => ({
    key: 1,
    kind: 'term',
    name: 'Autumn',
    startsOn: '2026-09-11',
    endsOn: '2026-12-22',
    colour: '#cfe3f7',
    ...r,
  });
  assert.deepEqual(periodsToSave([row({ id: 'p1', name: ' Autumn ' })]), [
    { id: 'p1', kind: 'term', name: 'Autumn', startsOn: '2026-09-11', endsOn: '2026-12-22', colour: '#cfe3f7' },
  ]);
  assert.deepEqual(periodsToSave([row({ colour: 'blue' })]), [
    { kind: 'term', name: 'Autumn', startsOn: '2026-09-11', endsOn: '2026-12-22' },
  ]);
  assert.equal(periodsToSave([row({ name: ' ' })]), null);
  assert.equal(periodsToSave([row({ endsOn: '2026-09-01' })]), null);
  assert.equal(periodsToSave([row({ startsOn: '2026-02-30' })]), null);
});

test('contrast of an accent with white text', () => {
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
  assert.equal(contrast('#777777', '#777777'), 1);
  assert.ok(contrast('#ffffff', '#1f5f8b') >= 4.5);
  assert.ok(contrast('#ffffff', '#f4ecc0') < 4.5);
});

test('the tree: active children per unit, and how many sit below', () => {
  const u = (id: string, parentId?: string, status = 'active') => ({ id, ...(parentId ? { parentId } : {}), status }) as never;
  const below = childrenOf([u('r'), u('a', 'r'), u('b', 'r'), u('a1', 'a'), u('a2', 'a', 'archived'), u('a11', 'a1')]);
  assert.deepEqual(
    below.get('r')?.map(x => (x as { id: string }).id),
    ['a', 'b'],
  );
  assert.equal(below.get('a')?.length, 1);
  assert.equal(countBelow(below, 'r'), 4);
  assert.equal(countBelow(below, 'b'), 0);
});

test('rooms grouped by campus › building › floor', () => {
  const r = (name: string, place: Record<string, string>) => ({ name, place }) as never;
  const g = byPlace([
    r('Lab', { campus: 'Main', building: 'A', floor: '1' }),
    r('Hall', { campus: 'Main', building: 'B' }),
    r('R2', { campus: 'Main', building: 'A', floor: '1' }),
    r('Gym', {}),
  ]);
  assert.deepEqual([...g.keys()], ['Main › A › 1', 'Main › B', '']);
  assert.equal(g.get('Main › A › 1')?.length, 2);
});

test('the sign-in form gives each kind its own fields only', () => {
  const g = ssoInput('t', { kind: 'google', name: '', domains: 'School.org, staff.school.org', role: 'teacher' });
  assert.deepEqual(g, {
    tenantId: 't',
    kind: 'google',
    name: 'google',
    domains: ['school.org', 'staff.school.org'],
    defaultRole: 'teacher',
    google: { hostedDomain: 'school.org' },
  });
  const o = ssoInput('t', {
    kind: 'oidc',
    name: 'IdP',
    domains: '',
    issuer: 'https://id.example',
    clientId: 'c',
    role: 'boss',
    scim: 'on',
  });
  assert.equal(o.defaultRole, 'learner');
  assert.deepEqual(o.oidc, { issuer: 'https://id.example', clientId: 'c' });
  assert.equal(o.scim, 'issue');
  assert.equal(ssoInput('t', { kind: 'nope' }).kind, 'google');
  assert.equal(ssoInput('t', { kind: 'saml' }).saml, undefined);
});

test('an import’s changes per filter, and how many Apply makes', () => {
  const run = { changes: [{ action: 'add' }, { action: 'restore' }, { action: 'update' }, { action: 'remove' }] } as never;
  assert.equal(changesOf(run, 'all').length, 4);
  assert.equal(changesOf(run, 'add').length, 2);
  assert.equal(changesOf(run, 'remove').length, 1);
  assert.equal(changesOf(run, 'problem').length, 0);
  assert.equal(changeCount({ counts: { add: 2, update: 1, remove: 1, restore: 1, unchanged: 9 } } as never), 5);
});

test('what a roster source needs from a manager: its manager left, a pause (by failures or a manager), failing syncs', () => {
  const s = { status: 'active' as const, failures: 0 };
  assert.equal(attentionOf(s), null);
  assert.equal(attentionOf({ ...s, lastError: 'manager_left' }), 'manager_left');
  assert.equal(attentionOf({ ...s, status: 'paused', pausedBy: 'failures', failures: 5, lastError: 'unreachable' }), 'paused_failures');
  assert.equal(attentionOf({ ...s, status: 'paused', pausedBy: 'manager' }), 'paused');
  assert.equal(attentionOf({ ...s, failures: 2, lastError: 'unreachable' }), 'failing');
  assert.equal(attentionOf({ ...s, lastError: 'unreachable' }), 'failing');
});

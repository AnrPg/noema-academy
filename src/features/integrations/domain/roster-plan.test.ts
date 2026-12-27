/* The plan of a roster import (plan S1-SSO, docs/adr/079): clean records, a plan against the ExternalIdMap, the same
   roster planned again after it was applied plans nothing, a sync that removes too much waits, SCIM over the map. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { suppressedKey, type ExternalIdEntry, type Roster } from '../../../contracts/roster.ts';
import { clean, holdReason, plan, recordsOf, rosterOfMap, tooLarge } from './roster-plan.ts';
import { createGroup, createUser, deleteUser, filterOf, listResponse, patchUser, userResource } from './roster-scim.ts';

const roster = (over: Partial<Roster> = {}): Roster => ({
  people: [
    { externalId: 'L1', role: 'learner', givenName: ' Lena ', familyName: 'Kara', email: 'Lena@School.example.org', grade: '2' },
    { externalId: 'T1', role: 'teacher', givenName: 'Eleni', familyName: 'Dimou', email: 'eleni@school.example.org', grade: null },
  ],
  classes: [{ externalId: 'C1', title: '2B' }],
  enrolments: [
    { classExternalId: 'C1', personExternalId: 'L1', role: 'learner' },
    { classExternalId: 'C1', personExternalId: 'T1', role: 'teacher' },
  ],
  guardians: [],
  problems: [],
  ...over,
});

/** the map as an apply would leave it */
const applied = (r: Roster): ExternalIdEntry[] =>
  recordsOf(r).map(rec => ({
    tenantId: 'tn_x',
    sourceId: 'rsrc_x',
    kind: rec.kind,
    externalId: rec.externalId,
    internalId: `in-${rec.externalId}`,
    personId: rec.kind === 'person' ? `in-${rec.externalId}` : null,
    values: rec.values,
    state: 'active',
    created: true,
    label: rec.label,
    updatedAt: 1,
  }));

describe('clean', () => {
  test('names trimmed, addresses in lower case; a repeat, a bad id, a bad address and a dangling link are problems', () => {
    const c = clean(
      roster({
        people: [
          ...roster().people,
          { externalId: 'L1', role: 'learner', givenName: 'Again', familyName: 'X', email: null, grade: null },
          { externalId: 'bad id', role: 'learner', givenName: 'A', familyName: 'B', email: null, grade: null },
          { externalId: 'L9', role: 'learner', givenName: 'C', familyName: 'D', email: 'nope', grade: null },
        ],
        enrolments: [...roster().enrolments, { classExternalId: 'C9', personExternalId: 'L1', role: 'learner' }],
      }),
    );
    assert.equal(c.people.find(p => p.externalId === 'L1')?.givenName, 'Lena');
    assert.equal(c.people.find(p => p.externalId === 'L1')?.email, 'lena@school.example.org');
    assert.deepEqual(c.problems.map(p => p.code).sort(), ['bad_email', 'bad_id', 'duplicate_id', 'unknown_class']);
    assert.equal(c.enrolments.length, 2);
    assert.equal(tooLarge(c), false);
  });
});

describe('plan', () => {
  test('first import adds; the same roster after it is applied plans nothing, with the same digest each time', () => {
    const r = clean(roster());
    const first = plan(r, []);
    assert.deepEqual(first.counts, { add: 5, update: 0, remove: 0, restore: 0, held: 0, unchanged: 0, problems: 0 });
    assert.deepEqual(
      first.changes.map(c => c.kind),
      ['class', 'person', 'person', 'enrolment', 'enrolment'],
      'classes, people, enrolments, guardians',
    );
    assert.equal(plan(r, []).digest, first.digest);
    const again = plan(r, applied(r));
    assert.equal(again.changes.length, 0);
    assert.equal(again.counts.unchanged, 5);
  });

  test('a changed field is an update from → to; one left out is removed; one back is restored', () => {
    const r = clean(roster());
    const map = applied(r);
    const [lena, eleni] = roster().people;
    const [, teaches] = roster().enrolments;
    assert.ok(lena && eleni && teaches);
    const moved = clean(roster({ people: [{ ...lena, grade: '3' }, eleni], enrolments: [teaches] }));
    const p = plan(moved, map);
    assert.deepEqual(p.changes.find(c => c.action === 'update')?.fields, { grade: { from: '2', to: '3' } });
    assert.equal(p.changes.find(c => c.action === 'remove')?.externalId, 'C1|L1');
    const removed = map.map(e => (e.externalId === 'C1|L1' ? { ...e, state: 'removed' as const } : e));
    assert.equal(plan(r, removed).changes[0]?.action, 'restore');
  });

  test('a sync that removes more than a tenth (or more than 50) waits for a person', () => {
    const many = clean(
      roster({
        people: Array.from({ length: 20 }, (_, i) => ({
          externalId: `P${String(i)}`,
          role: 'learner' as const,
          givenName: 'A',
          familyName: 'B',
          email: null,
          grade: null,
        })),
        enrolments: [],
      }),
    );
    const map = applied(many);
    const one = clean({ ...many, people: many.people.slice(1) });
    assert.equal(holdReason(plan(one, map), map), null, 'one of twenty goes by itself');
    const half = clean({ ...many, people: many.people.slice(10) });
    assert.equal(holdReason(plan(half, map), map), 'removes_too_much');
  });
});

describe('a person the school took out (phase-4 review S1-06)', () => {
  test('a suppressed entry holds the person, their enrolments and guardian links; nothing else', () => {
    const r = clean(
      roster({
        people: [
          ...roster().people,
          { externalId: 'G1', role: 'guardian', givenName: 'Maria', familyName: 'Kara', email: 'maria@home.example.org', grade: null },
        ],
        guardians: [{ guardianExternalId: 'G1', learnerExternalId: 'L1' }],
      }),
    );
    // as the erasure leaves it: the person's entries gone, the SHA-256 of their id in their place, the rest applied
    const kept = applied(r).filter(e => e.personId !== 'in-L1' && !e.externalId.includes('L1'));
    const tomb: ExternalIdEntry = {
      tenantId: 'tn_x',
      sourceId: 'rsrc_x',
      kind: 'person',
      externalId: suppressedKey('L1'),
      internalId: '',
      personId: null,
      values: {},
      state: 'suppressed',
      created: false,
      label: '',
      updatedAt: 2,
    };
    assert.equal(tomb.externalId.length, 65);
    assert.ok(tomb.externalId.startsWith('|'), 'a key no external id of a person can have');
    const p = plan(r, [...kept, tomb]);
    assert.deepEqual(
      p.changes.map(c => [c.kind, c.action, c.externalId]),
      [
        ['person', 'held', 'L1'],
        ['enrolment', 'held', 'C1|L1'],
        ['guardian', 'held', 'G1|L1'],
      ],
    );
    assert.equal(p.counts.held, 3);
    assert.equal(p.counts.add, 0);
    assert.equal(p.counts.remove, 0, 'the suppressed entry is never removed');
    assert.equal(holdReason(p, [...kept, tomb]), null);
    // readmitted (the suppressed entry gone): an add like anyone new
    const again = plan(r, kept);
    assert.deepEqual(
      again.changes.map(c => c.action),
      ['add', 'add', 'add'],
    );
  });

  test('SCIM: the user list leaves suppressed entries out', () => {
    const tomb: ExternalIdEntry = {
      tenantId: 'tn_x',
      sourceId: 'rsrc_x',
      kind: 'person',
      externalId: suppressedKey('z-1'),
      internalId: '',
      personId: null,
      values: {},
      state: 'suppressed',
      created: false,
      label: '',
      updatedAt: 2,
    };
    assert.equal(userResource([tomb], tomb.externalId, 'https://api.example.org/scim/v2'), null);
  });
});

describe('SCIM over the map', () => {
  test('a user created, found, switched off and deleted; a group of members', () => {
    const map: ExternalIdEntry[] = [];
    const created = createUser(
      rosterOfMap(map),
      map,
      {
        userName: 'Zoe@school.example.org',
        externalId: 'z-1',
        name: { givenName: 'Zoe', familyName: 'M' },
        emails: [{ value: 'zoe@school.example.org' }],
      },
      'learner',
    );
    if (!created.ok) assert.fail('created');
    assert.equal(created.id, 'z-1');
    assert.equal(created.roster.people[0]?.role, 'learner');
    const after = applied(created.roster);
    assert.equal(userResource(after, 'z-1', 'https://x.test/scim/v2')?.['userName'], 'zoe@school.example.org');
    const twice = createUser(rosterOfMap(after), after, { userName: 'zoe@school.example.org', externalId: 'z-1' }, 'learner');
    assert.equal(!twice.ok && twice.error.status, 409);
    const off = patchUser(rosterOfMap(after), after, 'z-1', { Operations: [{ op: 'replace', path: 'active', value: false }] });
    assert.ok(off.ok && off.roster.people.length === 0);
    const gone = deleteUser(rosterOfMap(after), after, 'z-1');
    assert.ok(gone.ok && gone.roster.people.length === 0);
    assert.equal(deleteUser(rosterOfMap(after), after, 'nobody').ok, false);
    const g = createGroup(rosterOfMap(after), after, { displayName: '6D', members: [{ value: 'z-1' }] }, () => 'g-1');
    assert.ok(g.ok && g.roster.classes[0]?.title === '6D' && g.roster.enrolments.length === 1);
  });

  test('filters: only “attribute eq "value"”; pages from 1', () => {
    assert.deepEqual(filterOf('userName eq "a@b.c"'), { attribute: 'username', value: 'a@b.c' });
    assert.equal(filterOf(null), null);
    assert.equal(filterOf('userName co "a"'), false);
    const page = listResponse([{ id: 'a' }, { id: 'b' }, { id: 'c' }], 2, 1);
    assert.equal(page['totalResults'], 3);
    assert.deepEqual(page['Resources'], [{ id: 'b' }]);
  });
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APPLICATION_DECISIONS } from '../../../contracts/enrolment.ts';
import { decisionsFor, filterApps } from './inst-apps.ts';
import { followsOf } from './inst-change.ts';
import { currentEnrolment } from './inst-record.ts';

test('the decisions each state of an application can take', () => {
  assert.deepEqual(decisionsFor('submitted'), APPLICATION_DECISIONS);
  assert.deepEqual(decisionsFor('waitlisted'), ['offer', 'decline']);
  assert.deepEqual(decisionsFor('offered'), ['decline']);
  assert.deepEqual(decisionsFor('enrolled'), []);
});

test('applications filtered by state and intake', () => {
  const a = (status: string, intakeId: string) => ({ status, intakeId }) as never;
  const apps = [a('submitted', 'i1'), a('waitlisted', 'i1'), a('submitted', 'i2')];
  assert.equal(filterApps(apps, 'all', '').length, 3);
  assert.equal(filterApps(apps, 'submitted', '').length, 2);
  assert.equal(filterApps(apps, 'submitted', 'i2').length, 1);
  assert.equal(filterApps(apps, 'offered', '').length, 0);
});

test('what follows a change of enrolment: the record keeps it; a place is freed only when the learner leaves the class', () => {
  assert.deepEqual(followsOf('suspend'), ['staysOnRoster', 'keptInRecord']);
  assert.deepEqual(followsOf('withdraw'), ['ends', 'keptInRecord', 'placeFreed']);
  assert.deepEqual(followsOf('change_section'), ['newClass', 'keptInRecord', 'placeFreed']);
  assert.ok(followsOf('archive').includes('archived'));
});

test('the enrolment a record is about: the newest not archived', () => {
  const e = (from: string, state: string) => ({ from, state }) as never;
  assert.equal(currentEnrolment([]), undefined);
  assert.deepEqual(currentEnrolment([e('2026-09-01', 'withdrawn'), e('2027-01-01', 'archived')]), e('2026-09-01', 'withdrawn'));
  assert.deepEqual(currentEnrolment([e('2027-01-01', 'archived')]), e('2027-01-01', 'archived'));
});

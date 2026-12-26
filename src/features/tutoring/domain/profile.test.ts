import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PROFILE_LEVELS } from '../../../contracts/office.ts';
import { anyPublic, audienceOf, defaultLevels, emptyValues, partRows, profileProblem, sees, viewFor } from './profile.ts';

test('who sees a level: the school sees school, families and public; the families families and public; anyone public', () => {
  assert.equal(sees('school', 'school'), true);
  assert.equal(sees('school', 'families'), false);
  assert.equal(sees('families', 'school'), true);
  assert.equal(sees('public', 'public'), true);
  assert.equal(sees('families', 'public'), false);
  assert.equal(sees('off', 'school'), false);
  assert.equal(audienceOf(['learner']), 'school');
  assert.equal(audienceOf(['guardian']), 'families');
  assert.equal(audienceOf(['guardian', 'teacher']), 'school');
  assert.equal(audienceOf([]), null);
});

test('by default everything is off but the name and the role, which the school sees', () => {
  const levels = defaultLevels();
  assert.deepEqual(levels, { ...DEFAULT_PROFILE_LEVELS });
  const on = Object.entries(levels)
    .filter(([, l]) => l !== 'off')
    .map(([p]) => p)
    .sort();
  assert.deepEqual(on, ['name', 'role']);
  assert.equal(anyPublic(levels), false);
  const rows = partRows({ tenantId: 't', personId: 'p', levels, values: emptyValues('Tina', ['teacher']) });
  assert.deepEqual(
    rows.map(r => r.part),
    ['name', 'role'],
  );
  assert.deepEqual(viewFor(rows, 'families'), {});
  assert.deepEqual(viewFor(rows, 'school'), { name: 'Tina', role: { roles: ['teacher'], title: null } });
});

test('a profile: a name always shown; a part switched on holds something; e-mail and phone only as their owner gives them', () => {
  const v = emptyValues('Tina', ['teacher']);
  const levels = defaultLevels();
  assert.equal(profileProblem(levels, v), null);
  assert.equal(profileProblem({ ...levels, name: 'off' }, v), 'name_level');
  assert.equal(profileProblem({ ...levels, bio: 'school' }, v), 'part_value', 'switched on with nothing in it');
  assert.equal(profileProblem({ ...levels, email: 'families' }, { ...v, email: 'not-an-address' }), 'email');
  assert.equal(profileProblem({ ...levels, email: 'families' }, { ...v, email: 'tina@school.example' }), null);
  assert.equal(profileProblem(levels, { ...v, phone: 'call me' }), 'phone');
  assert.equal(profileProblem(levels, { ...v, photo: 'http://insecure.example/p.png' }), 'photo');
  assert.equal(profileProblem(levels, { ...v, languages: ['English'] }), 'language');
  assert.equal(profileProblem(levels, { ...v, languages: ['en', 'el-GR'] }), null);
});

test('the live parts show as a switch (office hours read live, contact through the app only)', () => {
  const levels = { ...defaultLevels(), officeHours: 'public' as const, contact: 'families' as const };
  const rows = partRows({ tenantId: 't', personId: 'p', levels, values: emptyValues('Tina', ['teacher']) });
  assert.equal(anyPublic(levels), true);
  assert.deepEqual(viewFor(rows, 'public'), { officeHours: true });
  assert.deepEqual(Object.keys(viewFor(rows, 'families')).sort(), ['contact', 'officeHours']);
});

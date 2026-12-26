/* Who may invite (plan E1-INV, S1-ENR): the use case agrees with the database's row rules for invitations — a manager
   invites to any role, a teacher and the office (staff) invite learners, and the office into any class of the school. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Membership, Role, Tenant } from '../../../contracts/tenancy.ts';
import { invitesAnyClass, mayInvite } from './invitation.ts';

const T: Tenant = {
  id: 'tn_school1',
  kind: 'school',
  name: 'School',
  country: 'GR',
  status: 'active',
  enabled: true,
  maxMembers: 500,
  structure: 'units',
  createdBy: 'o',
  createdAt: 1,
  updatedAt: 1,
  revision: 1,
};
const m = (personId: string, roles: Role[]): Membership => ({
  tenantId: T.id,
  personId,
  roles,
  status: 'active',
  createdAt: 1,
  updatedAt: 1,
});

test('staff invite learners, as the database lets them, and nobody else but managers', () => {
  assert.equal(mayInvite('s', 'learner', T, m('s', ['staff'])), null, 'the office invites a learner (an offered place)');
  assert.equal(mayInvite('s', 'teacher', T, m('s', ['staff'])), 'not_allowed', 'the office invites no teacher');
  assert.equal(mayInvite('t', 'learner', T, m('t', ['teacher'])), null, 'a teacher invites a learner');
  assert.equal(mayInvite('t', 'teacher', T, m('t', ['teacher'])), 'not_allowed', 'a teacher invites no teacher');
  assert.equal(mayInvite('a', 'teacher', T, m('a', ['admin'])), null, 'a manager invites to any role');
  assert.equal(mayInvite('l', 'learner', T, m('l', ['learner'])), 'not_allowed', 'a learner invites nobody');
  assert.equal(mayInvite('s', 'learner', T, { ...m('s', ['staff']), status: 'ended' }), 'not_member', 'an ended membership invites nobody');
  assert.equal(mayInvite('s', 'learner', { ...T, status: 'suspended' }, m('s', ['staff'])), 'tenant_suspended');
});

test('into a class: managers and the office (for a learner) need not teach it; a teacher must', () => {
  assert.equal(invitesAnyClass('learner', m('s', ['staff'])), true);
  assert.equal(invitesAnyClass('teacher', m('s', ['staff'])), false);
  assert.equal(invitesAnyClass('teacher', m('a', ['admin'])), true);
  assert.equal(invitesAnyClass('learner', m('t', ['teacher'])), false);
});

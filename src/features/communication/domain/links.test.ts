/** Where the notifications of phase 4's review round 2 lead (src/features/communication/domain/links.ts). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { notificationLink } from './links.ts';

test('an announcement sent, or one that missed its time, opens the announcements with it marked', () => {
  assert.equal(notificationLink('comm.announcement', { announcementId: 'an_1234567' }), '#/inst/comm/announce?ann=an_1234567');
  assert.equal(notificationLink('comm.announcement_missed', { announcementId: 'an_1234567' }), '#/inst/comm/announce?ann=an_1234567');
  assert.equal(notificationLink('comm.announcement_missed', {}), '#/inst/comm/announce');
});

test('a child’s card locked or a page paused opens the class’s children’s cards', () => {
  assert.equal(notificationLink('sso.sign_in_held', { classId: 'cls_1234567' }), '#/inst/school/sign-in?tab=cards&class=cls_1234567');
  assert.equal(notificationLink('sso.sign_in_held', {}), '#/inst/school/sign-in?tab=cards');
});

test('a roster source that needs a manager opens the import', () => {
  assert.equal(notificationLink('roster.attention', { sourceId: 'rsrc_1234567', reason: 'manager_left' }), '#/inst/school/import');
});

test('a wellbeing role: a manager the unit’s roles, a counsellor or the new holder the alerts, the holder of one ended nothing', () => {
  assert.equal(notificationLink('wellbeing.role', { unitId: 'ou_1234567', opens: 'roles' }), '#/inst/school/structure/ou_1234567');
  assert.equal(notificationLink('wellbeing.role', { unitId: 'ou_1234567', opens: 'alerts' }), '#/inst/wellbeing');
  assert.equal(notificationLink('wellbeing.role', { unitId: 'ou_1234567', opens: 'none' }), null);
  assert.equal(notificationLink('wellbeing.role', { unitId: 'ou_1234567' }), '#/inst/school/structure/ou_1234567');
});

/** The rules of a school's conversations and announcements (docs/adr/082), pure: who may write to whom, the strictest of
 *  the school's and the guardians' rules, the rule in force, a scheduled time, an audience. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultMessagingRules, type PairFacts } from '../../../contracts/messaging.ts';
import { answers, messageBody, withinRate } from '../../social/domain/rules.ts';
import { cleanAudience, minorContact, minorOfPair, pairOf, partyKind, ruleInForce, sendAtProblem } from './messaging.ts';

const school = defaultMessagingRules('tn_rules01');
const facts = (over: Partial<PairFacts> = {}): PairFacts => ({
  myRoles: ['teacher'],
  otherRoles: ['learner'],
  iTeachOther: false,
  otherTeachesMe: false,
  shareClass: false,
  iGuardOther: false,
  otherGuardsMe: false,
  iTeachOthersWard: false,
  otherTeachesMyWard: false,
  meMinor: false,
  otherMinor: false,
  guardians: [],
  ...over,
});
const guardian = (guardianId: string, over: Partial<PairFacts['guardians'][number]> = {}) => ({
  guardianId,
  wardId: 'l',
  staffContact: 'school' as const,
  peers: true,
  sees: true,
  ...over,
});
const rule = (me: string, other: string, f: PairFacts, s = school, answering = false) =>
  ruleInForce({ me, other, facts: f, school: s, answering });

test('what a person is for the rules: staff before guardian before learner', () => {
  assert.equal(partyKind(['learner', 'teacher']), 'staff');
  assert.equal(partyKind(['guardian', 'learner']), 'guardian');
  assert.equal(partyKind(['learner']), 'learner');
  assert.equal(partyKind([]), null);
});

test('the contact for a minor: the strictest of the school and every guardian, and who set it', () => {
  assert.deepEqual(minorContact('staff', []), { contact: 'staff', by: 'school' });
  assert.deepEqual(minorContact('staff', [{ staffContact: 'school' }, { staffContact: 'teachers' }]), {
    contact: 'teachers',
    by: 'guardian',
  });
  assert.deepEqual(
    minorContact('teachers', [{ staffContact: 'teachers' }]),
    { contact: 'teachers', by: 'school' },
    'no narrower than the school',
  );
  assert.deepEqual(minorContact('staff', [{ staffContact: 'teachers' }, { staffContact: 'none' }]), { contact: 'none', by: 'guardian' });
});

test('staff and a minor: their teacher may, another teacher not, the office may; guardians read it', () => {
  const minor = facts({ otherMinor: true, guardians: [guardian('g'), guardian('e', { sees: false })] });
  const own = rule('t', 'l', { ...minor, iTeachOther: true });
  assert.equal(own.allowed, true);
  assert.equal(own.code, 'minor');
  assert.deepEqual(own.observers, ['g'], 'only the guardians who did not opt out');
  assert.equal(own.guardianSees, true);
  assert.equal(own.outsideSchoolHours, 'allowed');
  assert.equal(rule('u', 'l', minor).rule, 'minor_teachers_only');
  assert.equal(rule('s', 'l', { ...minor, myRoles: ['staff'] }).allowed, true, 'the office');
  assert.equal(rule('u', 'l', minor, { ...school, minorContact: 'staff' }).allowed, true);
  const none = facts({ otherMinor: true, iTeachOther: true, guardians: [guardian('g', { staffContact: 'none' })] });
  assert.deepEqual([rule('t', 'l', none).rule, rule('t', 'l', none).by], ['minor_no_staff', 'guardian']);
  assert.equal(minorOfPair('t', 'l', minor), 'l');
  assert.equal(minorOfPair('l', 't', facts({ myRoles: ['learner'], otherRoles: ['teacher'], meMinor: true })), 'l');
  assert.equal(minorOfPair('t', 'a', facts()), null);
});

test('a learner starts only when the school lets them, and always answers', () => {
  const closed = { ...school, learnersMayStart: false };
  const learner = facts({ myRoles: ['learner'], otherRoles: ['teacher'], otherTeachesMe: true });
  assert.equal(rule('a', 't', learner, closed).rule, 'learners_may_not_start');
  assert.equal(rule('a', 't', learner, closed, true).allowed, true);
  assert.equal(answers('a', ['t']), true);
  assert.equal(answers('a', ['a']), false);
});

test('learners, guardians and nobody else', () => {
  const peers = facts({
    myRoles: ['learner'],
    otherRoles: ['learner'],
    shareClass: true,
    meMinor: true,
    guardians: [guardian('g', { peers: false })],
  });
  assert.equal(rule('l', 'a', peers).rule, 'peers_off');
  const open = { ...school, learnersMayMessageLearners: true };
  assert.equal(rule('l', 'a', peers, open).rule, 'minor_peers_off');
  assert.equal(rule('l', 'a', { ...peers, guardians: [] }, open).allowed, true);
  assert.equal(rule('l', 'a', { ...peers, guardians: [], shareClass: false }, open).rule, 'no_relation');
  assert.equal(rule('g', 't', facts({ myRoles: ['guardian'], otherRoles: ['teacher'], otherTeachesMyWard: true })).allowed, true);
  assert.equal(rule('g', 'u', facts({ myRoles: ['guardian'], otherRoles: ['teacher'] })).rule, 'no_relation');
  assert.equal(rule('g', 'l', facts({ myRoles: ['guardian'], otherRoles: ['learner'], iGuardOther: true })).allowed, true);
  assert.equal(rule('g', 'k', facts({ myRoles: ['guardian'], otherRoles: ['guardian'] })).rule, 'no_relation');
  assert.equal(rule('t', 't', facts()).rule, 'self');
  assert.equal(rule('t', 'x', facts({ otherRoles: [] })).rule, 'not_member');
});

test('docs/SOCIAL.md: a message’s length and the rate; a pair’s key; an audience; a scheduled time', () => {
  assert.equal(messageBody('  hi \r\n'), 'hi');
  assert.equal(messageBody('   '), null);
  assert.equal(messageBody('x'.repeat(4001)), null);
  assert.equal(withinRate(29), true);
  assert.equal(withinRate(30), false);
  assert.deepEqual(pairOf('t', 'l'), ['l', 't']);
  assert.deepEqual(cleanAudience(['guardians', 'staff', 'staff', 'nobody']), ['staff', 'guardians']);
  assert.equal(cleanAudience([]), null);
  const now = Date.UTC(2027, 0, 1);
  assert.equal(sendAtProblem(now + 30_000, now), 'send_at_past');
  assert.equal(sendAtProblem(now + 3_600_000, now), null);
  assert.equal(sendAtProblem(now + 400 * 86_400_000, now), 'send_at_far');
});

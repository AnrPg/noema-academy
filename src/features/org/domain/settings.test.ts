import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applySettings,
  changedFields,
  cleanSubjects,
  cleanTerms,
  defaultOrgSettings,
  isCurrency,
  isTimeZone,
  settingsProblem,
  setupOf,
  termsProblem,
  type OrgTermOverride,
} from './settings.ts';

test('defaults come from the country; an unknown one starts at UTC, English, euro', () => {
  const gr = defaultOrgSettings('tn_x', 'gr');
  assert.deepEqual([gr.timeZone, gr.locale, gr.currency, gr.weekStart, gr.revision], ['Europe/Athens', 'el', 'EUR', 1, 0]);
  const gb = defaultOrgSettings('tn_x', 'GB');
  assert.deepEqual([gb.timeZone, gb.currency], ['Europe/London', 'GBP']);
  const zz = defaultOrgSettings('tn_x', 'ZZ');
  assert.deepEqual([zz.timeZone, zz.locale, zz.currency, zz.lessonMinutes, zz.freeCancelHours], ['UTC', 'en', 'EUR', 60, 24]);
});

test('time zones and currencies are the platform’s', () => {
  assert.ok(isTimeZone('Europe/Athens') && isTimeZone('UTC'));
  assert.ok(!isTimeZone('Mars/Olympus') && !isTimeZone(''));
  assert.ok(isCurrency('eur') && isCurrency('GBP'));
  assert.ok(!isCurrency('EURO') && !isCurrency('E1R') && !isCurrency('XQQ'));
});

test('subjects are trimmed, folded and kept once, in order', () => {
  assert.deepEqual(cleanSubjects([' Maths ', 'maths', '', 'Ancient   Greek', 'Physics']), ['Maths', 'Ancient Greek', 'Physics']);
});

test('each rule refuses its own field', () => {
  assert.equal(settingsProblem({}), null);
  assert.equal(settingsProblem({ timeZone: 'Nowhere/Land' }), 'time_zone');
  assert.equal(settingsProblem({ currency: 'XYZW' }), 'currency');
  assert.equal(settingsProblem({ lessonMinutes: 10 }), 'lesson_minutes');
  assert.equal(settingsProblem({ lessonMinutes: 60.5 }), 'lesson_minutes');
  assert.equal(settingsProblem({ freeCancelHours: 169 }), 'cancel_hours');
  assert.equal(settingsProblem({ subjects: Array.from({ length: 21 }, (_, i) => `S${String(i)}`) }), 'subjects');
  assert.equal(settingsProblem({ subjects: Array.from({ length: 25 }, () => 'Same') }), null, 'repeats are dropped first');
  assert.equal(settingsProblem({ subjects: ['x'.repeat(61)] }), 'subjects');
});

test('renamed words: known terms and languages, a trimmed word of 1 to 60 characters, each term once per language', () => {
  const ok: OrgTermOverride[] = [
    { term: 'class', locale: 'el', word: ' ομάδα ' },
    { term: 'class', locale: 'en', word: 'group' },
    { term: 'classes', locale: 'el', word: 'ομάδες' },
  ];
  assert.equal(termsProblem(ok), null);
  assert.equal(termsProblem([]), null, 'an empty list clears them');
  assert.deepEqual(
    cleanTerms(ok).map(t => t.word),
    ['ομάδα', 'group', 'ομάδες'],
  );
  assert.equal(settingsProblem({ terms: [...ok, { term: 'class', locale: 'el', word: 'τμήμα' }] }), 'terms_duplicate');
  assert.equal(settingsProblem({ terms: [{ term: 'class', locale: 'el', word: '   ' }] }), 'terms', 'a blank word');
  assert.equal(settingsProblem({ terms: [{ term: 'class', locale: 'el', word: 'x'.repeat(61) }] }), 'terms');
  assert.equal(settingsProblem({ terms: [{ term: 'class', locale: 'el', word: ` ${'x'.repeat(60)} ` }] }), null, 'trimmed first');
  assert.equal(settingsProblem({ terms: [{ term: 'class', locale: 'el', word: 'a\u0007b' }] }), 'terms', 'a control character');
  assert.equal(settingsProblem({ terms: [{ term: 'school' as 'class', locale: 'el', word: 'x' }] }), 'terms', 'an unknown term');
  assert.equal(settingsProblem({ terms: [{ term: 'class', locale: 'it' as 'en', word: 'x' }] }), 'terms', 'an unknown language');
  const many = Array.from({ length: 201 }, (_, i): OrgTermOverride => ({ term: 'class', locale: 'el', word: `w${String(i)}` }));
  assert.equal(termsProblem(many), 'terms', 'at most 200');
});

test('renamed words replace the whole list; left out they stay; they are named as changed', () => {
  const s = defaultOrgSettings('tn_x', 'GR');
  assert.deepEqual(s.terms, []);
  const a = applySettings(s, { terms: [{ term: 'lesson', locale: 'el', word: ' συνεδρία ' }] }, 1000);
  assert.deepEqual(a.terms, [{ term: 'lesson', locale: 'el', word: 'συνεδρία' }]);
  assert.deepEqual(changedFields(s, a), ['terms']);
  const b = applySettings(a, { lessonMinutes: 45 }, 2000);
  assert.deepEqual(b.terms, a.terms, 'left out: unchanged');
  const c = applySettings(b, { terms: [] }, 3000);
  assert.deepEqual([c.terms, changedFields(b, c)], [[], ['terms']]);
});

test('a change keeps what it leaves out and moves the revision on; only the changed fields are named', () => {
  const s = defaultOrgSettings('tn_x', 'GR');
  const n = applySettings(s, { currency: 'chf', lessonMinutes: 60, subjects: ['Maths'] }, 1000);
  assert.deepEqual([n.currency, n.lessonMinutes, n.timeZone, n.revision, n.updatedAt], ['CHF', 60, 'Europe/Athens', 1, 1000]);
  assert.deepEqual(changedFields(s, n), ['currency', 'subjects']);
});

test('the setup: settings, DPA, an invitation, learners — the first step not done is next', () => {
  const none = setupOf({ settingsSaved: false, dpaSigned: false, openInvitations: 0, learners: 0, members: 1, maxMembers: 30 });
  assert.equal(none.next, 'settings');
  assert.equal(none.seatsLeft, 29);
  const invited = setupOf({ settingsSaved: true, dpaSigned: true, openInvitations: 1, learners: 0, members: 1, maxMembers: 30 });
  assert.deepEqual([invited.next, invited.done], ['learners', false]);
  const used = setupOf({ settingsSaved: true, dpaSigned: true, openInvitations: 0, learners: 5, members: 6, maxMembers: 30 });
  assert.deepEqual(
    [used.next, used.done, used.learners, used.seatsLeft],
    [null, true, 5, 24],
    'a used-up invitation that brought learners counts',
  );
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { SharedEvent } from '../../../contracts/share.ts';
import type { Reflection } from '../../../contracts/tdev-reflection.ts';
import { chooseWeekly, isoWeekOf, takenUp, weeklySuggestion } from './advisor.ts';
import { errorTags, indications, lessonCell, newcombe, tapsByTerm } from './reflection-insights.ts';
import { SCENARIOS } from './scenarios.ts';
import {
  NO_TEACHER_PATTERNS,
  RETRIEVAL_TERMS,
  TASK_FEEDBACK_TERMS,
  SELF_FEEDBACK_TERMS,
  TECHNIQUES,
  trainingSuggestions,
} from './suggestions.ts';

const DAY = 86_400_000;
const T0 = Date.UTC(2027, 2, 1, 9); // Monday 1 March 2027

test('the ISO week in the tenant’s zone: Monday first, the week of 4 January is week 1', () => {
  assert.equal(isoWeekOf(Date.UTC(2027, 0, 4, 12), 'UTC').week, '2027-W01');
  assert.equal(isoWeekOf(Date.UTC(2027, 0, 3, 12), 'UTC').week, '2026-W53');
  assert.equal(isoWeekOf(Date.UTC(2026, 11, 31, 12), 'UTC').week, '2026-W53');
  const w = isoWeekOf(T0, 'Europe/Athens');
  assert.equal(w.week, '2027-W09');
  assert.equal(new Date(w.start).toISOString(), '2027-02-28T22:00:00.000Z', 'Monday 00:00 in Athens');
  assert.equal(w.end - w.start, 7 * DAY);
  // Sunday 23:30 in Athens is still the week before; in UTC it is Sunday 21:30
  assert.equal(isoWeekOf(Date.UTC(2027, 1, 28, 21, 30), 'Europe/Athens').week, '2027-W08');
  assert.equal(isoWeekOf(Date.UTC(2027, 1, 28, 22, 30), 'Europe/Athens').week, '2027-W09');
});

test('every technique is a term of the catalogue, in the axis named (its unit); the rule terms exist', () => {
  const rel = JSON.parse(readFileSync(new URL('../../../../library/pedagogy/1.3.0.json', import.meta.url), 'utf8')) as {
    terms: { id: string; axis: string }[];
  };
  const axis = new Map(rel.terms.map(t => [t.id, t.axis]));
  for (const [term, a] of Object.entries(TECHNIQUES)) assert.equal(axis.get(term), a, term);
  for (const t of [...RETRIEVAL_TERMS, ...TASK_FEEDBACK_TERMS, ...SELF_FEEDBACK_TERMS, 'multiple-choice', 'concept-checking-questions'])
    assert.ok(axis.has(t), t);
});

test('Newcombe’s interval holds the difference', () => {
  const x = newcombe(40, 50, 25, 50);
  assert.equal(x.d, 3000);
  assert.ok(x.range[0] < 3000 && x.range[1] > 3000 && x.range[0] > 0);
});

const learners = ['a', 'b', 'c', 'd', 'e', 'f'];
let seq = 0;
const answer = (who: string, at: number, item: string, ok: boolean, choice = ok ? 0 : 1): SharedEvent => ({
  tenantId: 'tn_x',
  contractId: 'sc_x',
  enrolmentId: 'en_x',
  personId: who,
  classId: 'cl_x',
  eventId: `ev${String(++seq)}`,
  type: 'answer.given',
  subject: 'phys',
  item,
  day: new Date(at).toISOString().slice(0, 10),
  hlc: `${String(at).padStart(15, '0')}-0000-dev`,
  detail: 'raw',
  data: { ok, choice },
  receivedAt: at,
});
const refl = (id: string, at: number, terms: string[]): Reflection => ({
  id,
  tenantId: 'tn_x',
  personId: 't',
  classId: 'cl_x',
  lessonId: null,
  planId: 'lp_xxxxxxx',
  taughtAt: at,
  subject: 'phys',
  terms,
  went: 'partly',
  next: 'keep',
  note: null,
  createdAt: at,
  updatedAt: at,
  revision: 1,
});

test('a lesson’s cells: errors on its day, retention a week later, engagement; under 5 learners held back', () => {
  const t = T0;
  const events = [
    ...learners.map((w, k) => answer(w, t + 3_600_000, 'q1', k < 4)),
    ...learners.map((w, k) => answer(w, t + 7 * DAY, 'q1', k < 5)),
    answer('a', t + 7 * DAY + 1, 'q1', false),
  ];
  const c = lessonCell({ reflection: refl('rf_aaaaaaa', t, ['x']), learners, events }, [
    { item: 'q1', choice: '1', failure: 'near_neighbor_swap' },
  ]);
  assert.deepEqual(c.measures.errors, { learners: 6, n: 6, k: 2 });
  assert.deepEqual(c.measures.retention_7d, { learners: 6, n: 6, k: 5 }, 'the first answer a week later counts');
  assert.deepEqual(c.measures.engagement, { learners: 6, n: 6, k: 6 });
  const small = lessonCell({ reflection: refl('rf_bbbbbbb', t, ['x']), learners: learners.slice(0, 4), events });
  assert.equal(small.measures.errors, null);
  assert.equal(small.measures.engagement, null);
  assert.equal(errorTags([c]).tags.length, 0, 'two learners behind a tag: held back');
});

test('indications: with against without, n and intervals, held back with the reason', () => {
  const mk = (id: string, t: number, rightLater: number, terms: string[]) => ({
    reflection: refl(id, t, terms),
    learners,
    events: [
      ...learners.map(w => answer(w, t + 3_600_000, `q${id}`, true)),
      ...learners.map((w, k) => answer(w, t + 7 * DAY, `q${id}`, k < rightLater)),
    ],
  });
  const ls = [
    mk('rf_1111111', T0, 6, ['retrieval-warm-up']),
    mk('rf_2222222', T0 + DAY, 5, ['retrieval-warm-up']),
    mk('rf_3333333', T0 + 2 * DAY, 2, ['wait-time']),
    mk('rf_4444444', T0 + 3 * DAY, 1, []),
  ];
  const cells = ls.map(l => lessonCell(l));
  const terms = new Map(ls.map(l => [l.reflection.id, l.reflection.terms]));
  const ind = indications(cells, terms);
  const r = ind.find(x => x.term === 'retrieval-warm-up' && x.measure === 'retention_7d');
  assert.ok(r);
  assert.equal(r.heldBack, null);
  assert.equal(r.with.n, 12);
  assert.equal(r.with.rate, Math.round((11 * 10_000) / 12));
  assert.equal(r.without.n, 12);
  assert.ok(r.with.range && r.without.range && r.differenceRange);
  assert.ok(r.difference !== null && r.difference > 0);
  const w = ind.find(x => x.term === 'wait-time' && x.measure === 'retention_7d');
  assert.equal(w?.heldBack, 'too_few_lessons');
  assert.equal(w.with.rate, null, 'nothing shown');
  assert.equal(indications(cells.slice(0, 2), terms).find(x => x.term === 'retrieval-warm-up')?.heldBack, 'no_comparison');
  assert.deepEqual(
    tapsByTerm(ls.map(l => l.reflection)).map(x => [x.term, x.lessons]),
    [
      ['retrieval-warm-up', 2],
      ['wait-time', 1],
    ],
  );
});

const progress = { completed: 1, minutes: 5, terms: [], scenarios: [] };
const profile = { diagnoses: 0, criteria: [], weakest: null, last: null };

test('the advisor: one technique, the design doc’s order, the same week the same; never the first steps', () => {
  const teacher = {
    ...NO_TEACHER_PATTERNS,
    plans: { total: 3, withoutRetrieval: ['lp_aaaaaaa', 'lp_bbbbbbb', 'lp_ccccccc'] },
    predictions: { compared: ['pr_aaaaaaa', 'pr_bbbbbbb', 'pr_ccccccc'], biasBp: 2500 },
  };
  const rules = trainingSuggestions(
    [{ classId: 'cl_x', stuck: 3, commonWrong: 0, reteach: 0, needHelp: 0 }],
    progress,
    profile,
    SCENARIOS,
    teacher,
  );
  assert.deepEqual(
    rules.map(r => r.code),
    ['stuck_items', 'plans_without_retrieval', 'predictions_off'],
  );
  const week = isoWeekOf(T0, 'UTC');
  const one = weeklySuggestion({ tenantId: 'tn_x', personId: 't', week, suggestions: rules, lastTerm: null, now: T0, id: 'adv_aaaaaaa' });
  const two = weeklySuggestion({
    tenantId: 'tn_x',
    personId: 't',
    week,
    suggestions: rules,
    lastTerm: null,
    now: T0 + 5,
    id: 'adv_aaaaaaa',
  });
  assert.ok(one && two);
  assert.equal(one.suggestion.pattern, 'plans_without_retrieval');
  assert.equal(one.suggestion.term, 'testing-effect-retrieval-practice');
  assert.equal(one.suggestion.axis, 'principle');
  assert.equal(one.suggestion.scenarioId, 'retrieval-warm-up');
  assert.equal(one.suggestion.evidence.size, 3);
  assert.deepEqual(one.suggestion.decision, two.suggestion.decision, 'the same decision, byte for byte');
  assert.equal(one.suggestion.decision.status, 'observed');
  assert.equal(one.suggestion.decision.outcome.measure, 'technique_taken_up');
  assert.ok(!/score|grade|rank/i.test(Object.keys(JSON.parse(JSON.stringify(one.suggestion)) as object).join()));
  assert.ok(!JSON.stringify(one.suggestion).includes('"score"'));
  // last week's technique is passed over when another is there
  assert.equal(chooseWeekly(rules, 'testing-effect-retrieval-practice')?.chosen.code, 'predictions_off');
  const first = trainingSuggestions([], { ...progress, completed: 0 }, profile, SCENARIOS);
  assert.deepEqual(
    first.map(r => r.code),
    ['first_steps'],
  );
  assert.equal(chooseWeekly(first, null), null, 'the first steps are not a pattern');
  // the outcome: practised with the term within 14 days
  const s = one.suggestion;
  assert.equal(takenUp(s, [], T0 + DAY), null);
  assert.equal(takenUp(s, [{ at: T0 + 3 * DAY, terms: ['testing-effect-retrieval-practice'] }], T0 + 4 * DAY), 1);
  assert.equal(takenUp(s, [{ at: T0 + 3 * DAY, terms: ['wait-time'] }], T0 + 15 * DAY), 0);
  // first read on the week's Sunday (review R1-04): the window is still the 14 days from the week's start, the one its
  // decision declares (outcome.due), so Monday's practice counts and the outcome is due on that day, not six days later
  const sunday = weeklySuggestion({
    tenantId: 'tn_x',
    personId: 't',
    week,
    suggestions: rules,
    lastTerm: null,
    now: week.start + 6 * DAY,
    id: 'adv_bbbbbbb',
  });
  assert.ok(sunday);
  const late = sunday.suggestion;
  const term = late.term;
  assert.equal(late.decision.outcome.due, new Date(week.start + 14 * DAY).toISOString().slice(0, 10));
  assert.equal(takenUp(late, [{ at: week.start + 2 * 3_600_000, terms: [term] }], week.start + 6 * DAY), 1, 'Monday counts');
  assert.equal(takenUp(late, [], week.start + 14 * DAY - 1), null, 'open until its due day');
  assert.equal(takenUp(late, [], week.start + 14 * DAY), 0, 'measured on its due day');
  assert.equal(takenUp(late, [{ at: week.start + 15 * DAY, terms: [term] }], week.start + 16 * DAY), 0, 'after the window: not counted');
});

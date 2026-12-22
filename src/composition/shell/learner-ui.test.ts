/* Where the next step leads (src/composition/shell/learner-ui.ts): today's plan first, a targeted step to its subject, the
   Mistakes gym of the step's subject, and a pause or the end opening nothing. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextStepData, type LearnerUiDeps } from './learner-ui.ts';

function deps() {
  const went: string[] = [];
  const calls: string[] = [];
  const d: LearnerUiDeps = {
    core: {
      learner: {
        call: <T>(op: string) => {
          calls.push(op);
          return Promise.resolve({
            step: null,
            why: { code: 'session_done', key: 'ui.why.session_done' },
            alternatives: [],
            done: 0,
            total: 0,
          } as T);
        },
        content: () => undefined,
        planToday: () => {
          calls.push('plan');
          return Promise.resolve();
        },
      },
      learning: { settings: () => ({}) } as never,
    },
    titles: () => Promise.resolve(new Map()),
    review: k => went.push('review:' + k),
    continueOpen: () => () => went.push('continue'),
    openSubject: (s, place) => went.push(`subject:${s}${place ? ':' + place : ''}`),
  };
  return { d, went, calls };
}

test('the plan is made before the next step is read', async () => {
  const { d, calls } = deps();
  await nextStepData(d).model();
  assert.deepEqual(calls, ['plan', 'agents.get_next_activity']);
});

test('each step leads where it can be done; the end and a pause open nothing', async () => {
  const { d, went } = deps();
  const n = nextStepData(d);
  n.open({ kind: 'recheck', subject: 'phys', target: 'q1' });
  n.open({ kind: 'remediate', subject: 'phys' });
  n.open({ kind: 'mistakes_gym' });
  n.open({ kind: 'due_cards' });
  n.open({ kind: 'next_chapter' });
  n.open({ kind: 'end_session' });
  await n.choose(undefined, { kind: 'suggest_break' });
  assert.deepEqual(went, ['subject:phys', 'subject:phys:gym', 'review:gym', 'review:review', 'continue']);
});

test('a micro-lesson opens its chapter of the library subject "How learning works"; without that subject, Continue', async () => {
  const { d, went } = deps();
  const without = nextStepData(d);
  await without.model();
  without.open({ kind: 'micro_lesson', target: 'm4_spacing' });
  const n = nextStepData({ ...d, titles: () => Promise.resolve(new Map([['learn-how-to-learn', 'How learning works']])) });
  await n.model();
  n.open({ kind: 'micro_lesson', target: 'm1_confidence_is_not_knowledge' });
  n.open({ kind: 'micro_lesson', target: 'm12_reflect' });
  n.open({ kind: 'micro_lesson', target: 'no_such_lesson' });
  assert.deepEqual(went, ['continue', 'subject:learn-how-to-learn:#/s/ch01-s01', 'subject:learn-how-to-learn:#/s/ch12-s01', 'continue']);
});

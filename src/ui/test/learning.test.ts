/* The learning loop on Today and Progress (src/ui/screens/shell/learning.ts) in a DOM: the next step with its name and
   reason, "why this" one tap away, the alternatives, a prediction in taps, the helpers folded away; Progress's tabs. */
import './dom.ts';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { defineShell } from '../screens/shell/index.ts';
import type { LearningProgressData, NextStepData, NextStepModel, StepRef } from '../screens/shell/learning.ts';
import { mount, settle, testServices } from './services.ts';

defineShell();
afterEach(() => {
  document.body.replaceChildren();
});

function nextData(model: NextStepModel) {
  const calls: string[] = [];
  const data: NextStepData = {
    model: () => Promise.resolve(model),
    open: (s: StepRef) => {
      calls.push('open:' + s.kind);
    },
    choose: (record, alt) => {
      calls.push(`choose:${record ?? '-'}:${alt.kind}`);
      return Promise.resolve();
    },
    explain: () => Promise.resolve([{ key: 'ui.decision.headline.applied', params: { agent: 'x' } }]),
    predict: p => {
      calls.push('predict:' + String(p));
      return Promise.resolve();
    },
    reflect: (m, tags) => {
      calls.push('reflect:' + String(m) + (tags.length ? ':' + tags.join(',') : ''));
      return Promise.resolve();
    },
    rateLesson: (lesson, useful) => {
      calls.push(`lesson:${lesson}:${useful}`);
      return Promise.resolve();
    },
    quiet: () => Promise.resolve(false),
    setQuiet: on => {
      calls.push('quiet:' + String(on));
      return Promise.resolve();
    },
    noticed: () => Promise.resolve([]),
  };
  return { data, calls };
}

async function draw(data: NextStepData): Promise<HTMLElement> {
  const host = mount(testServices());
  const el = document.createElement('noema-next-step');
  el.data = data;
  host.append(el);
  await settle(host);
  await new Promise(r => setTimeout(r, 0));
  await settle(host);
  return el;
}

test('the next step: its name, its reason, Start opens it, an alternative is chosen on its record', async () => {
  const { data, calls } = nextData({
    step: { kind: 'due_cards', record: 'dr_1' },
    why: { key: 'ui.why.due_today' },
    done: 1,
    total: 4,
    alternatives: [{ kind: 'mistakes_gym', why: { key: 'ui.why.mistakes_waiting' } }],
  });
  const el = await draw(data);
  assert.equal(el.querySelector('h2')?.textContent.trim(), 'Review due cards');
  assert.match(el.textContent, /Cards due today\./);
  const start = [...el.querySelectorAll('button')].find(b => b.textContent.trim() === 'Start');
  start?.click();
  const alt = [...el.querySelectorAll('.ns-alts button')][0] as HTMLButtonElement | undefined;
  assert.equal(alt?.textContent.trim(), 'Mistakes gym');
  alt.click();
  await settle(el);
  assert.deepEqual(calls, ['open:due_cards', 'choose:dr_1:mistakes_gym']);
  const why = [...el.querySelectorAll('button')].find(b => b.textContent.trim() === 'Why this?');
  assert.ok(why, 'a step with a record explains itself one tap away');
});

test('a prediction is given in taps on the card; an unknown kind is "Study"', async () => {
  const { data, calls } = nextData({
    step: { kind: 'prediction' },
    why: { key: 'ui.why.stage_gate' },
    done: 0,
    total: 3,
    alternatives: [{ kind: 'something_new', why: { key: 'ui.why.another_angle' } }],
  });
  const el = await draw(data);
  const opts = [...el.querySelectorAll('.ns-seg button')] as HTMLButtonElement[];
  assert.equal(opts.length, 4);
  opts[2]?.click();
  await settle(el);
  assert.deepEqual(calls, ['predict:70']);
  assert.equal(el.querySelector('.ns-alts button')?.textContent.trim(), 'Study');
  assert.ok(el.querySelector('details.ns-helpers'), 'the helpers are folded away');
});

test('a micro-lesson: Start opens it, one tap says how useful it was and carries the lesson', async () => {
  const { data, calls } = nextData({
    step: { kind: 'micro_lesson', target: 'm4_spacing' },
    why: { key: 'ui.why.stage_gate' },
    done: 0,
    total: 2,
    alternatives: [],
  });
  const el = await draw(data);
  (el.querySelector('.btn.primary') as HTMLButtonElement).click();
  const opts = [...el.querySelectorAll('.ns-seg button')] as HTMLButtonElement[];
  assert.deepEqual(
    opts.map(b => b.textContent.trim()),
    ['Not much', 'A little', 'A lot'],
  );
  opts[2]?.click();
  await settle(el);
  assert.deepEqual(calls, ['open:micro_lesson', 'lesson:m4_spacing:very']);
});

test('Progress: skills by subject, mistakes by kind, how I learn with its six stages', async () => {
  let stage = 1;
  const data: LearningProgressData = {
    model: () =>
      Promise.resolve({
        subjects: [{ title: 'Physics', counts: { mastered: 2, learning: 1, needs_check: 0, not_started: 3 } }],
        mistakes: [{ kind: 'misconception', open: 2 }],
        retention: { learnt: 5, held: 4 },
        week: { this: { answers: 10, right: 7, days: 3 }, last: { answers: 4, right: 2, days: 1 } },
        levelTest: false,
        stage,
        stageFrom: 'auto',
      }),
    setStage: s => {
      // a minimum of 2 holds: a lower choice leaves the stage at 2
      stage = Math.max(2, s);
      return Promise.resolve();
    },
    gym: () => undefined,
  };
  const host = mount(testServices());
  const el = document.createElement('noema-learning-progress');
  el.data = data;
  host.append(el);
  await new Promise(r => setTimeout(r, 0));
  await settle(host);
  assert.match(el.textContent, /mastered: 2 · learning: 1 · not started: 3/);
  assert.match(el.textContent, /Still remembered: 4 of 5/);
  const tabs = [...el.querySelectorAll('.ns-seg button')] as HTMLButtonElement[];
  tabs[1]?.click();
  await settle(el);
  assert.match(el.textContent, /A mistaken idea: 2/);
  ([...el.querySelectorAll('.ns-seg button')][2] as HTMLButtonElement | undefined)?.click();
  await settle(el);
  const stages = [...el.querySelectorAll('.ns-seg')][1]?.querySelectorAll('button') ?? [];
  assert.equal(stages.length, 6);
  (stages[3] as HTMLButtonElement).click();
  await new Promise(r => setTimeout(r, 0));
  assert.equal(stage, 3);
  ([...el.querySelectorAll('.ns-seg')][1]?.querySelectorAll('button')[0] as HTMLButtonElement).click();
  await new Promise(r => setTimeout(r, 0));
  await settle(el);
  const on = [...el.querySelectorAll('.ns-seg')][1]?.querySelector('button.on');
  assert.equal(on?.getAttribute('data-v'), '2', 'the selector shows the stage in force, not the tap');
});

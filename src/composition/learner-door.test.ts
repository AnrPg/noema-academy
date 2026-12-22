/* NoemaCore.learner.study(subject): the study pages' port over the learning loop's operations: a hint, or why none
   comes now; "what happened?"; the open patterns of mistakes, without the diagnosis's internals. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NoemaError } from '../kernel/errors.ts';
import { err, ok } from '../kernel/result.ts';
import type { LearningLoopPort } from '../features/study/ui/host.ts';
import type { Resolver, Token } from './container.ts';
import { LEARNER_PIECE, learnerLoopBridge } from './learner-door.ts';
import { CLOCK, LEARNING, STORAGE } from './tokens.ts';

function door(answer: (op: string, input: Record<string, unknown>) => unknown) {
  const calls: { op: string; input: Record<string, unknown>; who: string }[] = [];
  const bus = {
    call(op: string, input: Record<string, unknown>, cx: { principal: { id: string } }) {
      calls.push({ op, input, who: cx.principal.id });
      try {
        return Promise.resolve(ok({ data: answer(op, input) }));
      } catch (e) {
        return Promise.resolve(err(e as NoemaError));
      }
    },
  };
  const values: Record<string, unknown> = {
    [LEARNER_PIECE.key]: () => Promise.resolve({ learnerLoopBus: () => bus }),
    [LEARNING.key]: { account: 'me' },
    [STORAGE.key]: { docs: { get: () => Promise.resolve(ok(null)) }, kv: { get: () => ok(null), set: () => ok(undefined) } },
    [CLOCK.key]: { now: () => 0, today: () => '2026-12-22' },
  };
  const r: Resolver = {
    get: <T>(t: Token<T>): T => values[t.key] as T,
    has: <T>(t: Token<T>): boolean => t.key in values,
  };
  const core = learnerLoopBridge.build(r) as { study(subject: string): LearningLoopPort };
  return { port: core.study('phys'), calls };
}

test('a hint: the subject, the item, the level shown so far and the time thought, as the learner of the open log', async () => {
  const { port, calls } = door(() => ({ event: 'evt-1', level: 2, form: 'element' }));
  assert.deepEqual(await port.hint('q1', 1, 12_345.6), { event: 'evt-1', level: 2, form: 'element' });
  assert.deepEqual(calls, [
    { op: 'learn.request_hint', input: { subject: 'phys', item: 'q1', current: 1, thinkingMs: 12_346 }, who: 'me' },
  ]);
});

test('no hint now comes back as its reason; any other failure is thrown', async () => {
  const refuse = (rule: string) => () => {
    throw new NoemaError('input.constraint', `no hint now: ${rule}`, { params: { rule } });
  };
  assert.deepEqual(await door(refuse('think_first')).port.hint('q1', 0, 1000), { refused: 'think_first' });
  assert.deepEqual(await door(refuse('no_more')).port.hint('q1', 5, 99_000), { refused: 'no_more' });
  await assert.rejects(
    door(() => {
      throw new NoemaError('dependency.unavailable', 'no log', { params: { dependency: 'log' } });
    }).port.hint('q1', 0, 9000),
    (e: unknown) => e instanceof NoemaError && e.code === 'dependency.unavailable',
  );
});

test('"what happened?" records the cause on the item', async () => {
  const { port, calls } = door(() => ({ event: 'evt-2' }));
  await port.whatHappened('q1', 'confused');
  assert.deepEqual(calls, [{ op: 'learn.answer_what_happened', input: { subject: 'phys', item: 'q1', cause: 'confused' }, who: 'me' }]);
});

test('the open patterns of the subject: kind, learnable, target and support only', async () => {
  const { port, calls } = door(() => ({
    hypotheses: [
      {
        id: 'h:phys|L1|interference|L2',
        subject: 'phys',
        learnable: 'L1',
        kind: 'interference',
        target: 'L2',
        state: 'active',
        support: 'strong',
        evidence: ['evt-1'],
        against: [],
        since: '2026-12-20',
        last: '2026-12-22',
        relapses: 0,
        disputed: false,
      },
    ],
  }));
  assert.deepEqual(await port.patterns(), [
    { id: 'h:phys|L1|interference|L2', kind: 'interference', learnable: 'L1', target: 'L2', support: 'strong' },
  ]);
  assert.deepEqual(calls[0]?.input, { subject: 'phys', open: true });
});

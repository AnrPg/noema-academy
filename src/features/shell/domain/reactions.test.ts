/* The character's reactions, their rules: rare big ones, milestones always, calm and typing, never twice the same, the
   answers' streaks, the rest after 40 minutes, the day's start. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bigDecision, COOLDOWN, dayStartOccasion, newReactionState, onAnswer, played, restDue, type Moment } from './reactions.ts';

const at = (now: number, o: Partial<Moment> = {}): Moment => ({ now, mode: 'playful', typing: false, random: () => 0, ...o });

test('a big one at most once every 3 minutes; milestones always; calm only milestones; typing waits for a milestone', () => {
  const s = newReactionState(0);
  const v = bigDecision(s, 'correct', at(COOLDOWN + 1));
  assert.equal(v, 'boing');
  played(s, 'boing', COOLDOWN + 1);
  assert.equal(bigDecision(s, 'correct', at(COOLDOWN + 2)), null);
  assert.equal(bigDecision(s, 'chapter', at(COOLDOWN + 2)), 'dance');
  assert.equal(bigDecision(s, 'correct', at(3 * COOLDOWN, { mode: 'calm' })), null);
  assert.equal(bigDecision(s, 'node', at(3 * COOLDOWN, { mode: 'calm' })), 'map');
  assert.equal(bigDecision(s, 'chapter', at(3 * COOLDOWN, { typing: true })), 'wait');
  assert.equal(bigDecision(s, 'correct', at(3 * COOLDOWN, { typing: true })), null);
  assert.equal(bigDecision(s, 'timer', at(3 * COOLDOWN, { typing: true })), 'timer');
  assert.equal(bigDecision(s, 'nothing', at(3 * COOLDOWN)), null);
});

test('never the same variant twice in a row', () => {
  const s = newReactionState(0);
  played(s, 'boing', 0);
  assert.equal(bigDecision(s, 'gym', at(COOLDOWN * 2)), 'flex');
  played(s, 'treasure', 0);
  assert.equal(bigDecision(s, 'treasure', at(1)), 'treasure');
});

test('answers: every fifth right one may play big, else a hop; three wrong in a row the sign; the oops at most once', () => {
  const s = newReactionState(0),
    tried: string[] = [];
  const tryBig = (ev: string, key?: string): boolean => {
    tried.push(ev + (key ? ':' + key : ''));
    return false;
  };
  const m = at(COOLDOWN + 1, { random: () => 0.5 });
  for (let i = 0; i < 4; i++) assert.equal(onAnswer(s, true, false, m, tryBig), 'ok');
  assert.deepEqual(tried, []);
  assert.equal(onAnswer(s, true, false, m, tryBig), 'ok');
  assert.deepEqual(tried, ['correct:correct.five']);
  assert.equal(
    onAnswer(s, true, false, at(COOLDOWN + 1), () => true),
    null,
  );
  tried.length = 0;
  for (let i = 0; i < 3; i++) onAnswer(s, false, false, m, tryBig);
  assert.deepEqual(tried, ['wrong3']);
  assert.equal(s.streak, 0);
  tried.length = 0;
  onAnswer(s, false, false, at(COOLDOWN + 1, { random: () => 0 }), tryBig);
  assert.deepEqual(tried, ['wrong']);
  assert.equal(s.oops, false);
});

test('a rest after 40 minutes, once; the day’s start: back after 3 days, a 7/30-day streak', () => {
  const s = newReactionState(0);
  assert.equal(restDue(s, 30 * 60e3), false);
  assert.equal(restDue(s, 41 * 60e3), true);
  assert.equal(restDue(s, 50 * 60e3), false);
  assert.deepEqual(dayStartOccasion(1, 4 * 864e5, 7), { ev: 'back' });
  assert.deepEqual(dayStartOccasion(864e5, 2 * 864e5, 7), { ev: 'streak', n: 7 });
  assert.deepEqual(dayStartOccasion(864e5, 2 * 864e5, 60), { ev: 'streak', n: 60 });
  assert.equal(dayStartOccasion(0, 2 * 864e5, 8), null);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupsProblem, randomGroups } from './groups.ts';

test('groups by hand: only the learners the work is for, each once, 1 to 10 a group', () => {
  const ls = ['a', 'b', 'c', 'd'];
  assert.equal(groupsProblem([['a', 'b'], ['c']], ls), null);
  assert.equal(groupsProblem([['a', 'z']], ls), 'not_addressed');
  assert.equal(
    groupsProblem(
      [
        ['a', 'b'],
        ['b', 'c'],
      ],
      ls,
    ),
    'duplicate_member',
  );
  assert.equal(groupsProblem([[]], ls), 'group_size');
});

test('groups at random: every learner once, sizes within one, none larger than asked, the same for the same seed', () => {
  const ls = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const gs = randomGroups(ls, 3, 'seed-1');
  assert.deepEqual(gs.map(g => g.length).sort(), [2, 2, 3]);
  assert.deepEqual(gs.flat().sort(), ls);
  assert.deepEqual(randomGroups(ls, 3, 'seed-1'), gs);
  assert.deepEqual(randomGroups([], 3, 's'), []);
  assert.equal(randomGroups(ls, 2, 'x').length, 4);
});

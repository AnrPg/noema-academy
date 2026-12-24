import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  changedObjects,
  changedVars,
  decodeTrace,
  decodeValue,
  depthOf,
  objectOrder,
  printedAt,
  traceRun,
  type TraceRunner,
} from './trace.ts';

// what the harness sends for: xs = [1]; xs.append(2); print(len(xs)) — in a function f called from the global frame
const RAW = {
  v: 1,
  files: ['main.py'],
  entry: 'main.py',
  stdout: '2\n',
  max: 1000,
  steps: [
    { e: 'line', l: 1, f: 0, s: [0], o: 0, h: [] },
    { e: 'call', l: 1, f: 0, s: [1, 2], o: 0, h: [0] },
    { e: 'line', l: 2, f: 0, s: [1, 3], o: 0, h: [0, 1] },
    { e: 'line', l: 3, f: 0, s: [1, 3], o: 0, h: [0, 2] },
    { e: 'return', l: 3, f: 0, s: [1, 4], o: 2 },
  ],
  F: [
    { i: 1, n: '<module>', l: 1, v: [] },
    { i: 1, n: '<module>', l: 5, v: [['f', 1]] },
    { i: 2, n: 'f', l: 1, v: [] },
    { i: 2, n: 'f', l: 2, v: [['xs', 2]] },
    { i: 2, n: 'f', l: 3, v: [['xs', 2]], r: ['NoneType', 'None'] },
  ],
  O: [
    { r: 1, t: 'function', k: 'function', s: 'f()' },
    { r: 2, t: 'list', k: 'list', i: [['int', '1']] },
    {
      r: 2,
      t: 'list',
      k: 'list',
      i: [
        ['int', '1'],
        ['int', '2'],
      ],
    },
  ],
};

test('decodeValue: a positive integer is a reference, [type, text] a primitive, anything else "?"', () => {
  assert.deepEqual(decodeValue(3), { kind: 'ref', ref: 3 });
  assert.deepEqual(decodeValue(['int', '42']), { kind: 'prim', type: 'int', text: '42' });
  assert.deepEqual(decodeValue(0), { kind: 'prim', type: '?', text: '?' });
  assert.deepEqual(decodeValue({ x: 1 }), { kind: 'prim', type: '?', text: '?' });
});

test('decodeTrace: steps share the interned frames and objects; a step without h keeps the heap before', () => {
  const t = decodeTrace(RAW);
  assert.equal(t.steps.length, 5);
  assert.equal(t.entry, 'main.py');
  assert.equal(t.maxSteps, 1000);
  const [s0, s1, s2, s3, s4] = t.steps;
  assert.ok(s0 && s1 && s2 && s3 && s4);
  assert.equal(s0.heap.size, 0);
  assert.equal(s1.event, 'call');
  assert.deepEqual(
    s1.frames.map(f => f.name),
    ['<module>', 'f'],
  );
  assert.equal(depthOf(s1), 2);
  assert.equal(depthOf(s0), 1);
  assert.equal(s4.heap, s3.heap, 'the same heap object, not a copy');
  assert.deepEqual(s4.frames[1]?.ret, { kind: 'prim', type: 'NoneType', text: 'None' });
  assert.equal(s2.frames[0], s3.frames[0], 'an equal frame snapshot is one object');
  assert.deepEqual(
    s3.heap.get(2)?.items?.map(v => (v.kind === 'prim' ? v.text : '')),
    ['1', '2'],
  );
});

test('printedAt: what came out between the step before and this one; out never shrinks nor passes stdout', () => {
  const t = decodeTrace({ ...RAW, steps: [...RAW.steps, { e: 'line', l: 9, f: 0, s: [0], o: 1 }, { e: 'line', l: 9, s: [0], o: 99 }] });
  assert.equal(printedAt(t, 3), '');
  assert.equal(printedAt(t, 4), '2\n');
  assert.equal(t.steps[5]?.out, 2, 'a smaller offset keeps the one before');
  assert.equal(t.steps[6]?.out, 2, 'an offset past the text is cut to it');
  assert.equal(printedAt(t, 99), '');
});

test('objectOrder: breadth first from the frames, outermost frame first; unreachable objects left out', () => {
  const raw = {
    v: 1,
    files: ['main.py'],
    entry: 'main.py',
    stdout: '',
    steps: [{ e: 'line', l: 1, s: [0], o: 0, h: [0, 1, 2, 3] }],
    F: [{ i: 1, n: '<module>', l: 1, v: [['head', 1]] }],
    O: [
      {
        r: 1,
        t: 'Node',
        k: 'instance',
        d: [
          [
            ['str', "'val'"],
            ['int', '1'],
          ],
          [['str', "'next'"], 2],
        ],
      },
      {
        r: 2,
        t: 'Node',
        k: 'instance',
        d: [
          [
            ['str', "'val'"],
            ['int', '2'],
          ],
          [
            ['str', "'next'"],
            ['NoneType', 'None'],
          ],
        ],
      },
      { r: 3, t: 'list', k: 'list', i: [] },
      { r: 4, t: 'bad kind', k: 'generator' },
    ],
  };
  const t = decodeTrace(raw);
  const s = t.steps[0];
  assert.ok(s);
  assert.equal(s.heap.size, 3, 'an object of an unknown kind is dropped');
  assert.deepEqual(
    objectOrder(s).map(o => o.ref),
    [1, 2],
  );
});

test('changedVars / changedObjects: names rebound in the same call; objects whose snapshot changed', () => {
  const t = decodeTrace(RAW);
  assert.deepEqual([...(changedVars(t, 2).get(2) ?? [])], ['xs'], 'a name new in the same call is marked');
  assert.equal(changedVars(t, 1).size, 1, 'the global frame gained f');
  assert.deepEqual([...(changedVars(t, 1).get(1) ?? [])], ['f']);
  assert.equal(changedVars(t, 3).size, 0, 'xs still refers to the same list');
  assert.deepEqual([...changedObjects(t, 3)], [2], 'the list itself changed');
  assert.equal(changedObjects(t, 4).size, 0);
  assert.equal(changedVars(t, 0).size, 0);
});

test('decodeTrace: rubbish is no trace, never an exception', () => {
  for (const raw of [null, 3, 'x', [], { v: 2 }]) {
    const t = decodeTrace(raw);
    assert.equal(t.steps.length, 0);
    assert.equal(t.fail, 'build');
  }
  const t = decodeTrace({ v: 1, steps: [null, 4, { s: [7, 'x'], h: [99], e: 'weird', l: -3 }], F: 'no', O: [null] });
  assert.equal(t.steps.length, 1);
  const s = t.steps[0];
  assert.ok(s);
  assert.equal(s.event, 'line');
  assert.equal(s.line, 0);
  assert.equal(s.frames.length, 0);
  assert.equal(s.heap.size, 0);
});

test('decodeTrace: the error, the stop, the exception text', () => {
  const t = decodeTrace({
    ...RAW,
    stop: 'steps',
    error: { type: 'ZeroDivisionError', message: 'division by zero', file: 'main.py', line: 3 },
    steps: [
      { e: 'exception', l: 3, s: [0], o: 0, x: 'ZeroDivisionError: division by zero', k: 7 },
      { e: 'error', l: 3, s: [0], o: 0 },
    ],
  });
  assert.equal(t.stop, 'steps');
  assert.ok(t.error);
  assert.equal(t.error.type, 'ZeroDivisionError');
  assert.equal(t.error.line, 3);

  const [a, b] = t.steps;
  assert.ok(a && b);
  assert.equal(a.exception, 'ZeroDivisionError: division by zero');
  assert.equal(a.hidden, 7, 'calls left out of a deep stack');
  assert.equal(b.hidden, undefined);
  assert.equal(b.event, 'error');
  assert.equal(decodeTrace({ ...RAW, stop: 'other' }).stop, undefined);
});

test('traceRun: a timeout, a failure, an error of the runner and a thrown promise each give an empty trace that says why', async () => {
  const job = { files: { 'main.py': 'print(1)' }, entry: 'main.py' };
  const r = (reply: unknown, throws = false): TraceRunner => ({
    trace: () => (throws ? Promise.reject(new Error('x')) : Promise.resolve(reply as never)),
  });
  assert.equal((await traceRun(r({ timeout: true }), job)).timeout, true);
  assert.equal((await traceRun(r({ fail: 'offline' }), job)).fail, 'offline');
  assert.equal((await traceRun(r({ error: { type: 'Timeout', message: '' } }), job)).error?.type, 'Timeout');
  assert.equal((await traceRun(r({}, true), job)).fail, 'build');
  assert.equal((await traceRun(r({}), job)).fail, 'build');
  const ok = await traceRun(r({ raw: RAW }), job);
  assert.equal(ok.steps.length, 5);
  assert.deepEqual(ok.files, ['main.py']);
});

test('decodeTrace: a frame with more names than it shows says how many more (W12: at most 60 names a frame)', () => {
  const t = decodeTrace({
    v: 1,
    files: ['main.py'],
    entry: 'main.py',
    stdout: '',
    max: 1000,
    steps: [{ e: 'line', l: 1, f: 0, s: [0, 1], o: 0, h: [] }],
    F: [
      { i: 1, n: '<module>', l: 1, v: [['a', ['int', '1']]], m: 4000 },
      { i: 2, n: 'f', l: 1, v: [], m: -3 },
    ],
    O: [],
  });
  const fr = t.steps[0]?.frames ?? [];
  assert.equal(fr[0]?.more, 4000);
  assert.equal(fr[1]?.more, undefined, 'a count that is not positive is left out');
});

test('decodeTrace: a trace the harness stopped at its size keeps its steps and says why', () => {
  const t = decodeTrace({ ...RAW, stop: 'size' });
  assert.equal(t.stop, 'size');
  assert.equal(t.steps.length, 5);
});

test('decodeTrace: a trace Python turned off (the program at its recursion limit) keeps its steps and says it was cut', () => {
  const t = decodeTrace({ ...RAW, stop: 'cut' });
  assert.equal(t.stop, 'cut');
  assert.ok(t.steps.length > 0);
});

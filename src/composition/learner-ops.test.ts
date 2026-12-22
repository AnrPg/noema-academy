/* The learner's operations of phase 1 through the bus (L1-ATT, L2-MOD, LX-EVD, LX-ERR): attempt v2 into the log, a session's
   reflection, the model's layers, the evidence, the failure trace, the misconception map, a rebuild, and a distractor tag
   that stays a proposal. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { ok } from '../kernel/result.ts';
import { memoryStorage } from '../adapters/memory/storage.ts';
import { documentRecordStore, RECORDS_COLLECTION } from '../adapters/local/decision-records.ts';
import { createOperationBus, type CallContext } from '../features/platform/application/operation-bus.ts';
import { makeEvent, type LearningEvent } from '../features/study/domain/events/index.ts';
import { contentIndexOf } from '../features/study/domain/learner/index.ts';
import { handleLearnerOperations, type DistractorTagProposal, type LearnerLog } from '../features/study/application/learner-operations.ts';

const me: CallContext = { principal: { id: 'me', kind: 'learner', scopes: ['learn:*', 'library:*'] } };
const agent: CallContext = { principal: { id: 'quality', kind: 'agent', scopes: ['library:write'] } };
const code = (r: { ok: boolean; error?: { code: string } }): string => (r.ok ? 'ok' : (r.error?.code ?? '?'));

const CHAPTERS = [
  {
    id: 'ch1',
    misconceptions: [
      { id: 'heat-is-a-substance', concept: 'heat', wrong: 'heat flows like a fluid', right: 'energy in transfer', predicts: [] },
    ],
    exercises: [
      {
        id: 'q1',
        type: 'mcq',
        lr: 'L-heat',
        options: ['a', 'b', 'c'],
        answer: 0,
        whyTags: [null, { misconception: 'heat-is-a-substance' }, { failure: 'near_neighbor_swap' }],
      },
    ],
  },
];

function setup() {
  let n = 0;
  let now = Date.UTC(2026, 11, 22, 8);
  const events: LearningEvent[] = [];
  const log: LearnerLog = {
    events: () => Promise.resolve(ok([...events])),
    record(draft) {
      n++;
      const at = now;
      now += 60_000;
      const r = makeEvent(draft, {
        id: `evt-${String(n).padStart(6, '0')}`,
        hlc: `${String(at).padStart(15, '0')}-${String(n).padStart(5, '0')}-dev1`,
        day: new Date(at).toISOString().slice(0, 10),
        device: 'dev1',
        account: 'me',
      });
      if (r.ok) events.push(r.value as LearningEvent);
      return r;
    },
  };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: () => now }, newId: () => `id${String(++n)}` });
  const storage = memoryStorage({ collections: [RECORDS_COLLECTION] });
  const proposals = documentRecordStore<DistractorTagProposal>(storage.docs);
  const notes = new Map<string, string>();
  handleLearnerOperations(
    bus,
    {
      log,
      proposals,
      notes: {
        put: (id, note) => {
          notes.set(id, note);
          return Promise.resolve(ok(undefined));
        },
      },
      content: () => Promise.resolve(ok(contentIndexOf(CHAPTERS))),
      clock: { now: () => now },
      newId: () => `id${String(++n)}`,
    },
    id => id,
  );
  return { bus, events, proposals, notes };
}

test('attempt v2 and reflections go into the log through the bus', async () => {
  const { bus, events, notes } = setup();
  const a = await bus.call<{ event: string }>(
    'learn.record_attempt',
    { subject: 'phys', item: 'q1', ok: false, firstTry: true, conf: 'sure', option: 1, ms: 3100, hints: 0, mode: 'round' },
    me,
  );
  assert.ok(a.ok);
  assert.deepEqual(a.value.receipt.events, [a.value.data.event]);
  const given = events[0];
  assert.equal(given?.type, 'answer.given');
  assert.deepEqual(given.data, { ok: false, firstTry: true, conf: 'sure', choice: 1, ms: 3100, hints: 0, mode: 'round' });
  assert.equal(
    code(await bus.call('learn.record_attempt', { subject: 'phys', item: 'q1', ok: true, option: 0, answer: 'x' }, me)),
    'input.constraint',
  );
  assert.equal(code(await bus.call('learn.record_attempt', { subject: 'phys', item: 'q1', ok: true, ms: -1 }, me)), 'input.invalid');
  const ses = await bus.call<{ event: string }>(
    'learn.record_session',
    { subject: 'phys', energy: 2, tags: ['too_long'], note: 'tired today' },
    me,
  );
  assert.ok(ses.ok);
  assert.equal(notes.get(ses.value.data.event), 'tired today', 'the note stays on the device, beside the event');
  assert.ok((await bus.call('learn.record_mood', { mood: 4 }, me)).ok);
  assert.deepEqual(
    events.slice(1).map(e => [e.type, e.data]),
    [
      ['reflection.recorded', { at: 'session_end', energy: 2, tags: ['too_long'] }],
      ['reflection.recorded', { at: 'mood', mood: 4 }],
    ],
  );
  assert.equal(
    code(await bus.call('learn.record_mood', { mood: 4 }, { principal: { id: 'me', kind: 'learner', scopes: ['learn:read'] } })),
    'auth.missing_scope',
  );
});

test('the model, the evidence, the failure trace and the misconception map read the log', async () => {
  const { bus } = setup();
  for (const option of [1, 1, 2]) await bus.call('learn.record_attempt', { subject: 'phys', item: 'q1', ok: false, option }, me);
  const m = await bus.call<{ format: string; layers: { l3: { errors: number } } }>('learn.get_learner_model', { subject: 'phys' }, me);
  assert.ok(m.ok);
  assert.equal(m.value.data.format, 'noema.learner-model/v1');
  assert.equal(m.value.data.layers.l3.errors, 3);
  const ev = await bus.call<{ evidence: { item: string; learnable: string }[] }>('learn.get_evidence', { subject: 'phys', item: 'q1' }, me);
  assert.ok(ev.ok);
  assert.equal(ev.value.data.evidence.length, 3);
  assert.equal(ev.value.data.evidence[0]?.learnable, 'L-heat');
  const tr = await bus.call<{ learnable: string; steps: { reading?: { misconception?: string } }[] }>(
    'learn.get_failure_trace',
    { subject: 'phys', item: 'q1' },
    me,
  );
  assert.ok(tr.ok);
  assert.equal(tr.value.data.learnable, 'L-heat');
  assert.equal(tr.value.data.steps.filter(s => s.reading?.misconception === 'heat-is-a-substance').length, 2);
  const map = await bus.call<{ misconceptions: { misconception: string; n: number }[] }>(
    'learn.get_misconception_map',
    { subject: 'phys' },
    me,
  );
  assert.ok(map.ok);
  assert.deepEqual(
    map.value.data.misconceptions.map(x => [x.misconception, x.n]),
    [['heat-is-a-substance', 2]],
  );
  const sig = await bus.call<{ signals: unknown[] }>('learn.get_signals', { subject: 'phys' }, me);
  assert.ok(sig.ok && sig.value.data.signals.length > 0);
  const job = await bus.call<{ state: string }>('learn.rebuild_projection', {}, me);
  assert.ok(job.ok);
  assert.equal(job.value.data.state, 'done');
  assert.equal(job.value.receipt.events.length, 1);
});

test('a distractor tag is a proposal: a known subtype or a misconception, never on a right option, kept once', async () => {
  const { bus, proposals } = setup();
  const p = await bus.call<{ id: string; status: string }>(
    'library.tag_distractor',
    { subject: 'phys', exercise: 'q1', option: 2, failure: 'rule_misfire', why: 'applies the rule outside its conditions' },
    agent,
  );
  assert.ok(p.ok);
  assert.deepEqual(p.value.data, { id: 'tag_phys_q1_2', status: 'proposed' });
  const kept = await proposals.get('quality', 'tag_phys_q1_2');
  assert.ok(kept.ok);
  assert.equal(kept.value?.agent.id, 'quality');
  assert.equal(code(await bus.call('library.tag_distractor', { subject: 'phys', exercise: 'q1', option: 2 }, agent)), 'input.constraint');
  assert.equal(
    code(await bus.call('library.tag_distractor', { subject: 'phys', exercise: 'q1', option: 2, failure: 'nope' }, agent)),
    'input.constraint',
  );
  assert.equal(
    code(await bus.call('library.tag_distractor', { subject: 'phys', exercise: 'q1', option: 0, misconception: 'x' }, agent)),
    'input.constraint',
  );
});

test('account-wide queries read every subject’s content; an unanswered exercise’s trace has no state', async () => {
  const { bus } = setup();
  for (const option of [1, 1]) await bus.call('learn.record_attempt', { subject: 'phys', item: 'q1', ok: false, option }, me);
  const map = await bus.call<{ misconceptions: { misconception: string }[] }>('learn.get_misconception_map', {}, me);
  assert.ok(map.ok);
  assert.deepEqual(
    map.value.data.misconceptions.map(x => x.misconception),
    ['heat-is-a-substance'],
  );
  const ev = await bus.call<{ evidence: { learnable: string }[] }>('learn.get_evidence', {}, me);
  assert.ok(ev.ok && ev.value.data.evidence.every(e => e.learnable === 'L-heat'));
  const tr = await bus.call<Record<string, unknown>>('learn.get_failure_trace', { subject: 'phys', item: 'q9' }, me);
  assert.ok(tr.ok);
  assert.ok(!('state' in tr.value.data));
});

test('a distractor tag names a wrong option that exists, of an exercise that exists', async () => {
  const { bus } = setup();
  const tag = (x: Record<string, unknown>) =>
    bus.call('library.tag_distractor', { subject: 'phys', exercise: 'q1', failure: 'rule_misfire', ...x }, agent);
  assert.equal(code(await tag({ option: 3 })), 'input.constraint');
  assert.equal(code(await tag({ option: 0 })), 'input.constraint');
  assert.equal(code(await tag({ option: 1, exercise: 'nope' })), 'state.not_found');
  assert.equal(code(await tag({ option: 1 })), 'ok');
});

/* The learning loop on the device (src/composition/learner-loop.ts): one bus over the log, the records and the packs;
   the next step and its reasons, progress, the metacognition stage and quiet mode written to the log as settings. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ok } from '../kernel/result.ts';
import { memoryStorage } from '../adapters/memory/storage.ts';
import { RECORDS_COLLECTION } from '../adapters/local/decision-records.ts';
import { makeEvent, type EventDraft, type LearningEvent } from '../features/study/domain/events/index.ts';
import type { CallContext } from '../features/platform/application/operation-bus.ts';
import { learnerLoopBus, type LearnerLoopDevice } from './learner-loop.ts';

const PACK = {
  chapters: [
    {
      id: 'ch1',
      sections: [{ id: 's1', blocks: [] }],
      map: { concepts: [{ id: 'c', in: 's1' }], points: [{ id: 'p1', cats: ['misconception'] }], learnables: [{ id: 'L1', kp: ['p1'] }] },
      exercises: [
        { id: 'q1', type: 'mcq', lr: 'L1', section: 's1', options: ['a', 'b'], answer: 0, whyTags: [null, { misconception: 'm1' }] },
      ],
    },
  ],
};

function device() {
  let n = 0;
  let now = Date.UTC(2026, 11, 22, 9);
  const events: LearningEvent[] = [];
  const settings: Record<string, unknown> = {};
  const log: LearnerLoopDevice['log'] = {
    account: 'me',
    events: () => Promise.resolve(ok([...events])),
    settings: () => settings,
    record(draft: EventDraft) {
      n++;
      const at = (now += 60_000);
      const r = makeEvent(draft, {
        id: `evt-${String(n).padStart(6, '0')}`,
        hlc: `${String(at).padStart(15, '0')}-${String(n).padStart(5, '0')}-dev1`,
        day: new Date(at).toISOString().slice(0, 10),
        device: 'dev1',
        account: 'me',
      });
      if (r.ok) {
        events.push(r.value);
        if (r.value.type === 'setting.changed') {
          const d = r.value.data as { key: string; value: unknown };
          settings[d.key] = d.value;
        }
      }
      return r as never;
    },
  } as LearnerLoopDevice['log'];
  const storage = memoryStorage({ collections: [RECORDS_COLLECTION, 'packs'] });
  const reads: string[] = [];
  const bus = learnerLoopBus({ log, docs: storage.docs, clock: { now: () => now }, newId: () => `id${String(++n)}` }, () => s => {
    reads.push(s);
    return Promise.resolve(s === 'phys' ? PACK : null);
  });
  const me: CallContext = { principal: { id: 'me', kind: 'learner', scopes: ['learn:*', 'agents:*'] } };
  return { bus, me, events, settings, reads, log };
}

test('the next step on the device: placement first in a subject with content and no answers, its reason as a text key', async () => {
  const { bus, me, reads } = device();
  const r = await bus.call<{ step: { kind: string } | null; why: { key: string }; alternatives: unknown[] }>(
    'agents.get_next_activity',
    { subject: 'phys' },
    me,
  );
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.value.data.step?.kind, 'placement');
  assert.equal(r.value.data.why.key, 'ui.why.placement_first');
  assert.ok(reads.includes('phys'), 'the pack is read for the helpers');
});

test('progress, the metacognition stage and quiet mode: read from the log, set as settings in the log', async () => {
  const { bus, me, events, settings, log } = device();
  log.record({ type: 'answer.given', subject: 'phys', item: 'q1', data: { ok: false, choice: 1, conf: 'sure', ms: 9000 } });
  const p = await bus.call<{ skills: { learnable: string; status: string }[] }>('learn.get_progress', { subject: 'phys' }, me);
  assert.ok(p.ok, JSON.stringify(p));
  assert.equal(p.value.data.skills.find(s => s.learnable === 'L1')?.status, 'learning');
  const st = await bus.call<{ stage: number }>('learn.set_metacog_stage', { stage: 2 }, me);
  assert.ok(st.ok, JSON.stringify(st));
  assert.equal(st.value.data.stage, 2);
  const q = await bus.call<{ on: boolean }>('learn.set_quiet_mode', { on: true }, me);
  assert.ok(q.ok, JSON.stringify(q));
  assert.equal(settings['wellbeing.quiet_mode'], true);
  assert.ok(events.some(e => e.type === 'setting.changed'));
});

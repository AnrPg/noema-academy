/* noema_learning (LX-MCP, Ξ32): the learner's synced log read page by page, folded by the app's own operations; read-only,
   and no exercise solution in any view. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeEvent, type LearningEvent } from '../../features/study/domain/events/index.ts';
import type { ToolContext } from '../tool.ts';
import { appendLearnerEvents, learnerEvents, settingsOf, tutorGradeEvents } from '../services/learning.ts';
import { learnerFacing, tool } from './learning.ts';

const PACK = {
  chapters: [
    {
      id: 'ch1',
      sections: [{ id: 's1', blocks: [] }],
      map: { concepts: [{ id: 'c', in: 's1' }], points: [{ id: 'p1', cats: ['misconception'] }], learnables: [{ id: 'L1', kp: ['p1'] }] },
      exercises: [
        {
          id: 'q1',
          type: 'mcq',
          lr: 'L1',
          section: 's1',
          options: ['a', 'SECRET-ANSWER', 'c'],
          answer: 1,
          whyTags: [{ misconception: 'm1' }, null, null],
        },
        {
          id: 'q2',
          type: 'mcq',
          lr: 'L1',
          section: 's1',
          options: ['SECRET-ANSWER', 'b', 'c'],
          answer: 0,
          whyTags: [null, { misconception: 'm1' }, null],
        },
      ],
    },
  ],
};

function events(): LearningEvent[] {
  const out: LearningEvent[] = [];
  const T = Date.UTC(2026, 11, 20, 9);
  [
    ['q1', 0],
    ['q2', 1],
  ].forEach(([item, choice], i) => {
    const r = makeEvent(
      { type: 'answer.given', subject: 'phys', item: String(item), data: { ok: false, choice: Number(choice), conf: 'sure', ms: 9000 } },
      {
        id: `evt-${String(i + 1).padStart(6, '0')}`,
        hlc: `${String(T + i * 60_000).padStart(15, '0')}-${String(i).padStart(5, '0')}-dev1`,
        day: '2026-12-20',
        device: 'dev1',
        account: 'u1',
      },
    );
    if (r.ok) out.push(r.value);
  });
  return out;
}

const ctxWith = (evs: LearningEvent[], pageSize = 1000): { ctx: ToolContext } => {
  const sb = {
    request(path: string, o: { body?: { after: string | null } } = {}) {
      assert.equal(path, '/rest/v1/rpc/noema_events_since');
      const from = o.body?.after ? Number(o.body.after) : 0;
      const rows = evs.slice(from, from + pageSize).map((e, i) => ({ id: e.id, type: e.type, body: e, cursor: String(from + i + 1) }));
      return Promise.resolve(rows);
    },
  };
  const storage = { text: (p: string) => Promise.resolve(p === 'u1/packs/phys.json' ? JSON.stringify(PACK) : null) };
  return { ctx: { sb, storage, uid: 'u1' } as unknown as ToolContext };
};

test('the log is read page by page until a short page', async () => {
  const evs = events();
  let reads = 0;
  const sb = {
    request: (_p: string, o: { body?: { after: string | null; max_rows: number } } = {}) => {
      reads++;
      const from = o.body?.after ? Number(o.body.after) : 0;
      // pages of 1000: the first full, the second short
      const n = from === 0 ? 1000 : 1;
      return Promise.resolve(
        Array.from({ length: n }, (_, i) => {
          const e = evs[(from + i) % evs.length] as LearningEvent;
          return { id: e.id, type: e.type, body: e, cursor: String(from + i + 1) };
        }),
      );
    },
  };
  const got = await learnerEvents(sb);
  assert.equal(reads, 2);
  assert.equal(got.length, 1001);
});

test('noema_learning: progress, hypotheses and one explained, from the app’s own operations; no solutions', async () => {
  const { ctx } = ctxWith(events());
  const progress = await tool.handler({ view: 'progress', subject: 'phys' }, ctx);
  assert.ok(!progress.isError, JSON.stringify(progress));
  const p = JSON.parse((progress.content[0] as { text: string }).text) as { skills: { learnable: string; status: string }[] };
  assert.deepEqual(
    p.skills.map(s => [s.learnable, s.status]),
    [['L1', 'learning']],
  );
  const hs = await tool.handler({ view: 'hypotheses', subject: 'phys' }, ctx);
  const list = JSON.parse((hs.content[0] as { text: string }).text) as { hypotheses: { id: string; kind: string; p?: number }[] };
  const h = list.hypotheses.find(x => x.kind === 'misconception');
  assert.ok(h);
  assert.equal(h.p, undefined, 'no posterior');
  const one = await tool.handler({ view: 'hypothesis', id: h.id }, ctx);
  assert.ok(!one.isError);
  for (const view of ['progress', 'hypotheses', 'metacog', 'model']) {
    const r = await tool.handler({ view, subject: 'phys' }, ctx);
    assert.ok(!JSON.stringify(r).includes('SECRET-ANSWER'), view);
  }
  const trace = await tool.handler({ view: 'trace', subject: 'phys', item: 'q1' }, ctx);
  assert.ok(!trace.isError && !JSON.stringify(trace).includes('SECRET-ANSWER'));
  assert.ok((await tool.handler({ view: 'trace', subject: 'phys' }, ctx)).isError);
  assert.ok((await tool.handler({ view: 'nope' }, ctx)).isError);
});

test('noema_learning: no log yet says so', async () => {
  const r = await tool.handler({ view: 'progress' }, ctxWith([]).ctx);
  assert.match((r.content[0] as { text: string }).text, /No learning log yet/);
});

test('the model’s internal numbers stay inside; the learner’s settings come from their log', () => {
  assert.deepEqual(learnerFacing({ a: 1, posterior: 0.7, list: [{ p: 0.2, prior: 0.1, state: 'open' }] }), {
    a: 1,
    list: [{ state: 'open' }],
  });
  const set = (key: string, data: Record<string, unknown>, i: number) =>
    ({ type: 'setting.changed', id: `s${String(i)}`, hlc: `h${String(i)}`, data: { key, ...data } }) as unknown as LearningEvent;
  const s = settingsOf([set('metacog.min_stage', { value: 2 }, 1), set('x', { value: 1 }, 2), set('x', { removed: true }, 3)]);
  assert.equal(s.get('metacog.min_stage'), 2);
  assert.equal(s.has('x'), false);
});

test('the chat tutor’s grades become events of the learner’s log: one id per exercise, skipped ones left out', async () => {
  const now = Date.UTC(2026, 11, 22, 10);
  const ev = tutorGradeEvents(
    'u1',
    'ts1',
    [
      { exercise: 'e1.1', verdict: 'correct', confidence: 'sure' },
      { exercise: 'e1.2', verdict: 'partial', confidence: 'guessing' },
      { exercise: 'e1.3', verdict: 'skipped' },
    ],
    now,
  );
  assert.deepEqual(
    ev.map(e => [e.type, e.id, e.subject, e.item, e.data]),
    [
      ['tutor.exercise_graded', 'tutor-ts1-e1.1', 'tutor.ts1', 'e1.1', { ok: true, score: 1, conf: 'sure' }],
      ['tutor.exercise_graded', 'tutor-ts1-e1.2', 'tutor.ts1', 'e1.2', { ok: false, score: 0.5, conf: 'guess' }],
    ],
  );
  assert.equal(
    tutorGradeEvents('u1', 'ts1', [{ exercise: 'e1.1', verdict: 'correct' }], now + 5)[0]?.id,
    ev[0]?.id,
    'the same grade, the same id',
  );
  const sent: { path: string; o: unknown }[] = [];
  await appendLearnerEvents({ request: (path, o) => (sent.push({ path, o }), Promise.resolve(null)) }, ev);
  const first = sent[0];
  assert.ok(first);
  assert.equal(first.path, '/rest/v1/noema_events?on_conflict=user_id,id');
  assert.match(JSON.stringify(first.o), /ignore-duplicates/);
});

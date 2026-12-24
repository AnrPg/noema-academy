/* The canonical conversation record (record.ts): normalising any shape, merging two copies, the Markdown and the folder's index. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeI18n } from './test-fixtures.ts';
import {
  folderIndex,
  fromApp,
  kindNames,
  mergeNodes,
  modeNames,
  normalizeRecord,
  recordIds,
  recordMarkdown,
  SCHEMA,
  validMode,
  type Json,
} from './record.ts';

const ids = recordIds(n => 'x'.repeat(n));
const NOW = Date.UTC(2026, 11, 1, 10);
const norm = (r: unknown, defaults?: Json) => normalizeRecord(r, { now: NOW, ids, ...(defaults ? { defaults } : {}) });

test('ids are time-sortable: cv_<10 base36 ms><6 random>, m_<10><4>', () => {
  assert.equal(ids.conversation(36), 'cv_0000000010xxxxxx');
  assert.equal(ids.message(1), 'm_0000000001xxxx');
  assert.ok(ids.conversation(1000) < ids.conversation(2000));
});

test('normalize: an older record (msgs, ctx, model as a name, titledLen) gets every field', () => {
  const r = norm(
    {
      created: NOW - 1000,
      msgs: [
        { role: 'user', text: 'Why?', t: NOW - 900 },
        { role: 'model', text: 'Because.', t: NOW - 800 },
      ],
      ctx: { kind: 'section', id: 'ch01-s01', label: 'Intro' },
      model: 'gemini-2.5-flash',
      title: 'Why',
      titledLen: 2,
    },
    { account: { id: 'u1' }, subject: { id: 's1', title: 'S' } },
  );
  assert.equal(r.schema, SCHEMA);
  assert.match(r.id, /^cv_/);
  assert.equal(r.kind, 'tutor');
  assert.equal(r.mode, 'socratic');
  assert.deepEqual(r['account'], { id: 'u1' });
  assert.deepEqual(r['context'], { type: 'section', id: 'ch01-s01', label: 'Intro' });
  assert.deepEqual(r['model'], { provider: 'google', name: 'gemini-2.5-flash' });
  assert.equal(r['titleSource'], 'ai');
  assert.deepEqual(r['meta'], { titledAtMessage: 2 });
  assert.deepEqual(
    r.messages.map(m => [m['role'], m['content'], m['seq']]),
    [
      ['user', 'Why?', 0],
      ['assistant', 'Because.', 1],
    ],
  );
  assert.deepEqual(r.stats, { messages: 2, userMessages: 1, chars: 12 });
  assert.equal(r.createdAt, new Date(NOW - 1000).toISOString());
});

test('normalize: modes of other apps are kept, a wrong one is socratic, a one-shot task has none', () => {
  assert.equal(norm({ mode: 'why-chain' }).mode, 'why-chain');
  assert.equal(norm({ mode: 'Not A Mode!' }).mode, 'socratic');
  assert.equal(norm({ kind: 'grading', mode: 'quiz' }).mode, null);
  assert.equal(norm({ kind: 'weird' }).kind, 'tutor');
  assert.ok(validMode(null) && validMode('explain') && !validMode('X'));
});

test('normalize: the origin keeps short fields only; attachments are references; a tombstone has no messages', () => {
  const r = norm({
    context: { type: 'item', id: 'q1', label: null, origin: { via: 'card', block: 'b1', 'bad-key': 'x', obj: {} } },
    messages: [{ role: 'user', content: 'see', attachments: [{ id: 'h1', mediaType: 'image/png', kind: 'odd', size: '9' }, { id: 1 }] }],
  });
  assert.deepEqual((r['context'] as Json)['origin'], { via: 'card', block: 'b1' });
  assert.deepEqual(r.messages[0]?.['attachments'], [{ id: 'h1', name: '', mediaType: 'image/png', size: 9, kind: 'text' }]);
  const t = norm({ id: 'cv_1', deleted: true, messages: [{ role: 'user', content: 'x' }], branches: [{ id: 'm1' }], tutorState: {} });
  assert.deepEqual([t.messages, t['branches'], t['tutorState']], [[], undefined, undefined]);
});

test('mergeNodes: the turns only the older copy has become branches with their parent; nothing new → null', () => {
  const older = norm({
    id: 'cv_a',
    messages: [
      { id: 'm1', role: 'user', content: 'a' },
      { id: 'm2', role: 'assistant', content: 'b' },
      { id: 'm3', role: 'user', content: 'c' },
    ],
  });
  const newer = norm({
    id: 'cv_a',
    messages: [
      { id: 'm1', role: 'user', content: 'a' },
      { id: 'm4', role: 'user', content: 'other' },
    ],
  });
  const m = mergeNodes(older, newer);
  assert.deepEqual(
    (m?.['branches'] as Json[]).map(b => [b['id'], b['parent'], 'seq' in b]),
    [
      ['m2', 'm1', false],
      ['m3', 'm2', false],
    ],
  );
  assert.equal(mergeNodes(newer, newer), null);
  assert.equal(mergeNodes(null, newer), null);
  assert.equal(mergeNodes({ ...older, deleted: true }, newer), null);
});

test('mergeNodes: a turn of an older version without an id is matched by speaker, time and words', () => {
  const at = new Date(NOW).toISOString();
  const older = { messages: [{ role: 'user', content: 'hi', createdAt: at }] };
  const newer = { messages: [{ id: 'm9', role: 'user', content: 'hi', createdAt: at }] };
  assert.equal(mergeNodes(older, newer), null);
});

test('names, the other app, the Markdown and the folder index', () => {
  const i18n = fakeI18n({
    'loader.convo.kind.grading': 'AI grading',
    'loader.convo.mode.whyChain': 'Why chain',
    'loader.convo.md.type': 'Type',
  });
  assert.equal(kindNames(i18n)['grading'], 'AI grading');
  assert.equal(modeNames(i18n)['why-chain'], 'Why chain');
  assert.equal(fromApp({ meta: { app: 'meletee' } }), 'Meletee');
  assert.equal(fromApp({ meta: { app: 'noema-academy' } }), null);
  const r = norm({
    id: 'cv_m',
    kind: 'grading',
    title: 'A | B',
    subject: { id: 's1', title: 'Sub|ject' },
    messages: [{ role: 'user', content: '# Head\n```\n# code\n```' }],
    tutorState: { lessons: [{ text: 'L1' }] },
  });
  const md = recordMarkdown(r, i18n, { appName: 'App' });
  assert.match(md, /^# A \| B\n/);
  assert.match(md, /\| \*\*Type\*\* \| AI grading \|/);
  assert.match(md, /\| \*\*loader\.convo\.md\.subject\*\* \| Sub\\\|ject \|/);
  assert.match(md, /## 📌 loader\.convo\.lessons\n\n1\. L1/);
  assert.match(md, /### Head\n```\n# code\n```/);
  assert.match(md, /\| App \|/);
  const ix = folderIndex('u1', [r], NOW);
  assert.equal(ix['count'], 1);
  assert.deepEqual((ix['conversations'] as Json[])[0]?.['path'], `s1/${r.createdAt.slice(0, 7)}/cv_m.json`);
});

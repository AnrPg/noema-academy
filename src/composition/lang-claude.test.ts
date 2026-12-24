/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { memoryInbox, memoryLlm, type MemoryLlm } from '../adapters/memory/lang-claude.ts';
import type { LlmJsonRequest } from '../ports/lang-claude.ts';
import type { LangCourseData, LangRecord, LangTask } from '../features/languages/domain/lang-claude.ts';
import { claudeService, INBOX_STALE_MS, type ClaudeCore, type InboxStore } from '../features/languages/application/claude.ts';
import { LANG, miniCourse, miniLearner } from '../features/languages/application/lang-test-kit.ts';

const NOW = Date.UTC(2026, 11, 24, 9);
/** the first request the model was asked */
const first = (llm: MemoryLlm): LlmJsonRequest => {
  const q = llm.asked[0];
  assert.ok(q);
  return q;
};
const setup = (core: ClaudeCore = LANG, account: string | null = 'u_1') => {
  const llm = memoryLlm('claude'),
    inbox = memoryInbox(account),
    reports: [string, unknown][] = [];
  const svc = claudeService({ llm, inbox, clock: { now: () => NOW }, core: () => core, report: (w, p) => reports.push([w, p]) });
  return { llm, inbox, reports, svc };
};

describe('claude service: in the lesson', () => {
  const C = miniCourse(),
    L = miniLearner(C);

  test('provider: the learner’s key, or null (also when the client cannot say)', () => {
    const { svc, llm } = setup();
    assert.equal(svc.provider('a'), 'claude');
    llm.key = null;
    assert.equal(svc.provider('a'), null);
    llm.provider = () => {
      throw new Error('not loaded');
    };
    assert.equal(svc.provider('a'), null);
  });

  test('judge: the course’s task for the AI, one repair, 8000 tokens; the chat language or the explanation language', async () => {
    const { svc, llm } = setup();
    llm.answers.push({ verdict: 'right' });
    const task = { kind: 'translate', answer: 'hallo', reference: ['hallo'], source: 'hello' };
    const r = await svc.judge('a', C, L, 'de', task, { chatLang: 'el' });
    assert.deepEqual(r, { data: { verdict: 'right' }, provider: 'claude' });
    const want = LANG.aiTask(C, L, 'de', task, { chatLang: 'el', native: null });
    const q = first(llm);
    assert.equal(q.system, want.system);
    assert.equal(q.prompt, want.prompt);
    assert.equal(q.repairs, 1);
    assert.equal(q.maxTokens, 8000);
  });

  test('a call without a key rejects with the client’s code', async () => {
    const { svc, llm } = setup();
    llm.key = null;
    await assert.rejects(
      svc.judge('a', C, L, 'de', { kind: 'translate', answer: 'hallo', reference: ['hallo'], source: 'hello' }),
      (e: { code?: string }) => e.code === 'ai.no_key.any',
    );
  });

  test('readerText: the sentences the tokenizer accepts (every word in the course, at most one not learned)', async () => {
    const { svc, llm } = setup();
    llm.answers.push({
      title: 'T',
      sentences: [
        { text: 'hallo', gloss: 'hello' },
        { text: 'hallo', gloss: 'hello again' },
        { text: 'hallo', gloss: 'and again' },
        { text: 'xyzzy plugh', gloss: '?' },
      ],
    });
    const r = await svc.readerText('a', C, L, 'de');
    assert.equal(r.title, 'T');
    assert.equal(r.all, 4);
    assert.deepEqual(
      r.sentences.map(s => s.gloss),
      ['hello', 'hello again', 'and again'],
    );
    assert.equal(first(llm).repairs, 2);
  });

  test('tutorReply: the conversation (errors left out), the lines in the language checked', async () => {
    const { svc, llm } = setup();
    llm.answers.push({ reply: 'Say hallo!', target: ['hallo', '', 3] });
    const r = await svc.tutorReply(
      'a',
      C,
      L,
      'de',
      { intent: 'chat' },
      [
        { role: 'user', text: 'Hi' },
        { role: 'error', text: 'boom' },
        { role: 'assistant', text: 'Hello' },
        { role: 'user', text: 'More' },
      ],
      { tutorName: 'Mira' },
    );
    assert.equal(
      first(llm).prompt,
      "The conversation so far:\n\nLearner: Hi\n\nTutor: Hello\n\nLearner: More\n\nWrite the tutor's next message.",
    );
    assert.match(first(llm).system ?? '', /"Mira"/);
    assert.deepEqual(r.target, ['hallo']);
    assert.equal(r.check[0]?.words[0]?.l, 'de:hallo');
    assert.equal(r.reply, 'Say hallo!');
  });

  test('notes: the prompt names each language (with its code), written in the explanation language; marked ai', async () => {
    const { svc, llm } = setup();
    const fid = Object.keys(C.lang['de']?.grammar ?? {})[0] ?? '';
    llm.answers.push({ notes: [{ for: 'el', rel: 'similar', text: 'Like Greek.' }] });
    const notes = await svc.notes('a', C, L, 'de', fid, [{ code: 'el', name: 'Greek' }, { name: 'Pontic' }], { langName: 'German' });
    assert.deepEqual(notes, [{ for: 'el', rel: 'similar', text: 'Like Greek.', ai: true }]);
    const p = first(llm).prompt;
    assert.match(p, /in German\./);
    assert.match(p, /Greek \(code el\); Pontic\./);
    assert.match(p, /Write the notes in the language with code "en"\./);
    assert.equal(first(llm).name, 'notes');
    assert.equal(first(llm).repairs, undefined, 'the client’s defaults, as before');
  });
});

/* ---------- the course's queue, with the answer check under the test's control ---------- */
const stubCore = (): ClaudeCore => ({
  ...LANG,
  langTaskSpec: () => ({ title: 'T', system: 'S', prompt: 'P', schema: {} }) as unknown as ReturnType<ClaudeCore['langTaskSpec']>,
  checkLangAnswer: (_r, _d, _t, ans) => ((ans as { good?: boolean } | null)?.good ? [] : ['bad answer']),
});
const record = (id: string, tasks: Partial<LangTask>[]): LangRecord =>
  ({ id, title: id, languages: ['de'], tasks: tasks.map(t => ({ kind: 'node', status: 'queued', ...t })) }) as unknown as LangRecord;
const DATA = { course: { id: 'c1' } } as unknown as LangCourseData;

describe('claude service: the course’s queue', () => {
  test('runTask: Claude, 32000 tokens, repaired until the course’s check accepts it', async () => {
    const { svc, llm } = setup(stubCore());
    llm.answers.push({ good: false }, { good: true });
    const rec = record('c1', [{ id: 't1' }]),
      task = rec.tasks?.[0] as LangTask;
    const fixes: number[] = [];
    assert.deepEqual(await svc.runTask('a', rec, DATA, task, { onRepair: n => fixes.push(n) }), { good: true });
    assert.deepEqual(fixes, [1]);
    assert.equal(first(llm).provider, 'claude');
    assert.equal(first(llm).maxTokens, 32000);
  });

  test('checkPasted: a closed task, text that is not JSON, a refused answer, an accepted one', () => {
    const { svc } = setup(stubCore());
    const rec = record('c1', [{ id: 't1' }]);
    assert.deepEqual(svc.checkPasted(null, DATA, 't1', '{}'), { ok: false, reason: 'closed' });
    assert.deepEqual(svc.checkPasted(rec, DATA, 'zz', '{}'), { ok: false, reason: 'closed' });
    assert.deepEqual(svc.checkPasted(rec, DATA, 't1', 'hello'), { ok: false, reason: 'not-json' });
    assert.deepEqual(svc.checkPasted(rec, DATA, 't1', '{"good":false}'), { ok: false, reason: 'refused', errors: ['bad answer'] });
    assert.deepEqual(svc.checkPasted(rec, DATA, 't1', '```json\n{"good":true}\n```'), { ok: true, answer: { good: true } });
  });

  test('pollInbox: merged, refused, gone and stale rows; the records pushed before the inbox is emptied', async () => {
    const { svc, inbox, reports } = setup(stubCore());
    const recs = new Map<string, LangRecord>([['c1', record('c1', [{ id: 't1' }, { id: 't2' }])]]);
    const applied: string[] = [],
      put: string[] = [];
    const store: InboxStore<{ data: LangCourseData }> = {
      record: id => recs.get(id) ?? null,
      putRecord: r => put.push(r.id),
      content: () => Promise.resolve({ data: DATA }),
      peers: () => Promise.resolve([]),
      apply: (_r, _c, t) => {
        applied.push(t.id);
        return Promise.resolve();
      },
    };
    const row = (key: string, value: unknown, at = NOW) =>
      inbox.table.set(key, { key, value: JSON.stringify(value), updatedAt: new Date(at).toISOString() });
    row('a:langin:c1:0001', { task: 't1', data: { good: true } });
    row('a:langin:c1:0002', { task: 't2', data: { good: false } });
    row('a:langin:c1:0003', { task: 'gone', data: {} });
    row('a:langin:c9:0001', { task: 'x', data: {} }); // no record yet (another device's course): kept a while
    row('a:langin:c8:0001', { task: 'x', data: {} }, NOW - INBOX_STALE_MS - 1); // and dropped when old
    inbox.table.set('a:langin:c1:0004', { key: 'a:langin:c1:0004', value: 'not json', updatedAt: '' });
    assert.equal(await svc.pollInbox('u_1', store), 1);
    assert.deepEqual(applied, ['t1']);
    const t2 = recs.get('c1')?.tasks?.[1];
    assert.ok(t2);
    assert.equal(t2.status, 'refused');
    assert.equal(t2.error, 'bad answer');
    assert.deepEqual(put, ['c1']);
    assert.deepEqual([...inbox.table.keys()], ['a:langin:c9:0001']);
    assert.equal(inbox.log[0], 'push', 'the records reach the cloud before their answers leave the inbox');
    assert.equal(inbox.pulls, 1);
    assert.equal(reports.filter(r => r[0] === 'langjobs.refused').length, 1);
  });

  test('pollInbox: a poll that only refuses answers still pushes the records before the rows go (P1-R1-16)', async () => {
    const { svc, inbox } = setup(stubCore());
    const recs = new Map<string, LangRecord>([['c1', record('c1', [{ id: 't1' }])]]);
    const store: InboxStore<{ data: LangCourseData }> = {
      record: id => recs.get(id) ?? null,
      putRecord: () => {},
      content: () => Promise.resolve({ data: DATA }),
      peers: () => Promise.resolve([]),
      apply: () => Promise.resolve(),
    };
    inbox.table.set('a:langin:c1:0001', {
      key: 'a:langin:c1:0001',
      value: JSON.stringify({ task: 't1', data: { good: false } }),
      updatedAt: new Date(NOW).toISOString(),
    });
    assert.equal(await svc.pollInbox('u_1', store), 0);
    assert.equal(recs.get('c1')?.tasks?.[0]?.status, 'refused');
    assert.equal(inbox.log[0], 'push', 'the refusal reaches the cloud before the row is deleted');
    assert.equal(inbox.table.size, 0);
  });

  test('pollInbox: only one course; nothing for an account that is not signed in; one poll at a time', async () => {
    const { svc, inbox } = setup(stubCore());
    const recs = new Map<string, LangRecord>([
      ['c1', record('c1', [{ id: 't1' }])],
      ['c2', record('c2', [{ id: 't1' }])],
    ]);
    const applied: string[] = [];
    let open = 0,
      most = 0;
    const store: InboxStore<{ data: LangCourseData }> = {
      record: id => recs.get(id) ?? null,
      putRecord: () => undefined,
      content: async () => {
        most = Math.max(most, ++open);
        await new Promise(r => setImmediate(r));
        open--;
        return { data: DATA };
      },
      peers: () => Promise.resolve([]),
      apply: r => {
        applied.push(r.id);
        return Promise.resolve();
      },
    };
    for (const c of ['c1', 'c2'])
      inbox.table.set(`a:langin:${c}:0001`, { key: `a:langin:${c}:0001`, value: '{"task":"t1","data":{"good":true}}', updatedAt: '' });
    assert.equal(await svc.pollInbox('u_2', store), 0);
    const [a, b] = await Promise.all([svc.pollInbox('u_1', store, { only: 'c2' }), svc.pollInbox('u_1', store, { only: 'c2' })]);
    assert.deepEqual([a, b], [1, 0]);
    assert.deepEqual(applied, ['c2']);
    assert.equal(most, 1);
    assert.ok(inbox.table.has('a:langin:c1:0001'));
  });

  test('a merge that fails keeps the row for the next poll and is reported', async () => {
    const { svc, inbox, reports } = setup(stubCore());
    const store: InboxStore<{ data: LangCourseData }> = {
      record: () => record('c1', [{ id: 't1' }]),
      putRecord: () => undefined,
      content: () => Promise.reject(new Error('offline')),
      peers: () => Promise.resolve([]),
      apply: () => Promise.resolve(),
    };
    inbox.table.set('a:langin:c1:0001', { key: 'a:langin:c1:0001', value: '{"task":"t1","data":{"good":true}}', updatedAt: '' });
    assert.equal(await svc.pollInbox('u_1', store), 0);
    assert.ok(inbox.table.has('a:langin:c1:0001'));
    assert.equal(reports[0]?.[0], 'langjobs.merge');
  });
});

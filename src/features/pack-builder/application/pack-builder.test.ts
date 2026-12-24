/* "Create with Claude": a job is made (the skill, the files), run turn after turn (long server turns, the app's picture
   tools, "Continue." after a cut answer, a refused web search), and ends with the pack, a question, the budget or a stop.
   A scripted agent stands for the Claude API; the jobs live in memory. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../../kernel/result.ts';
import type { AgentToolResult, AgentTurn, AgentTurnRequest, CodeAgent, FirstMessage } from '../../../ports/code-agent.ts';
import type { JobStore } from '../../../ports/job-store.ts';
import type { PackJob } from '../domain/job.ts';
import { createPackBuilder } from './pack-builder.ts';

/** The jobs in a Map, as copies (the JobStore port). */
function mapJobs(): JobStore<PackJob> {
  const m = new Map<string, PackJob>();
  return {
    put: j => {
      m.set(j.id, structuredClone(j));
      return Promise.resolve(ok(undefined));
    },
    get: id => Promise.resolve(ok(m.has(id) ? structuredClone(m.get(id)) : undefined)),
    delete: id => {
      m.delete(id);
      return Promise.resolve(ok(undefined));
    },
    all: () => Promise.resolve(ok([...m.values()].map(j => structuredClone(j)))),
  };
}
const PACK = {
  subject: { id: 'heart' },
  chapters: [{ id: 'c1' }],
  media: { m1: { fetch: 'app', url: 'https://pics/x.png', w: 10, h: 10 } },
};
const turn = (o: Partial<AgentTurn>): AsyncResult<AgentTurn> =>
  Promise.resolve(
    ok({
      message: { role: 'assistant', content: [] },
      steps: [],
      toolCalls: [],
      outputFiles: [],
      text: '',
      stop: 'end',
      usage: { input: 1000, output: 100, cacheRead: 0, cacheWrite: 0, searches: 0 },
      containerId: 'cont_1',
      ...o,
    }),
  );

function setup(turns: Array<(q: AgentTurnRequest) => AsyncResult<AgentTurn>>, files: Record<string, { name: string; body: string }> = {}) {
  const requests: AgentTurnRequest[] = [],
    toolResults: AgentToolResult[][] = [],
    firsts: FirstMessage[] = [];
  const agent: CodeAgent = {
    ensureSkill: (_n, _z, onStep) => {
      onStep?.('adding');
      return Promise.resolve(ok('skill_1'));
    },
    upload: (_f, name) => Promise.resolve(ok('file_' + name)),
    turn: q => {
      requests.push(q);
      const next = turns.shift();
      if (!next) throw new Error('no more turns');
      return next(q);
    },
    fileInfo: id => {
      const f = files[id];
      return Promise.resolve(f ? ok({ id, filename: f.name, size: f.body.length }) : err(new NoemaError('ai.api', 'gone')));
    },
    download: id => Promise.resolve(ok(new Blob([files[id]?.body ?? '']))),
    refusals: e => (/web_search/.test(e.message) ? ['web_search'] : []),
    firstMessage: m => {
      firsts.push(m);
      return { role: 'user', text: m.text };
    },
    userText: text => ({ role: 'user', text }),
    toolResults: r => {
      toolResults.push([...r]);
      return { role: 'user', results: r.length };
    },
    pendingCalls: m => (m as { calls?: [] } | undefined)?.calls ?? [],
  };
  const store = mapJobs(),
    lines: string[] = [];
  let t = 1000;
  const builder = createPackBuilder({
    agent: () => agent,
    store,
    pictures: {
      fetch: url =>
        Promise.resolve(
          url.includes('bad')
            ? err(new NoemaError('img.download_failed', 'Could not download the picture: 404'))
            : ok({ data: 'data:image/png;base64,AA', w: 1200, h: 800, mime: 'image/png', url, preview: 'PV', pw: 600, ph: 400 }),
        ),
      search: q => Promise.resolve(ok({ results: [{ url: 'https://pics/' + q.query, source: 'commons' }], errors: {} })),
    },
    skillZip: () => Promise.resolve(ok(new Blob(['zip']))),
    readPackage: () => Promise.reject(new Error('no zip here')),
    now: () => (t += 1000),
    today: () => '2026-12-23',
    newId: () => 'cj_test',
    t: (k, p) => k + (p ? JSON.stringify(p) : ''),
    explain: e => (e as Error).message,
    usd: (x, dg) => '$' + x.toFixed(dg),
    prices: () => ({}),
    warn: () => undefined,
  });
  return { builder, store, requests, toolResults, firsts, lines };
}

test('a job is made: the skill, the files uploaded, the first message; then run to the pack, pictures embedded', async () => {
  const s = setup(
    [
      () => turn({ stop: 'pause', steps: [{ kind: 'search', query: 'heart' }] }),
      () =>
        turn({
          stop: 'tool_call',
          message: { role: 'assistant', calls: [{ id: 'c1', name: 'noema_image_search', input: { query: 'heart' } }] },
        }),
      () => turn({ stop: 'max_tokens' }),
      () => turn({ stop: 'end', outputFiles: ['f1'], text: 'Done.' }),
    ],
    { f1: { name: 'heart.json', body: JSON.stringify(PACK) } },
  );
  const log: string[] = [];
  const made = await s.builder.create({
    acc: 'a1',
    key: 'k',
    model: 'claude-sonnet-x',
    title: 'Heart',
    subjectId: 'heart',
    files: [new File(['%PDF'], 'heart.pdf', { type: 'application/pdf' })],
    onLog: m => log.push(m),
  });
  assert.ok(made.ok);
  const job = made.value;
  assert.deepEqual(log, ['📦 err.ui.claude.skillAdding', '⬆️ err.ui.claude.uploading{"file":"heart.pdf"}']);
  assert.equal(job.skillId, 'skill_1');
  assert.deepEqual(job.files, [{ name: 'heart.pdf', type: 'application/pdf', size: 4, fileId: 'file_heart.pdf' }]);
  assert.match(s.firsts[0]?.text ?? '', /^Create a noema-academy subject pack\.\nTitle: Heart\nSubject id: heart/);
  const pending = s.requests;
  const done = await s.builder.run(job, 'k');
  assert.equal(done.status, 'done');
  assert.equal(done.pack?.media?.['m1']?.data, 'data:image/png;base64,AA');
  assert.equal(done.turns, 4);
  assert.equal(done.containerId, 'cont_1');
  assert.equal(done.usage.input, 4000);
  assert.ok(pending[0]?.webSearch === 20 && pending[0].webFetch === null && pending[0].skillId === 'skill_1');
  assert.match(pending[0].system, /"retrieved": "2026-12-23"/);
  assert.ok(done.log.some(l => l.m === '🔎 err.ui.claude.searching{"query":"heart"}'));
  assert.ok(done.log.some(l => l.m.startsWith('📦 err.ui.claude.packReceived')));
  assert.equal(s.toolResults.length, 1);
  const stored = await s.store.get(job.id);
  assert.ok(stored.ok && stored.value?.status === 'done');
});

test('the app’s tools: a picture search, a picture shown to the agent, a bad url and an unknown tool', async () => {
  const s = setup([() => turn({ stop: 'end', text: 'Which chapters do you want?' })]);
  const made = await s.builder.create({ acc: 'a1', key: 'k', model: 'm', title: 'T', subjectId: 's' });
  assert.ok(made.ok);
  const job = made.value;
  job.messages.push({
    role: 'assistant',
    calls: [
      { id: 'c1', name: 'noema_image_search', input: { query: 'heart' } },
      { id: 'c2', name: 'noema_web_image', input: { url: 'https://pics/heart.png' } },
      { id: 'c3', name: 'noema_web_image', input: { url: 'https://bad/x.png' } },
      { id: 'c4', name: 'other', input: {} },
    ],
  });
  const out = await s.builder.run(job, 'k');
  const r = s.toolResults[0] ?? [];
  assert.equal(r.length, 4);
  assert.match(r[0]?.text ?? '', /"results":\[\{"url":"https:\/\/pics\/heart"/);
  assert.ok(r[1]?.image?.data === 'PV' && /"w":1200,"h":800/.test(r[1].text) && /Register it with/.test(r[1].text));
  assert.ok(r[2]?.isError && /try another picture/.test(r[2].text));
  assert.ok(r[3]?.isError && r[3].text === 'Unknown tool');
  assert.equal(out.images['https://pics/heart.png']?.w, 1200);
  assert.equal(out.status, 'question');
  assert.equal(out.question, 'Which chapters do you want?');
});

test('a refused web search: on without it, the agent told; the budget stops the job; a stop pauses it', async () => {
  const s = setup([
    () => Promise.resolve(err(new NoemaError('ai.api', 'web_search is not enabled', { status: 400 }))),
    () => turn({ stop: 'pause', usage: { input: 1e6, output: 1e6, cacheRead: 0, cacheWrite: 0, searches: 0 } }),
  ]);
  const made = await s.builder.create({ acc: 'a1', key: 'k', model: 'claude-sonnet-x', title: 'T', subjectId: 's', budget: 5 });
  assert.ok(made.ok);
  const job = await s.builder.run(made.value, 'k');
  assert.ok(job.noSearch && s.requests[1]?.webSearch === null);
  assert.equal(job.status, 'budget');
  assert.equal(job.errorInfo?.code, 'ai.job.budget');
  assert.equal(job.error, 'err.ai.job.budget{"limit":"$5","spent":"$18.00"}');
  const ctl = new AbortController();
  ctl.abort();
  job.budget = 100;
  const stopped = await s.builder.run(job, 'k', { signal: ctl.signal });
  assert.equal(stopped.status, 'paused');
  assert.equal(stopped.errorInfo?.code, 'ai.job.stopped');
  assert.equal((await s.builder.jobs('a1')).length, 1);
  assert.equal((await s.builder.jobs('a2')).length, 0);
});

test('an answer to the agent’s question goes on the transcript; a failure is the job’s error', async () => {
  const s = setup([() => Promise.resolve(err(new NoemaError('ai.unauthorized', 'The key was not accepted', { status: 401 })))]);
  const made = await s.builder.create({ acc: 'a1', key: 'k', model: 'm', title: 'T', subjectId: 's' });
  assert.ok(made.ok);
  const job = await s.builder.answer(made.value, 'k', '');
  assert.deepEqual(job.messages.at(-1), { role: 'user', text: 'Continue and finish the pack.' });
  assert.equal(job.status, 'error');
  assert.deepEqual(job.errorInfo, { code: 'ai.unauthorized', params: {}, message: 'The key was not accepted' });
});

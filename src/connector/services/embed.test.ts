import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geminiEmbedder, queryPrefix, retryDelayMs } from './embed.ts';

function fakeFetch(answers: (() => Response)[], seen: unknown[]): typeof fetch {
  let i = 0;
  return ((_url: string, init: { body: string }) => {
    seen.push(JSON.parse(init.body));
    const next = answers[Math.min(i++, answers.length - 1)];
    return Promise.resolve(next ? next() : new Response('', { status: 500 }));
  }) as unknown as typeof fetch;
}
const ok =
  (n: number, dims = 4) =>
  () =>
    new Response(JSON.stringify({ embeddings: Array.from({ length: n }, () => ({ values: Array.from({ length: dims }, () => 1) })) }));
const limited = (delay?: string) => () =>
  new Response(
    JSON.stringify({
      error: { code: 429, details: delay ? [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: delay }] : [] },
    }),
    { status: 429 },
  );

test('a question gets the question-answering prefix, anything else the search prefix', () => {
  assert.equal(queryPrefix('How does OSPF pick a route?'), 'task: question answering | query: ');
  assert.equal(queryPrefix('Πώς επιλέγει διαδρομή το OSPF;'), 'task: question answering | query: ');
  assert.equal(queryPrefix('Πώς επιλέγει διαδρομή το OSPF\u037E '), 'task: question answering | query: ');
  assert.equal(queryPrefix('OSPF route selection'), 'task: search result | query: ');
  assert.equal(queryPrefix('why? and how'), 'task: search result | query: ');
});

test('the retry delay comes from RetryInfo, else Retry-After', () => {
  assert.equal(retryDelayMs('{"retryDelay": "13s"}', null), 13_000);
  assert.equal(retryDelayMs('{"retryDelay":"0.5s"}', '9'), 500);
  assert.equal(retryDelayMs('quota', '3'), 3000);
  assert.equal(retryDelayMs('quota', null), null);
});

test('queries carry the task prefix; documents are sent one Content each, as given', async () => {
  const seen: { requests: { content: { parts: { text: string }[] }; outputDimensionality: number; taskType?: string }[] }[] = [];
  const e = geminiEmbedder({ key: 'k', fetch: fakeFetch([ok(1), ok(2)], seen), dims: 4 });
  await e.query('What is a routing table?');
  await e.documents(['title: B | text: a', 'title: B | text: b']);
  assert.equal(seen[0]?.requests[0]?.content.parts[0]?.text, 'task: question answering | query: What is a routing table?');
  assert.deepEqual(
    seen[1]?.requests.map(r => r.content.parts[0]?.text),
    ['title: B | text: a', 'title: B | text: b'],
  );
  const first = seen[1].requests[0];
  assert.ok(first);
  assert.equal(first.outputDimensionality, 4);
  assert.equal(first.taskType, undefined);
});

test('a 429 waits as long as Google asks, within the cap', async () => {
  const waits: number[] = [];
  const e = geminiEmbedder({
    key: 'k',
    fetch: fakeFetch([limited('6s'), ok(1)], []),
    dims: 4,
    sleep: ms => (waits.push(ms), Promise.resolve()),
  });
  const v = await e.query('x');
  assert.deepEqual(waits, [6000]);
  assert.equal(v.length, 4);
});

test('a 429 that asks for more than the cap gives up for this call at once', async () => {
  const waits: number[] = [];
  const e = geminiEmbedder({
    key: 'k',
    fetch: fakeFetch([limited('40s'), ok(1)], []),
    dims: 4,
    sleep: ms => (waits.push(ms), Promise.resolve()),
  });
  await assert.rejects(e.documents(['t']), /429/);
  assert.deepEqual(waits, []);
});

test('without a hint a 429 waits 2 s, then 5 s, then gives up', async () => {
  const waits: number[] = [];
  const e = geminiEmbedder({ key: 'k', fetch: fakeFetch([limited()], []), dims: 4, sleep: ms => (waits.push(ms), Promise.resolve()) });
  await assert.rejects(e.documents(['t']), /429/);
  assert.deepEqual(waits, [2000, 5000]);
});

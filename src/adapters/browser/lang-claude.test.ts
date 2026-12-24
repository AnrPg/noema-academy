/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { langClaudeContract } from '../../ports/contract/lang-claude.contract.ts';
import { browserLangInbox, browserLangLlm, type LangClaudePage } from './lang-claude.ts';

/** engine/llm.js and engine/cloud.js as the page has them, reduced to what the adapters call. */
function fakePage(answer: unknown, rows: readonly { key: string; value: string; updatedAt: string }[]) {
  const table = new Map(rows.map(r => [r.key, { key: r.key, value: r.value, updated_at: r.updatedAt }]));
  const seen: Record<string, unknown>[] = [];
  const calls: string[] = [];
  const p: LangClaudePage = {
    NoemaCore: {
      ai: {
        llm: {
          pick: acc => (acc === 'a1' ? 'claude' : null),
          json: o => {
            seen.push(o);
            const provider = (o['provider'] as string | undefined) ?? (o['acc'] === 'a1' ? 'claude' : null);
            if (!provider) return Promise.reject(Object.assign(new Error('Add a key first.'), { code: 'ai.no_key.any' }));
            return Promise.resolve({ data: answer, provider });
          },
          parseJSON: t =>
            JSON.parse(
              t
                .trim()
                .replace(/^```(?:json)?\s*/i, '')
                .replace(/```\s*$/, ''),
            ) as unknown,
        },
      },
      cloud: {
        session: () => ({ user: { id: '1' } }),
        kvRows: prefix =>
          Promise.resolve([...table.values()].filter(r => r.key.startsWith(prefix)).sort((a, b) => a.key.localeCompare(b.key))),
        kvDelete: key => Promise.resolve(table.delete(key)),
        pull: acc => Promise.resolve(calls.push('pull ' + acc)),
        push: acc => Promise.resolve(calls.push('push ' + acc)),
      },
    },
  };
  return { p, seen, calls };
}

langClaudeContract('browser (over NoemaCore.ai.llm and NoemaCore.cloud)', (answer, rows) => {
  const f = fakePage(answer, rows);
  return { llm: browserLangLlm(() => f.p), inbox: browserLangInbox(() => f.p) };
});

describe('browser LangLlm / LangInbox', () => {
  test('the request is handed over as the older client reads it (only the fields given)', async () => {
    const f = fakePage({ a: 1 }, []);
    const validate = (): string[] => [];
    await browserLangLlm(() => f.p).json({ acc: 'a1', prompt: 'p', schema: {}, name: 'n', repairs: 1, maxTokens: 8000, validate });
    assert.deepEqual(f.seen[0], { acc: 'a1', prompt: 'p', schema: {}, name: 'n', repairs: 1, maxTokens: 8000, validate });
  });

  test('no client loaded: no provider; json rejects with ai.no_key.any; no cloud: not signed in, no rows', async () => {
    const llm = browserLangLlm(() => ({})),
      inbox = browserLangInbox(() => ({}));
    assert.equal(llm.provider('a1'), null);
    await assert.rejects(llm.json({ acc: 'a1', prompt: 'p', schema: {}, name: 'n' }), (e: { code?: string }) => e.code === 'ai.no_key.any');
    assert.equal(inbox.signedIn('u_1'), false);
    assert.deepEqual(await inbox.rows('a:'), []);
  });

  test('pull and push go to the account', async () => {
    const f = fakePage(null, []);
    const inbox = browserLangInbox(() => f.p);
    await inbox.pull('u_1');
    await inbox.push('u_1');
    assert.deepEqual(f.calls, ['pull u_1', 'push u_1']);
  });
});

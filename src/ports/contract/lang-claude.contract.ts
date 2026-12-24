/// <reference types="node" />
/**
 * The contract of the in-lesson Claude's ports (src/ports/lang-claude.ts). `make()` gives a LangLlm whose model answers
 * `answer` (the learner has a Claude key for account 'a1'; 'a2' has none), and a LangInbox where 'u_1' is signed in and
 * holds the rows given.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { InboxRow, LangInbox, LangLlm } from '../lang-claude.ts';

export interface LangClaudeHarness {
  readonly llm: LangLlm;
  readonly inbox: LangInbox;
}

export const CONTRACT_ROWS: readonly InboxRow[] = [
  { key: 'a:langin:c2:0001', value: '{"task":"t2"}', updatedAt: '2026-12-02T00:00:00Z' },
  { key: 'a:langin:c1:0001', value: '{"task":"t1"}', updatedAt: '2026-12-01T00:00:00Z' },
  { key: 'a:other:x', value: '1', updatedAt: '2026-12-01T00:00:00Z' },
];

export function langClaudeContract(name: string, make: (answer: unknown, rows: readonly InboxRow[]) => LangClaudeHarness): void {
  describe(`LangLlm / LangInbox contract: ${name}`, () => {
    test('the provider of an account with a key, none without', () => {
      const { llm } = make({ ok: 1 }, []);
      assert.equal(llm.provider('a1'), 'claude');
      assert.equal(llm.provider('a2'), null);
    });

    test('json: the answer and the provider', async () => {
      const { llm } = make({ ok: 1 }, []);
      const r = await llm.json({ acc: 'a1', prompt: 'p', schema: { type: 'object' }, name: 'answer', repairs: 0, validate: () => [] });
      assert.deepEqual(r, { data: { ok: 1 }, provider: 'claude' });
    });

    test('json without a key rejects with the code ai.no_key.any', async () => {
      const { llm } = make({ ok: 1 }, []);
      await assert.rejects(
        llm.json({ acc: 'a2', prompt: 'p', schema: {}, name: 'x' }),
        (e: { code?: string }) => e.code === 'ai.no_key.any',
      );
    });

    test('parseJSON: a fenced answer is read; prose is not', () => {
      const { llm } = make(null, []);
      assert.deepEqual(llm.parseJSON('```json\n{"a":1}\n```'), { a: 1 });
      assert.throws(() => llm.parseJSON('not json'));
    });

    test('inbox: only the signed-in account; rows by prefix in key order; remove; pull and push', async () => {
      const { inbox } = make(null, CONTRACT_ROWS);
      assert.equal(inbox.signedIn('u_1'), true);
      assert.equal(inbox.signedIn('u_2'), false);
      const rows = await inbox.rows('a:langin:');
      assert.deepEqual(
        rows.map(r => [r.key, r.updatedAt]),
        [
          ['a:langin:c1:0001', '2026-12-01T00:00:00Z'],
          ['a:langin:c2:0001', '2026-12-02T00:00:00Z'],
        ],
      );
      await inbox.remove('a:langin:c1:0001');
      assert.deepEqual(
        (await inbox.rows('a:langin:')).map(r => r.key),
        ['a:langin:c2:0001'],
      );
      await inbox.pull('u_1');
      await inbox.push('u_1');
    });
  });
}

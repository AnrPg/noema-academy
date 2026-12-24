/* The learner's own AI, its rules: the schema checker, a JSON in a model's text, the provider and the model, the prices,
   the reply language. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkJson } from './json-check.ts';
import { parseJsonText } from './json-text.ts';
import { claudeCost, claudePrice, defaultClaudeModel, looksLikeClaudeKey, pickProvider } from './providers.ts';
import { chatRule, fieldsRule, langLabel, replyLanguage, sameLang } from './reply-language.ts';

test('the schema checker finds each problem with its path', () => {
  const schema = {
    type: 'object',
    required: ['title', 'items'],
    additionalProperties: false,
    properties: {
      title: { type: 'string', minLength: 3, maxLength: 10 },
      level: { type: 'integer', minimum: 1, maximum: 3 },
      kind: { enum: ['a', 'b'] },
      items: {
        type: 'array',
        minItems: 1,
        items: { type: 'object', required: ['id'], properties: { id: { type: 'string', pattern: '^x' } } },
      },
    },
  };
  assert.deepEqual(checkJson(schema, { title: 'Good', items: [{ id: 'x1' }] }), []);
  assert.deepEqual(checkJson(schema, { title: ' a ', level: 4, kind: 'c', items: [{ id: 'y' }, {}], extra: 1 }), [
    '$.title: too short',
    '$.level: ≤ 3',
    '$.kind: must be one of a, b',
    '$.items[0].id: must match ^x',
    '$.items[1].id: missing',
    '$.extra: unknown field',
  ]);
  assert.deepEqual(checkJson(schema, []), ['$: expected object']);
  assert.deepEqual(checkJson({ type: 'number' }, Number.NaN), ['$: expected number']);
});

test('a JSON value in a model’s text: as it is, in a code fence, or the outermost object in prose', () => {
  assert.deepEqual(parseJsonText('{"a":1}'), { ok: true, value: { a: 1 } });
  const fenced = parseJsonText('```json\n{"a":2}\n```');
  assert.ok(fenced.ok && (fenced.value as { a: number }).a === 2);
  const prose = parseJsonText('Here you go:\n{"a":{"b":3}} hope it helps');
  assert.ok(prose.ok && (prose.value as { a: { b: number } }).a.b === 3);
  const bad = parseJsonText('no json here');
  assert.ok(!bad.ok && bad.error.code === 'ai.not_json' && bad.error.message === 'The answer was not valid JSON.');
});

test('the provider: the one asked for when its key is here, else Claude, else Gemini', () => {
  assert.equal(pickProvider({ claude: true, gemini: true }), 'claude');
  assert.equal(pickProvider({ claude: true, gemini: true }, 'gemini'), 'gemini');
  assert.equal(pickProvider({ claude: false, gemini: true }, 'claude'), 'gemini');
  assert.equal(pickProvider({ claude: false, gemini: false }), null);
  assert.ok(
    looksLikeClaudeKey(' sk-ant-api03-' + 'k'.repeat(30) + ' ') && !looksLikeClaudeKey('sk-ant-short') && !looksLikeClaudeKey(null),
  );
  assert.equal(defaultClaudeModel([{ id: 'claude-opus-x' }, { id: 'claude-sonnet-y' }]), 'claude-sonnet-y');
  assert.equal(defaultClaudeModel([{ id: 'claude-opus-x' }]), 'claude-opus-x');
  assert.equal(defaultClaudeModel([]), '');
});

test('prices and cost: the family’s price, cache writes 1.25×, reads 0.1×, searches a cent each', () => {
  assert.deepEqual(claudePrice('claude-opus-4'), { in: 5, out: 25 });
  assert.deepEqual(claudePrice('claude-haiku-4'), { in: 1, out: 5 });
  assert.deepEqual(claudePrice('anything', { sonnet: { in: 2, out: 10 } }), { in: 2, out: 10 });
  const c = claudeCost({ input: 1e6, output: 1e6, cacheWrite: 1e6, cacheRead: 1e6, searches: 10 }, 'claude-sonnet-x');
  assert.ok(Math.abs(c - (3 + 15 + 3.75 + 0.3 + 0.1)) < 1e-9);
  assert.equal(claudeCost(null, 'x'), 0);
});

test('the reply language: the learner’s choice, else the UI language; the rules for the prompts', () => {
  assert.equal(langLabel('en-GB'), 'English');
  assert.equal(langLabel('el'), 'Greek (Ελληνικά)');
  const auto = replyLanguage('', 'el');
  assert.deepEqual([auto.code, auto.auto, auto.address], ['el', true, 'the informal singular (εσύ)']);
  assert.equal(replyLanguage('', 'en-XA').code, 'en');
  const ru = replyLanguage('ru', 'el');
  assert.ok(!ru.auto && ru.code === 'ru');
  assert.ok(sameLang('pt-PT', 'pt') && !sameLang('pt', 'es'));
  assert.equal(chatRule(replyLanguage('', 'en'), 'en'), '');
  assert.match(chatRule(replyLanguage('', 'en'), 'el'), /^LANGUAGE: always write to the learner in English, although the course material/);
  assert.match(chatRule(ru, 'ru'), /^LANGUAGE: reply in Russian/);
  assert.equal(fieldsRule(replyLanguage('', 'en'), 'en'), '');
  assert.match(fieldsRule(auto, 'en', 'the feedback'), /^ Write the feedback in Greek \(Ελληνικά\); give the material's key terms/);
});

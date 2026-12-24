/* The connector's words: the app's English Roadmap catalog formatted by the app's vendored intl-messageformat (what
   tools/connector_bundle.mjs hands src/composition/connector.ts as text), so a record the connector stores reads as words. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { arbMessages, connectorWords } from './connector-words.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p: string): string => readFileSync(path.join(ROOT, p), 'utf8');

test('the connector says the app’s English words (select, numbers), an unknown key as its last segment', () => {
  const W = connectorWords(read('i18n/roadmaps/en.arb'), read('engine/vendor/intl-messageformat.iife.js'));
  assert.equal(
    W.t('roadmap.import.log', { how: 'ai', n: 3, links: 2 }),
    'Imported your Roadmap (read by the AI): 3 steps, 2 links — no AI mapping.',
  );
  assert.match(W.t('roadmap.import.log', { how: 'markdown', n: 1, links: 0 }), /\(markdown\): 1 steps?, 0 links/);
  assert.equal(W.t('roadmap.no.such.key'), 'key');
  assert.equal(W.err(new Error('boom')), 'boom');
  assert.equal((globalThis as { IntlMessageFormat?: unknown }).IntlMessageFormat, undefined, 'nothing global');
  assert.deepEqual(arbMessages('{"a":"A","@a":{"description":"x"}}'), { a: 'A' });
});

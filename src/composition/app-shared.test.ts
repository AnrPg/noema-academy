/* The table build/app.js shares with build/roadmap-services.js (app-shared.ts, review L2-8): each key is the path of the module
   it holds, so the piece's imports of that path read the app's own module (one NoemaError class). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { APP_SHARED } from './app-shared.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

test('every key of the app-shared table is the module it holds, written as tools/esbuild.mjs reads it', async () => {
  const text = readFileSync(ROOT + 'src/composition/app-shared.ts', 'utf8');
  const read = [...text.matchAll(/^\s+'?([\w@./-]+)'?: \w+,$/gm)].map(m => m[1]);
  assert.deepEqual(read.sort(), Object.keys(APP_SHARED).sort(), 'tools/esbuild.mjs finds every key');
  for (const [key, mod] of Object.entries(APP_SHARED)) {
    const own: unknown = await import(ROOT + key);
    assert.equal(mod, own, key);
  }
});

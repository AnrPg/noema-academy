/* The language courses' sheet holds every sheet of src/ui/screens/languages/css once, in the order of their file names (the
   cascade tools/build.py made when it concatenated them into engine/langui.css). */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const ROOT = join(import.meta.dirname, '..', '..');

test('lang-css.ts imports every sheet of the languages, by file name', () => {
  const src = readFileSync(join(ROOT, 'src', 'composition', 'lang-css.ts'), 'utf8');
  const imported = [...src.matchAll(/from '\.\.\/ui\/screens\/languages\/css\/([^']+\.css)' with \{ type: 'text' \}/g)].map(m => m[1]);
  const folder = readdirSync(join(ROOT, 'src', 'ui', 'screens', 'languages', 'css'))
    .filter(f => f.endsWith('.css'))
    .sort();
  assert.deepEqual(imported, folder);
  const listed =
    /LANG_CSS: string = \[([^\]]*)\]/
      .exec(src)?.[1]
      ?.split(',')
      .map(s => s.trim())
      .filter(Boolean) ?? [];
  const names = [...src.matchAll(/^import (\w+) from/gm)].map(m => m[1]);
  assert.deepEqual(listed, names, 'joined in the order they are imported');
});

#!/usr/bin/env node
/* Writes every generated file of tools/gen/lib.mjs (npm run gen). --check: only compares the committed ones (docs/api/ and
   the generated policies in cloud/sql/) with a fresh generation and fails when they differ (npm run gen:check, in CI). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { all } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const files = all();
if (process.argv.includes('--check')) {
  const stale = Object.entries(files)
    .filter(([f]) => f.startsWith('docs/api/') || f.startsWith('cloud/sql/'))
    .filter(([f, t]) => !fs.existsSync(path.join(ROOT, f)) || fs.readFileSync(path.join(ROOT, f), 'utf8') !== t)
    .map(([f]) => f);
  if (stale.length) {
    console.error('stale generated files (run npm run gen): ' + stale.join(', '));
    process.exit(1);
  }
  console.log('docs/api and the generated policies in step with the registry and the rules');
} else {
  for (const [f, t] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(ROOT, f)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, f), t);
  }
  console.log(`wrote ${Object.keys(files).length} files`);
}

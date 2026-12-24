#!/usr/bin/env node
/**
 * npm run lint: eslint over the whole repository, in several processes, one after another.
 * One `eslint .` keeps every typed file's program in one heap and ran out of memory on CI (8 GB, 2026-12-24); each part
 * here gets its own process and heap, so the peak is that of the largest part. Together the parts cover what `eslint .`
 * covers: each top-level folder of src/ alone, then everything else with those folders left out.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const eslint = join(root, 'node_modules/eslint/bin/eslint.js');
const common = ['--max-warnings', '0', '--cache', '--cache-location', 'node_modules/.cache/eslint/'];
const dirs = readdirSync(join(root, 'src'))
  .filter(d => statSync(join(root, 'src', d)).isDirectory())
  .map(d => `src/${d}`);
const parts = [...dirs.map(d => [d]), ['.', '--ignore-pattern', 'src/*/**']];
let failed = 0;
for (const args of parts) {
  const r = spawnSync(process.execPath, ['--max-old-space-size=6144', eslint, ...args, ...common], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) {
    failed++;
    console.error(`lint: ${args[0]} failed (exit ${String(r.status ?? r.signal)})`);
  }
}
process.exit(failed ? 1 : 0);

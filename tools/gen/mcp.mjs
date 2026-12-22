#!/usr/bin/env node
/* One generator of tools/gen/lib.mjs, printed to stdout (all.mjs writes every file). */
import { mcpTools as gen } from './lib.mjs';
const out = gen();
process.stdout.write(typeof out === 'string' ? out : JSON.stringify(out, null, 2) + '\n');

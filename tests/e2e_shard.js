/* Splits the e2e suites of tests/run_e2e.sh into N shards of about the same running time, so that N CI runners can run
   them side by side (.github/workflows/ci.yml, the e2e matrix). Greedy "longest first": the suites sorted by their last
   measured time (tests/e2e_timings.json, seconds), each given to the shard with the least time so far. Deterministic: every
   runner computes the same split from the same list. A suite missing from the timings counts as DEFAULT seconds.
   Usage: <suite names, one per line> | node tests/e2e_shard.js <i>/<N> [timings.json]   → the names of shard i (1-based)
          <suite names> | node tests/e2e_shard.js plan/<N> [timings.json]              → every shard with its estimated time
   Refresh the timings: the CI summary job merges every shard's measured times into the artifact e2e-timings (the file to
   commit as tests/e2e_timings.json), or locally: E2E_TIMINGS_OUT=/tmp/t.json bash tests/run_e2e.sh. */
const fs = require('fs'), path = require('path');
const DEFAULT = 30;
const [spec = '', file = path.join(__dirname, 'e2e_timings.json')] = process.argv.slice(2);
const m = /^(\d+|plan)\/(\d+)$/.exec(spec);
if (!m || +m[2] < 1 || (m[1] !== 'plan' && (+m[1] < 1 || +m[1] > +m[2]))) { console.error('usage: node tests/e2e_shard.js <i>/<N> | plan/<N> [timings.json]'); process.exit(2); }
const n = +m[2];
let times = {}; try { times = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.error(`(no timings in ${file}: every suite counts ${DEFAULT} s)`); }
const names = [...new Set(fs.readFileSync(0, 'utf8').split('\n').map(s => s.trim()).filter(Boolean))];
const t = s => (Number.isFinite(times[s]) ? times[s] : DEFAULT);
const bins = Array.from({ length: n }, () => ({ total: 0, suites: [] }));
for (const s of [...names].sort((a, b) => t(b) - t(a) || (a < b ? -1 : 1))) {
  const bin = bins.reduce((best, b) => (b.total < best.total ? b : best), bins[0]);
  bin.total += t(s); bin.suites.push(s);
}
if (m[1] === 'plan') bins.forEach((b, i) => console.log(`shard ${i + 1}/${n}: ~${Math.round(b.total)} s  ${b.suites.join(' ')}`));
else console.log(bins[+m[1] - 1].suites.join('\n'));

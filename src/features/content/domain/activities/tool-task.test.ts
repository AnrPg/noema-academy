import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkToolTaskItem } from './tool-task.ts';
import { createActivityChecks } from './registry.ts';

/** a task of an AWS course: make a versioned bucket in LocalStack; a last step that needs a real account */
const good = (): Record<string, unknown> => ({
  id: 's3-versioning',
  runtime: 'tool-task@1',
  entry: 'activities/s3-versioning/task.json',
  stateVersion: 1,
  tool: 'aws@1',
  environments: ['localstack', 'real'],
  goal: 'goal',
  costNote: 'cost',
  prepare: { buckets: [{ name: 'noema-start' }] },
  steps: [
    { id: 'make', text: 's1', hints: ['h1', 'h2'], checks: ['bucket'] },
    { id: 'version', text: 's2', hints: ['h3'], checks: ['versioned'] },
    { id: 'real', text: 's3', hints: ['h4'], checks: ['public'], needs: 'real' },
  ],
  checks: [
    { id: 'bucket', label: 'c1', path: 's3.buckets[name=noema-logs]', op: 'exists' },
    { id: 'versioned', path: 's3.buckets[name=noema-logs].versioning', op: 'equals', value: 'Enabled', weight: 2 },
    { id: 'public', path: 's3.buckets[name=noema-logs].objects[*]', op: 'count', min: 1 },
  ],
  strings: {
    en: {
      goal: 'Keep every version',
      cost: 'A real bucket costs cents',
      s1: 'Make it',
      s2: 'Version it',
      s3: 'Now in your account',
      h1: 'a',
      h2: 'b',
      h3: 'c',
      h4: 'd',
      c1: 'The bucket',
    },
  },
  fallback: { media: 'x.png', text: 'x'.repeat(40) },
});
const all = (a: Record<string, unknown>): string => checkToolTaskItem(a).join('\n');

test('a good AWS task passes', () => {
  assert.deepEqual(checkToolTaskItem(good()), []);
});

test('the tool: unknown, and LocalStack first', () => {
  assert.match(
    all({ ...good(), tool: 'maya@1' }),
    /not a tool of the app \(aws@1, blender@1, databricks@1, desktop@1, fabric@1, foundry@1, terminal@1, wireshark@1\)/,
  );
  assert.match(all({ ...good(), environments: ['real', 'localstack'] }), /LocalStack comes first/);
  assert.match(all({ ...good(), environments: ['localstack', 'moon'] }), /no environment "moon"/);
  assert.match(all({ ...good(), costNote: undefined }), /costNote is required/);
  const local = {
    ...good(),
    environments: ['localstack'],
    costNote: undefined,
    steps: (good().steps as object[]).slice(0, 2),
    checks: (good().checks as object[]).slice(0, 2),
  };
  assert.deepEqual(checkToolTaskItem(local), []);
});

test('bad assertions, a missing hint, a check in no step, a step that needs an environment the task does not allow', () => {
  const g = good();
  assert.match(
    all({ ...g, checks: [{ id: 'bucket', path: 'ec2.instances', op: 'exists' }] }),
    /checks\[0\]: path: the tool's snapshot has s3, iam, lambda, dynamodb/,
  );
  assert.match(
    all({ ...g, checks: [...(g.checks as object[]), { id: 'x', path: 's3', op: 'matches', pattern: '(a+)+' }] }),
    /may not be repeated[\s\S]*check x closes no step/,
  );
  const steps = g.steps as Record<string, unknown>[];
  assert.match(all({ ...g, steps: [{ ...steps[0], hints: [] }, ...steps.slice(1)] }), /steps\[0\]\.hints: 1–5 hints/);
  assert.match(all({ ...g, steps: [{ ...steps[0], hints: ['nope'] }, ...steps.slice(1)] }), /the string nope is missing/);
  assert.match(all({ ...g, steps: [{ ...steps[0], checks: ['ghost'] }, ...steps.slice(1)] }), /no check "ghost"/);
  assert.match(all({ ...g, environments: ['localstack'], costNote: undefined }), /needs real: list it in environments/);
  assert.match(all({ ...g, steps: [{ ...steps[0], needs: 'localstack' }, ...steps.slice(1)] }), /needs names the environment/);
  assert.match(all({ ...g, checks: [...(g.checks as object[]), (g.checks as object[])[0]] }), /id bucket is used twice/);
  // what a watched step's result looks like: a key of the strings, only on a step that needs a real account
  assert.equal(all({ ...g, steps: [...steps.slice(0, 2), { ...steps[2], expected: 'c1' }] }), '');
  assert.match(
    all({ ...g, steps: [...steps.slice(0, 2), { ...steps[2], expected: 'nope' }] }),
    /steps\[2\]\.expected: the string nope is missing/,
  );
  assert.match(all({ ...g, steps: [{ ...steps[0], expected: 'c1' }, ...steps.slice(1)] }), /steps\[0\]\.expected is for a step that needs/);
  assert.match(all({ ...g, prepare: { queues: [] } }), /prepare: aws@1 cannot prepare queues/);
  assert.match(all({ ...g, pass: 2 }), /pass must be/);
  assert.match(all({ ...g, script: 'rm -rf /' }), /unknown field script/);
  assert.match(all({ ...g, goal: undefined }), /goal is required/);
});

test('a pack with a tool-task@1 item: the registry runs the check (unknown tool, bad assertion)', () => {
  const env = { expr: null, engine: () => null, wasm: null, embed: null, h5p: null };
  const checks = createActivityChecks(env);
  const pack = (item: Record<string, unknown>) => ({
    id: 'aws',
    lang: 'en',
    media: { 'x.png': 'data:image/png;base64,' },
    requires: ['activities/v1', 'runtime:tool-task@1'],
    activities: { format: 'noema.activities/v1', items: [item] },
    chapters: [],
  });
  const ok = checks.checkActivities(pack(good()));
  assert.deepEqual(
    ok.errors.filter(e => e.includes('s3-versioning')),
    [],
  );
  const bad = checks.checkActivities(pack({ ...good(), tool: 'nope@1' })).errors.join('\n');
  assert.match(bad, /activity s3-versioning: tool "nope@1" is not a tool of the app/);
  const bad2 = checks.checkActivities(pack({ ...good(), checks: [{ id: 'bucket', path: 's3', op: 'equals' }] })).errors.join('\n');
  assert.match(bad2, /activity s3-versioning: checks\[0\]: op equals needs a value/);
});

/** a Databricks task: the learner's own Free Edition workspace, a Delta table, a fixed read-only query */
const dbx = (): Record<string, unknown> => ({
  ...good(),
  tool: 'databricks@1',
  environments: ['free-account', 'real'],
  prepare: undefined,
  steps: [{ id: 'make', text: 's1', hints: ['h1'], checks: ['delta', 'rows'] }],
  checks: [
    { id: 'delta', path: 'unity.catalogs[name=main].schemas[name=default].tables[name=orders].format', op: 'equals', value: 'DELTA' },
    { id: 'rows', path: 'sql.results[id=n].rows[0].n', op: 'range', min: 3 },
  ],
  queries: [{ id: 'n', sql: 'SELECT count(*) AS n FROM main.default.orders', rows: 1 }],
});

test('a Databricks task: its own environments, read-only queries, paths the snapshot has', () => {
  const ok = dbx();
  delete ok.prepare;
  assert.deepEqual(checkToolTaskItem(ok), []);
  assert.match(all({ ...ok, prepare: { tables: [] } }), /databricks@1 prepares nothing/);
  assert.match(
    all({ ...ok, queries: [{ id: 'n', sql: 'DROP TABLE main.default.orders' }] }),
    /queries\[0\]: sql starts with SELECT or WITH/,
  );
  assert.match(all({ ...ok, queries: [{ id: 'n', sql: 'SELECT secret("s", "k") AS v' }] }), /secret\(\) is not allowed/);
  assert.match(
    all({
      ...ok,
      checks: [
        { id: 'delta', path: 'unity.catalogs[name=main].tables[*]', op: 'count', min: 1 },
        { id: 'rows', path: 'sql', op: 'exists' },
      ],
    }),
    /the snapshot has no unity\.catalogs\.tables/,
  );
  assert.match(
    all({
      ...ok,
      checks: [
        { id: 'delta', path: 'warehouses[colour=red]', op: 'exists' },
        { id: 'rows', path: 'sql', op: 'exists' },
      ],
    }),
    /have no field colour/,
  );
  assert.match(all({ ...good(), queries: [{ id: 'n', sql: 'SELECT 1' }] }), /this tool runs no queries/);
  const noCost = { ...ok };
  delete noCost.costNote;
  assert.match(all(noCost), /costNote is required/, 'a real workspace may cost: the learner reads it first');
});

/** a streamed program (desktop@1, docs/TOOL_TASKS.md §20): a desktop workspace, files observed, no command to paste */
const desk = (): Record<string, unknown> => ({
  id: 'first-window',
  runtime: 'tool-task@1',
  entry: 'activities/first-window/task.json',
  stateVersion: 1,
  tool: 'desktop@1',
  environments: ['workspace'],
  goal: 'goal',
  workspace: { image: 'desktop', files: { 'notes/plan.txt': 'a plan\n' }, cwd: 'notes' },
  steps: [{ id: 'save', text: 's1', hints: ['h1'], checks: ['saved'] }],
  checks: [{ id: 'saved', label: 'c1', path: 'files[path=notes/done.txt]', op: 'exists' }],
  strings: { en: { goal: 'Save a file', s1: 'Save done.txt', h1: 'File › Save', c1: 'done.txt is saved' } },
  fallback: { media: 'x.png', text: 'x'.repeat(40) },
});

test('a desktop@1 task: a desktop image, files observed, no command', () => {
  assert.deepEqual(checkToolTaskItem(desk()), []);
  assert.match(all({ ...desk(), workspace: { image: 'workspace' } }), /workspace\.image must be one of desktop/);
  assert.match(all({ ...desk(), workspace: undefined }), /workspace is required for desktop@1/);
  const steps = desk().steps as Record<string, unknown>[];
  assert.match(all({ ...desk(), steps: [{ ...steps[0], command: 'ls' }] }), /command is for a terminal task/);
  assert.match(all({ ...desk(), checks: [{ id: 'saved', path: 'git.repos', op: 'exists' }] }), /checks\[0\]: path/);
});

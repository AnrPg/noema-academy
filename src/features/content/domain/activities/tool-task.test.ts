import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkToolTaskItem, toolTaskWarnings } from './tool-task.ts';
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
    /not a tool of the app \(aws@1, blender@1, databricks@1, desktop@1, fabric@1, foundry@1, fusion@1, terminal@1, wireshark@1\)/,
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

/** phase 5 (docs/TOOL_TASKS.md §21–22): a Blender task with its starter as a blob, the file Blender opens, what its probe reads */
const SHA = 'a'.repeat(64);
const mug = (): Record<string, unknown> => ({
  id: 'first-mug',
  runtime: 'tool-task@1',
  entry: 'activities/first-mug/task.json',
  stateVersion: 1,
  tool: 'blender@1',
  environments: ['workspace'],
  goal: 'goal',
  workspace: {
    image: 'blender',
    blobs: { 'mug.blend': { sha256: SHA, bytes: 1000 } },
    open: 'mug.blend',
    probe: { targets: ['mug.blend'] },
  },
  steps: [{ id: 'model', text: 's1', hints: ['h1'], checks: ['sub'] }],
  checks: [{ id: 'sub', label: 'c1', path: 'blender.files[0].objects[name=Mug].modifiers[type=SUBSURF].levels', op: 'range', min: 2 }],
  strings: { en: { goal: 'A mug', s1: 'Round it', h1: 'Add Modifier', c1: 'Subdivision 2' } },
  fallback: { media: 'x.png', text: 'x'.repeat(40) },
});
const ws = (a: Record<string, unknown>): Record<string, unknown> => a.workspace as Record<string, unknown>;
const withWs = (a: Record<string, unknown>, w: Record<string, unknown>): Record<string, unknown> => ({
  ...a,
  workspace: { ...ws(a), ...w },
});

test('blender@1: its own image, the file it opens, the probe targets, no command', () => {
  assert.deepEqual(checkToolTaskItem(mug()), []);
  // the tool and its image
  assert.match(all(withWs(mug(), { image: 'wireshark' })), /workspace\.image must be one of blender/);
  assert.match(all(withWs(mug(), { image: 'desktop' })), /workspace\.image must be one of blender/);
  assert.match(all(withWs(desk(), { image: 'blender' })), /workspace\.image blender is the image of blender@1/);
  // open: a starting file with an extension Blender opens
  assert.match(all(withWs(mug(), { open: 'other.blend' })), /workspace\.open: other\.blend is not a starting file/);
  assert.match(all(withWs(mug(), { files: { 'notes.txt': 'x' }, open: 'notes.txt' })), /opens \.blend files, not notes\.txt/);
  assert.match(all(withWs(mug(), { open: '../etc/passwd' })), /workspace\.open is the path of a starting file/);
  // probe targets: safe, with the probe's extension, a starting file or under an output folder
  assert.match(all(withWs(mug(), { probe: { targets: ['renders/'] } })), /probe\.targets: .*not a safe path|reads \.blend files/);
  assert.match(all(withWs(mug(), { probe: { targets: ['renders'] } })), /reads \.blend files, not renders/);
  assert.match(all(withWs(mug(), { probe: { targets: ['gone.blend'] } })), /gone\.blend is not a starting file, nor under/);
  assert.deepEqual(checkToolTaskItem(withWs(mug(), { probe: { targets: ['mug.blend', 'exports/v2.blend'] } })), []);
  assert.match(all(withWs(mug(), { probe: { targets: [] } })), /lists at least one file/);
  assert.match(all(withWs(mug(), { probe: undefined })), /workspace\.probe\.targets is required for the image blender/);
  assert.match(all(withWs(mug(), { probe: { targets: ['mug.blend'], extra: 1 } })), /workspace\.probe: unknown field extra/);
  assert.match(
    all(
      withWs(mug(), { probe: { targets: ['mug.blend'], queries: [{ id: 'q', capture: 'a.pcap', filter: '', fields: ['frame.number'] }] } }),
    ),
    /dissections are for a Wireshark task/,
  );
  // blobs: the image's extensions and caps
  assert.match(all(withWs(mug(), { blobs: { 'mug.exe': { sha256: SHA, bytes: 1 } } })), /workspace\.blobs: the image blender takes/);
  assert.match(all(withWs(mug(), { blobs: { 'mug.blend': { sha256: 'x', bytes: 1 } } })), /needs its sha256/);
  // a check's path starts with what the tool observes; no command to paste
  assert.match(all({ ...mug(), checks: [{ id: 'sub', path: 'git.repos', op: 'exists' }] }), /snapshot has files, blender \(not git\)/);
  const steps = mug().steps as Record<string, unknown>[];
  assert.match(all({ ...mug(), steps: [{ ...steps[0], command: 'blender' }] }), /command is for a terminal task/);
  // the desktop fields are a desktop's
  const term = { ...desk(), tool: 'terminal@1', workspace: { image: 'workspace', open: 'a.txt' } };
  assert.match(all(term), /workspace\.open is for a task in a streamed desktop/);
});

test('wireshark@1: dissections within their limits, on a starting capture or an export', () => {
  const q = { id: 'posts', capture: 'cap.pcapng', filter: 'http.request.method == "POST"', fields: ['http.host'] };
  const shark = (): Record<string, unknown> => ({
    ...mug(),
    tool: 'wireshark@1',
    workspace: {
      image: 'wireshark',
      blobs: { 'cap.pcapng': { sha256: SHA, bytes: 4572 } },
      open: 'cap.pcapng',
      probe: { targets: ['cap.pcapng'], queries: [q] },
    },
    checks: [{ id: 'sub', label: 'c1', path: 'wireshark.dissected[id=posts].count', op: 'equals', value: 1 }],
  });
  assert.deepEqual(checkToolTaskItem(shark()), []);
  // no target: Wireshark's probe reads the captures under the home by itself
  assert.deepEqual(checkToolTaskItem(withWs(shark(), { probe: { targets: [], queries: [q] } })), []);
  assert.deepEqual(checkToolTaskItem(withWs(shark(), { probe: undefined })), []);
  assert.match(all(withWs(shark(), { probe: { queries: [q] } })), /targets is required/);
  assert.match(all(withWs(shark(), { open: 'cap.txt', files: { 'cap.txt': 'x' } })), /opens .*\.pcapng.* files, not cap\.txt/);
  const many = Array.from({ length: 6 }, (_, i) => ({ ...q, id: `q${String(i)}` }));
  assert.match(all(withWs(shark(), { probe: { targets: [], queries: many } })), /queries is a list of 1–5/);
  assert.match(all(withWs(shark(), { probe: { targets: [], queries: [{ ...q, filter: '${x}' }] } })), /macros/);
  assert.match(all(withWs(shark(), { probe: { targets: [], queries: [{ ...q, filter: 'x'.repeat(201) }] } })), /at most 200/);
  assert.match(all(withWs(shark(), { probe: { targets: [], queries: [{ ...q, fields: [] }] } })), /1–8 tshark field names/);
  assert.match(
    all(withWs(shark(), { probe: { targets: [], queries: [{ ...q, capture: 'elsewhere.pcap' }] } })),
    /the capture elsewhere\.pcap of posts is not a starting file/,
  );
  assert.deepEqual(checkToolTaskItem(withWs(shark(), { probe: { targets: [], queries: [{ ...q, capture: 'exports/mine.pcapng' }] } })), []);
  assert.match(
    all({ ...shark(), queries: [{ id: 'n', sql: 'SELECT 1' }] }),
    /this tool runs no queries/,
    'the top-level queries are Databricks’',
  );
});

test('the warnings: blobs reach the learner only when published; a big Blender render', () => {
  assert.match(
    toolTaskWarnings(mug()).join('\n'),
    /1 starting file\(s\) \(activities\/first-mug\/files\/\) reach the learner only from the published course/,
  );
  assert.deepEqual(toolTaskWarnings(desk()), []);
  // review P12: a Wireshark task without capture targets is warned of; with them it is not
  const shark = (probe?: unknown): Record<string, unknown> => ({
    ...mug(),
    tool: 'wireshark@1',
    workspace: { image: 'wireshark', ...(probe ? { probe } : {}) },
  });
  assert.match(toolTaskWarnings(shark()).join('\n'), /workspace\.probe\.targets: name the captures/);
  assert.doesNotMatch(toolTaskWarnings(shark({ targets: ['captures/login.pcapng'] })).join('\n'), /name the captures/);
  const render = (c: Record<string, unknown>): string[] => toolTaskWarnings({ ...mug(), workspace: { image: 'blender' }, checks: [c] });
  const at = 'blender.files[0].scenes[0].render.';
  assert.match(render({ id: 'hd', path: `${at}resolutionX`, op: 'equals', value: 1920 }).join(), /resolutionX 1920 .* slow/);
  assert.match(render({ id: 'hd', path: `${at}resolutionY`, op: 'range', min: 720 }).join(), /resolutionY 720/);
  assert.match(render({ id: 'many', path: `${at}samples`, op: 'range', min: 128 }).join(), /samples 128/);
  assert.deepEqual(render({ id: 'ok', path: `${at}resolutionX`, op: 'equals', value: 640 }), []);
  assert.deepEqual(render({ id: 'ok', path: `${at}samples`, op: 'range', max: 16 }), []);
  // through the registry: a warning, not an error
  const checks = createActivityChecks({ expr: null, engine: () => null, wasm: null, embed: null, h5p: null });
  const r = checks.checkActivities({
    id: 'mugs',
    lang: 'en',
    media: { 'x.png': 'data:image/png;base64,' },
    requires: ['activities/v1', 'runtime:tool-task@1'],
    activities: { format: 'noema.activities/v1', items: [mug()] },
    chapters: [],
  });
  assert.deepEqual(
    r.errors.filter(e => e.includes('first-mug:')),
    [],
  );
  assert.match(r.warnings.join('\n'), /activity first-mug: workspace\.blobs: .*publish the pack/);
});

/** a Fusion task on the learner's own computer (environment companion, docs/adr/084) */
const bracket = (): Record<string, unknown> => ({
  id: 'first-bracket',
  runtime: 'tool-task@1',
  entry: 'activities/first-bracket/task.json',
  stateVersion: 1,
  tool: 'fusion@1',
  environments: ['companion'],
  goal: 'goal',
  costNote: 'cost',
  steps: [{ id: 'thick', text: 's1', hints: ['h1'], checks: ['t', 'v'] }],
  checks: [
    { id: 't', label: 'c1', path: 'fusion.parameters[name=thickness].value', op: 'range', min: 4.99, max: 5.01 },
    { id: 'v', path: 'fusion.components[0].bodies[0].volume', op: 'range', min: 11700, max: 12000 },
  ],
  strings: { en: { goal: 'A bracket', cost: 'Your own Fusion', s1: 'Thicken', h1: 'Parameters', c1: 'Thickness 5' } },
  fallback: { media: 'x.png', text: 'x'.repeat(40) },
});

test('fusion@1: only on the learner’s computer, a costNote, no starting designs, its own paths', () => {
  assert.deepEqual(checkToolTaskItem(bracket()), []);
  assert.match(all({ ...bracket(), costNote: undefined }), /costNote/);
  assert.match(all({ ...bracket(), environments: ['workspace'] }), /fusion@1 has no environment "workspace"/);
  assert.match(all({ ...bracket(), local: { open: 'start.f3d' } }), /local\.open: starting designs for Fusion come in phase 6b/);
  assert.match(all({ ...bracket(), local: { probe: { targets: ['a.f3d'] } } }), /Fusion’s add-in reads the design open/);
  assert.match(all({ ...bracket(), local: { minVersion: '4.2' } }), /local\.minVersion is the program’s oldest version: a build month/);
  assert.deepEqual(checkToolTaskItem({ ...bracket(), local: { folder: 'bracket', minVersion: '2026.11' } }), []);
  assert.match(all({ ...bracket(), local: { folder: '../up' } }), /local\.folder is one plain name/);
  assert.match(all({ ...bracket(), local: { colour: 1 } }), /local: unknown field colour/);
  assert.match(all({ ...bracket(), checks: [{ id: 't', path: 'blender.files', op: 'exists' }] }), /snapshot has fusion/);
  assert.match(all({ ...bracket(), steps: [{ id: 'thick', text: 's1', hints: ['h1'], checks: ['t'], command: 'x' }] }), /command/);
});

test('companion only for a tool that runs on the learner’s computer; local only with companion', () => {
  assert.match(
    all({ ...good(), environments: ['localstack', 'companion'] }),
    /aws@1 cannot run on the learner’s computer \(companion is for blender@1, fusion@1\)/,
  );
  assert.match(
    all({ ...mug(), local: { probe: { targets: ['mug.blend'] } } }),
    /local is for a task on the learner’s computer: list companion/,
  );
});

test('blender@1 on the learner’s computer: local.probe.targets, a .blend to open, Blender 4.2 or later; no workspace needed', () => {
  const local = { blobs: { 'mug.blend': { sha256: SHA, bytes: 1000 } }, open: 'mug.blend', probe: { targets: ['mug.blend'] } };
  const both = { ...mug(), environments: ['workspace', 'companion'], local };
  assert.deepEqual(checkToolTaskItem(both), []);
  const only = { ...mug(), environments: ['companion'], workspace: undefined, local };
  assert.deepEqual(checkToolTaskItem(only), []);
  assert.match(all({ ...only, workspace: { image: 'blender' } }), /workspace is for the environment workspace/);
  assert.match(all({ ...only, local: undefined }), /local is required for Blender on the learner’s computer/);
  assert.match(all({ ...only, local: { ...local, probe: undefined } }), /local\.probe\.targets is required/);
  assert.match(
    all({ ...only, local: { ...local, probe: { targets: ['other.blend'] } } }),
    /local\.probe\.targets: other\.blend is not a starting file/,
  );
  assert.deepEqual(checkToolTaskItem({ ...only, local: { ...local, probe: { targets: ['exports/mug.blend'] } } }), []);
  assert.match(all({ ...only, local: { ...local, open: 'nope.blend' } }), /local\.open: nope\.blend is not a starting file/);
  assert.match(all({ ...only, local: { ...local, minVersion: '4.1' } }), /the Companion runs Blender 4\.2 or later/);
  assert.match(all({ ...only, local: { ...local, minVersion: 'x' } }), /a release such as "4\.2"/);
  assert.deepEqual(checkToolTaskItem({ ...only, local: { ...local, minVersion: '5.0' } }), []);
});

test('warnings: a measured Fusion value checked with equals; a Blender path that reads differently before 5.0', () => {
  const eq = toolTaskWarnings({
    ...bracket(),
    checks: [{ id: 't', path: 'fusion.parameters[name=thickness].value', op: 'equals', value: 5 }],
  });
  assert.match(eq.join('\n'), /measured value .* op range/);
  assert.deepEqual(
    toolTaskWarnings(bracket()).filter(w => /measured/.test(w)),
    [],
  );
  const path = 'blender.files[0].materials[name=Glaze].useNodes';
  const local = { probe: { targets: ['mug.blend'] } };
  const on = toolTaskWarnings({ ...mug(), environments: ['companion'], local, checks: [{ id: 'sub', path, op: 'equals', value: true }] });
  assert.match(on.join('\n'), /reads differently in Blender before 5\.0/);
  const five = toolTaskWarnings({
    ...mug(),
    environments: ['companion'],
    local: { ...local, minVersion: '5.0' },
    checks: [{ id: 'sub', path, op: 'equals', value: true }],
  });
  assert.deepEqual(
    five.filter(w => /before 5\.0/.test(w)),
    [],
  );
  assert.deepEqual(
    toolTaskWarnings({ ...mug(), checks: [{ id: 'sub', path, op: 'equals', value: true }] }).filter(w => /before 5\.0/.test(w)),
    [],
  );
});

test('phase 6 review 2 D2: every starting file a Blender task may ship, the Noema Helper writes on the computer', async () => {
  const { WORKSPACE_IMAGES } = await import('../../../../contracts/workspaces.ts');
  const { companionFileExtOk } = await import('../../../../contracts/companion.ts');
  for (const ext of WORKSPACE_IMAGES['blender']?.blobExtensions ?? [])
    assert.ok(companionFileExtOk(`a${ext}`), `the Helper's COMPANION_FILE_EXTS lacks ${ext}, which a Blender pack may ship`);
});
